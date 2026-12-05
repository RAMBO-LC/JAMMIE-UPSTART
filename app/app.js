'use strict';
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = amount => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(amount);
const prettyDay = day => new Date(day+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const cities = {'Rishikesh':'rishikesh','Tehri':'tehri','Mussoorie':'mussoorie','Jaipur':'jaipur','Mount Abu':'mount-abu'};
function saved(key, fallback) {
  try {return JSON.parse(localStorage.getItem('adventure-'+key)) ?? fallback;} catch {return fallback;}
}
function store(key,value){localStorage.setItem('adventure-'+key,JSON.stringify(value));}
function randomId() {
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 15) | 64;
  bytes[8] = (bytes[8] & 63) | 128;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2,'0')).join('');
  return [hex.slice(0,8),hex.slice(8,12),hex.slice(12,16),hex.slice(16,20),hex.slice(20)].join('-');
}
let visitor = saved('visitor',null) || 'Guest-'+randomId().slice(0,8);
store('visitor',visitor);
let db, generation=0, operatorTab='Enquiries', inventoryFilter='', noticeTimer, bookingReference;
let drafts=saved('drafts',{}), history=saved('chat',[]), pending=saved('pending',null);
const route=()=>location.hash.slice(1).split('?')[0] || 'home';
const params=()=>new URLSearchParams(location.hash.split('?')[1] || '');
const product=id=>db.products.find(p=>p.id===id);
const memory=()=>db.memories.find(m=>m.visitor===visitor) || {};
const browseUrl=(key,value)=>'#explore?'+new URLSearchParams({[key]:value});
const detailUrl=id=>'#experience?'+new URLSearchParams({id});
const photo=(name,alt='',lazy=true)=>'<img src="assets/'+escape(name)+'.webp" alt="'+escape(alt)+'" '+(lazy?'loading="lazy"':'')+'>';
function notice(message){$('#notice').textContent=message;clearTimeout(noticeTimer);noticeTimer=setTimeout(()=>$('#notice').textContent='',4500);}
async function fetchState(desk=route()==='operator'){
  const response=await window.aidexFetch('/api/state?'+new URLSearchParams({visitor,desk:desk?'1':'0'}));
  if(!response.ok) throw Error('The booking desk could not be reached.');
  const state=await response.json();
  if(state.visitor && state.visitor!==visitor) {
    visitor=state.visitor;
    history=[];threads={};activeVendor='';previousVendor='';copyOffer=null;selectedExperience='';drafts={};pending=null;
    store('visitor',visitor);store('chat',history);store('drafts',drafts);store('pending',null);
    store('notification-cursor',0);
  }
  return state;
}
async function action(data, who=visitor){
  const response=await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,visitor:who})});
  const result=await response.json();
  if(!response.ok) throw Error(result.error || 'Could not save. Try again.');
  return result;
}
function heading(title,extra=''){return '<div class="section-head"><h2>'+escape(title)+'</h2>'+extra+'</div>';}
function listingPhoto(p){return p.photo ? '<img src="'+escape(p.photo)+'" alt="'+escape(p.name)+'" loading="lazy">' : photo(p.image);}
function serviceTerms(p){
  const d=p.service_details;if(!d)return '';
  const items=p.service_type==='package'?d.items||[]:d.variants||[];
  return '<section class="panel"><h2>'+escape(p.service_type==='package'?'Package activities':'Adventure variants')+'</h2>'+items.map(i=>'<p><strong>'+escape(i.name)+'</strong> '+(i.price?'₹'+escape(i.price):'')+' · Ages '+escape(i.age_min??'Ask operator')+'–'+escape(i.age_max??'Ask operator')+' · Weight '+escape(i.weight_min??'Ask operator')+'–'+escape(i.weight_max??'Ask operator')+' kg</p>').join('')+['highlights','inclusions','exclusions','medical','participant_rules','weather_policy'].map(k=>'<p><strong>'+escape(k.replaceAll('_',' '))+':</strong> '+escape(Array.isArray(d[k])?d[k].join(', '):d[k]||'Ask operator')+'</p>').join('')+'<p>Free cancellation: '+escape(d.free_cancel_hours??'Ask operator')+' hours · Late refund: '+escape(d.late_refund??'Ask operator')+'% · No-show refund: '+escape(d.no_show_refund??'Ask operator')+'%</p><p>Advance: '+escape(d.advance_percent??'Ask operator')+'% · Tax: '+escape(d.taxes??'Ask operator')+'%</p><p>Contact the vendor to confirm eligibility and departure availability.</p></section>';
}
function detailLink(p,large=false){
  if(large) return '<a class="adventure" href="'+detailUrl(p.id)+'">'+listingPhoto(p)+'<span class="tag">'+escape(p.category)+'</span><span><b>'+escape(p.name)+'</b><small>'+escape(p.city)+' · '+escape(db.vendors[p.vendor])+' ↗</small></span></a>';
  return '<a class="card" href="'+detailUrl(p.id)+'"><div class="photo">'+photo(p.image)+'</div><div class="meta">'+escape(p.city)+' · '+escape(p.duration)+'</div><h3>'+escape(p.name)+'</h3><p class="sub">'+escape(db.vendors[p.vendor])+'</p><span class="price">'+money(p.price)+' <small>/ guest</small></span></a>';
}
const faq=[
 ['How do I book an experience?','Choose an activity, date and departure. Enter the group size and youngest guest’s age to check the operator’s rules, then confirm your demo booking.'],
 ['Where can I see my booking and cost breakdown?','Open My trips for the departure, booking reference and itemised demo bill. All prices and reservations here are fictional.'],
 ['What happens if the operator is busy?','The booking desk can check the published rules and remaining seats. If a person needs to decide, the desk sends your question to the experience operator. Follow its status and read the reply in My trips.'],
 ['What happens if my departure is cancelled?','My trips marks the booking as cancelled and opens a follow-up with the operator. You can also browse the remaining departures.']
];
function home(){
  return '<section class="hero"><div class="wrap"><h1>Hand-picked experiences for <s>tourists</s><br><em>Explorers</em></h1></div></section>'+
  (db.products.some(p=>p.vendor.startsWith('business-')) ? '<section class="wrap section">'+heading('Meet our new businesses','<a class="link" href="#explore">View all →</a>')+'<div class="grid">'+db.products.filter(p=>p.vendor.startsWith('business-')).map(p=>detailLink(p)).join('')+'</div></section>' : '')+
  '<section class="destination-band section"><div class="wrap">'+heading("Explore India’s best destinations")+'<div class="rail">'+Object.entries(cities).map(([c,img])=>'<a class="city" href="'+browseUrl('city',c)+'" aria-label="Explore '+c+'">'+photo(img,c,false)+'</a>').join('')+'</div></div></section>'+
  '<section class="wrap section">'+heading('Featured experiences','<a class="link" href="#explore">View all →</a>')+'<div class="grid">'+db.products.slice(0,4).map(p=>detailLink(p)).join('')+'</div></section>'+
  '<aside class="wrap feature"><h2>Find a departure that fits your group.</h2><button data-do="chat">Ask Encore Guide ↗</button></aside>'+
  '<section class="wrap section">'+heading('Choose your adventure','<a class="link" href="#explore">View all →</a>')+'<div class="grid">'+db.products.slice(4).map(p=>detailLink(p,true)).join('')+'</div></section>'+
  '<section class="wrap section faq">'+heading('Frequently asked questions')+faq.map(([q,a])=>'<details><summary>'+q+'</summary><p>'+a+'</p></details>').join('')+'</section>';
}
function explore(){
  const query=params(), term=query.get('q')||'', city=query.get('city')||'', category=query.get('category')||'';
  const results=db.products.filter(p=>(!p.status || p.status==='published') && !p.deleted &&(!city||p.city===city)&&(!category||p.category===category)&&[p.name,p.city,p.category,db.vendors[p.vendor]].join(' ').toLowerCase().includes(term.toLowerCase().trim()));
  const title=city?'Experiences in '+city:category?category+' experiences':'Explore experiences';
  return `<section class="wrap page"><a class="crumb" href="#home">← Explore home</a><h1>${escape(title)}</h1>
    <p class="sub">${results.length} experience${results.length===1?'':'s'}${term?' matching “'+escape(term)+'”':''}</p>
    ${results.length?'<div class="grid">'+results.map(p=>detailLink(p)).join('')+'</div>':'<div class="empty">No experiences found. Choose another category above or search again.</div>'}</section>`;
}
function updateCategoryBar(isExplore){
  const active=isExplore ? params().get('category') : '';
  for(const link of document.querySelectorAll('#shortcuts a')){
    if(link.textContent.trim()===active) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}
function departures(id){return db.slots.filter(s=>s.product===id);}
function draft(p){
  const slots=departures(p.id), d=drafts[p.id] ||= {guests:1,age:'',slot:''};
  if(!slots.some(s=>s.id===d.slot)) d.slot=(slots.find(s=>!s.cancelled && !s.paused && s.remaining>0)||slots[0])?.id||'';
  return d;
}
function slotText(s){return s.time+' · '+(s.cancelled?'Cancelled':s.paused?'Sales paused':s.remaining===0?'Sold out':s.remaining+' seats left');}
function slotOptions(p,day,selected){return departures(p.id).filter(s=>s.day===day).map(s=>'<option value="'+s.id+'" '+(s.id===selected?'selected':'')+'>'+slotText(s)+'</option>').join('');}
function detail(){
  const p=product(params().get('id'));if(!p)return missing();
  const d=draft(p),slots=departures(p.id),day=slots.find(s=>s.id===d.slot)?.day;
  const days=[...new Set(slots.map(s=>s.day))];
  return '<section class="wrap page"><a class="crumb" href="'+browseUrl('city',p.city)+'">← '+escape(p.city)+' experiences</a><div class="detail-layout"><article>'+photoDetail(p)+'<p class="sub">'+escape(p.city)+' · '+escape(p.category)+'</p><h1>'+escape(p.name)+'</h1><p>'+escape(p.description)+'</p>'+serviceTerms(p)+'<dl class="detail-list"><div><dt>Duration</dt><dd>'+escape(p.duration)+'</dd></div><div><dt>Meeting point</dt><dd>'+escape(p.meeting)+'</dd></div><div><dt>Guest rule</dt><dd>Ages '+p.age+' and up</dd></div><div><dt>Source</dt><dd>'+escape(db.vendors[p.vendor])+' demo activity rules</dd></div></dl><button class="secondary" data-do="chat">Ask about this experience</button></article>'+
  '<aside class="panel booking-form"><h2>Choose your departure</h2><p><b>'+money(p.price)+'</b> / guest</p><form id="booking" class="stack"><label class="field">Date<select name="day">'+days.map(dayValue=>'<option value="'+dayValue+'" '+(day===dayValue?'selected':'')+'>'+prettyDay(dayValue)+'</option>').join('')+'</select></label><label class="field">Departure<select name="slot">'+slotOptions(p,day,d.slot)+'</select></label><div class="form-grid"><label class="field">Guests<input type="number" min="1" max="30" name="guests" value="'+escape(d.guests)+'" required></label><label class="field">Youngest age<input type="number" min="1" max="110" name="age" placeholder="Age in years" value="'+escape(d.age)+'" required></label></div><div class="row"><b>Group total</b><strong id="total"></strong></div><div id="rule-note" class="hint" role="status"></div><button class="primary" id="confirm">Confirm demo booking</button><small>Fictional departure. No payment is collected.</small></form></aside></div></section>';
}
function photoDetail(p){
  if(p.photo)return '<img class="detail-img" src="'+escape(p.photo)+'" alt="'+escape(p.name)+'">';
  const c=p.photoCredit;
  const credit=c?'<small class="photo-credit">Photo by <a href="'+escape(c.source)+'">'+escape(c.author)+'</a> · <a href="'+escape(c.licenseUrl)+'">'+escape(c.license)+'</a></small>':'';
  return '<img class="detail-img" src="assets/'+escape(p.image)+'.webp" alt="'+escape(p.city)+' experience landscape">'+credit;
}
function checkForm(){
  const f=$('#booking');if(!f)return;
  const p=product(params().get('id')),d=draft(p),s=db.slots.find(s=>s.id===f.elements.namedItem('slot').value);
  Object.assign(d,{slot:f.elements.namedItem('slot').value,guests:f.elements.namedItem('guests').value,age:f.elements.namedItem('age').value});store('drafts',drafts);
  const count=Number(d.guests), age=Number(d.age);
  const held=db.tickets.some(t=>t.visitor===visitor && t.product===p.id && t.hold);
  const reason=held?'This experience has a booking check with OkGhumo. See My enquiries in My trips for its status.':!s||s.cancelled||s.paused?'The operator closed this departure. Choose another slot.':
    !Number.isInteger(count)||count<1||count>30?'Enter a group size from 1 to 30.':
    count>s.remaining?'Only '+s.remaining+' seats remain. Choose another departure or change the group size.':
    !d.age?'Enter the youngest guest’s age to check eligibility.':
    !Number.isInteger(age)||age>110||age<1?'Enter a valid age in years.':
    age<p.age?'The operator’s minimum age is '+p.age+'. This group cannot book this activity.':'';
  $('#total').textContent=count>=1&&count<=30?money(count*p.price):'—';
  $('#rule-note').textContent=reason;$('#confirm').disabled=Boolean(reason);
}
function badge(text){return '<span class="pill '+(text==='Confirmed'||text==='Answered'?'good':'pending')+'">'+escape(text)+'</span>';}
function bookingCard(b,desk=false){
  const [id,day,time]=b.slot.split('/'),p=product(id);
  return '<article class="panel"><div class="row"><h3>'+escape(p.name)+'</h3>'+badge(b.status)+'</div><p>'+prettyDay(day)+' · '+time+' · '+b.guests+' guest'+(b.guests>1?'s':'')+'</p><small>'+escape(b.id)+(desk?' · '+escape(b.visitor):'')+'</small><details><summary>View demo bill</summary><dl class="detail-list"><div><dt>Guests × price</dt><dd>'+b.guests+' × '+money(b.total/b.guests)+'</dd></div><div><dt>Booking value</dt><dd>'+money(b.total)+'</dd></div><div><dt>Paid</dt><dd>'+money(0)+'</dd></div></dl></details></article>';
}
function ticketCard(t,desk){
  return '<article class="ticket"><div class="row"><b>'+escape(product(t.product)?.name||'General enquiry')+'</b>'+badge(t.status)+'</div><p>'+escape(t.question)+'</p><small>'+escape(t.context)+' · Owner: '+escape(t.assignee || 'Operator desk')+(desk?' · '+escape(t.visitor):'')+'</small>'+(t.reply?'<p><b>Operator reply</b><br>'+escape(t.reply)+'</p>':'')+(t.hold?'<p class="hint">Booking paused for operator review.</p>':'')+(desk && (t.status==='Open'||t.hold)?'<form class="stack response" data-id="'+t.id+'"><label class="field">Reply to traveller<textarea name="reply" maxlength="500" required>'+escape(t.reply)+'</textarea></label>'+(t.hold?'<label><input type="checkbox" name="clear"> Clear this booking check so the traveller can continue</label>':'')+'<button class="secondary">Send operator reply</button></form>':!desk && t.status==='Open'?'<p class="sub">Awaiting an operator reply. You can leave and return to My trips.</p>':'')+'</article>';
}
function trips(){
  const ownB=db.bookings.filter(b=>b.visitor===visitor),ownT=db.tickets.filter(t=>t.visitor===visitor);
  return '<section class="wrap page"><a class="crumb" href="#home">← Explore home</a><div class="row"><h1>My trips</h1><button class="secondary" data-do="refresh">Refresh trips</button></div><div class="desk-layout"><section><h2>Bookings &amp; bills</h2>'+(ownB.length?ownB.map(b=>bookingCard(b)).join(''):'<div class="empty">Your confirmed demo bookings will appear here. <a class="link" href="#explore">Browse experiences →</a></div>')+'</section><section><h2>My enquiries</h2><div class="panel">'+(ownT.length?ownT.map(t=>ticketCard(t,false)).join(''):'<p>No questions awaiting the operator.</p>')+'<button class="secondary" data-do="chat">Open booking desk</button></div></section></div></section>';
}
function operator(){
  const open=db.tickets.filter(t=>t.status==='Open'||t.hold);
  let content='';
  if(operatorTab==='Enquiries')content='<div class="panel"><h2>Needs attention</h2>'+(open.map(t=>ticketCard(t,true)).join('')||'<div class="empty">The queue is clear. Questions sent to the operator appear here.</div>')+'</div><div class="panel"><h2>Answered</h2>'+(db.tickets.filter(t=>t.status==='Answered' && !t.hold).map(t=>ticketCard(t,true)).join('')||'<small>No resolved enquiries yet.</small>')+'</div>';
  if(operatorTab==='Departures'){
    const id=inventoryFilter||db.products[0].id;
    content='<div class="panel"><label class="field">Experience<select id="inventory-product">'+db.products.map(p=>'<option value="'+p.id+'" '+(p.id===id?'selected':'')+'>'+escape(p.name)+'</option>').join('')+'</select></label>'+departures(id).map(s=>'<div class="ticket row"><div><b>'+prettyDay(s.day)+' · '+s.time+'</b><div class="sub">'+(s.cancelled?'Closed by operator':s.remaining+' of '+s.capacity+' seats remaining')+'</div></div>'+(!s.cancelled?'<button class="secondary" data-do="cancel-slot" data-id="'+s.id+'">Cancel departure</button>':'')+'</div>').join('')+'</div>';
  }
  if(operatorTab==='Bookings') content=db.bookings.map(b=>bookingCard(b,true)).join('')||'<div class="empty">Confirmed bookings will appear here.</div>';
  if(operatorTab==='Customer memory')content=db.memories.map(m=>'<form class="panel stack edit-memory" data-visitor="'+escape(m.visitor)+'"><h3>'+escape(m.visitor)+'</h3><label class="field">Current experience<select name="product"><option value="">No selection</option>'+db.products.map(p=>'<option value="'+p.id+'" '+(p.id===m.product?'selected':'')+'>'+escape(p.name)+'</option>').join('')+'</select></label><label class="field">Customer-stated preference<textarea name="preference" maxlength="250">'+escape(m.preference)+'</textarea></label><button class="secondary">Save correction</button></form>').join('')||'<div class="empty">When a traveller selects an experience or saves a preference, it appears here.</div>';
  return '<section class="wrap page"><a class="crumb" href="#home">← Customer storefront</a><h1>Marketplace operations</h1><a class="secondary" href="/business.html">Open operator dashboard →</a><p class="stats"><span><b>'+open.length+'</b> open enquiries</span><span><b>'+db.bookings.filter(b=>b.status==='Confirmed').length+'</b> confirmed bookings</span><span>Local demo workspace</span></p><div class="row"><div class="tabs">'+['Enquiries','Departures','Bookings','Customer memory'].map(t=>'<button data-do="tab" data-tab="'+t+'" aria-pressed="'+(t===operatorTab)+'">'+t+'</button>').join('')+'</div><button class="secondary" data-do="refresh">Refresh</button></div>'+content+'</section>';
}
function missing(){return '<section class="wrap page"><h1>Experience not found</h1><a class="link" href="#explore">Browse experiences →</a></section>';}
function guide(){
  return '<section class="wrap guide-intro"><h1>Encore Guide</h1><p>Find an experience, check seats with its guide, or pick up a previous conversation.</p><p id="guide-status" role="status">Opening your conversations…</p></section>';
}
function render(){
  const r=route();
  document.body.classList.toggle('guide-page',r==='guide');
  updateCategoryBar(r==='explore');
  for(const [selector,page] of [['.guide-nav','guide'],['.discovery-nav','explore']]){
    if(r===page)$(selector).setAttribute('aria-current','page');
    else $(selector).removeAttribute('aria-current');
  }
  $('#main').innerHTML=({home,explore,experience:detail,trips,operator,guide}[r]||missing)();
  $('#query').value=r==='explore'?params().get('q')||'':'';
  $('.launcher').hidden=r==='operator'||r==='guide';
  if(r==='experience')checkForm();
  document.title=(route()==='home'?'Explore adventures':$('#main h1')?.textContent||'Explore adventures')+' · Encore';
}
async function loadPage(remember=true){
  const seq=++generation;
  try{
    const state=await fetchState();if(seq!==generation)return;db=state;
    const id=params().get('id');
    if(route()==='experience' && remember && product(id) && memory().product!==id){
      await action({action:'memory',product:id});
      if(seq!==generation)return;
      const m=memory();if(!m.visitor)db.memories.push(m);Object.assign(m,{product:id,visitor});
    }
    bookingReference='OG-'+randomId().slice(0,8).toUpperCase();
    render();
    if(route()==='guide'){
      try{await openChat(state);if(seq===generation)$('#guide-status').hidden=true;}
      catch{if(seq===generation)$('#guide-status').innerHTML='Your conversations could not be loaded. <button class="secondary" data-do="refresh">Try again</button>';}
    }
  }catch(e){if(seq===generation)$('#main').innerHTML='<div class="wrap page"><h1>Booking desk unavailable</h1><p>Start the local demo server and reload this page.</p><button class="secondary" data-do="refresh">Try again</button></div>';}
}
let activeVendor='', waitingQuestion='', selectedExperience='';
let threads=saved('threads-'+visitor,{}), previousVendor='', copyOffer=null;
let chatVisitor='';
function persistThread(){
  threads[activeVendor]={messages:history,experience:selectedExperience,channel:$('#reply-route').value};
  store('threads-'+visitor,threads);
}
function enterThread(id,experienceId){
  const source=activeVendor || previousVendor || saved('last-vendor-'+visitor,'');
  if(activeVendor) previousVendor=activeVendor;
  activeVendor=id;
  if(id) store('last-vendor-'+visitor,id);
  store('last-thread-'+visitor,id);
  const thread=threads[id];
  history=thread?.messages || [];
  selectedExperience=experienceId || thread?.experience || '';
  waitingQuestion='';pending=null;copyOffer=null;
  $('#chat-vendor').value=id;
  updateChatIdentity();
  if(thread?.channel && [...$('#reply-route').options].some(o=>o.value===thread.channel)) $('#reply-route').value=thread.channel;
  if(id && source && source!==id){
    const vendorNames=Object.values(db.vendors).map(name=>name.toLowerCase());
    const last=threads[source]?.messages.slice().reverse().find(m=>m.who==='me' && !vendorNames.includes(m.text.toLowerCase()));
    if(last) copyOffer={source,text:last.text};
  }
  if(!history.length) say(id?db.profiles[id].greeting:'Welcome to Encore Guide. What experience would you like to explore?');
  else persistThread();
  drawChat();
}
function chatProduct(){
  const p=route()==='experience'?product(params().get('id')):null;
  const selected=product(selectedExperience) || p;
  return selected?.vendor===activeVendor?selected:null;
}
function botLabel() {
  return db.profiles?.[activeVendor]?.name || db.vendors[activeVendor] || 'Encore';
}
function updateChatIdentity() {
  const routes=(db.reply_routes || []).filter(r=>r.vendor===activeVendor);
  const selector=$('#reply-route'), previous=selector.dataset.vendor===activeVendor ? selector.value : '';
  selector.replaceChildren(new Option('My trips','My trips'),...routes.map(r=>new Option(r.channel+(db.live_whatsapp && r.channel==='WhatsApp'?' (enquiry updates)':' (demo)'),r.channel)));
  selector.dataset.vendor=activeVendor;
  selector.value=routes.some(r=>r.channel===previous)?previous:'My trips';
  $('#reply-route-label').hidden=!routes.length;
  $('#chat .chat-head strong').textContent = activeVendor ? botLabel() : 'Encore Guide';
  $('#chat .chat-head small').textContent = activeVendor ? db.vendors[activeVendor]+' · Fictional booking demo' : 'Fictional booking demo';
}
let messageWrites=Promise.resolve();
function say(text,who='desk',link=null,offers=[]){
  const message={id:randomId(),text,who,link,offers,sender:botLabel()};
  history.push(message);persistThread();drawChat();
  const payload={action:'thread-message',vendor:activeVendor,product:chatProduct()?.id || '',message};
  const guest=visitor;
  messageWrites=messageWrites.then(()=>action(payload,guest)).catch(()=>notice('Message saved on this browser. Server sync unavailable.'));
}
function drawChat(){
  const tabs=$('#thread-tabs');
  tabs.replaceChildren();
  for(const id of ['',...Object.keys(threads).filter(Boolean)]){
    const tab=document.createElement('button');
    tab.type='button';tab.textContent=id?db.profiles[id]?.name:'Encore Guide';
    tab.setAttribute('aria-pressed',String(id===activeVendor));
    tab.onclick=()=>{if(!sendingChat)switchVendor(id);};
    tabs.append(tab);
  }
  showCopyOffer();
  const log=$('#messages');
  log.innerHTML=history.map(m=>'<div class="bubble '+(m.who==='me'?'me':'')+'">'+(m.who==='me'?'':'<small>'+escape(m.sender||'Booking desk')+'</small><br>')+escape(m.text)+(m.link&&/^#(trips|explore|experience)(\?|$)/.test(m.link.href)?'<a class="chat-link" href="'+escape(m.link.href)+'">'+escape(m.link.label)+' →</a>':'')+'</div>').join('');
  history.forEach((message,index)=>{
    for(const id of message.offers || []){
      const item=product(id);if(!item)continue;
      const button=document.createElement('button');
      const profile=db.profiles[item.vendor];
      button.className='vendor-card '+profile.theme;button.dataset.do='vendor-offer';button.dataset.id=id;
      const avatar={paddle:'🛶',peak:'🏔️',compass:'🧭'}[profile.avatar] || '🧭';
      button.innerHTML='<span class="vendor-avatar" aria-hidden="true">'+avatar+'</span><span><small>'+escape(db.vendors[item.vendor])+'</small><strong>'+escape(profile.name)+'</strong><span>'+escape(item.name)+' · '+escape(item.city)+'</span></span><b aria-hidden="true">→</b>';
      log.children[index].append(button);
    }
  });
  for(const t of db.tickets.filter(t=>t.visitor===visitor && t.reply && activeVendor && (product(t.product)?.vendor===activeVendor || (!t.product && t.context.startsWith(db.vendors[activeVendor]+' · '))))){
    const reply=document.createElement('div');reply.className='bubble';
    reply.textContent='Operator reply · '+t.question+' — '+t.reply;
    log.append(reply);
  }
  log.scrollTop=log.scrollHeight;
  const prompts=waitingQuestion?Object.values(db.vendors):pending?['Send to operator','Keep exploring']:chatProduct()?['Check slots','Book this experience','Show my bills','My enquiries']:['Find rafting','Find a trek','Show my bills','My enquiries'];
  $('#suggestions').innerHTML=prompts.map(s=>'<button data-do="prompt" data-text="'+s+'">'+s+'</button>').join('');
}
async function openChat(pageState){
  const dialog=$('#chat'),seq=generation,inline=route()==='guide';
  if(dialog.open)return;
  if(!db){notice('The local booking desk is loading.');return;}
  await messageWrites;
  const state=pageState || await fetchState(false);
  const records=await action({action:'thread-history'});
  if(seq!==generation || dialog.open)return;
  db=state;
  for(const row of records.messages){
    const thread=threads[row.vendor] ||= {messages:[],experience:row.product};
    const message=JSON.parse(row.content);
    if(!thread.messages.some(m=>m.id===message.id)){
      thread.messages.push(message);
      if(row.product)thread.experience=row.product;
    }
  }
  if(!previousVendor && !saved('last-vendor-'+visitor,'')){
    const last=records.messages.slice().reverse().find(row=>row.vendor && JSON.parse(row.content).who==='me');
    if(last) previousVendor=last.vendor;
  }
  const listing=route()==='experience'?product(params().get('id')):null;
  $('#chat-vendor').replaceChildren(new Option('Encore Guide',''),...Object.entries(db.vendors).map(([id,name])=>new Option(name,id)));
  const last=saved('last-thread-'+visitor,'');
  const target=listing?.vendor ?? (chatVisitor===visitor?activeVendor:(inline && db.vendors[last]?last:''));
  if(chatVisitor!==visitor || (!sendingChat && (target!==activeVendor || (listing && listing.id!==selectedExperience)))){
    enterThread(target,listing?.id);
    chatVisitor=visitor;
  }else{
    $('#chat-vendor').value=activeVendor;
    updateChatIdentity();drawChat();
  }
  if(inline){
    dialog.setAttribute('role','region');dialog.show();
  }else{
    dialog.removeAttribute('role');dialog.showModal();$('#message').focus();
  }
  showCopyOffer();
  $('#messages').scrollTop=$('#messages').scrollHeight;
}
function isSeatEnquiry(query) {
  return /\b(?:seats?|slots?|tickets?|departures?|availability|sold out|extra bookings?)\b/.test(query) ||
    /\b(?:space|room|spots?)\s+(?:for|left|available)\b/.test(query);
}
async function answerSeatEnquiry(query,p) {
  if (!p) {
    say('Choose the experience, date and departure so I can check the right seat inventory.','desk',{href:'#explore',label:'Choose an experience'});
    return 'pending';
  }
  const d = draft(p), slots = departures(p.id);
  const selected = slots.find(s=>s.id===d.slot);
  const link = {href:detailUrl(p.id),label:'Review departures'};
  if (/^(?:check (?:slots|availability)|(?:available )?slots|what (?:slots are available|are the available slots)|are there (?:any )?available slots|availability|show departures)$/.test(query)) {
    const fits = slots.filter(s=>!s.cancelled && !s.paused && s.remaining>=Math.max(1,Number(d.guests)));
    say((fits.length?'Departures for '+(d.guests || 1)+' guest(s) on '+p.name+':\n'+fits.slice(0,4).map(s=>prettyDay(s.day)+' · '+slotText(s)).join('\n'):'No listed departure fits this group.')+'\nSeats are checked again at booking confirmation.','desk',link);
    return 'answered';
  }
  if (/\b(?:price|cost|refund|cancel|medical|wheelchair|safe|child|pregnan\w*|age|weight|discount|meal|food|bill|invoice|policy)\b/.test(query)) {
    await askVendor(query,p,true); return;
  }
  const dates = query.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
  const times = query.match(/\b\d{1,2}:\d{2}\b/g) || [];
  const unspecifiedTime = /\b(?:today|tomorrow|next|weekend|morning|afternoon|evening|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|\d+(?:st|nd|rd|th)|am|pm)\b|\d\s*(?:am|pm)\b|\bat\s+\d+\b(?!:)/.test(query);
  if (!selected || dates.length>1 || times.length>1 || unspecifiedTime) {
    say('Select the exact date and time on '+p.name+', then ask how many seats are left for that departure.','desk',link); return 'pending';
  }
  const day = dates[0] || selected.day, time = times[0]?.padStart(5,'0') || selected.time;
  const slot = slots.find(s=>s.day===day && s.time===time);
  if (!slot) {say('There is no listed departure at '+time+' on '+day+' for '+p.name+'.','desk',link);return 'answered';}
  const when = p.name+' · '+prettyDay(slot.day)+' · '+slot.time;
  const extra = /\b(extra|additional|more|add|another)\b/.test(query);
  const party = query.match(/\b(\d+)\s+(?:(?:more|extra|additional)\s+)?(?:seats?|tickets?|people|guests?|spots?)\b|\b(?:for|add|extra)\s+(\d+)\b/);
  const count = party ? Number(party[1] || party[2]) : /\b(?:another|one)\b/.test(query) ? 1 : null;
  const existing = db.bookings.filter(b=>b.visitor===visitor && b.slot===slot.id && b.status==='Confirmed');
  if (slot.paused && !slot.cancelled) {say(when+' is paused for new bookings. Choose another departure.','desk',link);return 'answered';}
  if (slot.cancelled) {say(when+' is cancelled. Choose another departure to check availability.','desk',link);return 'answered';}
  const onBooking = /\b(?:my|our|existing|confirmed) booking\b/.test(query);
  if (onBooking && !existing.length) {
    say('I couldn’t match a confirmed booking to '+when+'. Open My trips to find the booked departure.','desk',{href:'#trips',label:'View my bookings'}); return 'pending';
  }
  let answer = when+' has '+slot.remaining+' available seat'+(slot.remaining===1?'':'s')+'.';
  if (count !== null && count>0) {
    const needed = extra && !existing.length ? (Number(d.guests)||1)+count : count;
    const basis = extra && !existing.length ? 'Your draft group plus '+count+' extra needs '+needed+' seats. ' : '';
    answer += ' '+basis+(needed<=slot.remaining?'There is room for ':'There is insufficient room for ')+needed+(extra && existing.length?' additional':'')+' guest(s).';
  }
  if (extra && existing.length) {
    await askVendor(query,p,true);
    return;
  } else {
    answer += ' Seats are checked again at confirmation.';
  }
  say(answer,'desk',link);
  return pending ? 'pending' : 'answered';
}
async function chatAnswer(raw){
  const text=raw.trim();if(!text)return 'contact';
  copyOffer=null;say(text,'me');db=await fetchState();updateChatIdentity();let p=chatProduct();
  const choice=Object.entries(db.vendors).find(([,name])=>name.toLowerCase()===text.toLowerCase());
  if(choice){await switchVendor(choice[0]);return 'contact';}
  const query=text.toLowerCase().replace(/[.!?]+$/,'').trim();
  if(pending && /^(yes|send|send to operator|please send)$/.test(query)){
    await action({action:'question',...pending});pending=null;store('pending',null);db=await fetchState();
    say(db.vendors[activeVendor]+' owns the follow-up. Your question and trip details are saved. You can leave now and read the answer in My trips.','desk',{href:'#trips',label:'Track enquiry'});
    if(['trips','operator','experience'].includes(route()))render();return 'contact';
  }
  if(pending){pending=null;store('pending',null);if(/^(no|cancel|keep exploring)$/.test(query)){say('You can keep browsing or check another departure.');return 'contact';}}
  if(/^(?:show |view |open |check )?(?:me )?(?:my )?(?:bills?|trips?|bookings?|invoices?)$/.test(query)){
    const own=db.bookings.filter(b=>b.visitor===visitor && (!activeVendor || product(b.slot.split('/')[0])?.vendor===activeVendor));
    say(own.length?own.slice(0,4).map(b=>product(b.slot.split('/')[0]).name+' · '+b.guests+' guest(s) · '+money(b.total)+' · '+b.status).join('\n'):'You have no demo bookings yet.','desk',{href:'#trips',label:'View trips & bills'});return 'answered';
  }
  if(/^(my enquiries|my inquiries|my questions|operator replies|check replies)$/.test(query)){
    const own=db.tickets.filter(t=>t.visitor===visitor && (!activeVendor || (t.product ? product(t.product)?.vendor===activeVendor : t.context.startsWith(db.vendors[activeVendor]+' · '))));
    say(own.length?own.slice(0,3).map(t=>t.question+'\n'+(t.reply?'Operator: '+t.reply:'Awaiting an operator reply')).join('\n\n'):'You have no enquiries with the operator.','desk',{href:'#trips',label:'View enquiries'});return 'answered';
  }
  if(/^(hi|hey|hello)$/.test(query)){say(p?'Welcome back. Your current experience is '+p.name+'.'+(memory().preference?' You told us: '+memory().preference+'.':'')+' Shall we check departures?':'What activity or destination would you like to explore?');return 'contact';}
  if(/^(i prefer |remember that |remember my preference )/.test(query)){
    const preference=text.replace(/^(i prefer |remember that |remember my preference )/i,'').trim();
    if(preference.length>250){say('Please keep the preference under 250 characters.');return 'pending';}
    await action({action:'memory',preference});say('Saved your preference: '+preference+'.');return 'contact';
  }
  if(!activeVendor && !waitingQuestion){
    const result=await action({action:'encore-discover',question:text});
    const locations=[...new Set(db.products.map(item=>item.city))].filter(city=>query.includes(city.toLowerCase()));
    const listings=db.products.filter(item=>result.categories.includes(item.category) && (!locations.length || locations.includes(item.city)));
    if(result.categories.length){
      say(listings.length?'Choose a vendor assistant for your experience.':'There are no matching listings for this destination.','desk',null,listings.map(item=>item.id));
      return 'answered';
    }
  }
  const browse=query.replace(/^(?:(?:find|show|browse|explore|search for) (?:me )?)/,'').replace(/ (?:activities|experiences)$/,'');
  const match=db.products.find(x=>x.name.toLowerCase()===browse || x.category.toLowerCase()===browse || x.city.toLowerCase()===browse);
  if(match){say('Here are the matching experiences. Choose one to see its rules and departures.','desk',{href:browseUrl('q',browse),label:'Explore '+browse});return 'answered';}
  if(activeVendor && new RegExp(db.review_pattern,'i').test(query)){await askVendor(text,p,true);return;}
  if(isSeatEnquiry(query)){
    return answerSeatEnquiry(query,p);
  }
  if(!p && /^(book|book something|check slots|availability)$/.test(query)){say('Choose an experience first so I can check the right inventory.','desk',{href:'#explore',label:'Choose an experience'});return 'pending';}
  if(p){
    const d=draft(p), party=query.match(/^(?:we are |there are |change (?:my |our )?group to |check (?:slots )?for |book for )?(\d+)\s*(?:guests?|people|of us|persons?)?$/);
    if(party || /^(?:check (?:slots|availability)|(?:available )?slots|availability|when can i go|show departures)$/.test(query)){
      if(party){const size=Number(party[1]);if(size<1||size>30){say('Enter a group size from 1 to 30.');return 'pending';}d.guests=size;store('drafts',drafts);if(route()==='experience')render();}
      const choices=departures(p.id).filter(s=>!s.cancelled&&!s.paused&&s.remaining>=Number(d.guests));
      say((choices.length?'Available for '+d.guests+' guest(s) on '+p.name+':\n'+choices.slice(0,4).map(s=>prettyDay(s.day)+' · '+slotText(s)).join('\n'):'No listed departure fits this group.')+'\nSource: '+db.vendors[activeVendor]+' departure inventory. Seats are checked again at confirmation.','desk',{href:detailUrl(p.id),label:'Review departures'});return 'answered';
    }
    if(/^(?:book|book this(?: experience)?|book it|reserve|reserve this|i want to book)$/.test(query)){
      say('Review the departure, group size and minimum age for '+p.name+', then select Confirm demo booking.','desk',{href:detailUrl(p.id),label:'Review booking'});return 'pending';
    }
    if(/^(?:minimum age|age limit|what is the minimum age|how old do i have to be)$/.test(query)){
      say(db.vendors[activeVendor]+'’s listed minimum age for '+p.name+' is '+p.age+' years.');return 'answered';
    }
    const age=query.match(/^(?:i am |i'm |youngest is |can (?:a|my) )?(\d{1,3})[- ](?:years?[- ]old|year[- ]old)(?: join| participate| go)?$/);
    if(age){say(Number(age[1])<p.age?'This guest is below the operator’s minimum age of '+p.age+' for '+p.name+'. This group cannot book this activity.':'This guest meets the listed minimum age of '+p.age+' for '+p.name+'. Check the departure before booking.');return 'answered';}
    if(/^(?:price|cost|how much|how much does it cost|what is the price)$/.test(query)){say(p.name+' is '+money(p.price)+' per guest in the '+db.vendors[activeVendor]+' demo catalogue. For '+d.guests+' guest(s), the group total is '+money(p.price*Number(d.guests))+'.');return 'answered';}
    if(/^(?:meeting point|where (?:do we|should we|do i) meet)$/.test(query)){say(db.vendors[activeVendor]+' lists the meeting point as '+p.meeting+' for '+p.name+'.');return 'answered';}
  }
  if(!activeVendor){waitingQuestion=text;say('Which business should answer this? Choose its assistant below.');return 'contact';}
  await askVendor(text,p);
}
async function askVendor(question,p,operatorReview=false){
  const selection=p?draft(p):null;
  const slot=selection && db.slots.find(s=>s.id===selection.slot);
  const trip=p?[p.name,slot && slot.day,slot && slot.time,selection.guests+' guest(s)'].filter(Boolean).join(' · '):'';
  const response=await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitor,action:'vendor-answer',vendor:activeVendor,product:p?.id||'',question,trip,operator_review:operatorReview,channel:$('#reply-route').value})});
  const result=await response.json();if(!response.ok)throw Error(result.error);
  if(result.answer)say(result.answer);
  else {say(result.reply,'desk',{href:'#trips',label:'Track enquiry'});db=await fetchState();if(route()==='experience')render();}
}
async function switchVendor(id, experienceId=''){
  const question=waitingQuestion;
  persistThread();
  enterThread(id,experienceId);
  if(question && id){copyOffer=null;if(sendingChat){say(question,'me');await askVendor(question,chatProduct());}else await sendChat(question);}

}
$('#accept-copy').onclick=()=>{if(copyOffer && !sendingChat){const question=copyOffer.text;copyOffer=null;drawChat();sendChat(question);}};
function showCopyOffer(){
  const dialog=$('#copy-query');
  if(!copyOffer || !$('#chat').open){
    if(dialog.open) dialog.close();
    return;
  }
  $('#copy-title').textContent='Ask '+db.vendors[activeVendor]+' too?';
  $('#copy-preview').textContent='Share this question from your conversation with '+db.vendors[copyOffer.source]+'.';
  $('#copy-question').textContent=copyOffer.text;
  if(!dialog.open) dialog.showModal();
}
function dismissCopy(){copyOffer=null;showCopyOffer();$('#message').focus();}
$('#decline-copy').onclick=dismissCopy;
$('#copy-query').oncancel=e=>{e.preventDefault();dismissCopy();};
$('#chat').addEventListener('close',()=>{if(!$('#chat').open){copyOffer=null;showCopyOffer();}});
$('#reply-route').onchange=persistThread;
$('#chat-vendor').onchange=()=>switchVendor($('#chat-vendor').value).catch(e=>notice(e.message));
$('.skip').onclick=e=>{e.preventDefault();$('#main').focus();};
$('#search').addEventListener('submit',event=>{event.preventDefault();location.hash=browseUrl('q',$('#query').value.trim());});
window.addEventListener('hashchange',()=>{if($('#chat').open)$('#chat').close();window.scrollTo(0,0);loadPage();});
document.addEventListener('change',event=>{
  const target=event.target;
  if(target.id==='inventory-product'){inventoryFilter=target.value;render();}
  if(target.closest('#booking')){
    if(target.name==='day'){
      const p=product(params().get('id')), list=departures(p.id).filter(s=>s.day===target.value);
      $('#booking').elements.namedItem('slot').innerHTML=slotOptions(p,target.value,(list.find(s=>!s.cancelled&&!s.paused&&s.remaining>0)||list[0])?.id);
    }
    checkForm();
  }
});
document.addEventListener('input',e=>{if(e.target.closest('#booking') && e.target.tagName==='INPUT')checkForm();});
let sendingChat=false;
async function sendChat(message){
  if(sendingChat)return;
  sendingChat=true;$('#chat-vendor').disabled=true;$('#chat-form button').disabled=true;
  const vendor = activeVendor, productId = chatProduct()?.id || '';
  try{
    const outcome = await chatAnswer(message);
    // Library lookups already record their outcome in the vendor-answer transaction.
    if (vendor && outcome && message.trim()) {
      try {
        const id = randomId();
        const detail = outcome === 'contact' ? {} : {question:message.trim(),reply:history[history.length-1].text};
        await action({action:'vendor-turn',vendor,product:productId,outcome,id,channel:$('#reply-route').value,...detail});
        if (outcome === 'pending' && pending) {
          pending.query_ref = id;
          store('pending',pending);
        }
      }
      catch { notice('Chat activity could not be saved to the dashboard.'); }
    }
  }catch{say('The desk could not complete that request. Check your connection and try again.');}
  finally{sendingChat=false;$('#chat-vendor').disabled=false;$('#chat-form button').disabled=false;$('#message').focus();}
}
document.addEventListener('click',async e=>{
  if(e.target.closest('a.chat-link'))$('#chat').close();
  const b=e.target.closest('[data-do]');if(!b)return;
  try{
    switch(b.dataset.do){
      case 'vendor-offer':if(!sendingChat){waitingQuestion='';await switchVendor(product(b.dataset.id).vendor,b.dataset.id);}break;
      case 'chat':await openChat();break;
      case 'close-chat':$('#chat').close();break;
      case 'prompt':await sendChat(b.dataset.text);break;
      case 'refresh':await loadPage(false);break;
      case 'tab':operatorTab=b.dataset.tab;await loadPage(false);break;
      case 'cancel-slot':
        if(window.confirm('Cancel this fictional departure? Each affected traveller will see the cancellation and receive an operator follow-up.')){
          await action({action:'cancel-slot',slot:b.dataset.id});await loadPage(false);notice('Departure cancelled. Affected bookings have been updated.');
        }break;
    }
  }catch(err){notice(err.message);}
});
document.addEventListener('submit',async e=>{
  const f=e.target;if(f.id==='search')return;e.preventDefault();
  if(f.id==='chat-form'){const msg=$('#message').value;$('#message').value='';await sendChat(msg);return;}
  const button=f.querySelector('button[type=submit],button');if(button)button.disabled=true;
  try{
    if(f.id==='booking'){
      await action({action:'book',reference:bookingReference,slot:f.elements.namedItem('slot').value,guests:Number(f.elements.namedItem('guests').value),age:Number(f.elements.namedItem('age').value)});
      location.hash='trips';notice('Demo booking confirmed. Your bill is ready.');
    }else if(f.matches('.response')){
      await action({action:'reply',id:f.dataset.id,clear:!!f.elements.namedItem('clear')?.checked,reply:f.elements.namedItem('reply').value});await loadPage(false);notice('Reply saved to the traveller’s enquiries.');
    }else if(f.matches('.edit-memory')){
      await action({action:'memory',product:f.elements.namedItem('product').value,preference:f.elements.namedItem('preference').value},f.dataset.visitor);await loadPage(false);notice('Customer memory updated.');
    }
  }catch(err){await loadPage(false);notice(err.message);}
  finally{if(button && button.isConnected)button.disabled=false;}
});
window.addEventListener('focus',()=>{if(db && !$('#chat').open && ['trips','experience'].includes(route()))loadPage(false);});
loadPage();

let pollingReplies=false;
async function showChannelReplies(){
  if(!db || document.hidden || pollingReplies || location.protocol==='file:')return;
  pollingReplies=true;
  try {
    const guest = visitor;
    const key = 'resolution-' + guest;
    const after = sessionStorage.getItem(key) || '0';
    const [updates, previews] = await Promise.all([
      window.aidexFetch('/api/resolutions?' + new URLSearchParams({visitor:guest,after})),
      window.aidexFetch('/api/notifications?' + new URLSearchParams({visitor:guest}))
    ]);
    if (!updates.ok || !previews.ok || visitor !== guest) return;
    const changes = await updates.json();
    const seen = saved('notification-cursor',0);
    const unread = (await previews.json()).filter(r=>r.id>seen).reverse();
    if (changes.length) {
      const fresh = await fetchState();
      if (visitor !== guest) return;
      db.tickets = fresh.tickets;
      if ($('#chat').open) drawChat();
      if (route()==='trips') render();
      const latest = changes[changes.length-1];
      notice('Operator replied to “'+latest.question+'” · '+latest.reply);
      sessionStorage.setItem(key,String(latest.id));
    }
    if (unread.length) {
      if (!changes.length) {
        const previewsOnly = unread.filter(r=>r.channel!=='WhatsApp' || !db.live_whatsapp);
        if (previewsOnly.length) notice(previewsOnly.map(r=>r.channel+' demo · '+r.reply).join(' · '));
      }
      store('notification-cursor',unread[unread.length-1].id);
    }
  } catch { /* Retry on the next poll. */ }
  finally { pollingReplies=false; }
}
setInterval(showChannelReplies,5000);

document.addEventListener('visibilitychange',showChannelReplies);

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
let coupon = null;
{
  const linked=new URLSearchParams(location.search).get('coupon');
  if(linked && /^[A-Z0-9]{4,20}$/i.test(linked)){store('coupon-code',linked.toUpperCase());window.history.replaceState(null,'',location.pathname+location.hash);}
}
store('visitor',visitor);
let db, generation=0, operatorTab='Enquiries', inventoryFilter='', noticeTimer, bookingReference;
let drafts=saved('drafts-'+visitor,{}), history=[], pending=null;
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
    history=[];threads=saved('threads-'+visitor,{});activeVendor='';selectedExperience='';
    drafts=saved('drafts-'+visitor,{});pending=null;waitingQuestion='';
    store('visitor',visitor);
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
 ['How do I book an experience?','Choose an activity, date and departure. Enter the group size and youngest guest’s age to check the operator’s rules, then confirm your demo booking. In a vendor chat you can also say “book” to hold seats and pay by link.'],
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
  const weights=p.weight_range?'<label class="field">Guest weights in kg ('+p.weight_range.join('–')+' per guest)<input name="weights" value="'+escape(d.weights||'')+'" placeholder="One weight per guest, separated by commas" required></label>':'';
  return '<section class="wrap page"><a class="crumb" href="'+browseUrl('city',p.city)+'">← '+escape(p.city)+' experiences</a><div class="detail-layout"><article>'+photoDetail(p)+'<p class="sub">'+escape(p.city)+' · '+escape(p.category)+'</p><h1>'+escape(p.name)+'</h1><p>'+escape(p.description)+'</p>'+serviceTerms(p)+'<dl class="detail-list"><div><dt>Duration</dt><dd>'+escape(p.duration)+'</dd></div><div><dt>Meeting point</dt><dd>'+escape(p.meeting)+'</dd></div><div><dt>Guest rule</dt><dd>Ages '+p.age+' and up</dd></div><div><dt>Source</dt><dd>'+escape(db.vendors[p.vendor])+' demo activity rules</dd></div></dl><button class="secondary" data-do="chat">Talk to their bot</button></article>'+
  '<aside class="panel booking-form"><h2>Choose your departure</h2><p><b>'+money(p.price)+'</b> / guest</p><form id="booking" class="stack"><label class="field">Date<select name="day">'+days.map(dayValue=>'<option value="'+dayValue+'" '+(day===dayValue?'selected':'')+'>'+prettyDay(dayValue)+'</option>').join('')+'</select></label><label class="field">Departure<select name="slot">'+slotOptions(p,day,d.slot)+'</select></label><div class="form-grid"><label class="field">Guests<input type="number" min="1" max="30" name="guests" value="'+escape(d.guests)+'" required></label><label class="field">Youngest age<input type="number" min="1" max="110" name="age" placeholder="Age in years" value="'+escape(d.age)+'" required></label></div>'+weights+'<div class="row"><b>Group total</b><strong id="total"></strong></div><div id="coupon-line" class="hint" hidden></div><div id="rule-note" class="hint" role="status"></div><button class="primary" id="confirm">Confirm demo booking</button><small>Fictional departure. No payment is collected.</small></form></aside></div></section>';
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
  if(f.elements.namedItem('weights'))d.weights=f.elements.namedItem('weights').value;
  Object.assign(d,{slot:f.elements.namedItem('slot').value,guests:f.elements.namedItem('guests').value,age:f.elements.namedItem('age').value});store('drafts-'+visitor,drafts);
  const count=Number(d.guests), age=Number(d.age);
  const held=db.tickets.some(t=>t.visitor===visitor && t.product===p.id && t.hold);
  const weights=(d.weights||'').split(',').map(Number);
  const invalidWeights=p.weight_range && (weights.length!==count || weights.some(w=>!Number.isFinite(w) || w<p.weight_range[0] || w>p.weight_range[1]));
  const reason=held?'This experience has an open booking check with its operator. See My enquiries in My trips for its status.':!s||s.cancelled||s.paused?'The operator closed this departure. Choose another slot.':
    !Number.isInteger(count)||count<1||count>30?'Enter a group size from 1 to 30.':
    count>s.remaining?'Only '+s.remaining+' seats remain. Choose another departure or change the group size.':
    !d.age?'Enter the youngest guest’s age to check eligibility.':
    !Number.isInteger(age)||age>110||age<1?'Enter a valid age in years.':
    age<p.age?'The operator’s minimum age is '+p.age+'. This group cannot book this activity.':
    invalidWeights?'Enter one weight per guest within the listed mock range.':'';
  $('#total').textContent=count>=1&&count<=30?money(count*p.price):'—';
  showCoupon(count>=1&&count<=30?count*p.price:0);
  $('#rule-note').textContent=reason;$('#confirm').disabled=Boolean(reason);
}
function couponDiscount(total){
  if(!coupon||total<coupon.min_order_inr)return 0;
  return Math.min(coupon.cap_inr,Math.floor(total*coupon.percent/100));
}
function showCoupon(total){
  const line=$('#coupon-line');if(!line)return;
  if(!coupon){line.hidden=true;return;}
  const off=couponDiscount(total),until=new Date(coupon.expires_at*1000).toLocaleString('en-IN',{day:'numeric',month:'short',hour:'numeric',minute:'2-digit'});
  line.hidden=false;
  line.textContent='Coupon '+coupon.code+': '+coupon.percent+'% off, up to '+money(coupon.cap_inr)+', on bookings of '+money(coupon.min_order_inr)+' or more. Valid until '+until+'. '+
    (off?'You save '+money(off)+'. Amount due '+money(total-off)+'.':'Add guests to reach the minimum booking value.');
}
async function loadCoupon(){
  const code=saved('coupon-code',null);
  if(!code){coupon=null;return;}
  try{coupon=await action({action:'winback-coupon',code});}
  catch(err){coupon=null;store('coupon-code',null);notice(err.message);}
}
function badge(text){return '<span class="pill '+(text==='Confirmed'||text==='Answered'?'good':'pending')+'">'+escape(text)+'</span>';}
function bookingCard(b,desk=false){
  const [id,day,time]=b.slot.split('/'),p=product(id);
  return '<article class="panel"><div class="row"><h3>'+escape(p.name)+'</h3>'+badge(b.status)+'</div><p>'+prettyDay(day)+' · '+time+' · '+b.guests+' guest'+(b.guests>1?'s':'')+'</p><small>'+escape(b.id)+(desk?' · '+escape(b.visitor):'')+'</small><details><summary>View demo bill</summary><dl class="detail-list"><div><dt>Guests × price</dt><dd>'+b.guests+' × '+money(b.total/b.guests)+'</dd></div><div><dt>Booking value</dt><dd>'+money(b.total)+'</dd></div>'+(b.discount?'<div><dt>Coupon '+escape(b.coupon)+'</dt><dd>−'+money(b.discount)+'</dd></div><div><dt>Amount due</dt><dd>'+money(b.total-b.discount)+'</dd></div>':'')+'<div><dt>Paid</dt><dd>'+money(0)+'</dd></div></dl></details></article>';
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
  return '<section class="wrap page"><a class="crumb" href="#home">← Customer storefront</a><h1>Marketplace operations</h1><a class="secondary" href="/business.html">Open operator dashboard →</a><p class="stats"><span><b>'+open.length+'</b> open enquiries</span><span><b>'+db.bookings.filter(b=>b.status==='Confirmed').length+'</b> confirmed bookings</span><span>Mock demo workspace</span></p><div class="row"><div class="tabs">'+['Enquiries','Departures','Bookings','Customer memory'].map(t=>'<button data-do="tab" data-tab="'+t+'" aria-pressed="'+(t===operatorTab)+'">'+t+'</button>').join('')+'</div><button class="secondary" data-do="refresh">Refresh</button></div>'+content+'</section>';
}
function missing(){return '<section class="wrap page"><h1>Experience not found</h1><a class="link" href="#explore">Browse experiences →</a></section>';}
function guide(){
  return '<section class="wrap guide-intro"><h1>Encore Guide</h1><p>Find an experience, check seats with its guide, or pick up a previous conversation.</p><p id="guide-status" role="status">Opening your conversations…</p></section>';
}
function render(){
  const r=route();
  document.body.classList.toggle('guide-page',r==='guide');
  updateCategoryBar(r==='explore');
  for(const [selector,page] of [['.discovery-nav','explore']]){
    const el=$(selector);
    if(el && r===page)el.setAttribute('aria-current','page');
    else if(el)el.removeAttribute('aria-current');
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
    if(seq===1){await loadCoupon();syncOffers();}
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
let activeVendor='', waitingQuestion='', selectedExperience='', typingActive=false;
let threads=saved('threads-'+visitor,{});
let chatVisitor='';
function persistThread(){
  threads[activeVendor]={...threads[activeVendor],messages:history,experience:selectedExperience,channel:$('#reply-route').value};
  store('threads-'+visitor,threads);
}
function featuredVendorOffers() {
  const preferred = ['raft', 'ridge-jump', 'splash-jump', 'rocks-raft', 'wnf-flight'];
  const picked = [], seen = new Set();
  for (const id of preferred) {
    const item = product(id);
    if (item && !seen.has(item.vendor)) { seen.add(item.vendor); picked.push(item.id); }
  }
  for (const item of db.products) {
    if (!seen.has(item.vendor)) { seen.add(item.vendor); picked.push(item.id); }
  }
  return picked;
}
function enterThread(id,experienceId){
  activeVendor=id;
  store('last-thread-'+visitor,id);
  const thread=threads[id];
  history=thread?.messages || [];
  if(experienceId && thread?.experience && experienceId!==thread.experience){
    delete drafts[experienceId];store('drafts-'+visitor,drafts);
  }
  selectedExperience=experienceId || thread?.experience || '';
  waitingQuestion='';pending=null;
  $('#saved-questions').open=false;
  updateChatIdentity();
  if(thread?.channel && [...$('#reply-route').options].some(o=>o.value===thread.channel)) $('#reply-route').value=thread.channel;
  if(!history.length) say(id?db.profiles[id].greeting:'Hey 👋 Which adventure are we taking out of the group chat and into real life?','desk',null,id?[]:featuredVendorOffers());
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
  $('#chat-context').textContent = [activeVendor ? db.vendors[activeVendor].replace(/ \(mock\)$/i,'') : 'Encore Guide',chatProduct()?.name.replace(/ \(mock\)$/i,''),'Mock data only · Messages and context go to Groq'].filter(Boolean).join(' · ');
}
let messageWrites=Promise.resolve();
const memeCaptions = [
  'Group chat: just browsing. Me: already packed.',
  'Packing light this time. The snacks need their own bag.',
  'Calendar: one free weekend. Brain: expedition mode.',
  'DDLJ train scene loading... Hero abhi chai ki line mein hai.',
  'Trip ka budget: indie film. Meri entry: full K3G.',
  'ZNMD road trip ready! Teen dost. Ek driving licence.'
];
// Stored chat messages use numeric reaction IDs. Append new clips after the six legacy GIFs.
const filmReactions = [
  {id:'l2YWCHf5RZypL9nJS', film:'Hera Pheri', tags:['akshay','akshay kumar','raju','hera pheri'], credit:'bypriyashah',
    caption:'Jab group mein pehli baar sabki chhutti ek saath mil jaaye.'},
  {id:'Ge1jlqRfcEFpaewp7W', film:'3 Idiots', tags:['3 idiots','3idiots','three idiots','rancho','aamir khan'], credit:'Bombay Softwares',
    caption:'Jab “kabhi chalte hain” waale dost sach mein aa jaayein. Aankhon mein khushi hai, bhai.'},
  {id:'Dt4ReTH8TrUkB2WWbV', film:'Hera Pheri', tags:['hera pheri','baburao','babu bhaiya'], credit:'GrowthX',
    caption:'Woh dost jo har trip pe bolta hai: “Is baar subah paanch baje niklenge.”'},
  {id:'ggc0h4FHE3Zi1od5iu', film:'Jab We Met', tags:['jab we met','geet','kareena kapoor'], credit:'Brown Girl Magazine',
    caption:'Solo trip ka plus point? Favourite insaan already aa gaya.'},
  {id:'CzX9AwKqyuj8PniIe0', film:'Munna Bhai M.B.B.S.', tags:['munna bhai','munnabhai','circuit','sanjay dutt'], credit:'ACKO India',
    caption:'Itinerary banane ke liye Circuit ko bulaya tha. Ab dono ko raasta nahi pata.'},
  {id:'L6EoFEiAl6GgW6yqK6', film:'Om Shanti Om', tags:['om shanti om','srk','shah rukh khan'], credit:'THE NAAG',
    caption:'POV: trip ka ek reel banaya aur andar ka Filmfare speech ready hai.'},
  {id:'WsptbDSxWfGgR7NcKh', film:'Akshay Kumar', tags:['akshay','akshay kumar'], credit:'Lodha Group India',
    caption:'Jab kisi aur ne spreadsheet banayi aur tumhe bas thumbs-up bhejna hai.'}
];
function isHinglish(text='') {
  return /\b(?:kya|kitna|kitni|kitne|kahan|kaha|kab|kaise|kaun|kyun?|hain?|chahiye|mileg[ai]|milt[ai]|batao|bhejo|dikhao|lagega|lagta|pais[ae]|khana|wazan|umar|band[ae]|mer[ai]|hum(?:ara)?|hume|mujhe|aap(?:ne)?|bhai|yaar|dost|namaste|namaskar|haan|nahi|abhi|kal|aaj|subah|shaam|baarish|barish|mausam|pakka|wal[ai]|mein|aur|toh|filmi|filmy|ek)\b|\b\d+\s*log\b/i.test(text);
}
const SENSITIVE_PATTERN = /\b(?:medical|surgery|doctor|medicines?|medication|pain|unwell|health|illness|pacemaker|insulin|asthma|epilep|seizure|diabet|injur|fracture|pregnan|heart|blood pressure|\bbp\b|dard|dawai|operation|safe|safety|unsafe|wheelchair|disabilit|weather|wind|rain|storm|forecast|baarish|barish|mausam|pay(?:ment|tm|ed)?|charged|debit|deduct|double charge|upi|refund|cancel|paise wapas|paisa wapas|money back|complaint|promis|waada|vada|disput|overcharg|chargeback|escalat|operator)\b/i;
function lastDeskMeme() {
  return history.filter(m => m.who === 'desk' && Number.isInteger(m.meme)).at(-1)?.meme;
}
function pickMemeFromIds(ids, allowRepeat=false) {
  if (!ids.length) return null;
  const last = lastDeskMeme();
  const nonRepeat = ids.filter(id => id !== last);
  const pool = nonRepeat.length ? nonRepeat : (allowRepeat ? ids : []);
  if (!pool.length) return null;
  const previous = history.filter(message => pool.includes(message.meme)).at(-1);
  return previous ? pool[(pool.indexOf(previous.meme) + 1) % pool.length] : pool[0];
}
function nextMeme(tag='') {
  const ids = filmReactions.flatMap((clip, i) => !tag || clip.tags.includes(tag) ? [memeCaptions.length + i] : []);
  return pickMemeFromIds(ids, true);
}
function nextTopicMeme(tags=[]) {
  const ids = filmReactions.flatMap((clip, i) => tags.some(t => clip.tags.includes(t)) ? [memeCaptions.length + i] : []);
  const fallbackIds = filmReactions.map((_, i) => memeCaptions.length + i);
  return pickMemeFromIds(ids, false) ?? pickMemeFromIds(fallbackIds, true);
}
function filmRequest(query){
  if (SENSITIVE_PATTERN.test(query)) return null;
  const clean = query.replace(/^(?:ek|one)\s+/, '').replace(/\s+(?:na|yaar|bro)$/, '');
  const match = clean.match(/^(?:(?:please )?(?:send|show|give|generate|make)(?: me)? (?:an? )?)?(.+?)(?: ka| ki| wala| wali)? (?:memes?|gifs?)(?: please| dikhao| bhejo)?$/);
  if(!match) return null;
  const tag = match[1].trim();
  if(['bollywood','filmi','filmy'].includes(tag)) return '';
  return filmReactions.some(clip=>clip.tags.includes(tag)) ? tag : null;
}
function drawFilmReaction(bubble,clip,includeCaption=true){
  const caption=document.createElement('span');
  caption.className='meme-reaction';
  caption.textContent=clip.caption;
  if(includeCaption) bubble.append(caption);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    const img=document.createElement('img');
    img.className='meme-reaction';
    img.alt=clip.film+' reaction';
    img.referrerPolicy='no-referrer';
    img.onload=()=>{const log=$('#messages');if(log)log.scrollTop=log.scrollHeight;};
    img.onerror=()=>img.remove();
    img.src='https://media.giphy.com/media/'+clip.id+'/200.gif';
    bubble.append(img);
  }
  const source=document.createElement('a');
  source.href='https://giphy.com/gifs/'+clip.id;
  source.target='_blank';source.rel='noopener noreferrer';
  source.textContent=clip.film+' · '+clip.credit+' on GIPHY';
  bubble.append(source);
}
function say(text,who='desk',link=null,offers=[],meme=null,via='',pairedReaction=false){
  const message={id:randomId(),text,who,link,offers,sender:via ? botLabel()+' · '+via : botLabel()};
  if(Number.isInteger(meme)) message.meme=meme;
  if(pairedReaction) message.pairedReaction=true;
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
    if (!id && activeVendor) tab.textContent='Back to options';
    tab.setAttribute('aria-pressed',String(id===activeVendor));
    tab.onclick=()=>{
      if(sendingChat || id===activeVendor)return;
      const category=chatProduct()?.category;
      switchVendor(id);
      if(!id && category){
        const options=db.products.filter(p=>p.category===category).sort((a,b)=>a.price-b.price);
        const last=history[history.length-1];
        if(!options.every(p=>last?.offers?.includes(p.id))) say('Choose an experience to continue.','desk',null,options.map(p=>p.id));
      }
      $('#message').focus();
    };
    tabs.append(tab);
  }
  drawSavedQuestions();
  const log=$('#messages');
  log.innerHTML=history.map((m,i)=>'<div class="bubble '+(m.who==='me'?'me':'')+(m.who!=='me' && i===history.length-1 && !typingActive?' bubble-enter':'')+'">'+(m.who==='me'?'':'<small>'+escape(m.sender||'Booking desk')+'</small><br>')+escape(m.text)+(m.link&&/^#(trips|explore|experience)(\?|$)/.test(m.link.href)?'<a class="chat-link" href="'+escape(m.link.href)+'">'+escape(m.link.label)+' →</a>':m.link&&PAY_LINK.test(m.link.href)?'<a class="chat-link" href="'+escape(m.link.href)+'" target="_blank" rel="noopener noreferrer">'+escape(m.link.label)+' →</a>':'')+'</div>').join('');
  history.forEach((message,index)=>{
    const clip=Number.isInteger(message.meme) && filmReactions[message.meme-memeCaptions.length];
    if(message.who==='desk' && clip) drawFilmReaction(log.children[index],clip,!message.pairedReaction);
    else if(message.who==='desk' && Number.isInteger(message.meme) && memeCaptions[message.meme]){
      const caption = memeCaptions[message.meme];
      const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      const reaction = document.createElement(reduced?'span':'img');
      reaction.className='meme-reaction';
      if(reduced) reaction.textContent=caption;
      else {
        reaction.alt=caption+' '+(message.meme<3 ? 'A duck wheels a suitcase.' : [
          'A train rolls past a steaming cup of chai.', 'A scarf flies above a red carpet.',
          'Three friends ride through the hills in a convertible.'
        ][message.meme-3]);
        reaction.src='assets/meme-'+message.meme+'.gif';
      }
      log.children[index].append(reaction);
    }
    for(const id of message.offers || []){
      const item=product(id);if(!item)continue;
      const card=document.createElement('div');
      card.className='vendor-card '+db.profiles[item.vendor].theme;
      card.innerHTML='<a class="chat-link" href="'+escape(detailUrl(id))+'">'+escape(item.name)+'</a>'+
        '<span>'+escape(db.vendors[item.vendor])+' · '+escape(item.city)+' · '+money(item.price)+' / guest</span>';
      const talk=document.createElement('button');
      talk.type='button';talk.dataset.do='vendor-offer';talk.dataset.id=id;talk.textContent='Talk to their bot';
      talk.setAttribute('aria-label','Talk to their bot at '+db.vendors[item.vendor]+' about '+item.name);
      card.append(talk);log.children[index].append(card);
    }
  });
  for(const t of db.tickets.filter(t=>t.visitor===visitor && t.reply && activeVendor && !threads[activeVendor]?.clearedReplies?.includes(t.id) && (product(t.product)?.vendor===activeVendor || (!t.product && t.context.startsWith(db.vendors[activeVendor]+' · '))))){
    const reply=document.createElement('div');reply.className='bubble';
    reply.textContent='Operator reply · '+t.question+' — '+t.reply;
    log.append(reply);
  }
  if(typingActive){
    const pendingBubble=document.createElement('div');
    pendingBubble.className='typing-indicator';
    pendingBubble.setAttribute('role','status');
    pendingBubble.innerHTML='<small>'+escape(botLabel())+' · Checking live rules &amp; Groq…</small><div class="typing-dots" aria-hidden="true"><span></span><span></span><span></span></div><div class="typing-bar" aria-hidden="true"></div>';
    log.append(pendingBubble);
  }
  log.scrollTop=log.scrollHeight;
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
  const listing=route()==='experience'?product(params().get('id')):null;
  const last=saved('last-thread-'+visitor,'');
  const target=listing?.vendor ?? (chatVisitor===visitor?activeVendor:(db.vendors[last]?last:''));
  if(chatVisitor!==visitor || (!sendingChat && (target!==activeVendor || (listing && listing.id!==selectedExperience)))){
    const previous=threads[target];
    const experience=listing && previous?.originListing===listing.id ? previous.experience : listing?.id;
    enterThread(target,experience);
    if(listing){threads[target].originListing=listing.id;persistThread();}
    chatVisitor=visitor;
  }else{
    updateChatIdentity();drawChat();
  }
  if(inline){
    dialog.setAttribute('role','region');dialog.show();
  }else{
    dialog.removeAttribute('role');dialog.showModal();$('#message').focus();
  }
  $('#messages').scrollTop=$('#messages').scrollHeight;
}
const bookingActive={};
const PAY_LINK=/^(https?:\/\/[^\s"<>]+\/pay\/H[0-9a-f]{15}\?t=[A-Za-z0-9_-]+|https:\/\/(?:rzp\.io|razorpay\.me|[a-z]+\.razorpay\.com)\/[A-Za-z0-9_\/-]+)$/;
async function watchHold(hold,vendor){
  for(let i=0;i<720;i++){
    await new Promise(r=>setTimeout(r,5000));
    let s;try{s=await action({action:'chat-booking-status',hold});}catch{continue;}
    if(['held','linking','awaiting_payment'].includes(s.status))continue;
    bookingActive[vendor]=false;
    if(activeVendor!==vendor)return;
    if(s.message)say(s.message,'desk',s.status==='paid'?{href:'#trips',label:'View booking & bill'}:null);
    else if(s.status==='expired')say('The seat hold expired before payment, so the seats were released and nothing was charged. Say “book” to start again.');
    db=await fetchState();if(['trips','experience'].includes(route()))render();
    return;
  }
}
function isSeatEnquiry(query) {
  return /\b(?:seats?|slots?|tickets?|departures?|availability|sold out|extra bookings?)\b/.test(query) ||
    /\b(?:space|room|spots?)\s+(?:for|left|available)\b/.test(query);
}
async function chatAnswer(raw){
  const text=raw.trim();if(!text)return 'contact';
  const startedAt=performance.now();
  typingActive=true;
  say(text,'me');
  const finish=async(fn)=>{await dramaticBeat(startedAt);typingActive=false;return fn();};
  db=await fetchState();updateChatIdentity();let p=chatProduct();
  const choice=Object.entries(db.vendors).find(([,name])=>name.toLowerCase()===text.toLowerCase());
  if(choice){
    const question=activeVendor?'':waitingQuestion;
    await switchVendor(choice[0]);
    if(question){say(question,'me');typingActive=true;drawChat();await askVendor(question,chatProduct(),false,startedAt);}
    else{typingActive=false;drawChat();}
    return 'contact';
  }
  const query=text.toLowerCase().replace(/[.!?]+$/,'').trim();
  if(pending && /^(yes|send|send to operator|please send)$/.test(query)){
    await action({action:'question',...pending});pending=null;db=await fetchState();
    await finish(()=>say(db.vendors[activeVendor]+' owns the follow-up. Your question and trip details are saved. You can leave now and read the answer in My trips.','desk',{href:'#trips',label:'Track enquiry'}));
    if(['trips','operator','experience'].includes(route()))render();return 'contact';
  }
  if(pending){pending=null;if(/^(no|cancel|keep exploring)$/.test(query)){await finish(()=>say('You can keep browsing or check another departure.'));return 'contact';}}
  if(/^(?:show |view |open |check )?(?:me )?(?:my )?(?:bills?|trips?|bookings?|invoices?)$/.test(query)){
    const own=db.bookings.filter(b=>b.visitor===visitor && (!activeVendor || product(b.slot.split('/')[0])?.vendor===activeVendor));
    await finish(()=>say(own.length?own.slice(0,4).map(b=>product(b.slot.split('/')[0]).name+' · '+b.guests+' guest(s) · '+money(b.total)+' · '+b.status).join('\n'):'You have no demo bookings yet.','desk',{href:'#trips',label:'View trips & bills'}));return 'answered';
  }
  if(/^(my enquiries|my inquiries|my questions|operator replies|check replies)$/.test(query)){
    const own=db.tickets.filter(t=>t.visitor===visitor && (!activeVendor || (t.product ? product(t.product)?.vendor===activeVendor : t.context.startsWith(db.vendors[activeVendor]+' · '))));
    await finish(()=>say(own.length?own.slice(0,3).map(t=>t.question+'\n'+(t.reply?'Operator: '+t.reply:'Awaiting an operator reply')).join('\n\n'):'You have no enquiries with the operator.','desk',{href:'#trips',label:'View enquiries'}));return 'answered';
  }
  const tag=filmRequest(query);
  if(tag!==null){
    await finish(()=>say(isHinglish(text)?'Picture shuru 🍿🎬':'Lights, camera, reaction! 🍿🎬','desk',null,[],nextMeme(tag)));return 'contact';
  }
  if(!SENSITIVE_PATTERN.test(query) && /^(?:(?:please )?(?:send|show|generate|make)(?: me)? (?:a |an )?)?(?:(?:funny|meme) )?(?:meme|gif)(?: please| dikhao| bhejo)?$/.test(query)){
    await finish(()=>say(isHinglish(text)?'Adventure group chat se seedha 🎬😄':'Straight from the adventure group chat 🎬😄','desk',null,[],nextMeme()));return 'contact';
  }
  if(activeVendor){
    if(/^(?:hi+|hey+|hello|namaste|namaskar|hola|kya haal(?: hai)?)$/.test(query)){
      const [emojis,joke,tags]=pickTopicLine('greeting',text);
      await finish(()=>say(emojis+' '+db.profiles[activeVendor].greeting+'\n\n'+joke,'desk',null,[],nextTopicMeme(tags),'',true));
      return 'contact';
    }
    const preference=text.match(/^(?:i prefer |remember that |remember my preference )(.+)$/i);
    if(preference || query==='my preference'){
      const update=preference?{preference:preference[1]}:{};
      const saved=await action({action:'vendor-preference',vendor:activeVendor,...update});
      await finish(()=>say(saved.preference?'Your preference for '+db.vendors[activeVendor]+': '+saved.preference:'You have no saved preference with this operator.'));return 'contact';
    }
    if(p || bookingActive[activeVendor]){
      let booking=null;
      try{booking=await action({action:'chat-booking',vendor:activeVendor,product:p?.id||'',text});}
      catch(err){await finish(()=>say(err.message));return 'contact';}
      bookingActive[activeVendor]=booking.active;
      if(booking.handled){
        await finish(()=>say(booking.reply,'desk',booking.link?{href:booking.link,label:'Pay securely'}:null));
        if(booking.link && booking.hold)watchHold(booking.hold,activeVendor);
        return 'contact';
      }
    }
    await askVendor(text,p,false,startedAt);return;
  }
  if(/^(?:hi+|hey+|hello|namaste|namaskar|hola|kya haal(?: hai)?)$/.test(query)){
    const baseGreeting=p?'Welcome back. Your current experience is '+p.name+'.'+(memory().preference?' You told us: '+memory().preference+'.':'')+' Shall we check departures?':'What activity or destination would you like to explore?';
    const [emojis,joke,tags]=pickTopicLine('greeting',text);
    await finish(()=>say(emojis+' '+baseGreeting+'\n\n'+joke,'desk',null,featuredVendorOffers(),nextTopicMeme(tags),'',true));
    return 'contact';
  }
  if(/^(i prefer |remember that |remember my preference )/.test(query)){
    const preference=text.replace(/^(i prefer |remember that |remember my preference )/i,'').trim();
    if(preference.length>250){await finish(()=>say('Please keep the preference under 250 characters.'));return 'pending';}
    await action({action:'memory',preference});await finish(()=>say('Saved your preference: '+preference+'.'));return 'contact';
  }
  if(!activeVendor){
    const result=await action({action:'encore-discover',question:text});
    const locations=[...new Set(db.products.map(item=>item.city))].filter(city=>query.includes(city.toLowerCase()));
    const listings=db.products.filter(item=>result.categories.includes(item.category) && (!locations.length || locations.includes(item.city)));
    if(result.categories.length){
      waitingQuestion='';
      if(listings.length){
        const [emojis,joke,tags]=pickTopicLine('discovery',text);
        await finish(()=>say(emojis+' '+listings.length+(listings.length===1?' option':' options')+', lowest price per guest first.\n\n'+joke,'desk',null,listings.sort((a,b)=>a.price-b.price).map(item=>item.id),nextTopicMeme(tags),result.source==='model'?result.model:'Catalogue search',true));
      } else {
        await finish(()=>say('There are no matching listings for this destination.','desk',null,[],null,result.source==='model'?result.model:'Catalogue search'));
      }
      return 'answered';
    }
  }
  const browse=query.replace(/^(?:(?:find|show|browse|explore|search for) (?:me )?)/,'').replace(/ (?:activities|experiences)$/,'');
  const matches=db.products.filter(x=>x.name.toLowerCase()===browse || x.category.toLowerCase()===browse || x.city.toLowerCase()===browse);
  if(matches.length){await finish(()=>say('Here are the matching experiences. Tap “Talk to their bot” to check rules and seats.','desk',{href:browseUrl('q',browse),label:'Explore '+browse},matches.sort((a,b)=>a.price-b.price).map(x=>x.id)));return 'answered';}
  if(isSeatEnquiry(query) || /^(book|book something)$/.test(query)){
    waitingQuestion=text;
    await finish(()=>say('Choose an experience and tap “Talk to their bot” so I can check live seats.','desk',{href:'#explore',label:'Choose an experience'},featuredVendorOffers()));return 'pending';
  }
  waitingQuestion=text;await finish(()=>say('Which operator should answer this? Tap “Talk to their bot” on an experience below.','desk',null,featuredVendorOffers()));return 'contact';
}
// Editorial lines follow a verified answer. Each tag picks a reaction from the existing GIPHY film library.
const topicTone = {
  greeting: {
    en: [
      ['👋✨', 'Ready when you are — ask about prices, slots, or what to bring!', ['jab we met', '3 idiots']],
      ['🎒⛰️', 'Adventure mode is ON. Ask about departures or rules anytime!', ['3 idiots', 'om shanti om']]
    ],
    hi: [
      ['👋✨', 'Namaste! Plan set karein? Price, slots ya khana kuch bhi poochho.', ['jab we met', '3 idiots']],
      ['🎒🚂', 'Chalo, group chat se bahar nikal ke asli trip plan karte hain!', ['3 idiots', 'hera pheri']]
    ]
  },
  discovery: {
    en: [
      ['🧭✨', 'Sorted lowest price per guest first — now let the group chat debate the date.', ['3 idiots', 'om shanti om']],
      ['🗺️🎒', 'Pick any card and tap “Talk to their bot” to check live seats and rules!', ['jab we met', '3 idiots']]
    ],
    hi: [
      ['🧭🔥', 'Sabse best options sorted by price — ab group chat mein date pe behas shuru karo!', ['3 idiots', 'om shanti om']],
      ['🗺️✨', 'Koi bhi card chuno aur “Talk to their bot” pe live slots check karo!', ['jab we met', 'hera pheri']]
    ]
  },
  price: {
    en: [
      ['🧮🧾', 'The friend with the spreadsheet has officially entered the chat.', ['akshay', 'hera pheri']],
      ['💸📊', 'One for the group chat’s unofficial finance minister.', ['baburao', 'akshay']]
    ],
    hi: [
      ['🧮🧾', 'Group ka spreadsheet waala dost abhi screenshot le raha hoga.', ['akshay', 'hera pheri']],
      ['💸😎', 'Hisab bilkul pakka! Ab bas sabse paise collect karne wala kaam bacha hai.', ['baburao', 'akshay']]
    ]
  },
  food: {
    en: [
      ['🍴🥪', 'Asking about food first? Finally, someone with real priorities.', ['geet', 'circuit']],
      ['🍱✨', 'The snack committee appreciates your thorough research.', ['circuit', 'geet']]
    ],
    hi: [
      ['🍴🥪', 'Sabse pehle khane ka poochha? Asli traveller wahi hota hai!', ['geet', 'circuit']],
      ['🍛😋', 'Pet pooja sorted rahegi toh adventure double maza deta hai.', ['circuit', 'baburao']]
    ]
  },
  meeting: {
    en: [
      ['📍🗺️', 'Forward this to the friend who always texts from the wrong gate.', ['circuit', 'hera pheri']],
      ['🧭📍', 'A small victory for everyone except the friend who insists on shortcuts.', ['hera pheri', 'circuit']]
    ],
    hi: [
      ['📍🗺️', 'Yeh uss dost ko forward karo jo har baar galat gate pe khada hota hai.', ['circuit', 'hera pheri']],
      ['🧭📍', 'Location bilkul pakki hai — Google Maps ko bhi shak nahi hoga.', ['hera pheri', 'circuit']]
    ]
  },
  duration: {
    en: [
      ['⏱️⌚', 'For the friend whose “five minutes” deserves its own time zone.', ['baburao', 'om shanti om']],
      ['⏳🗓️', 'Calendar invite people, this one is your moment to shine.', ['om shanti om', 'akshay']]
    ],
    hi: [
      ['⏱️⌚', 'Uss dost ke liye jiska “bas 5 minute mein aaya” ek alag time zone hai.', ['baburao', 'om shanti om']],
      ['⏳🎬', 'Time note kar lo — baaki sab reel aur chai break ke hisaab se set ho jayega.', ['om shanti om', '3 idiots']]
    ]
  },
  seats: {
    en: [
      ['🎟️🗓️', 'Live seats checked — lock your spot before the group chat changes its mind again!', ['hera pheri', '3 idiots']],
      ['🪑⚡', 'Fresh slot count from the desk — ready whenever your squad is!', ['akshay', 'hera pheri']]
    ],
    hi: [
      ['🎟️🗓️', 'Taaza seats check ho gayi — group ka mood badalne se pehle slot pakka kar lo!', ['hera pheri', '3 idiots']],
      ['🪑⚡', 'Ekdam live availability hai bhai — ab “dekhte hain” mat bolna!', ['3 idiots', 'akshay']]
    ]
  }
};
function pickTopicLine(topic, question='') {
  const lang = isHinglish(question) ? 'hi' : 'en';
  const lines = topicTone[topic]?.[lang] || topicTone[topic]?.en;
  if (!lines) return null;
  const previous = history.filter(m => m.who === 'desk');
  const lastLine = previous.slice().reverse().find(m => lines.some(line => m.text.endsWith(line[1])));
  const index = lastLine ? (lines.findIndex(line => lastLine.text.endsWith(line[1])) + 1) % lines.length : 0;
  return lines[index];
}
function presentVendorAnswer(result, question=''){
  const via=result.source==='model'?result.model:'Vendor rules';
  const intent=result.decision?.intent;
  const ids=result.decision?.facts_used || [];
  if(result.decision?.escalate || !result.answer || !['catalogue','availability'].includes(intent) || SENSITIVE_PATTERN.test(question) || SENSITIVE_PATTERN.test(result.answer)){
    say(result.answer,'desk',null,[],null,via);return;
  }
  const toneKey = ids.includes('price') ? 'price' : ids.includes('food') ? 'food' : ids.includes('meeting') ? 'meeting' : ids.includes('duration') ? 'duration' : ids.includes('seats') ? 'seats' : null;
  const picked = toneKey ? pickTopicLine(toneKey, question) : null;
  if(!picked){
    say(result.answer,'desk',null,[],null,via);return;
  }
  const [emoji,joke,tags] = picked;
  const text = emoji+' '+result.answer+'\n\n'+joke;
  say(text,'desk',null,[],nextTopicMeme(tags),via,true);
}
async function askVendor(question,p,operatorReview=false,startedAt=performance.now()){
  const selection=p?draft(p):null;
  const formVisible=p && route()==='experience' && params().get('id')===p.id;
  const slotId=selection?.chatSlot || (formVisible && !selection.chatDate ? selection.slot : '');
  const slot=slotId && db.slots.find(s=>s.id===slotId);
  const trip=p?[p.name,slot?.day || selection.chatDate,slot?.time,selection.guests+' guest(s)'].filter(Boolean).join(' · '):'';
  const result=await action({action:'vendor-answer',vendor:activeVendor,product:p?.id||'',slot:slotId||'',question,trip,operator_review:operatorReview,channel:$('#reply-route').value});
  await dramaticBeat(startedAt);
  typingActive=false;
  if(result.product){
    p=product(result.product);
    selectedExperience=p.id;
    if(result.new_activity)delete drafts[p.id];
    const d=draft(p), updates=result.updates;
    if(updates.guests)d.guests=updates.guests;
    if(updates.clear_weight)d.weights='';
    if(updates.weight)d.weights=String(updates.weight);
    if(updates.day){
      d.chatDate=updates.day;
      d.chatSlot=updates.slot;
      d.slot=updates.slot || departures(p.id).find(s=>s.day===updates.day)?.id || '';
    }
    store('drafts-'+visitor,drafts);
    updateChatIdentity();
    if(route()==='experience')render();
  }
  if(result.answer) presentVendorAnswer(result, question);
  else {say(result.reply,'desk',{href:'#trips',label:'Track enquiry'});db=await fetchState();if(route()==='experience')render();}
}
async function switchVendor(id, experienceId=''){
  persistThread();
  enterThread(id,experienceId);
}
function drawSavedQuestions(){
  const panel=$('#saved-questions'), list=panel.querySelector('div');
  list.replaceChildren();
  if(activeVendor){
    const ignored=new Set([...Object.values(db.vendors),'send to operator','keep exploring','hi','hey','hello','yes','no'].map(s=>s.toLowerCase()));
    for(const [vendor,thread] of Object.entries(threads)){
      if(vendor===activeVendor || !db.vendors[vendor])continue;
      const questions=[...new Set(thread.messages.filter(m=>m.who==='me' && !ignored.has(m.text.trim().toLowerCase())).map(m=>m.text).reverse())];
      if(!questions.length)continue;
      const source=document.createElement('strong');source.textContent=db.vendors[vendor];list.append(source);
      for(const text of questions){
        const ask=document.createElement('button');ask.type='button';ask.textContent=text;
        ask.onclick=()=>{if(!sendingChat){panel.open=false;sendChat(text);}};
        list.append(ask);
      }
    }
  }
  panel.hidden=!list.childElementCount;
}
$('#reply-route').onchange=persistThread;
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
    if(['day','slot'].includes(target.name)){
      const selection=draft(product(params().get('id')));
      selection.chatSlot=$('#booking').elements.namedItem('slot').value;
      selection.chatDate=$('#booking').elements.namedItem('day').value;
    }
    checkForm();
  }
});
document.addEventListener('input',e=>{if(e.target.closest('#booking') && e.target.tagName==='INPUT')checkForm();});
let sendingChat=false;
async function dramaticBeat(startedAt){
  const target=matchMedia('(prefers-reduced-motion: reduce)').matches?0:750;
  const remaining=target-(performance.now()-startedAt);
  if(remaining>0) await new Promise(resolve=>setTimeout(resolve,remaining));
}
async function sendChat(message){
  if(sendingChat)return;
  sendingChat=true;
  const sendButton=$('#chat-form button');
  sendButton.disabled=true;
  sendButton.setAttribute('aria-busy','true');
  sendButton.textContent='Checking…';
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
        }
      }
      catch { notice('Chat activity could not be saved to the dashboard.'); }
    }
  }catch{typingActive=false;say('The desk could not complete that request. Check your connection and try again.');}
  finally{if(typingActive){typingActive=false;drawChat();}sendingChat=false;sendButton.disabled=false;sendButton.removeAttribute('aria-busy');sendButton.textContent='Send';$('#message').focus();}
}
document.addEventListener('click',async e=>{
  if(e.target.closest('a.chat-link'))$('#chat').close();
  const b=e.target.closest('[data-do]');if(!b)return;
  try{
    switch(b.dataset.do){
      case 'vendor-offer': {
        if (sendingChat) break;
        const pendingQuestion = waitingQuestion;
        waitingQuestion = '';
        await switchVendor(product(b.dataset.id).vendor, b.dataset.id);
        if (pendingQuestion) await sendChat(pendingQuestion);
        else $('#message').focus();
        break;
      }
      case 'clear-memory':{
        if(sendingChat)break;
        const vendor=activeVendor;
        if(!window.confirm('Clear the messages and saved trip details in this chat with '+(db.vendors[vendor] || 'Encore')+'? Your bookings and operator enquiries will stay in My trips.'))break;
        sendingChat=true;
        try{
          await messageWrites;
          await action({action:'clear-chat-memory',vendor});
          threads[vendor]={clearedReplies:db.tickets.filter(t=>t.reply && t.visitor===visitor && (product(t.product)?.vendor===vendor || (!t.product && db.vendors[vendor] && t.context.startsWith(db.vendors[vendor]+' · ')))).map(t=>t.id)};
          for(const key of Object.keys(drafts))if(product(key)?.vendor===vendor)delete drafts[key];
          store('drafts-'+visitor,drafts);
          db=await fetchState(false);
          enterThread(vendor);
          if(route()==='experience')render();
          notice('Chat memory cleared.');
        }finally{sendingChat=false;}
        break;
      }
      case 'chat':await openChat();break;
      case 'chat-feedback':{
        const helpful=b.dataset.helpful==='1';
        const r=await action({action:'winback-feedback',helpful,vendor:activeVendor,product:chatProduct()?.id||''});
        $('#chat-feedback').textContent=helpful?'Thanks for the feedback.':r.opted_in?'Sorry this chat didn’t help. We’ll follow up on WhatsApp with an offer.':'Sorry this chat didn’t help. Thanks for telling us.';
        break;
      }
      case 'close-chat':$('#chat').close();break;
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
      const applied=coupon&&couponDiscount(Number(f.elements.namedItem('guests').value)*product(params().get('id')).price)>0?coupon.code:undefined;
      await action({action:'book',coupon:applied,confirmed:true,weights:f.elements.namedItem('weights')?.value.split(',').map(Number),reference:bookingReference,slot:f.elements.namedItem('slot').value,guests:Number(f.elements.namedItem('guests').value),age:Number(f.elements.namedItem('age').value)});
      if(applied){store('coupon-code',null);coupon=null;}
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

async function syncOffers(){
  const box=$('#wa-offers');if(!box)return;
  try{box.checked=(await action({action:'winback-status'})).opted_in;}catch{}
}
document.addEventListener('change',async e=>{
  if(e.target.id!=='wa-offers')return;
  try{
    const r=await action({action:'winback-optin',opt_in:e.target.checked});
    e.target.checked=r.opted_in;
    notice(r.opted_in?'WhatsApp offers on. Reply STOP to any offer to turn them off.':'WhatsApp offers off.');
  }catch(err){e.target.checked=false;notice(err.message);}
});

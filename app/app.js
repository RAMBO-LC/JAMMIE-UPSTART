'use strict';
const $ = selector => document.querySelector(selector);
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = amount => new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:0}).format(amount);
const prettyDay = day => new Date(day+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
const cities = {'Rishikesh':'rishikesh','Tehri':'tehri','Mussoorie':'mussoorie','Jaipur':'jaipur','Mount Abu':'mount-abu'};
const categories = {'Bungee':'nav-bungee.avif','Rafting':'nav-rafting.avif','Paragliding':'nav-paragliding.avif','Hot Air Balloon':'nav-balloon.png','Zipline':'nav-zipline.avif'};
function saved(key, fallback) {
  try {return JSON.parse(localStorage.getItem('adventure-'+key)) ?? fallback;} catch {return fallback;}
}
function store(key,value){localStorage.setItem('adventure-'+key,JSON.stringify(value));}
const visitor = saved('visitor',null) || 'Guest-'+crypto.randomUUID().slice(0,8);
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
  const response=await fetch('/api/state?'+new URLSearchParams({visitor,desk:desk?'1':'0'}));
  if(!response.ok) throw Error('The booking desk could not be reached.');
  return response.json();
}
async function action(data, who=visitor){
  const response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...data,visitor:who})});
  const result=await response.json();
  if(!response.ok) throw Error(result.error || 'Could not save. Try again.');
}
function heading(title,extra=''){return '<div class="section-head"><h2>'+escape(title)+'</h2>'+extra+'</div>';}
function detailLink(p,large=false){
  if(large) return '<a class="adventure" href="'+detailUrl(p.id)+'">'+photo(p.image)+'<span class="tag">'+escape(p.category)+'</span><span><b>'+escape(p.name)+'</b><small>'+escape(p.city)+' ↗</small></span></a>';
  return '<a class="card" href="'+detailUrl(p.id)+'"><div class="photo">'+photo(p.image)+'</div><div class="meta">'+escape(p.city)+' · '+escape(p.duration)+'</div><h3>'+escape(p.name)+'</h3><span class="price">'+money(p.price)+' <small>/ guest</small></span></a>';
}
const faq=[
 ['How do I book an experience?','Choose an activity, date and departure. Enter the group size and youngest guest’s age to check the operator’s rules, then confirm your demo booking.'],
 ['Where can I see my booking and cost breakdown?','Open My trips for the departure, booking reference and itemised demo bill. All prices and reservations here are fictional.'],
 ['What happens if the operator is busy?','The booking desk can check the published rules and remaining seats. If a person needs to decide, send your question to OkGhumo. Follow its status and read the reply in My trips.'],
 ['What happens if my departure is cancelled?','My trips marks the booking as cancelled and opens a follow-up with the operator. You can also browse the remaining departures.']
];
function home(){
  return '<section class="hero"><div class="wrap"><h1>Hand-picked experiences for <s>tourists</s><br><em>Explorers</em></h1></div></section>'+
  '<section class="destination-band section"><div class="wrap">'+heading("Explore India’s best destinations")+'<div class="rail">'+Object.entries(cities).map(([c,img])=>'<a class="city" href="'+browseUrl('city',c)+'" aria-label="Explore '+c+'">'+photo(img,c,false)+'</a>').join('')+'</div></div></section>'+
  '<section class="wrap section">'+heading('Featured experiences','<a class="link" href="#explore">View all →</a>')+'<div class="grid">'+db.products.slice(0,4).map(p=>detailLink(p)).join('')+'</div></section>'+
  '<aside class="wrap feature"><h2>Find a departure that fits your group.</h2><button data-do="chat">Ask the booking desk ↗</button></aside>'+
  '<section class="wrap section">'+heading('Choose your adventure','<a class="link" href="#explore">View all →</a>')+'<div class="grid">'+db.products.slice(4).map(p=>detailLink(p,true)).join('')+'</div></section>'+
  '<section class="wrap section faq">'+heading('Frequently asked questions')+faq.map(([q,a])=>'<details><summary>'+q+'</summary><p>'+a+'</p></details>').join('')+'</section>';
}
function options(values,selected){return values.map(v=>'<option '+(v===selected?'selected':'')+' value="'+escape(v)+'">'+escape(v)+'</option>').join('');}
function explore(){
  const q=params(),term=q.get('q')||'', city=q.get('city')||'', category=q.get('category')||'';
  const results=db.products.filter(p=>(!city||p.city===city)&&(!category||p.category===category)&&[p.name,p.city,p.category].join(' ').toLowerCase().includes(term.toLowerCase().trim()));
  return '<section class="wrap page"><a class="crumb" href="#home">← Explore home</a><h1>'+escape(city?'Experiences in '+city:category?category+' experiences':'Explore experiences')+'</h1><div class="filters"><select class="control" data-filter="city" aria-label="Destination"><option value="">All destinations</option>'+options(Object.keys(cities),city)+'</select><select class="control" data-filter="category" aria-label="Activity"><option value="">All activities</option>'+options([...new Set(db.products.map(p=>p.category))],category)+'</select>'+(q.size?'<a class="secondary" href="#explore">Clear filters</a>':'')+'</div><p class="sub">'+results.length+' experience'+(results.length===1?'':'s')+(term?' matching “'+escape(term)+'”':'')+'</p>'+(results.length?'<div class="grid">'+results.map(p=>detailLink(p)).join('')+'</div>':'<div class="empty">No experiences match these filters. Try another activity or destination.</div>')+'</section>';
}
function departures(id){return db.slots.filter(s=>s.product===id);}
function draft(p){
  const slots=departures(p.id), d=drafts[p.id] ||= {guests:1,age:'',slot:''};
  if(!slots.some(s=>s.id===d.slot)) d.slot=(slots.find(s=>!s.cancelled && s.remaining>0)||slots[0])?.id||'';
  return d;
}
function slotText(s){return s.time+' · '+(s.cancelled?'Cancelled':s.remaining===0?'Sold out':s.remaining+' seats left');}
function slotOptions(p,day,selected){return departures(p.id).filter(s=>s.day===day).map(s=>'<option value="'+s.id+'" '+(s.id===selected?'selected':'')+'>'+slotText(s)+'</option>').join('');}
function detail(){
  const p=product(params().get('id'));if(!p)return missing();
  const d=draft(p),slots=departures(p.id),day=slots.find(s=>s.id===d.slot)?.day;
  const days=[...new Set(slots.map(s=>s.day))];
  return '<section class="wrap page"><a class="crumb" href="'+browseUrl('city',p.city)+'">← '+p.city+' experiences</a><div class="detail-layout"><article>'+photoDetail(p)+'<p class="sub">'+p.city+' · '+p.category+'</p><h1>'+p.name+'</h1><p>'+p.description+'</p><dl class="detail-list"><div><dt>Duration</dt><dd>'+p.duration+'</dd></div><div><dt>Meeting point</dt><dd>'+p.meeting+'</dd></div><div><dt>Guest rule</dt><dd>Ages '+p.age+' and up</dd></div><div><dt>Source</dt><dd>'+escape(db.vendors[p.vendor])+' demo activity rules</dd></div></dl><button class="secondary" data-do="chat">Ask about this experience</button></article>'+
  '<aside class="panel booking-form"><h2>Choose your departure</h2><p><b>'+money(p.price)+'</b> / guest</p><form id="booking" class="stack"><label class="field">Date<select name="day">'+days.map(dayValue=>'<option value="'+dayValue+'" '+(day===dayValue?'selected':'')+'>'+prettyDay(dayValue)+'</option>').join('')+'</select></label><label class="field">Departure<select name="slot">'+slotOptions(p,day,d.slot)+'</select></label><div class="form-grid"><label class="field">Guests<input type="number" min="1" max="30" name="guests" value="'+escape(d.guests)+'" required></label><label class="field">Youngest age<input type="number" min="1" max="110" name="age" placeholder="Age in years" value="'+escape(d.age)+'" required></label></div><div class="row"><b>Group total</b><strong id="total"></strong></div><div id="rule-note" class="hint" role="status"></div><button class="primary" id="confirm">Confirm demo booking</button><small>Fictional departure. No payment is collected.</small></form></aside></div></section>';
}
function photoDetail(p){return '<img class="detail-img" src="assets/'+p.image+'.webp" alt="'+p.name+'">';}
function checkForm(){
  const f=$('#booking');if(!f)return;
  const p=product(params().get('id')),d=draft(p),s=db.slots.find(s=>s.id===f.elements.namedItem('slot').value);
  Object.assign(d,{slot:f.elements.namedItem('slot').value,guests:f.elements.namedItem('guests').value,age:f.elements.namedItem('age').value});store('drafts',drafts);
  const count=Number(d.guests), age=Number(d.age);
  const held=db.tickets.some(t=>t.visitor===visitor && t.product===p.id && t.hold);
  const reason=held?'This experience has a booking check with OkGhumo. See My enquiries in My trips for its status.':!s||s.cancelled?'The operator closed this departure. Choose another slot.':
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
  return '<article class="panel"><div class="row"><h3>'+p.name+'</h3>'+badge(b.status)+'</div><p>'+prettyDay(day)+' · '+time+' · '+b.guests+' guest'+(b.guests>1?'s':'')+'</p><small>'+escape(b.id)+(desk?' · '+escape(b.visitor):'')+'</small><details><summary>View demo bill</summary><dl class="detail-list"><div><dt>Guests × price</dt><dd>'+b.guests+' × '+money(p.price)+'</dd></div><div><dt>Booking value</dt><dd>'+money(b.total)+'</dd></div><div><dt>Paid</dt><dd>'+money(0)+'</dd></div></dl></details></article>';
}
function ticketCard(t,desk){
  return '<article class="ticket"><div class="row"><b>'+escape(product(t.product)?.name||'General enquiry')+'</b>'+badge(t.status)+'</div><p>'+escape(t.question)+'</p><small>'+escape(t.context)+' · Owner: '+escape(db.vendors[product(t.product)?.vendor]||t.context.split(' · ')[0])+' desk'+(desk?' · '+escape(t.visitor):'')+'</small>'+(t.reply?'<p><b>Operator reply</b><br>'+escape(t.reply)+'</p>':'')+(t.hold?'<p class="hint">Booking paused for operator review.</p>':'')+(desk && (t.status==='Open'||t.hold)?'<form class="stack response" data-id="'+t.id+'"><label class="field">Reply to traveller<textarea name="reply" maxlength="500" required>'+escape(t.reply)+'</textarea></label>'+(t.hold?'<label><input type="checkbox" name="clear"> Clear this booking check so the traveller can continue</label>':'')+'<button class="secondary">Send operator reply</button></form>':!desk && t.status==='Open'?'<p class="sub">Awaiting an operator reply. You can leave and return to My trips.</p>':'')+'</article>';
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
    content='<div class="panel"><label class="field">Experience<select id="inventory-product">'+db.products.map(p=>'<option value="'+p.id+'" '+(p.id===id?'selected':'')+'>'+p.name+'</option>').join('')+'</select></label>'+departures(id).map(s=>'<div class="ticket row"><div><b>'+prettyDay(s.day)+' · '+s.time+'</b><div class="sub">'+(s.cancelled?'Closed by operator':s.remaining+' of '+s.capacity+' seats remaining')+'</div></div>'+(!s.cancelled?'<button class="secondary" data-do="cancel-slot" data-id="'+s.id+'">Cancel departure</button>':'')+'</div>').join('')+'</div>';
  }
  if(operatorTab==='Bookings') content=db.bookings.map(b=>bookingCard(b,true)).join('')||'<div class="empty">Confirmed bookings will appear here.</div>';
  if(operatorTab==='Customer memory')content=db.memories.map(m=>'<form class="panel stack edit-memory" data-visitor="'+escape(m.visitor)+'"><h3>'+escape(m.visitor)+'</h3><label class="field">Current experience<select name="product"><option value="">No selection</option>'+db.products.map(p=>'<option value="'+p.id+'" '+(p.id===m.product?'selected':'')+'>'+p.name+'</option>').join('')+'</select></label><label class="field">Customer-stated preference<textarea name="preference" maxlength="250">'+escape(m.preference)+'</textarea></label><button class="secondary">Save correction</button></form>').join('')||'<div class="empty">When a traveller selects an experience or saves a preference, it appears here.</div>';
  return '<section class="wrap page"><a class="crumb" href="#home">← Customer storefront</a><h1>Marketplace operations</h1><a class="secondary" href="/business.html">Open operator dashboard →</a><p class="stats"><span><b>'+open.length+'</b> open enquiries</span><span><b>'+db.bookings.filter(b=>b.status==='Confirmed').length+'</b> confirmed bookings</span><span>Local demo workspace</span></p><div class="row"><div class="tabs">'+['Enquiries','Departures','Bookings','Customer memory'].map(t=>'<button data-do="tab" data-tab="'+t+'" aria-pressed="'+(t===operatorTab)+'">'+t+'</button>').join('')+'</div><button class="secondary" data-do="refresh">Refresh</button></div>'+content+'</section>';
}
function missing(){return '<section class="wrap page"><h1>Experience not found</h1><a class="link" href="#explore">Browse experiences →</a></section>';}
function render(){
  const r=route();$('#main').innerHTML=({home,explore,experience:detail,trips,operator}[r]||missing)();
  $('#query').value=r==='explore'?params().get('q')||'':'';
  $('.launcher').hidden=r==='operator';
  if(r==='experience')checkForm();
  document.title=($('#main h1')?.textContent||'Explore adventures')+' · Bucketlistt demo';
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
    bookingReference='OG-'+crypto.randomUUID().slice(0,8).toUpperCase();
    render();
  }catch(e){if(seq===generation)$('#main').innerHTML='<div class="wrap page"><h1>Booking desk unavailable</h1><p>Start the local demo server and reload this page.</p><button class="secondary" data-do="refresh">Try again</button></div>';}
}
let activeVendor='', waitingQuestion='';
function chatProduct(){
  const p=route()==='experience'?product(params().get('id')):null;
  return p?.vendor===activeVendor?p:null;
}
function botLabel() {
  return db.profiles?.[activeVendor]?.name || db.vendors[activeVendor] || 'Bucketlistt';
}
function updateChatIdentity() {
  $('#chat .chat-head strong').textContent = activeVendor ? botLabel() : 'Bucketlistt marketplace';
  $('#chat .chat-head small').textContent = activeVendor ? db.vendors[activeVendor]+' · Fictional booking demo' : 'Fictional booking demo';
}
function say(text,who='desk',link=null){history.push({text,who,link,sender:botLabel()});history=history.slice(-70);store('chat',history);drawChat();}
function drawChat(){
  const log=$('#messages');
  log.innerHTML=history.map(m=>'<div class="bubble '+(m.who==='me'?'me':'')+'">'+(m.who==='me'?'':'<small>'+escape(m.sender||'Booking desk')+'</small><br>')+escape(m.text)+(m.link&&/^#(trips|explore|experience)(\?|$)/.test(m.link.href)?'<a class="chat-link" href="'+escape(m.link.href)+'">'+escape(m.link.label)+' →</a>':'')+'</div>').join('');
  log.scrollTop=log.scrollHeight;
  const prompts=waitingQuestion?Object.values(db.vendors):pending?['Send to operator','Keep exploring']:chatProduct()?['Check slots','Book this experience','Show my bills','My enquiries']:['Find rafting','Show my bills','My enquiries'];
  $('#suggestions').innerHTML=prompts.map(s=>'<button data-do="prompt" data-text="'+s+'">'+s+'</button>').join('');
}
function openChat(){
  if(!db){notice('The local booking desk is loading.');return;}
  activeVendor=route()==='experience'?product(params().get('id'))?.vendor||'':'';
  waitingQuestion='';pending=null;store('pending',null);
  $('#chat-vendor').replaceChildren(new Option('Bucketlistt marketplace',''),...Object.entries(db.vendors).map(([id,name])=>new Option(name+' assistant',id)));
  $('#chat-vendor').value=activeVendor;
  updateChatIdentity();
  const p=chatProduct(), last=saved('last-chat-product','');
  if(!history.length || last!==(p?.id||'')){
    say(p?(db.profiles?.[activeVendor]?.greeting || 'Hello!')+' You’re looking at '+p.name+' in '+p.city+'. I can check departures for your group or help with a booking.':'What would you like to do? Find an activity, check a departure or look up a demo bill.');
  }
  store('last-chat-product',p?.id||'');drawChat();$('#chat').showModal();$('#message').focus();
}
function offerHandoff(text,p){
  const d=p?draft(p):null;
  const slot=d && db.slots.find(s=>s.id===d.slot);
  pending={question:text,product:p?.id||'',context:(db.vendors[activeVendor]||'Bucketlistt')+' · '+(slot?prettyDay(slot.day)+' · '+slot.time+' · '+d.guests+' guest(s) selected':'General enquiry')};
  store('pending',pending);
  say('This needs an answer from '+db.vendors[activeVendor]+'. Send your question'+(p?' with the details for '+p.name:'')+' to the operator? '+(p?'Booking this activity will pause while the operator checks. ':'')+'You can follow the reply in My trips.');
}
function isSeatEnquiry(query) {
  return /\b(?:seats?|slots?|tickets?|departures?|availability|sold out|extra bookings?)\b/.test(query) ||
    /\b(?:space|room|spots?)\s+(?:for|left|available)\b/.test(query);
}
function answerSeatEnquiry(query,p) {
  if (!p) {
    say('Choose the experience, date and departure so I can check the right seat inventory.','desk',{href:'#explore',label:'Choose an experience'});
    return;
  }
  const d = draft(p), slots = departures(p.id);
  const selected = slots.find(s=>s.id===d.slot);
  const link = {href:detailUrl(p.id),label:'Review departures'};
  if (/^(?:check (?:slots|availability)|(?:available )?slots|availability|show departures)$/.test(query)) {
    const fits = slots.filter(s=>!s.cancelled && s.remaining>=Math.max(1,Number(d.guests)));
    say((fits.length?'Departures for '+(d.guests || 1)+' guest(s) on '+p.name+':\n'+fits.slice(0,4).map(s=>prettyDay(s.day)+' · '+slotText(s)).join('\n'):'No listed departure fits this group.')+'\nSeats are checked again at booking confirmation.','desk',link);
    return;
  }
  if (/\b(?:price|cost|refund|cancel|medical|wheelchair|safe|child|pregnan\w*|age|weight|discount|meal|food|bill|invoice|policy)\b/.test(query)) {
    offerHandoff(query,p); return;
  }
  const dates = query.match(/\b\d{4}-\d{2}-\d{2}\b/g) || [];
  const times = query.match(/\b\d{1,2}:\d{2}\b/g) || [];
  const unspecifiedTime = /\b(?:today|tomorrow|next|weekend|morning|afternoon|evening|noon|monday|tuesday|wednesday|thursday|friday|saturday|sunday|jan\w*|feb\w*|mar\w*|apr\w*|may|jun\w*|jul\w*|aug\w*|sep\w*|oct\w*|nov\w*|dec\w*|\d+(?:st|nd|rd|th)|am|pm)\b|\d\s*(?:am|pm)\b|\bat\s+\d+\b(?!:)/.test(query);
  if (!selected || dates.length>1 || times.length>1 || unspecifiedTime) {
    say('Select the exact date and time on '+p.name+', then ask how many seats are left for that departure.','desk',link); return;
  }
  const day = dates[0] || selected.day, time = times[0]?.padStart(5,'0') || selected.time;
  const slot = slots.find(s=>s.day===day && s.time===time);
  if (!slot) {say('There is no listed departure at '+time+' on '+day+' for '+p.name+'.','desk',link);return;}
  const when = p.name+' · '+prettyDay(slot.day)+' · '+slot.time;
  const extra = /\b(extra|additional|more|add|another)\b/.test(query);
  const party = query.match(/\b(\d+)\s+(?:(?:more|extra|additional)\s+)?(?:seats?|tickets?|people|guests?|spots?)\b|\b(?:for|add|extra)\s+(\d+)\b/);
  const count = party ? Number(party[1] || party[2]) : /\b(?:another|one)\b/.test(query) ? 1 : null;
  const existing = db.bookings.filter(b=>b.visitor===visitor && b.slot===slot.id && b.status==='Confirmed');
  const onBooking = /\b(?:my|our|existing|confirmed) booking\b/.test(query);
  if (onBooking && !existing.length) {
    say('I couldn’t match a confirmed booking to '+when+'. Open My trips to find the booked departure.','desk',{href:'#trips',label:'View my bookings'}); return;
  }
  if (slot.cancelled) {say(when+' is cancelled. Choose another departure to check availability.','desk',link);return;}
  let answer = when+' has '+slot.remaining+' available seat'+(slot.remaining===1?'':'s')+'.';
  if (count !== null && count>0) {
    const needed = extra && !existing.length ? (Number(d.guests)||1)+count : count;
    const basis = extra && !existing.length ? 'Your draft group plus '+count+' extra needs '+needed+' seats. ' : '';
    answer += ' '+basis+(needed<=slot.remaining?'There is room for ':'There is insufficient room for ')+needed+(extra && existing.length?' additional':'')+' guest(s).';
  }
  if (extra && existing.length) {
    pending = {question:query,product:p.id,context:db.vendors[activeVendor]+' · '+when+' · Confirmed booking(s) '+existing.map(b=>b.id).join(', ')};
    store('pending',pending);
    answer += ' Your booking is unchanged. Send the request to the operator for an amendment?';
  } else {
    answer += ' Seats are checked again at confirmation.';
  }
  say(answer,'desk',link);
}
async function chatAnswer(raw){
  const text=raw.trim();if(!text)return;
  say(text,'me');db=await fetchState();updateChatIdentity();let p=chatProduct();
  const choice=Object.entries(db.vendors).find(([,name])=>name.toLowerCase()===text.toLowerCase());
  if(choice){await switchVendor(choice[0]);return;}
  const query=text.toLowerCase().replace(/[.!?]+$/,'').trim();
  if(pending && /^(yes|send|send to operator|please send)$/.test(query)){
    await action({action:'question',...pending});pending=null;store('pending',null);db=await fetchState();
    say(db.vendors[activeVendor]+' owns the follow-up. Your question and trip details are saved. You can leave now and read the answer in My trips.','desk',{href:'#trips',label:'Track enquiry'});
    if(['trips','operator','experience'].includes(route()))render();return;
  }
  if(pending){pending=null;store('pending',null);if(/^(no|cancel|keep exploring)$/.test(query)){say('You can keep browsing or check another departure.');return;}}
  if(/^(?:show |view |open |check )?(?:me )?(?:my )?(?:bills?|trips?|bookings?|invoices?)$/.test(query)){
    const own=db.bookings.filter(b=>b.visitor===visitor);
    say(own.length?own.slice(0,4).map(b=>product(b.slot.split('/')[0]).name+' · '+b.guests+' guest(s) · '+money(b.total)+' · '+b.status).join('\n'):'You have no demo bookings yet.','desk',{href:'#trips',label:'View trips & bills'});return;
  }
  if(/^(my enquiries|my inquiries|my questions|operator replies|check replies)$/.test(query)){
    const own=db.tickets.filter(t=>t.visitor===visitor);
    say(own.length?own.slice(0,3).map(t=>t.question+'\n'+(t.reply?'Operator: '+t.reply:'Awaiting an operator reply')).join('\n\n'):'You have no enquiries with the operator.','desk',{href:'#trips',label:'View enquiries'});return;
  }
  if(/^(hi|hey|hello)$/.test(query)){say(p?'Welcome back. Your current experience is '+p.name+'.'+(memory().preference?' You told us: '+memory().preference+'.':'')+' Shall we check departures?':'What activity or destination would you like to explore?');return;}
  if(/^(i prefer |remember that |remember my preference )/.test(query)){
    const preference=text.replace(/^(i prefer |remember that |remember my preference )/i,'').trim();
    if(preference.length>250){say('Please keep the preference under 250 characters.');return;}
    await action({action:'memory',preference});say('Saved your preference: '+preference+'.');return;
  }
  const browse=query.replace(/^(?:(?:find|show|browse|explore|search for) (?:me )?)/,'').replace(/ (?:activities|experiences)$/,'');
  const match=db.products.find(x=>x.name.toLowerCase()===browse || x.category.toLowerCase()===browse || x.city.toLowerCase()===browse);
  if(match){say('Here are the matching experiences. Choose one to see its rules and departures.','desk',{href:browseUrl('q',browse),label:'Explore '+browse});return;}
  if(isSeatEnquiry(query)){
    answerSeatEnquiry(query,p);
    return;
  }
  if(!p && /^(book|book something|check slots|availability)$/.test(query)){say('Choose an experience first so I can check the right inventory.','desk',{href:'#explore',label:'Choose an experience'});return;}
  if(p){
    const d=draft(p), party=query.match(/^(?:we are |there are |change (?:my |our )?group to |check (?:slots )?for |book for )?(\d+)\s*(?:guests?|people|of us|persons?)?$/);
    if(party || /^(?:check (?:slots|availability)|(?:available )?slots|availability|when can i go|show departures)$/.test(query)){
      if(party){const size=Number(party[1]);if(size<1||size>30){say('Enter a group size from 1 to 30.');return;}d.guests=size;store('drafts',drafts);if(route()==='experience')render();}
      const choices=departures(p.id).filter(s=>!s.cancelled&&s.remaining>=Number(d.guests));
      say((choices.length?'Available for '+d.guests+' guest(s) on '+p.name+':\n'+choices.slice(0,4).map(s=>prettyDay(s.day)+' · '+slotText(s)).join('\n'):'No listed departure fits this group.')+'\nSource: '+db.vendors[activeVendor]+' departure inventory. Seats are checked again at confirmation.','desk',{href:detailUrl(p.id),label:'Review departures'});return;
    }
    if(/^(?:book|book this(?: experience)?|book it|reserve|reserve this|i want to book)$/.test(query)){
      say('Review the departure, group size and minimum age for '+p.name+', then select Confirm demo booking.','desk',{href:detailUrl(p.id),label:'Review booking'});return;
    }
    if(/^(?:minimum age|age limit|what is the minimum age|how old do i have to be)$/.test(query)){
      say(db.vendors[activeVendor]+'’s listed minimum age for '+p.name+' is '+p.age+' years.');return;
    }
    const age=query.match(/^(?:i am |i'm |youngest is |can (?:a|my) )?(\d{1,3})[- ](?:years?[- ]old|year[- ]old)(?: join| participate| go)?$/);
    if(age){say(Number(age[1])<p.age?'This guest is below the operator’s minimum age of '+p.age+' for '+p.name+'. This group cannot book this activity.':'This guest meets the listed minimum age of '+p.age+' for '+p.name+'. Check the departure before booking.');return;}
    if(/^(?:price|cost|how much|how much does it cost|what is the price)$/.test(query)){say(p.name+' is '+money(p.price)+' per guest in the '+db.vendors[activeVendor]+' demo catalogue. For '+d.guests+' guest(s), the group total is '+money(p.price*Number(d.guests))+'.');return;}
    if(/^(?:meeting point|where (?:do we|should we|do i) meet)$/.test(query)){say(db.vendors[activeVendor]+' lists the meeting point as '+p.meeting+' for '+p.name+'.');return;}
  }
  if(!activeVendor){waitingQuestion=text;say('Which business should answer this? Choose its assistant below.');return;}
  await askVendor(text,p);
}
async function askVendor(question,p){
  const response=await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({visitor,action:'vendor-answer',vendor:activeVendor,product:p?.id||'',question})});
  const result=await response.json();if(!response.ok)throw Error(result.error);
  if(result.answer)say(result.answer);
  else offerHandoff(question,p);
}
async function switchVendor(id){
  activeVendor=id;pending=null;store('pending',null);
  $('#chat-vendor').value=id;
  updateChatIdentity();
  say(id?(db.profiles?.[id]?.greeting || 'Connected to '+db.vendors[id]+'.'):'Connected to Bucketlistt marketplace.');
  const question=waitingQuestion;waitingQuestion='';
  if(question && id)await askVendor(question,chatProduct());else drawChat();
}
$('#chat-vendor').onchange=()=>switchVendor($('#chat-vendor').value).catch(e=>notice(e.message));
$('#shortcuts').innerHTML=Object.entries(categories).map(([c,asset])=>'<a href="'+browseUrl('category',c)+'"><img alt="" src="assets/'+asset+'">'+c+'</a>').join('');
$('#search').addEventListener('submit',event=>{event.preventDefault();location.hash=browseUrl('q',$('#query').value.trim());});
window.addEventListener('hashchange',()=>{if($('#chat').open)$('#chat').close();window.scrollTo(0,0);loadPage();});
document.addEventListener('change',event=>{
  const target=event.target;
  if(target.dataset.filter){const q=params();target.value?q.set(target.dataset.filter,target.value):q.delete(target.dataset.filter);location.hash='explore?'+q;}
  if(target.id==='inventory-product'){inventoryFilter=target.value;render();}
  if(target.closest('#booking')){
    if(target.name==='day'){
      const p=product(params().get('id')), list=departures(p.id).filter(s=>s.day===target.value);
      $('#booking').elements.namedItem('slot').innerHTML=slotOptions(p,target.value,(list.find(s=>!s.cancelled&&s.remaining>0)||list[0])?.id);
    }
    checkForm();
  }
});
document.addEventListener('input',e=>{if(e.target.closest('#booking') && e.target.tagName==='INPUT')checkForm();});
let sendingChat=false;
async function sendChat(message){
  if(sendingChat)return;
  sendingChat=true;$('#chat-vendor').disabled=true;$('#chat-form button').disabled=true;
  try{await chatAnswer(message);}catch{say('The desk could not complete that request. Check your connection and try again.');}
  finally{sendingChat=false;$('#chat-vendor').disabled=false;$('#chat-form button').disabled=false;$('#message').focus();}
}
document.addEventListener('click',async e=>{
  if(e.target.closest('.chat-link'))$('#chat').close();
  const b=e.target.closest('[data-do]');if(!b)return;
  try{
    switch(b.dataset.do){
      case 'chat':openChat();break;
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

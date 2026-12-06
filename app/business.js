'use strict';
const $ = selector => document.querySelector(selector);
let vendor, experience;
const statusBox = $('#status');
const menuButton=$('#workspace-menu'), sidebar=$('.sidebar');
sidebar.classList.add('nav-ready');
function closeMenu(){sidebar.classList.remove('menu-open');menuButton.setAttribute('aria-expanded','false');menuButton.textContent='Menu';}
menuButton.onclick=()=>{const open=sidebar.classList.toggle('menu-open');menuButton.setAttribute('aria-expanded',String(open));menuButton.textContent=open?'Close menu':'Menu';};
$('#workspace-navigation').addEventListener('click',event=>{if(event.target.closest('a')&&matchMedia('(max-width:680px)').matches){closeMenu();$('#main').focus();}});
sidebar.addEventListener('keydown',event=>{if(event.key==='Escape'){closeMenu();menuButton.focus();}});
const field = (form, name) => form.elements.namedItem(name);
const displayDate = day => new Date(day+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
let state, generation = 0, tab = 'new', answerId = '', ticket, departure;
let aiView = 'queries';
const needsAttention = t => t.status === 'Open' || Boolean(t.hold);
const isSeats = () => location.hash === '#seats';
const productName = id => state.products.find(p => p.id === id)?.name || 'General enquiries';
function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}
function icon(id) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg','svg');
  const use = document.createElementNS(svg.namespaceURI,'use');
  use.setAttribute('href','#'+id);
  svg.setAttribute('aria-hidden','true');
  svg.append(use);
  return svg;
}
function actionButton(label, handler) {
  const el = node('button',label,'inline-action');
  el.type = 'button';
  el.onclick = handler;
  return el;
}
async function api(action, fields = {}) {
  const response = await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,visitor:'demo-operator',vendor,...fields})});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'The update failed.');
  return result;
}
function showModule() {
  const seats = isSeats();
  if (location.hash === '#ai/conversations') window.history.replaceState(null,'','#ai/report');
  const requested = location.hash.split('/')[1] || 'overview';
  const page = document.querySelectorAll('[data-view]');
  const active = [...page].find(link=>link.dataset.view===requested);
  aiView = active?.dataset.view || 'overview';
  $('#aidex-nav').hidden = seats;
  if (aiView === 'callbacks') tab = 'tickets';

  showAIView();
  if (state) renderQueries();
  $('#heading').textContent = seats ? 'Seat management' : active?.textContent.trim().replace(/\s+\d+$/, '') || 'AIDEX';
  $('#description').textContent = seats ? 'Manage the departures and ticket availability your assistant checks.' : 'Manage your assistant, its approved answers and the customers waiting for you.';
  if(!seats && aiView==='overview')$('#description').textContent='Your enquiries, follow-ups and assistant activity at a glance.';
  if(!seats && aiView==='controls')$('#description').textContent='Manage your adventures, spots and business details.';
  $('#manage-services').hidden=seats||aiView!=='overview';
  $('#new').hidden = seats || !['queries','workshop','report'].includes(aiView);
  $('#ai').hidden = !state || seats;
  $('#seats').hidden = !state || !seats;
  for (const [id,active] of [['ai',!seats],['seats',seats]]) {
    const link = $('#nav-'+id);
    if (active) link.setAttribute('aria-current','page'); else link.removeAttribute('aria-current');
  }
}
function metrics(id, values) {
  const cards = values.map(([label,value,symbol]) => {
    const box = node('div',undefined,'metric'), head = node('div',undefined,'mini-head'), badge = node('i');
    badge.append(icon(symbol)); head.append(node('span',label),badge);
    box.append(head,node('b',value)); return box;
  });
  $(id).replaceChildren(...cards);
}
function empty(el,message) { el.append(node('p',message,'empty')); }
function tag(label, style) { return node('span',label,'pill '+style); }
function queryRow(item,badge,detail,description,action) {
  const el = node('article',undefined,'query'), title = node('div',undefined,'query-title');
  title.append(node('h3',item.question),badge);
  el.append(title,node('small',detail));
  if (description) el.append(node('p',description));
  if (action) el.append(action);
  return el;
}
function missingLabel(q) {
  if (q.answered_hits) return 'Needs review';
  if (q.hits !== q.answered_hits + q.missed_hits) return 'Uncovered';
  return q.missed_hits > 1 ? 'Asked again' : 'New';
}
function savedAnswerRow(item) {
  const label = item.kind === 'rule' ? 'Edit rule' : 'Edit answer';
  const row = queryRow(item,tag(item.active?'Published':'Paused',item.active?'good':'neutral'),
    productName(item.product),item.answer,actionButton(label,()=>editAnswer(item)));
  row.append(makeSwitch('Published','Available for matching traveller questions',Boolean(item.active),
    enabled=>api('vendor-publish',{id:item.id,enabled})));
  return row;
}
let queryPageIndex=0, querySelection=null, queryScope='';
function queryDetails(item,kind) {
  querySelection={item,kind};
  const panel=$('#query-detail'); panel.hidden=false;
  $('#queries-view .preview').hidden=true;
  panel.replaceChildren();
  const head=node('div',undefined,'qm-detail-head');
  const close=actionButton('Close',()=>{querySelection=null;panel.hidden=true;$('#queries-view .preview').hidden=false;});
  head.append(node('h2',kind==='tickets'?'Follow-up details':'Query details'),close);panel.append(head);
  const section=(title,text,cls='')=>{const box=node('section',undefined,cls);box.append(node('h3',title),node('p',text));panel.append(box);};
  section('Experience',productName(item.product));
  section('Original question',item.question,'qm-question');
  if(kind==='tickets') {
    section('Context',item.context||'No additional context recorded.');
    section('Follow-up status',needsAttention(item)?dueLabel(item):'Resolved');
    if(item.reply)section('Operator reply',item.reply);
    if(needsAttention(item))panel.append(actionButton('Reply to customer',()=>editReply(item)));
  } else {
    const answer=kind==='answers'?item:kind==='asked'?null:state.answers.find(a=>a.id===item.answer_id);
    section(kind==='asked'?'Recorded reply':'Approved library answer',kind==='asked'?(item.reply||'No reply recorded.'):(answer?.answer||'No approved answer is linked to this question.'),'qm-answer');
    if(kind==='asked')section('Recorded at',item.created?item.created+' UTC':'Time unavailable');
    else if(!item.individual)panel.append(actionButton(answer?'Edit approved answer':'Prepare approved answer',()=>editAnswer(answer||{question:item.question,product:item.product})));
  }
  const history=node('a','View conversation report','text-link');history.href='#ai/report';panel.append(history);
  panel.focus({preventScroll:true});
  if(matchMedia('(max-width:850px)').matches)panel.scrollIntoView({behavior:'instant',block:'start'});
}
function renderQueries() {
  const el=$('#query-list');el.replaceChildren();
  document.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
  const titles={new:'Questions needing an answer',answers:'Answer library',tickets:'Customers waiting for a response',asked:'Query history'};
  const descriptions={new:'Review unanswered questions and prepare an approved reply.',answers:'Manage reusable questions and the answers your assistant can use.',tickets:'Review context and send a reply to each customer.',asked:'Recorded questions and the replies given at the time.'};
  $('#queue-title').textContent=titles[tab];$('#query-description').textContent=descriptions[tab];
  $('#callback-filter').hidden=tab!=='tickets';
  const search=$('#query-search').value.toLowerCase().trim();
  $('#query-search').placeholder={new:'Search customer questions…',answers:'Search answers…',tickets:'Search follow-ups…',asked:'Search history…'}[tab];
  const scope=$('#query-scope');
  const products=[...new Set([...state.answers,...state.asked,...state.tickets,...state.report].map(x=>x.product).filter(Boolean))];
  scope.replaceChildren();for(const id of ['',...products]){const option=node('option',id?productName(id):'All experiences');option.value=id;scope.append(option);}scope.value=queryScope;
  let rows=tab==='answers'?state.answers.filter(a=>a.kind!=='rule'):tab==='tickets'?state.tickets:tab==='asked'?state.report:state.asked.filter(q=>!q.answer_id);
  const total=rows.length;
  rows=rows.filter(q=>(!queryScope||q.product===queryScope)&&[q.question,q.answer,q.reply].some(v=>v?.toLowerCase().includes(search)));
  if(tab==='tickets'){const filter=$('#callback-status').value;rows=rows.filter(t=>filter==='all'||(filter==='pending'?needsAttention(t):!needsAttention(t)));}
  const counts=$('#query-summary');counts.replaceChildren();
  for(const [label,value] of [['Unanswered',state.asked.filter(q=>!q.answer_id).length],['Published answers',state.answers.filter(a=>a.kind!=='rule'&&a.active).length],['Waiting follow-ups',state.tickets.filter(needsAttention).length]]){const box=node('div',undefined,'qm-stat');box.append(node('b',String(value)),node('span',label));counts.append(box);}
  queryPageIndex=Math.min(queryPageIndex,Math.max(0,Math.ceil(rows.length/6)-1));
  const slice=rows.slice(queryPageIndex*6,queryPageIndex*6+6);
  for(const item of slice){
    const row=node('article',undefined,'qm-row');
    const avatar=node('span',undefined,'qm-avatar');avatar.append(icon(tab==='answers'?'book':tab==='asked'?'clock':'chat'));avatar.setAttribute('aria-hidden','true');
    const copy=node('div',undefined,'qm-row-copy');copy.append(node('h3',item.question||'Question unavailable'),node('small',productName(item.product)+(item.created?' · '+item.created+' UTC':item.hits?' · Asked '+item.hits+' times':'')));
    const pending=tab==='tickets'?needsAttention(item):tab==='new';
    const label=tab==='answers'?(item.active?'Published':'Paused'):tab==='tickets'?(pending?'Awaiting reply':'Resolved'):tab==='asked'?(item.solved?'Answered':'Not solved'):missingLabel(item);
    row.append(avatar,copy,tag(label,pending?'warn':label==='Paused'?'neutral':'good'));
    row.append(actionButton(tab==='tickets'?'Review & reply':tab==='answers'?'View answer':'View details',()=>{for(const r of el.children)r.classList.remove('selected');row.classList.add('selected');queryDetails(item,tab);}));
    if(tab==='answers')row.append(makeSwitch('Published: '+item.question,'',Boolean(item.active),enabled=>api('vendor-publish',{id:item.id,enabled})));
    el.append(row);
  }
  if(!rows.length)empty(el,total?'No results match these filters. Try another search or experience.':{new:'You’re all caught up. Unanswered customer questions will appear here.',answers:'Build your answer library using Add custom query.',tickets:'No customer follow-ups yet.',asked:'Recorded customer questions will appear here after a conversation.'}[tab]);
  const pager=$('#query-pagination');pager.replaceChildren();pager.append(node('span',rows.length?'Showing '+(queryPageIndex*6+1)+'–'+Math.min(rows.length,queryPageIndex*6+6)+' of '+rows.length:'0 results'));
  const previous=actionButton('Previous',()=>{queryPageIndex--;renderQueries();}),next=actionButton('Next',()=>{queryPageIndex++;renderQueries();});previous.disabled=queryPageIndex===0;next.disabled=(queryPageIndex+1)*6>=rows.length;pager.append(previous,next);
}
function showAIView() {
  const queryPage = ['queries','callbacks'].includes(aiView);
  $('#queries-view').hidden = !queryPage;
  $('#queries-view .tabs').hidden = aiView !== 'queries';
  for (const view of ['overview','report','workshop','rules','controls','channels','handoff']) {
    $('#'+view+'-view').hidden = aiView !== view;
  }
  for (const link of document.querySelectorAll('[data-view]')) {
    if (link.dataset.view === aiView) link.setAttribute('aria-current','page');
    else link.removeAttribute('aria-current');
  }
}
function renderQueryInsights(gaps) {
  const top = $('#top-queries');
  top.replaceChildren();
  for (const q of [...gaps].sort((a,b)=>b.hits-a.hits).slice(0,5)) {
    top.append(queryRow(q,tag(missingLabel(q),'warn'),productName(q.product)+' · Asked '+q.hits,'',
      actionButton('Prepare answer',()=>editAnswer(q))));
  }
  if (!top.children.length) empty(top,'No unanswered questions.');
}
let reportExport = [];
function renderReport() {
  const rows = $('#report-rows');
  const expanded = new Set([...rows.querySelectorAll('details[open]')].map(d=>d.dataset.visitor));
  rows.replaceChildren();
  reportExport = [];
  const filter = $('#report-filter').value;
  const search = $('#report-search').value.trim().toLowerCase();
  const tickets = new Map(state.tickets.filter(t=>t.query_ref).map(t=>[t.query_ref,t]));
  const groups = new Map(), counts = {bot:0,operator:0,open:0};
  const labels = {bot:'Solved by chatbot',operator:'Solved by operator',open:'Unsolved'};
  for (const q of state.report) {
    const t = tickets.get(q.ref);
    const outcome = t ? (needsAttention(t)?'open':'operator') : q.solved?'bot':'open';
    counts[outcome]++;
    if (filter !== 'all' && filter !== outcome) continue;
    if (![q.visitor,q.question,q.reply,t?.reply].some(v=>v?.toLowerCase().includes(search))) continue;
    if (!groups.has(q.visitor)) groups.set(q.visitor,[]);
    groups.get(q.visitor).push({q,t,outcome});
  }
  metrics('#report-metrics',[['Recorded questions',state.report.length,'book'],['Solved by chatbot',counts.bot,'chat'],['Solved by operator',counts.operator,'handoff'],['Unsolved',counts.open,'clock']]);
  for (const [visitor,events] of groups) {
    const details = node('details'), open = events.filter(e=>e.outcome==='open').length;
    details.dataset.visitor=visitor;
    details.open=expanded.has(visitor) || groups.size===1 || Boolean(search);
    details.append(node('summary',visitor+' · '+events.length+' shown · '+(events.length-open)+' solved · '+open+' unsolved'));
    for (const {q,t,outcome} of [...events].reverse()) {
      const gap=state.asked.find(a=>a.question===q.question && a.product===q.product && !a.answer_id && !a.individual);
      const next=t && outcome==='open' ? [t.assignee,t.reason,t.hold?'Booking on hold':'Awaiting reply'].join(' · ') :
        outcome==='open' ? (gap?'Missing approved answer':'Awaiting clarification or customer action') : 'Complete';
      const card=queryRow({question:q.question || 'Wording unavailable'},tag(labels[outcome],outcome==='open'?'warn':'good'),(q.created || 'Time unavailable')+' UTC');
      card.append(node('p','Chatbot · '+(q.reply || 'No reply recorded')));
      if(t?.reply) card.append(node('p','Operator · '+t.reply));
      card.append(node('small',next));
      if(t && outcome==='open') card.append(actionButton('Reply to traveller',()=>editReply(t)));
      if(gap) card.append(actionButton('Prepare reusable answer',()=>editAnswer(gap)));
      details.append(card);
      reportExport.push([visitor,q.created,q.question,q.reply,t?.reply,labels[outcome],next]);
    }
    rows.append(details);
  }
  const legacy = state.usage.queries-state.report.length;
  $('#report-legacy').hidden = legacy<=0;
  $('#report-legacy').textContent = legacy+' earlier enquiries have aggregate counts only.';
  $('#export-report').disabled = !reportExport.length;
  $('#report-empty').hidden = Boolean(reportExport.length);
}
const workspaceSwitches = [
  ['library_enabled','Answer from the published library','When paused, library enquiries go directly to the operator.'],
  ['suggestions','Suggest workshop questions','Show draft prompts alongside questions travellers have already asked.'],
  ['WhatsApp','WhatsApp replies','Let travellers choose WhatsApp for operator follow-ups.'],
  ['Telegram','Telegram replies','Offer Telegram as a demo reply destination in chat.']
];
function makeSwitch(label,description,checked,save) {
  const row=node('label',undefined,'switch-row'), copy=node('span');
  copy.append(node('strong',label),node('small',description));
  const input=node('input');
  input.type='checkbox'; input.setAttribute('role','switch');
  input.setAttribute('aria-label',label); input.checked=checked;
  input.onchange=async()=>{
    const enabled=input.checked;
    input.disabled=true;
    try {
      await save(enabled);
      await load(label+' '+(enabled?'enabled.':'paused.'));
    } catch(err) {
      input.checked=checked;
      statusBox.textContent=err.message+' Refresh to check the saved state.';
      input.disabled=false;
    }
  };
  row.append(copy,input);
  return row;
}
function renderSwitches() {
  for(const group of document.querySelectorAll('[data-switches]')) {
    group.replaceChildren();
    for(const [key,label,detail] of workspaceSwitches) {
      if(group.dataset.switches==='channels' && key==='suggestions') continue;
      const checked=['WhatsApp','Telegram'].includes(key)?state.channels.includes(key):Boolean(state.settings[key]);
      group.append(makeSwitch(label,detail,checked,enabled=>api('vendor-switch',{key,enabled,previous:checked})));
    }
  }
}
function renderWorkshop() {
  const gaps=$('#workshop-gaps'), ideas=$('#workshop-ideas');
  gaps.replaceChildren(); ideas.replaceChildren();
  for(const q of state.asked.filter(q=>!q.answer_id && !q.individual)) {
    const draft=state.answers.find(a=>a.question===q.question && a.product===q.product);
    gaps.append(queryRow(q,tag('Customer question','warn'),'Asked '+q.hits+' time(s)','',
      actionButton(draft?'Review draft':'Write answer',()=>editAnswer(draft || q))));
  }
  if(!gaps.children.length) empty(gaps,'No missing reusable answers.');
  for(const question of state.ideas) {
    const item={question,product:experience};
    ideas.append(queryRow(item,tag('Suggested','neutral'),productName(experience),'',actionButton('Prepare answer',()=>editAnswer(item))));
  }
  if(!ideas.children.length) empty(ideas,state.settings.suggestions?'All suggested questions are in your library.':'Suggestions are paused in Workspace controls.');
}
function renderAI() {
  const gaps = state.asked.filter(q=>!q.answer_id);
  renderQueryInsights(gaps.filter(q=>!q.individual));
  renderReport();
  renderWorkshop();
  renderSwitches();
  for(const key of ["name","theme","avatar"]) field($("#card-settings"),key).value=state.profile[key];
  const outbox=$('#outbox');outbox.replaceChildren();
  for(const msg of state.outbox) outbox.append(queryRow({question:msg.visitor},tag(msg.channel,'neutral'),msg.created+' UTC · '+(msg.delivery_status || 'Queued locally'),msg.reply));
  if(!outbox.children.length) empty(outbox,'Resolved replies appear here when a traveller chooses a demo messaging channel.');
  const callbacks = $('#dashboard-callbacks');
  callbacks.replaceChildren();
  for (const t of [...state.tickets].sort((a,b)=>Number(needsAttention(b))-Number(needsAttention(a)))) {
    const open = needsAttention(t);
    callbacks.append(queryRow(t,tag(open?(t.hold?'Booking on hold':'Awaiting reply'):'Resolved',open?'warn':'good'),
      [t.assignee,dueLabel(t)].filter(Boolean).join(' · '),t.reply || t.context,open?actionButton('Reply to customer',()=>editReply(t)):null));
  }
  if (!callbacks.children.length) empty(callbacks,'No callbacks yet. Customer handoffs and cancelled departures appear here.');
  showAIView();
  metrics('#usage-metrics',[
    ['Customers who chatted',state.usage.customers,'chat'],
    ['Total queries',state.usage.queries,'book'],
    ['Answered without a human',state.usage.answered,'chat']
  ]);
  metrics('#ai-metrics',[['Unanswered questions',gaps.length,'chat'],['Customer follow-ups',state.tickets.filter(needsAttention).length,'handoff'],['Published answers',state.answers.filter(a=>a.active).length,'book']]);
  const rules = $('#custom-rules');
  rules.replaceChildren(...state.answers.filter(item=>item.kind === 'rule').map(savedAnswerRow));
  if (!rules.children.length) empty(rules,'No custom business rules yet.');
  const activity = state.products.find(p=>p.id===experience);
  $('#listing-settings').hidden = true;
  if (state.editable_listing && activity) {
    for (const key of ['name','city','duration','description','price']) field($('#listing-settings'),key).value = activity[key];
    $('#listing-preview').href = '/#experience?' + new URLSearchParams({id:experience});
  }
  field($('#rules-settings'),'age').value = activity?.age ?? '';
  field($('#rules-settings'),'meeting').value = activity?.meeting ?? '';
  field($('#routing-settings'),'owner').value = state.settings.handoff_owner;
  const alerts = $('#alert-list');
  alerts.replaceChildren();
  for (const t of state.tickets.filter(needsAttention)) {
    alerts.append(queryRow(t,tag(t.hold?'Booking check':'Follow-up','warn'),t.assignee,t.context,actionButton('Review',()=>editReply(t))));
  }
  if (!alerts.children.length) empty(alerts,'No enquiries need operator attention.');
  for (const [id,count] of [['query-count',gaps.length],['callback-count',state.tickets.filter(needsAttention).length]]) {
    $('#'+id).textContent = count;
    $('#'+id).hidden = !count;
  }
  const day = state.slots[0]?.day;
  $('#preview-date').textContent = day ? displayDate(day) : '';
  const el = $('#preview'); el.replaceChildren();
  for (const s of state.slots.filter(s=>s.day===day).slice(0,3)) {
    const row = node('div',undefined,'departure'), info = node('div');
    info.append(node('strong',productName(s.product)),node('small',s.time));
    row.append(info,seatBadge(s)); el.append(row);
  }
  if (!day) empty(el,'No scheduled departures.');
  renderQueries();
}
function seatBadge(s) {
  if (s.cancelled) return tag('Cancelled','neutral');
  if (s.paused) return tag(s.remaining+' vacant · Sales paused','warn');
  return s.remaining ? tag(s.remaining+' free','good') : tag('Sold out','warn');
}
function options(select, values, previous) {
  select.replaceChildren(...values.map(([value,label])=>new Option(label,value)));
  if (values.some(([value])=>value===previous)) select.value=previous;
}
function renderSeats() {
  $('#seat-experience-title').textContent = productName(experience);
  const rows = state.slots.filter(s=>s.day===$('#date').value);
  const open = rows.filter(s=>!s.cancelled);
  const booked = s=>s.capacity-s.remaining;
  metrics('#seat-metrics',[['Booked seats',open.reduce((n,s)=>n+booked(s),0),'ticket'],['Vacant seats',open.reduce((n,s)=>n+s.remaining,0),'clock']]);
  const body = $('#inventory'); body.replaceChildren();
  for (const s of rows) {
    const row = node('tr'), available = node('td'), actions = node('td');
    available.append(seatBadge(s));
    if (!s.cancelled) {
      actions.append(makeSwitch('Accept bookings','For the '+s.time+' departure',!s.paused,enabled=>api('slot-sales',{slot:s.id,enabled})));
      actions.append(actionButton('Edit capacity',()=>editCapacity(s)),actionButton('Cancel departure',()=>{
        departure = s;
        $('#cancel-context').textContent = productName(s.product)+' · '+displayDate(s.day)+' · '+s.time;
        openForm('cancel');
      }));
    }
    row.append(node('td',s.time),node('td',booked(s)),available,actions);
    body.append(row);
  }
  $('#no-slots').hidden = Boolean(rows.length);
}
function watchingQueue() {
  return !document.hidden && !isSeats() && ['overview','callbacks','queries','report','handoff'].includes(aiView) &&
    !document.querySelector('dialog[open]');
}
let lastDeskSnapshot = '', refreshingQueue = false;
async function load(message = '', reset = false, background = false) {
  const seq = ++generation;
  const date = reset?'':$('#date').value;
  if (reset) tab = 'new';
  if (!background) {
    state = null; showModule(); $('#new').disabled = true;
    statusBox.textContent = 'Loading workspace…';
  }
  try {
    const data = await api('vendor-desk',{product:experience});
    if (seq !== generation) return;
    if (!data.profile || !Array.isArray(data.slots)) throw Error('Restart the local demo server to load the updated workspace.');
    const snapshot = JSON.stringify(data);
    if (background && (!watchingQueue() || snapshot === lastDeskSnapshot)) return;
    lastDeskSnapshot = snapshot;
    state = {...data, slots:data.slots.filter(s=>s.product===experience)};
    options($('#date'),[...new Set(state.slots.map(s=>s.day))].map(day=>[day,displayDate(day)]),date);
    options(field($('#editor'),'product'),[['','General enquiries'],...state.products.map(p=>[p.id,p.name])],'');
    renderAI(); renderSeats(); showModule();
    $('#new').disabled = false; statusBox.textContent = message;
  } catch (err) { if (seq === generation && !background) statusBox.textContent = err.message; }
}
function openForm(id) {
  const form = $('#'+id);
  form.querySelector('.form-status').textContent = '';
  form.closest('dialog').showModal();
}
function editAnswer(item = {}) {
  const form = $('#editor');
  answerId = item.id || '';
  const rule = item.kind === 'rule';
  field(form,'kind').value = rule ? 'rule' : 'query';
  $('#editor-title').textContent = (answerId?'Edit ':'Add ') + (rule?'custom business rule':'custom query');
  $('#answer-label').textContent = rule?'Approved policy':'Approved answer';
  field(form,'question').placeholder = rule?'Can I leave my bag at basecamp?':'Will food be available?';
  form.querySelector('button.primary').textContent = rule?'Save rule':'Save query';
  for (const key of ['product','question','answer','variants']) field(form,key).value = item[key] ?? (key === 'product' ? experience : '');
  field(form,'active').checked = item.active !== 0;
  openForm('editor');
}
function editReply(item) {
  ticket = item;
  const form = $('#reply');
  $('#reply-question').textContent = item.question;
  $('#reply-context').textContent = item.context;
  field(form,'reply').value = item.reply;
  field(form,'clear').checked = false;
  field(form,'clear').closest('label').hidden = !item.hold;
  openForm('reply');
}
function editCapacity(slot) {
  departure = slot;
  const booked = slot.capacity-slot.remaining, input = field($('#capacity'),'capacity');
  $('#capacity-product').textContent = productName(slot.product);
  $('#capacity-context').textContent = displayDate(slot.day)+' · '+slot.time;
  $('#capacity-note').textContent = booked+' seats already booked. Set total capacity to '+booked+' to stop further bookings.';
  input.min = booked; input.value = slot.capacity;
  openForm('capacity');
}
function saveForm(id, action, payload, message) {
  const form = $('#'+id), dialog = form.closest('dialog');
  form.onsubmit = async event => {
    event.preventDefault();
    if (form.dataset.saving) return;
    form.dataset.saving = 'true';
    const buttons = form.querySelectorAll('button'); buttons.forEach(b=>b.disabled=true);
    try {
      await api(action,payload(form));
      dialog.close(); await load(message);
    } catch (err) {form.querySelector('.form-status').textContent = err.message;}
    finally {delete form.dataset.saving; buttons.forEach(b=>b.disabled=false);}
  };
  dialog.oncancel = event => {if (form.dataset.saving) event.preventDefault();};
}
saveForm('editor','vendor-save',form=>({...Object.fromEntries(new FormData(form)),id:answerId,active:field(form,'active').checked}),'Saved to your business workspace.');
saveForm('reply','reply',form=>({id:ticket.id,reply:field(form,'reply').value,clear:field(form,'clear').checked}),'Reply sent to the customer’s My trips.');
saveForm('capacity','set-capacity',form=>({slot:departure.id,previous:departure.capacity,capacity:field(form,'capacity').valueAsNumber}),'Departure capacity updated.');
saveForm('cancel','cancel-slot',()=>({slot:departure.id}),'Departure cancelled. Any affected bookings are in Follow-ups.');
function settingsForm(id, action, payload, message) {
  const form = $(id);
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    if (button.disabled) return;
    button.disabled = true;
    try { await api(action,payload(form)); await load(message); }
    catch (err) { statusBox.textContent = err.message; }
    finally { button.disabled = false; }
  };
}
settingsForm('#listing-settings','vendor-listing',form=>({...Object.fromEntries(new FormData(form)),product:experience,price:field(form,'price').valueAsNumber}),'Experience listing updated.');
settingsForm('#card-settings','vendor-profile',form=>Object.fromEntries(new FormData(form)),'Marketplace card saved.');
settingsForm('#rules-settings','vendor-rules',f=>({product:experience,age:field(f,'age').valueAsNumber,meeting:field(f,'meeting').value}),'Experience rules published.');
settingsForm('#routing-settings','vendor-routing',f=>({owner:field(f,'owner').value}),'New follow-up owner saved.');
$('#report-filter').onchange = renderReport;
$('#report-search').oninput = renderReport;
$('#export-report').onclick = () => {
  const cell = value => {
    const safe = /^[=+@\-\t\r]/.test(value) ? "'"+value : value;
    return '"'+safe.replaceAll('"','""')+'"';
  };
  const lines = [['Traveller','Asked (UTC)','Question','Chatbot reply','Operator reply','Outcome','Next action'],...reportExport].map(row=>row.map(v=>cell(v || '')).join(','));
  const url = URL.createObjectURL(new Blob([lines.join('\r\n')],{type:'text/csv;charset=utf-8'}));
  const link = node('a');
  link.href = url; link.download = vendor+'-query-report.csv'; link.click();
  setTimeout(()=>URL.revokeObjectURL(url),1000);
};
$('#query-search').oninput = ()=>{queryPageIndex=0;renderQueries();};
$('#query-scope').onchange=event=>{queryScope=event.target.value;queryPageIndex=0;renderQueries();};
$('#callback-status').onchange = renderQueries;
$('#refresh').onclick = () => load('Workspace refreshed.');
$('#new').onclick = () => editAnswer();
$('#add-rule').onclick = () => editAnswer({kind:'rule'});
$('#date').onchange = renderSeats;
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;queryPageIndex=0;querySelection=null;$('#query-detail').hidden=true;$('#queries-view .preview').hidden=false;renderQueries();});
document.querySelectorAll('dialog .close').forEach(b=>b.onclick=()=>b.closest('dialog').close());
window.addEventListener('hashchange',showModule);
async function start() {
  showModule();
  if (location.protocol === 'file:') {
    const link = node('a','Open the local operator dashboard →','inline-action');
    link.href = 'http://127.0.0.1:8787/business.html'+(isSeats()?'#seats':'#ai');
    statusBox.replaceChildren('The operator workspace runs with the local booking server. ',link);
    return;
  }
  try {
    const response = await window.aidexFetch('/api/workspace');
    if (!response.ok) throw Error('Your workspace could not be loaded.');
    const assigned = await response.json();
    if (!assigned.vendor) {
      const {config} = await window.encoreSession;
      if (config.mode === 'firebase') location.replace('/account.html?' + new URLSearchParams({role:'vendor',next:location.pathname+location.hash}));
      else statusBox.textContent = 'Your account needs an assigned operator workspace.';
      return;
    }
    vendor = assigned.vendor;
    experience = assigned.experience || '';
    if (!location.hash) window.history.replaceState(null,'','#ai/controls');
    $('#workspace-name').textContent = assigned.name + ' / Operator workspace';
  } catch (err) { statusBox.textContent = err.message; return; }
  await load('',true);
  $('#refresh').disabled = false;
}
start();
async function refreshQueue() {
  if (!state || refreshingQueue || !watchingQueue()) return;
  refreshingQueue = true;
  try { await load('',false,true); } finally { refreshingQueue = false; }
}
setInterval(refreshQueue,5000);
document.addEventListener('visibilitychange',refreshQueue);

function dueLabel(t){return t.due_at && needsAttention(t)?(Date.now()>Date.parse(t.due_at)?'Overdue':'Due')+' · '+t.due_at.slice(0,10)+' by 23:59 IST':'';}

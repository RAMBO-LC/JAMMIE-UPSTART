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
const needsAttention = t => t.status === 'Open' || Boolean(t.hold || t.draft_reply);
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
  if (location.hash === '#ai/conversations') window.history.replaceState(null,'','#ai/callbacks');
  if (['#ai/workshop','#ai/handoff'].includes(location.hash)) {
    window.history.replaceState(null,'',location.hash.replace('#ai/','#ai/queries/'));
  }
  const [,requested,queryTab] = location.hash.split('/');
  const page = document.querySelectorAll('[data-view]');
  const active = [...page].find(link=>link.dataset.view===requested);
  const previousView = aiView, previousTab = tab;
  aiView = active?.dataset.view || 'overview';
  tab = [...document.querySelectorAll('[data-tab]')].some(b=>b.dataset.tab===queryTab) ? queryTab : 'new';

  if (aiView !== previousView || tab !== previousTab) {
    queryPageIndex=0;
    $('#query-detail').hidden=true;
  }
  showAIView();
  if (state) renderQueries();
  $('#heading').textContent = seats ? 'Seat management' : active?.querySelector('.nav-label')?.textContent || 'Dashboard';
  $('#description').textContent = seats ? 'Manage the departures and ticket availability your assistant checks.' : 'Manage your assistant, its approved answers and the customers waiting for you.';
  if(!seats && aiView==='overview')$('#description').textContent='Your enquiries, follow-ups and assistant activity at a glance.';
  if(!seats && aiView==='controls')$('#description').textContent='Manage your adventures, spots and business details.';
  $('#manage-services').hidden=seats||aiView!=='overview';
  $('#new').hidden = seats || aiView !== 'queries' || tab === 'handoff';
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
const methodLabels = {call:'Phone call',text:'Chat reply',query:'Submitted query'};
function callbackRow(t) {
  const pending = needsAttention(t);
  const status = t.draft_reply ? 'Unsubmitted answer' : t.hold ? 'Booking on hold' : pending ? 'Awaiting answer' : 'Resolved';
  return queryRow(t,tag(status,pending?'warn':'good'),
    [t.visitor,t.assignee,pending && dueLabel(t),t.reason].filter(Boolean).join(' · '),
    [t.context,t.reply && (methodLabels[t.reply_method] || 'Operator reply')+' · '+t.reply].filter(Boolean).join(' · '),
    actionButton(t.draft_reply?'Continue draft':pending?'Review callback':'Update answer',()=>editReply(t)));
}
let queryPageIndex=0;
function queryDetails(item,kind) {
  const panel=$('#query-detail'); panel.hidden=false;
  panel.replaceChildren();
  const head=node('div',undefined,'qm-detail-head');
  const close=actionButton('Close',()=>{panel.hidden=true;});
  head.append(node('h2',kind==='tickets'?'Follow-up details':'Query details'),close);panel.append(head);
  const section=(title,text,cls='')=>{const box=node('section',undefined,cls);box.append(node('h3',title),node('p',text));panel.append(box);};
  section('Experience',productName(item.product));
  section('Original question',item.question,'qm-question');
  const answer=kind==='answers'?item:state.answers.find(a=>a.id===item.answer_id);
  section('Approved library answer',answer?.answer||'No approved answer is linked to this question.','qm-answer');
  if(!item.individual)panel.append(actionButton(answer?'Edit approved answer':'Prepare approved answer',()=>editAnswer(answer||item)));
  panel.focus({preventScroll:true});
  if(matchMedia('(max-width:850px)').matches)panel.scrollIntoView({behavior:'instant',block:'start'});
}
function renderQueries() {
  const el = $('#query-list');
  el.replaceChildren();
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.tab === tab)));
  const search = $('#query-search').value.toLowerCase().trim();
  const callbacks = aiView === 'callbacks';
  $('#queue-title').textContent = callbacks ? 'Callback alerts' : 'Query management';
  $('#callback-filter').hidden = !callbacks;
  if (!callbacks && (aiView !== 'queries' || !['answers','new'].includes(tab))) return;
  const gaps = unansweredQuestions();
  const answers = state.answers.filter(a=>a.kind!=='rule');
  const scope = $('#query-scope'), selected = scope.value;
  const products = new Set([...answers,...state.asked,...state.tickets].map(q=>q.product).filter(Boolean));
  options(scope,[['','All experiences'],...Array.from(products,id=>[id,productName(id)])],selected);
  const counts = $('#query-summary');
  counts.replaceChildren();
  for (const [label,value] of [['Unanswered',gaps.length],['Published answers',answers.filter(a=>a.active).length],['Waiting follow-ups',state.tickets.filter(needsAttention).length]]) {
    const box=node('div',undefined,'qm-stat'); box.append(node('b',value),node('span',label)); counts.append(box);
  }
  const filter = $('#callback-status').value;
  const items = callbacks ? state.tickets : tab==='answers' ? answers : gaps;
  const rows=items.filter(q=>(!scope.value||q.product===scope.value) && [q.question,q.answer,q.reply].some(v=>v?.toLowerCase().includes(search))
    && (!callbacks||filter==='all'||needsAttention(q)===(filter==='pending')));
  queryPageIndex=Math.min(queryPageIndex,Math.max(0,Math.ceil(rows.length/6)-1));
  for (const q of rows.slice(queryPageIndex*6,queryPageIndex*6+6)) {
    if (callbacks) { el.append(callbackRow(q)); continue; }
    const row=tab==='answers'?savedAnswerRow(q):queryRow(q,tag(q.individual?'Operator only':missingLabel(q),'warn'),
      productName(q.product)+' · Asked '+q.hits+(q.hits===1?' time':' times'),'',q.individual?null:actionButton('Prepare answer',()=>editAnswer(q)));
    row.append(actionButton('View details',()=>queryDetails(q,tab)));
    el.append(row);
  }
  if (!rows.length) empty(el,items.length?'No results match these filters.':callbacks?'No follow-ups match this view.':tab==='answers'?'Add your first custom query.':'No unanswered questions.');
  const pager=$('#query-pagination');pager.replaceChildren();pager.append(node('span',rows.length?'Showing '+(queryPageIndex*6+1)+'–'+Math.min(rows.length,queryPageIndex*6+6)+' of '+rows.length:'0 results'));
  const previous=actionButton('Previous',()=>{queryPageIndex--;renderQueries();}),next=actionButton('Next',()=>{queryPageIndex++;renderQueries();});previous.disabled=queryPageIndex===0;next.disabled=(queryPageIndex+1)*6>=rows.length;pager.append(previous,next);
}
function showAIView() {
  const queryPage = ['queries','callbacks'].includes(aiView);
  $('#queries-view').hidden = !queryPage;
  $('#queries-view .tabs').hidden = aiView !== 'queries';
  $('#queue-content').hidden = aiView === 'queries' && ['workshop','handoff'].includes(tab);
  for (const panel of ['workshop','handoff']) {
    $('#'+panel+'-view').hidden = aiView !== 'queries' || tab !== panel;
  }
  for (const view of ['overview','report','rules','controls','channels']) {
    $('#'+view+'-view').hidden = aiView !== view;
  }
  for (const link of document.querySelectorAll('[data-view]')) {
    if (!isSeats() && link.dataset.view === aiView) link.setAttribute('aria-current','page');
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
function renderDirectory() {
  const entries = new Map();
  function entry(item) {
    const key = JSON.stringify([item.product || '',item.question.trim().toLowerCase()]);
    if (!entries.has(key)) entries.set(key,{question:item.question,product:item.product,saved:new Set(),replies:new Set()});
    return entries.get(key);
  }
  const byId = new Map(state.answers.map(a=>[a.id,a]));
  for (const a of state.answers) entry(a).saved.add(a);
  for (const q of state.asked) {
    const row = entry(q);
    row.asked = q;
    if (byId.has(q.answer_id)) row.saved.add(byId.get(q.answer_id));
  }
  for (const e of state.exchanges) {
    if (e.answer) entry(e).replies.add('Assistant reply · '+e.answer);
  }
  for (const t of state.chat_questions || []) {
    const row = entry(t);
    if (t.outcome === 'answered') row.replies.add('Assistant reply · '+t.reply);
  }
  for (const t of state.tickets) {
    const row = entry(t);
    if (t.reply) row.replies.add('Reply to '+t.visitor+' · '+t.reply);
    if (needsAttention(t)) row.openTicket = t;
  }
  const list = $('#workshop-directory'), search = $('#workshop-search').value.trim().toLowerCase();
  list.replaceChildren();
  for (const item of [...entries.values()].sort((a,b)=>a.question.localeCompare(b.question))) {
    const saved = [...item.saved], scope = productName(item.product);
    const searchable = [item.question,scope,...saved.flatMap(a=>[a.answer,a.variants]),...item.replies];
    if (!searchable.some(s=>s?.toLowerCase().includes(search))) continue;
    const answered = saved.some(a=>a.active) || item.replies.size > 0;
    const label = answered ? 'Answered' : saved.length ? 'Paused' : 'Unanswered';
    const row = queryRow(item,tag(label,answered?'good':'warn'),scope);
    for (const a of saved) {
      row.append(node('p',a.answer),actionButton(a.active?'Edit published answer':'Edit paused answer',()=>editAnswer(a)));
    }
    for (const reply of item.replies) {
      if (!saved.some(a=>reply==='Assistant reply · '+a.answer)) row.append(node('p',reply));
    }
    if (item.openTicket) row.append(actionButton('Review callback',()=>editReply(item.openTicket)));
    if (!saved.length && item.asked && !item.asked.individual) row.append(actionButton('Prepare answer',()=>editAnswer(item.asked)));
    list.append(row);
  }
  if (!list.children.length) empty(list,search?'No matching questions or answers.':'No questions in this workspace yet.');
}
function renderWorkshop() {
  renderDirectory();
  const ideas=$('#workshop-ideas');
  ideas.replaceChildren();
  for(const question of state.ideas) {
    const item={question,product:experience};
    ideas.append(queryRow(item,tag('Suggested','neutral'),productName(experience),'',actionButton('Prepare answer',()=>editAnswer(item))));
  }
  if(!ideas.children.length) empty(ideas,state.settings.suggestions?'All suggested questions are in your library.':'Suggestions are paused in Workspace controls.');
}

function deskReport(data) {
  if (Array.isArray(data.report)) return data.report;
  // Earlier desks returned library exchanges and built-in chat questions separately.
  const exchanges = data.exchanges.map(q => ({
    ...q, ref:'library-'+q.id, reply:q.answer ?? q.handoff_reply, solved:q.answer != null
  }));
  const turns = (data.chat_questions || []).map(q => ({
    ...q, ref:q.id, solved:q.outcome === 'answered'
  }));
  return [...exchanges,...turns].sort((a,b) => (b.created || '').localeCompare(a.created || ''));
}

function enquiryRows() {
  const byRef = new Map(state.tickets.filter(t => t.query_ref).map(t => [t.query_ref, t]));
  return state.report.map(q => {
    const ticket = byRef.get(q.ref);
    const attended = ticket ? !needsAttention(ticket) : Boolean(q.solved);
    return {q, ticket, attended};
  });
}

function renderEnquiryList(container, rows) {
  container.replaceChildren();
  for (const {q,ticket,attended} of rows) {
    const status = attended ? (ticket ? 'Answered by operator' : 'Answered by chatbot')
      : ticket ? 'Awaiting operator' : 'Unanswered';
    const details = [productName(q.product), q.created && q.created+' UTC', ticket?.assignee].filter(Boolean);
    const row = queryRow(q, tag(status,attended?'good':'warn'), details.join(' · '),
      ticket?.reply || q.reply || '', ticket && !attended ? actionButton('Review callback',()=>editReply(ticket)) : null);
    container.append(row);
  }
  if (!rows.length) empty(container,'No enquiries match this view.');
}

function unansweredQuestions() {
  const open = new Set(), recorded = new Set();
  const key = item => JSON.stringify([item.product,item.question]);
  for (const {q,attended} of enquiryRows()) {
    recorded.add(key(q));
    if (!attended) open.add(key(q));
  }
  return state.asked.filter(q => !q.answer_id &&
    (open.has(key(q)) || (!recorded.has(key(q)) && q.hits > (q.answered_hits || 0))));
}

function renderHistory() {
  if (!state) return;
  const search = $('#history-search').value.trim().toLowerCase();
  const filter = $('#history-filter').value;
  const rows = enquiryRows().filter(({q,ticket,attended}) =>
    (filter==='all' || attended===(filter==='attended')) &&
    [q.question,q.reply,ticket?.reply].some(value => value?.toLowerCase().includes(search)));
  renderEnquiryList($('#history-list'),rows);
}
$('#history-filter').onchange = renderHistory;
$('#history-search').oninput = renderHistory;

function renderAI() {
  renderHistory();
  renderEnquiryList($('#recent-enquiries'), enquiryRows().slice(0,5));
  const gaps = unansweredQuestions();
  renderQueryInsights(gaps.filter(q=>!q.individual));
  renderWorkshop();
  renderSwitches();
  for(const key of ["name","theme","avatar"]) field($("#card-settings"),key).value=state.profile[key];
  $('#outgoing-description').textContent = state.callback_email === 'needs-sender'
    ? 'Callback emails are queued until an email sender is connected.'
    : 'Track notification status for submitted replies.';
  const outbox=$('#outbox');outbox.replaceChildren();
  for(const msg of state.outbox) outbox.append(queryRow({question:msg.visitor},tag(msg.channel,'neutral'),msg.created+' UTC · '+(msg.delivery_status || 'Queued locally'),msg.reply));
  if(!outbox.children.length) empty(outbox,'Callback emails and outgoing messages appear here after a reply is submitted.');
  const callbacks = $('#dashboard-callbacks');
  callbacks.replaceChildren();
  for (const t of state.tickets.filter(needsAttention)) callbacks.append(callbackRow(t));
  if (!callbacks.children.length) empty(callbacks,'No alerts need your attention.');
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
  for (const key of ['age','max_age','health_policy','equipment']) field($('#rules-settings'),key).value = activity?.[key] ?? '';
  field($('#rules-settings'),'meeting').value = activity?.meeting ?? '';
  field($('#routing-settings'),'priority_topics').value = state.settings.priority_topics || '';
  field($('#routing-settings'),'owner').value = state.settings.handoff_owner;
  for (const [id,count] of [['query-count',gaps.length],['callback-count',state.tickets.filter(needsAttention).length]]) {
    $('#'+id).textContent = count;
    $('#'+id).hidden = !count;
  }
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
    const row = node('tr'), available = node('td'), actionCell = node('td');
    const actions = node('div',undefined,'seat-actions');
    available.append(seatBadge(s));
    if (!s.cancelled) {
      actions.append(makeSwitch('Accept bookings','For the '+s.time+' departure',!s.paused,enabled=>api('slot-sales',{slot:s.id,enabled})));
      actions.append(actionButton('Edit capacity',()=>editCapacity(s)),actionButton('Cancel departure',()=>{
        departure = s;
        $('#cancel-context').textContent = productName(s.product)+' · '+displayDate(s.day)+' · '+s.time;
        openForm('cancel');
      }));
    }
    actionCell.append(actions);
    const time = node('th',s.time);
    time.scope = 'row';
    const reserved = node('td',booked(s));
    reserved.dataset.label = 'Booked seats';
    available.dataset.label = 'Vacant seats';
    row.append(time,reserved,available,actionCell);
    body.append(row);
  }
  $('#no-slots').hidden = Boolean(rows.length);
}
function watchingQueue() {
  return !document.hidden && !isSeats() && ['overview','report','callbacks','queries'].includes(aiView) &&
    !document.querySelector('dialog[open]') && !document.activeElement?.closest('#routing-settings');
}
let lastDeskSnapshot = '', refreshingQueue = false;
async function load(message = '', reset = false, background = false) {
  const seq = ++generation;
  const date = reset?'':$('#date').value;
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
    state = {...data, report:deskReport(data), slots:data.slots.filter(s=>s.product===experience)};
    options($('#date'),[...new Set(state.slots.map(s=>s.day))].map(day=>[day,displayDate(day)]),date);
    options(field($('#editor'),'product'),[['','General enquiries'],...state.products.map(p=>[p.id,p.name])],'');
    renderAI(); renderSeats(); showModule();
    lastDeskSnapshot = snapshot;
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
  $('#reply-delivery').textContent = item.account_callback
    ? 'Submitting shares the answer in chat and queues a notification for the customer’s account email. Track it in Channels.'
    : 'Submitting shares the answer in chat. This enquiry has no linked customer email.';
  const call = $('#call-customer');
  call.hidden = !item.call_number;
  if (item.call_number) call.href = 'tel:+'+item.call_number;
  else call.removeAttribute('href');
  call.onclick = () => {field(form,'method').value = 'call';};
  field(form,'reply').value = item.draft_reply ?? item.reply;
  field(form,'method').value = item.draft_method || item.reply_method || 'text';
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
      const draft = event.submitter?.value === 'draft' && action === 'reply';
      await api(draft ? 'callback-draft' : action,payload(form));
      dialog.close(); await load(draft ? 'Draft saved. The callback is still open.' : message);
    } catch (err) {form.querySelector('.form-status').textContent = err.message;}
    finally {delete form.dataset.saving; buttons.forEach(b=>b.disabled=false);}
  };
  dialog.oncancel = event => {if (form.dataset.saving) event.preventDefault();};
}
saveForm('editor','vendor-save',form=>({...Object.fromEntries(new FormData(form)),id:answerId,active:field(form,'active').checked}),'Saved to your business workspace.');
saveForm('reply','reply',form=>({id:ticket.id,version:ticket.callback_version,method:field(form,'method').value,reply:field(form,'reply').value,clear:field(form,'clear').checked}),'Answer saved to the customer’s chat.');
saveForm('capacity','set-capacity',form=>({slot:departure.id,previous:departure.capacity,capacity:field(form,'capacity').valueAsNumber}),'Departure capacity updated.');
saveForm('cancel','cancel-slot',()=>({slot:departure.id}),'Departure cancelled. Any affected bookings are in Callbacks.');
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
settingsForm('#rules-settings','vendor-rules',f=>({product:experience,age:field(f,'age').valueAsNumber,max_age:field(f,'max_age').valueAsNumber || null,health_policy:field(f,'health_policy').value,equipment:field(f,'equipment').value,meeting:field(f,'meeting').value}),'Experience rules published.');
settingsForm('#routing-settings','vendor-routing',f=>({owner:field(f,'owner').value,priority_topics:field(f,'priority_topics').value}),'New follow-up owner saved.');
function changeQueryFilter() { queryPageIndex=0; $('#query-detail').hidden=true; renderQueries(); }
$('#query-search').oninput = changeQueryFilter;
$('#query-scope').onchange = changeQueryFilter;
$('#workshop-search').oninput = renderDirectory;
$('#callback-status').onchange = changeQueryFilter;
$('#refresh').onclick = () => load('Workspace refreshed.');
$('#new').onclick = () => editAnswer();
$('#add-rule').onclick = () => editAnswer({kind:'rule'});
$('#date').onchange = renderSeats;
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{
  location.hash = b.dataset.tab === 'new' ? '#ai/queries' : '#ai/queries/'+b.dataset.tab;
});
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

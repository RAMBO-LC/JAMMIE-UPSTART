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
  if (['#ai/conversations','#ai/report'].includes(location.hash)) window.history.replaceState(null,'','#ai/callbacks');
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
  const gaps = state.asked.filter(q=>!q.answer_id);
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
  for (const view of ['overview','rules','controls','channels']) {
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
function renderAI() {
  const gaps = state.asked.filter(q=>!q.answer_id);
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
  field($('#routing-settings'),'owner').value = state.settings.handoff_owner;
  for (const [id,count] of [['query-count',gaps.length],['callback-count',state.tickets.filter(needsAttention).length]]) {
    $('#'+id).textContent = count;
    $('#'+id).hidden = !count;
  }
  renderQueries();
}
function seatBadge(s) {
  if (s.cancelled) return tag('Cancelled','neutral');
  if (s.remaining < 0) return tag('Overbooked by '+(-s.remaining),'warn');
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
  return !document.hidden && !isSeats() && ['overview','callbacks','queries'].includes(aiView) &&
    !document.querySelector('dialog[open]');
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
    lastDeskSnapshot = snapshot;
    state = {...data, slots:data.slots.filter(s=>s.product===experience)};
    options($('#date'),[...new Set(state.slots.map(s=>s.day))].map(day=>[day,displayDate(day)]),date);
    options(field($('#editor'),'product'),[['','General enquiries'],...state.products.map(p=>[p.id,p.name])],'');
    renderAI(); renderSeats(); showModule();
    if (!background) loadMaintenance();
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
settingsForm('#routing-settings','vendor-routing',f=>({owner:field(f,'owner').value}),'New follow-up owner saved.');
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

// Maintenance and vacancy
let maintenance;
async function maintenanceCall(action, fields = {}, message = '') {
  try {
    maintenance = await api(action,{product:experience,...fields});
    renderMaintenance();
    if (action !== 'maintenance-state') { await load(message); }
  } catch (err) { statusBox.textContent = err.message; }
}
const loadMaintenance = () => experience && maintenanceCall('maintenance-state');
const clockLabel = slot => { const [,day,time] = slot.split('/'); return displayDate(day)+' · '+time; };
function renderMaintenance() {
  const m = maintenance;
  $('#maintenance').hidden = !m || !Array.isArray(m.days);
  if ($('#maintenance').hidden) return;
  const fleet = m.fleet, unit = fleet?.unit_label || 'unit';
  const form = $('#fleet-form');
  if (fleet && !form.contains(document.activeElement)) { field(form,'units').value = fleet.units; field(form,'unit_label').value = fleet.unit_label; }
  $('#fleet-note').textContent = fleet ? `${fleet.units} ${unit}s in service. Capacity on each affected departure drops in proportion to the ${unit}s that are down.`
    : 'Enter how many units (for example rafts) you run before reporting one out of service.';
  const days = [...new Set(state.slots.map(s=>s.day))].map(day=>[day,displayDate(day)]);
  const outage = $('#outage-form');
  options(field(outage,'start_day'),days,field(outage,'start_day').value);
  options(field(outage,'end_day'),days,field(outage,'end_day').value);
  outage.hidden = !fleet;
  const list = $('#outage-list'); list.replaceChildren();
  for (const o of m.outages) {
    const row = node('div',undefined,'mt-row');
    const when = stamp => displayDate(stamp.slice(0,10))+' '+stamp.slice(11);
    row.append(node('span',`${o.units_down} ${unit}${o.units_down>1?'s':''} down · ${when(o.starts)} to ${when(o.ends)}${o.reason?' · '+o.reason:''}`),
      actionButton('Rebuild plan',()=>maintenanceCall('maintenance-replan',{outage:o.id},'Plan rebuilt from current bookings.')),
      actionButton('Back in service',()=>maintenanceCall('maintenance-end',{outage:o.id},'Seats restored. Groups already moved keep their new times.')));
    list.append(row);
  }
  const body = $('#capacity-days'); body.replaceChildren();
  for (const d of m.days) {
    const row = node('tr'), head = node('th',displayDate(d.day)); head.scope = 'row';
    row.append(head,...[d.rounds,d.normal,d.capacity,d.booked,d.carried_in||0].map(v=>node('td',v)));
    if (d.capacity < d.normal) row.className = 'mt-reduced';
    body.append(row);
  }
  renderPlan(m.plan, unit);
  const last = $('#last-plan'); last.replaceChildren();
  if (m.last_plan) {
    const head = node('div',undefined,'mt-plan-head');
    head.append(node('h3','Last approved plan'),node('p',`${m.last_plan.notices.length} traveller update(s): `+
      Object.entries(m.last_plan.notices.reduce((n,x)=>(n[x.status]=(n[x.status]||0)+1,n),{})).map(([k,v])=>`${v} ${k.replace('_',' ')}`).join(', ')));
    last.append(head);
    for (const r of m.last_plan.refunds) {
      const row = node('div',undefined,'mt-row');
      const via = {razorpay:'Razorpay',mock:'demo payment',manual:'by hand, see Callbacks'}[r.gateway] || r.gateway;
      row.append(node('span',`Refund for ${r.booking}: ₹${Number(r.amount).toLocaleString('en-IN')} · ${via}`),
        tag(r.status==='manual'?'callback opened':r.status,r.status==='processed'?'good':'warn'));
      if (r.note) row.append(node('small',r.note));
      last.append(row);
    }
  }
}
function renderPlan(plan, unit) {
  const box = $('#plan'); box.replaceChildren();
  if (!plan) return;
  const head = node('div',undefined,'mt-plan-head');
  if (!plan.items.length) {
    head.append(node('h3','No group needs to move'),node('p','Every booking still fits after the capacity change.'));
    box.append(head); return;
  }
  const s = plan.summary;
  head.append(node('h3',`Suggested plan for ${plan.items.length} affected group(s)`),
    node('p',`${s.delay} later round · ${s.extra_round} extra round · ${s.next_day} next day · ${s.refund} refund. Change any choice, then approve to move bookings, send WhatsApp updates and start refunds.`));
  box.append(head);
  for (const p of plan.problems) box.append(node('p',`${displayDate(p.day)} ${p.time} is still over by ${-p.remaining} seat(s).`,'empty'));
  for (const item of plan.items) {
    const row = node('div',undefined,'mt-row'), select = node('select');
    select.setAttribute('aria-label','New plan for booking '+item.booking);
    const choices = item.options.map(o=>[o.choice+'|'+o.slot,`${maintenance.labels[o.choice]}: ${displayDate(o.day)} ${o.time}${o.extra?' (new round)':''} · ${o.seats} seats free`]);
    choices.push(['refund|',maintenance.labels.refund]);
    options(select,choices,item.choice+'|'+(item.to_slot||''));
    select.onchange = () => { const [choice,slot] = select.value.split('|'); maintenanceCall('maintenance-choose',{item:item.id,choice,slot:slot||null}); };
    row.append(node('span',`${item.booking} · ${item.guests} guest(s) · was ${clockLabel(item.from_slot)}`),select);
    box.append(row);
  }
  const actions = node('div',undefined,'mt-actions');
  const approve = node('button','Approve and notify travellers','primary'); approve.type = 'button';
  approve.disabled = plan.problems.length > 0;
  approve.onclick = () => { approve.disabled = true; maintenanceCall('maintenance-approve',{plan:plan.id},'Plan approved. Bookings moved, travellers notified and refunds started.'); };
  actions.append(approve,actionButton('Discard plan',()=>maintenanceCall('maintenance-discard',{plan:plan.id},'Plan discarded. Capacity stays reduced.')));
  box.append(actions);
}
settingsForm('#fleet-form','maintenance-fleet',f=>({product:experience,units:field(f,'units').valueAsNumber,unit_label:field(f,'unit_label').value}),'Fleet saved.');
settingsForm('#outage-form','maintenance-outage',f=>({product:experience,units_down:field(f,'units_down').valueAsNumber,
  start_day:field(f,'start_day').value,start_time:field(f,'start_time').value,end_day:field(f,'end_day').value,end_time:field(f,'end_time').value,
  reason:field(f,'reason').value,extra_times:field(f,'extra_times').value.split(/[ ,]+/).filter(Boolean)}),'Capacity reduced. Review the plan below before approving.');

'use strict';
const $ = selector => document.querySelector(selector);
const business = $('#business');
const statusBox = $('#status');
const field = (form, name) => form.elements.namedItem(name);
const displayDate = day => new Date(day+'T12:00:00').toLocaleDateString('en-IN',{weekday:'short',day:'numeric',month:'short'});
let state, generation = 0, tab = 'new', answerId = '', ticket, departure;
const isSeats = () => location.hash === '#seats';
const vendorName = () => business.selectedOptions[0]?.text || '';
const productName = id => state.products.find(p => p.id === id)?.name || 'All experiences';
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
  const response = await fetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action,visitor:'demo-operator',vendor:business.value,...fields})});
  const result = await response.json();
  if (!response.ok) throw Error(result.error || 'The update failed.');
  return result;
}
function showModule() {
  const seats = isSeats();
  $('#heading').textContent = seats ? 'Seat management' : 'AI desk';
  $('#description').textContent = seats ? 'Manage the departures and ticket availability your assistant checks.' : 'Manage your assistant, its approved answers and the customers waiting for you.';
  $('#new').hidden = seats;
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
function renderQueries() {
  const el = $('#query-list');
  el.replaceChildren();
  document.querySelectorAll('[data-tab]').forEach(b => b.setAttribute('aria-pressed',String(b.dataset.tab === tab)));
  if (tab === 'answers') {
    for (const a of state.answers) el.append(queryRow(a,tag(a.active?'Published':'Paused',a.active?'good':'neutral'),productName(a.product),a.answer,actionButton('Edit answer',()=>editAnswer(a))));
    if (!el.children.length) empty(el,'Your answer library is empty. Add the first approved answer with New answer.');
  } else if (tab === 'tickets') {
    for (const t of state.tickets) el.append(queryRow(t,tag(t.status === 'Open'?'Awaiting reply':'Booking on hold','warn'),productName(t.product),t.context,actionButton('Review follow-up',()=>editReply(t))));
    if (!el.children.length) empty(el,'No travellers are waiting for a follow-up.');
  } else {
    const items = tab === 'new' ? state.asked.filter(q=>!q.answer_id) : state.asked;
    for (const q of items) {
      const badge = q.answer_id ? tag('Covered now','good') : tag(missingLabel(q),'warn');
      const scope = productName(q.product)+' · Asked '+q.hits+(q.hits === 1?' time':' times');
      const history = tab === 'asked' ? q.answered_hits+' answered · '+q.missed_hits+' unmatched'+(q.hits > q.answered_hits+q.missed_hits?' · Earlier outcome unknown':'') : '';
      el.append(queryRow(q,badge,scope,history,actionButton(q.answer_id?'View answer':'Prepare answer',()=>editAnswer(q.answer_id?state.answers.find(a=>a.id===q.answer_id):q))));
    }
    if (!items.length) empty(el,tab === 'new'?'No unanswered questions. New questions appear here when your assistant cannot find an approved reply.':'Questions checked against your answer library will appear here.');
  }
}
function renderAI() {
  const gaps = state.asked.filter(q=>!q.answer_id);
  metrics('#ai-metrics',[['Unanswered questions',gaps.length,'chat'],['Customer follow-ups',state.tickets.length,'handoff'],['Published answers',state.answers.filter(a=>a.active).length,'book']]);
  $('#bot-name').textContent = state.profile.name;
  $('#bot-owner').textContent = 'Assistant for '+vendorName();
  $('#avatar').textContent = state.profile.name.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase();
  $('#bot-greeting').textContent = state.profile.greeting;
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
  return s.remaining ? tag(s.remaining+' free','good') : tag('Sold out','warn');
}
function options(select, values, previous) {
  select.replaceChildren(...values.map(([value,label])=>new Option(label,value)));
  if (values.some(([value])=>value===previous)) select.value=previous;
}
function renderSeats() {
  const rows = state.slots.filter(s=>s.day===$('#date').value && (!$('#activity').value || s.product===$('#activity').value));
  const open = rows.filter(s=>!s.cancelled);
  const booked = s=>s.capacity-s.remaining;
  metrics('#seat-metrics',[['Open departures',open.length,'calendar'],['Confirmed seats',open.reduce((n,s)=>n+booked(s),0),'ticket'],['Available seats',open.reduce((n,s)=>n+s.remaining,0),'clock']]);
  const body = $('#inventory'); body.replaceChildren();
  for (const s of rows) {
    const row = node('tr'), available = node('td'), actions = node('td');
    available.append(seatBadge(s));
    if (!s.cancelled) actions.append(actionButton('Edit capacity',()=>editCapacity(s)));
    row.append(node('td',s.time),node('td',productName(s.product)),node('td',s.capacity),node('td',booked(s)),available,actions);
    body.append(row);
  }
  $('#no-slots').hidden = Boolean(rows.length);
}
async function load(message = '', reset = false) {
  const seq = ++generation;
  const date = reset?'':$('#date').value, product = reset?'':$('#activity').value;
  if (reset) tab = 'new';
  state = null; showModule(); $('#new').disabled = true;
  statusBox.textContent = 'Loading workspace…';
  try {
    const data = await api('vendor-desk');
    if (seq !== generation) return;
    if (!data.profile || !Array.isArray(data.slots)) throw Error('Restart the local demo server to load the updated workspace.');
    state = data;
    $('#workspace-name').textContent = vendorName()+' / Operator workspace';
    options($('#date'),[...new Set(data.slots.map(s=>s.day))].map(day=>[day,displayDate(day)]),date);
    options($('#activity'),[['','All experiences'],...data.products.map(p=>[p.id,p.name])],product);
    options(field($('#editor'),'product'),[['','All experiences'],...data.products.map(p=>[p.id,p.name])],'');
    renderAI(); renderSeats(); showModule();
    $('#new').disabled = false; statusBox.textContent = message;
  } catch (err) { if (seq === generation) statusBox.textContent = err.message; }
}
function openForm(id) {
  const form = $('#'+id);
  form.querySelector('.form-status').textContent = '';
  form.closest('dialog').showModal();
}
function editAnswer(item = {}) {
  const form = $('#editor');
  answerId = item.id || '';
  $('#editor-title').textContent = answerId?'Edit saved answer':'New answer';
  for (const key of ['product','question','answer','variants']) field(form,key).value = item[key] || '';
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
function profilePreview() {
  const form = $('#profile');
  $('#preview-name').textContent = field(form,'name').value;
  $('#preview-greeting').textContent = field(form,'greeting').value;
}
$('#personalize').onclick = () => {
  const form = $('#profile');
  for (const key of ['name','greeting']) field(form,key).value = state.profile[key];
  profilePreview(); openForm('profile');
};
$('#profile').oninput = profilePreview;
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
saveForm('editor','vendor-save',form=>({...Object.fromEntries(new FormData(form)),id:answerId,active:field(form,'active').checked}),'Answer saved.');
saveForm('profile','vendor-profile',form=>Object.fromEntries(new FormData(form)),'Assistant profile saved.');
saveForm('reply','reply',form=>({id:ticket.id,reply:field(form,'reply').value,clear:field(form,'clear').checked}),'Reply sent to the customer’s My trips.');
saveForm('capacity','set-capacity',form=>({slot:departure.id,previous:departure.capacity,capacity:field(form,'capacity').valueAsNumber}),'Departure capacity updated.');
business.onchange = () => {sessionStorage.setItem('desk-vendor',business.value);load('',true);};
$('#refresh').onclick = () => business.value && !business.disabled ? load('Workspace refreshed.') : start();
$('#new').onclick = () => editAnswer();
$('#date').onchange = renderSeats; $('#activity').onchange = renderSeats;
document.querySelectorAll('[data-tab]').forEach(b=>b.onclick=()=>{tab=b.dataset.tab;renderQueries();});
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
    const response = await fetch('/api/state');
    if (!response.ok) throw Error('Could not load businesses.');
    const data = await response.json();
    options(business,Object.entries(data.vendors),sessionStorage.getItem('desk-vendor'));
    business.disabled = false;
    await load('',true);
  } catch (err) { statusBox.textContent = err.message; }
  $('#refresh').disabled = false;
}
start();

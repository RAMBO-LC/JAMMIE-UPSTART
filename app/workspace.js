'use strict';
(async function(){
  const root=document.getElementById('service-workspace');
  let vendor, state, view='single';
  const node=(tag,txt,cls)=>{const n=document.createElement(tag);if(txt!==undefined)n.textContent=txt;if(cls)n.className=cls;return n;};
  let dirty=false, saving=false;
  const button=(label,run)=>{
    const b=node('button',label);b.type='button';
    if(['Add service','Single Adventure','Save spot','Save business','Submit','Next'].includes(label))b.classList.add('ws-primary');
    if(['Delete','Remove'].includes(label))b.classList.add('ws-danger');
    b.onclick=async()=>{
      if(b.disabled)return;
      b.disabled=true;b.setAttribute('aria-busy','true');message.className='form-status';message.textContent='';
      let locked=[];
      const timer=setTimeout(()=>{if(b.isConnected)b.textContent='Working…';},350);
      try{const result=run();if(result instanceof Promise&&modal.open){saving=true;modal.setAttribute('aria-busy','true');locked=[...modal.querySelectorAll('input,select,textarea,button')].map(el=>[el,el.disabled]);for(const [el] of locked)el.disabled=true;}await result;}catch(e){message.className='form-status';message.textContent=e.message;if(modal.open){let error=modal.querySelector('.ws-error');if(!error){error=node('p','','ws-error');error.setAttribute('role','alert');modal.prepend(error);}error.textContent=e.message;error.tabIndex=-1;error.focus();}}
      finally{saving=false;modal.removeAttribute('aria-busy');for(const [el,disabled] of locked)el.disabled=disabled;clearTimeout(timer);b.textContent=label;b.disabled=false;b.removeAttribute('aria-busy');}
    };return b;
  };
  const message=node('p','','form-status');message.setAttribute('role','status');
  async function api(action,data={}){const r=await window.aidexFetch('/api/action',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action,vendor,visitor:'Operator',...data})});const d=await r.json();if(!r.ok)throw Error(d.error||'Could not save.');return d;}
  function input(parent,key,label,type='text',value='',choices=null){const l=node('label',label);let f=node(choices?'select':type==='textarea'?'textarea':'input');f.name=key;if(!choices&&type!=='textarea')f.type=type;
    if(choices)for(const [v,t] of choices){const o=node('option',t);o.value=v;f.append(o);}
    if(type==='checkbox')f.checked=!!value;else f.value=value??'';
    if(type==='number'){f.step=['capacity','age_min','age_max'].includes(key)?'1':'any';f.min=key==='price'?'0.01':['capacity','duration','duration_min','duration_max'].includes(key)?'1':'0';if(['taxes','advance_percent','late_refund','no_show_refund'].includes(key))f.max='100';}
    l.append(f);parent.append(l);return f;}
  const modal=node('dialog');modal.className='ws-dialog';document.body.append(modal);
  modal.addEventListener('input',()=>{dirty=true;});
  modal.addEventListener('change',()=>{dirty=true;});
  function requestClose(){if(saving)return;if(dirty&&!confirm('Discard your unsaved changes? Choose Cancel to keep editing.'))return;dirty=false;modal.close();}
  modal.addEventListener('cancel',e=>{e.preventDefault();requestClose();});
  window.addEventListener('beforeunload',e=>{if(modal.open&&dirty){e.preventDefault();e.returnValue='';}});

  function open(title){modal.replaceChildren();modal.append(node('h2',title),button('Close',requestClose));if(!modal.open)modal.showModal();}
  async function reload(){state=await api('workspace-state');render();}
  const spotName=id=>state.spots.find(s=>s.id===id)?.details.name||'No spot selected';
  function render(){
    root.replaceChildren();
    const header=node('div',undefined,'ws-toolbar ws-header');
    header.append(node('h2','Services'));
    if(state.services.length)header.append(button('Add service',chooseType));
    const settings=node('details',undefined,'ws-options');
    settings.append(node('summary','Business options'),button('Manage spots',spots),button('Edit business details',business));
    header.append(settings);
    root.append(header,message);
    if(!state.services.length){
      const empty=node('section',undefined,'ws-empty');
      empty.append(node('h3','Add your first service'),node('p','List a single adventure or combine activities into a package.'),button('Add service',chooseType));
      root.append(empty);
      return;
    }
    const filters=node('div',undefined,'ws-toolbar');const search=input(filters,'search','Search by title');const spot=input(filters,'spot','Spot','text','',[['','All spots'],...state.spots.map(s=>[s.id,s.details.name])]);const status=input(filters,'status','Status','text','',[['','All statuses'],...['draft','pending_review','published','paused','rejected'].map(s=>[s,s.replace('_',' ')])]);
    const types=node('div',undefined,'ws-type-tabs');
    const singles=button('Single Adventures',()=>{view='single';draw();});
    const packages=button('Packages',()=>{view='package';draw();});
    types.append(singles,packages);filters.append(types);root.append(filters);const cards=node('div',undefined,'ws-grid');root.append(cards);
    function draw(){singles.setAttribute('aria-pressed',String(view==='single'));packages.setAttribute('aria-pressed',String(view==='package'));cards.replaceChildren();const rows=state.services.filter(s=>s.type===view&&(!status.value||status.value===s.status)&&s.details.title?.toLowerCase().includes(search.value.toLowerCase())&&(!spot.value||s.details.spot_id===spot.value||s.details.items?.some(i=>i.spot_id===spot.value)));

      for(const s of rows){const d=s.details,c=node('article',undefined,'ws-card');if(d.photos?.[0]){const im=node('img');im.src=d.photos[0];im.alt=d.title||'Service photo';c.append(im);}else{c.append(node('div',s.type==='single'?'Single adventure · No photo yet':'Adventure package · No photo yet','ws-placeholder'));}const badge=node('span',s.status.replaceAll('_',' '),'ws-status');badge.dataset.status=s.status;c.append(badge);c.append(node('h3',d.title||'Untitled draft'),node('p',s.type==='single'?spotName(d.spot_id):[...new Set((d.items||[]).map(i=>spotName(i.spot_id)))].join(', ')),node('p',new Intl.NumberFormat('en-IN',{style:'currency',currency:'INR',maximumFractionDigits:2}).format(d.price??(d.variants?.length?Math.min(...d.variants.map(v=>v.price||0)):0)),'ws-price'),node('small','Updated '+new Date(s.updated).toLocaleString()));const actions=node('div',undefined,'ws-toolbar');actions.append(button('View',()=>preview(d,s.type)),button('Edit',()=>edit(s)),button('Duplicate',async()=>{await api('workspace-service-duplicate',{id:s.id});await reload();}),button(s.status==='published'?'Pause':'Activate',async()=>{await api('workspace-service-status',{id:s.id,status:s.status==='published'?'paused':'published'});await reload();}),button('Delete',async()=>{if(confirm('Delete “'+(d.title||'Untitled draft')+'”? It will be removed from the storefront. Existing bookings are preserved.')){await api('workspace-service-delete',{id:s.id});await reload();}}));const more=node('details',undefined,'ws-options');more.append(node('summary','More actions'),...Array.from(actions.children).slice(2));actions.append(more);c.append(actions);cards.append(c);}if(!rows.length){const empty=node('div',undefined,'ws-empty');empty.append(node('p',state.services.length?'No services match your filters.':'Your services will appear here once you save a draft or publish.'),button('Clear filters',()=>{search.value='';spot.value='';status.value='';draw();}));cards.append(empty);}}
    search.oninput=draw;spot.onchange=draw;status.onchange=draw;draw();
  }
  function chooseType(){dirty=false;open('Add service');modal.append(button('Single Adventure',()=>edit(null,'single')),button('Adventure Package',()=>edit(null,'package')));}
  function spots(){dirty=false;open('Manage adventure spots');modal.append(button('Add spot',()=>spotEditor()));for(const s of state.spots){const row=node('div',undefined,'ws-card');row.append(node('h3',s.details.name),node('p',s.details.city+' · '+s.details.area),button('Edit',()=>spotEditor(s)),button('Remove',async()=>{if(confirm('Remove this spot?')){await api('workspace-spot-delete',{id:s.id});await reload();spots();}}));modal.append(row);}}
  function spotEditor(s){dirty=false;open(s?'Edit spot':'Add spot');const f=node('form',undefined,'ws-form');f.onsubmit=e=>e.preventDefault();for(const [k,l] of [['name','Spot name'],['city','City'],['area','Area'],['map_link','Activity location (map link)'],['pickup','Pickup location (optional)']])input(f,k,l,k==='map_link'?'url':'text',s?.details[k]);f.append(button('Save spot',async()=>{await api('workspace-spot-save',{id:s?.id,details:Object.fromEntries(new FormData(f))});await reload();spots();}));modal.append(f);}
  async function upload(file,kind){if(file.size>8*1024*1024)throw Error('Files must be under 8 MB.');const content=await new Promise((resolve,reject)=>{const r=new FileReader();r.onload=()=>resolve(r.result.split(',')[1]);r.onerror=reject;r.readAsDataURL(file);});return api('workspace-upload',{kind,name:file.name,mime:file.type,content});}
  function business(values=state.profile,unsaved=false){dirty=unsaved;open('Business details');const f=node('form',undefined,'ws-form');f.onsubmit=e=>e.preventDefault();for(const [k,l] of [['business_name','Business name'],['legal_name','Legal name'],['contact_person','Contact person'],['phone','Phone'],['email','Email'],['address','Business address'],['gst','GST (if applicable)'],['pan','PAN (if applicable)']])input(f,k,l,k==='email'?'email':k==='phone'?'tel':'text',values[k]);f.append(button('Save business',async()=>{await api('workspace-profile',{details:Object.fromEntries(new FormData(f))});await reload();dirty=false;modal.close();}));modal.append(f,node('h3','Registration, licence, insurance and safety documents'));
    const files=input(modal,'documents','Upload private documents (PDF, JPG, PNG; 8 MB each)','file');files.multiple=true;files.accept='application/pdf,image/jpeg,image/png';modal.append(button('Upload documents',async()=>{if(!files.files.length)throw Error('Select documents to upload.');const values=Object.fromEntries(new FormData(f)),unsaved=dirty;for(const file of files.files)await upload(file,'document');await reload();business(values,unsaved);}));for(const doc of state.documents)modal.append(button(doc.name,async()=>{const r=await window.aidexFetch('/api/document/'+doc.id);if(!r.ok)throw Error('Document unavailable.');const u=URL.createObjectURL(await r.blob());const a=node('a');a.href=u;a.download=doc.name;a.click();setTimeout(()=>URL.revokeObjectURL(u),30000);}));}
  function edit(service,kind){
    dirty=false;
    const type=service?.type||kind;
    const details=service?.details||{};
    const title=type==='single'?'Single Adventure':'Adventure Package';
    open((service?'Edit ':'Add ')+title);
    const form=node('form',undefined,'ws-form');
    form.onsubmit=e=>e.preventDefault();
    modal.append(form);
    const name=input(form,'title','Name','text',details.title);
    name.maxLength=100;
    const rates=(details.variants||[]).map(v=>v.price).filter(v=>v!=null);
    const price=input(form,'price','Price per guest (₹)','number',details.price??(rates.length?Math.min(...rates):''));
    price.step='0.01';
    const days=['Monday','Tuesday','Wednesday','Thursday','Friday','Saturday','Sunday'];
    const schedule=[(details.operating_days||[]).map(i=>days[i]).join(', '),(details.times||[]).join(', ')].filter(Boolean).join(' at ');
    const availability=input(form,'availability','Availability','text',details.availability??schedule);
    availability.placeholder='e.g. Saturdays at 9 am, by reservation';
    const policy=input(form,'policy','Policy','textarea',details.policy);
    policy.placeholder='e.g. Changes allowed until 24 hours before departure';
    const photos=[...(details.photos||[])];
    const gallery=node('div',undefined,'ws-gallery');
    form.append(gallery);
    function drawPhotos(){
      gallery.replaceChildren();
      photos.forEach((url,index)=>{
        const img=node('img');img.src=url;img.alt='Listing photo '+(index+1);img.width=80;
        const tile=node('div');gallery.append(tile);tile.append(img,button('Remove photo '+(index+1),()=>{photos.splice(index,1);dirty=true;drawPhotos();}));
      });
    }
    drawPhotos();
    const files=input(form,'image_pack','Image pack (optional · JPG, PNG, WebP · 8 MB per photo)','file');
    files.multiple=true;files.accept='image/jpeg,image/png,image/webp';
    const uploaded=new Map();
    for(const field of [name,price,availability,policy])field.required=true;
    availability.maxLength=500;policy.maxLength=2000;
    async function save(publish){
      if(publish&&!form.reportValidity())return;
      if(!publish && service?.status==='published'&&!confirm('Save as draft and hide this listing from customers?'))return;
      const selected=[...files.files];
      if(photos.length+selected.length>60)throw Error('Choose at most 60 photos per listing.');
      const images=[...photos];
      for(const file of selected){
        if(!uploaded.has(file))uploaded.set(file,(await upload(file,'media')).url);
        images.push(uploaded.get(file));
      }
      await api('workspace-simple-save',{id:service?.id,type,submit:publish,details:{
        photos:images,title:name.value.trim(),price:price.value===''?null:Number(price.value),
        availability:availability.value.trim(),policy:policy.value.trim()
      }});
      dirty=false;view=type;modal.close();await reload();
      message.textContent=publish?'Service published.':'Draft saved.';
    }
    const actions=node('div',undefined,'ws-toolbar ws-footer');
    actions.append(button('Save draft',()=>save(false)),button('Publish listing',()=>save(true)));
    form.append(actions);name.focus();
  }
  function previewBody(parent,d,type){parent.append(node('h3',d.title||'Untitled'));for(const src of d.photos||[]){const img=node('img');img.src=src;img.alt=d.title||'Service photo';img.className='ws-preview';parent.append(img);}for(const [key,value] of Object.entries(d)){if(key==='photos'||key==='legacy'||key==='simple_listing')continue;const section=node('section');section.append(node('strong',key.replaceAll('_',' ')),node('p',Array.isArray(value)?value.map(x=>typeof x==='object'?Object.entries(x).map(([k,v])=>k.replaceAll('_',' ')+': '+v).join(' · '):String(x)).join('\n'):String(value??'')));parent.append(section);}}
  function preview(d,type){dirty=false;open('Service preview');previewBody(modal,d,type);}
  try{const r=await window.aidexFetch('/api/workspace');const w=await r.json();if(!r.ok||!w.vendor)return;vendor=w.vendor;await reload();}catch(e){root.append(node('p',e.message),button('Retry',()=>reload()));}
})();

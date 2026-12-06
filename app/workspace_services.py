"""SQLite-backed business profiles, spots and service workspaces."""
import base64
import copy
import json
import math
import re
import uuid
from datetime import datetime, timezone, date
from urllib.parse import urlsplit

STATUSES = ('draft', 'pending_review', 'published', 'paused', 'rejected')

def now():
    return datetime.now(timezone.utc).isoformat()

def initialize(db):
    db.executescript('''
    CREATE TABLE IF NOT EXISTS vendor_profiles(vendor TEXT PRIMARY KEY, details TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS vendor_spots(id TEXT PRIMARY KEY, vendor TEXT NOT NULL, details TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS vendor_services(id TEXT PRIMARY KEY, vendor TEXT NOT NULL, type TEXT NOT NULL, status TEXT NOT NULL, details TEXT NOT NULL, updated TEXT NOT NULL, deleted INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS package_items(package_id TEXT NOT NULL, position INTEGER NOT NULL, details TEXT NOT NULL, PRIMARY KEY(package_id,position));
    CREATE TABLE IF NOT EXISTS vendor_files(id TEXT PRIMARY KEY, vendor TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL, mime TEXT NOT NULL, content BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS booking_snapshots(booking TEXT PRIMARY KEY, details TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS vendor_services_owner ON vendor_services(vendor,deleted);
    CREATE INDEX IF NOT EXISTS vendor_spots_owner ON vendor_spots(vendor,deleted);
    ''')
    # Idempotent copy: original listings, inventory, memberships and bookings stay intact.
    for row in db.execute('SELECT * FROM business_listings').fetchall():
        if db.execute('SELECT 1 FROM vendor_services WHERE id=?',(row['id'],)).fetchone():
            continue
        old=json.loads(row['details']); sid='spot-'+row['id']
        spot=dict(name=old.get('meeting') or old['city'],city=old['city'],area='',map_link='',pickup='')
        db.execute('INSERT OR IGNORE INTO vendor_spots VALUES(?,?,?,0)',(sid,row['vendor'],json.dumps(spot)))
        detail=dict(title=old['name'],category=old['category'],spot_id=sid,about=old.get('description',''),duration_min=None,duration_max=None,legacy_duration=old.get('duration',''),photos=[],variants=[dict(name='Standard',price=old['price'],age_min=old['age'],age_max=None,weight_min=None,weight_max=None)],items=[],legacy=True)
        db.execute('INSERT INTO vendor_services VALUES(?,?,?,?,?,?,0)',(row['id'],row['vendor'],'single','published',json.dumps(detail),now()))
    # Prices are historical facts; legacy terms cannot be reconstructed retrospectively.
    for b in db.execute('SELECT id,total,guests FROM bookings').fetchall():
        db.execute('INSERT OR IGNORE INTO booking_snapshots VALUES(?,?)',(b['id'],json.dumps(dict(total=b['total'],guests=b['guests'],legacy_terms_unavailable=True))))

def text(value, limit=500, required=False):
    if not isinstance(value,str) or len(value.strip())>limit or (required and not value.strip()):
        raise ValueError('Enter valid text (maximum %s characters).'%limit)
    return value.strip()

def number(value, label, minimum=0, maximum=1000000):
    if type(value) not in (int,float) or not math.isfinite(value) or not minimum<=value<=maximum:
        raise ValueError('Enter a valid '+label+'.')
    return value

def url(value):
    if value and (not isinstance(value,str) or len(value)>2000 or urlsplit(value).scheme not in ('https','http') or not urlsplit(value).netloc):
        raise ValueError('Use a complete http or https link.')
    return value

def owned(db, table, vendor, ident):
    row=db.execute('SELECT * FROM '+table+' WHERE id=? AND vendor=? AND deleted=0',(ident,vendor)).fetchone()
    if not row: raise ValueError('This item is not available in your workspace.')
    return row

def profile(data, required=True):
    result={}
    for key in ('business_name','legal_name','contact_person','phone','email','address','gst','pan'):
        result[key]=text(data.get(key,''),80 if key=='business_name' else 500,required and key not in ('gst','pan'))
    if result['email'] and not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',result['email']): raise ValueError('Enter a valid business email.')
    if result['phone'] and not re.fullmatch(r'\+?[0-9 ()-]{7,25}',result['phone']): raise ValueError('Enter a valid phone number.')
    if '·' in result['business_name']: raise ValueError('Business name cannot contain ·.')
    return result

def save_profile(db,vendor,data):
    from vendor_desk import vendors
    value=profile(data)
    if any(k!=vendor and n.casefold()==value['business_name'].casefold() for k,n in vendors(db).items()): raise ValueError('Choose a distinct business name.')
    old=vendors(db).get(vendor,'')
    # Preserve general enquiry routing when a business is renamed.
    prefix=old+' · '
    db.execute('UPDATE tickets SET context=? || substr(context,?) WHERE product=\'\' AND substr(context,1,?)=?',(value['business_name']+' · ',len(prefix)+1,len(prefix),prefix))
    db.execute('UPDATE businesses SET name=? WHERE id=?',(value['business_name'],vendor))
    db.execute('INSERT INTO vendor_profiles VALUES(?,?) ON CONFLICT(vendor) DO UPDATE SET details=excluded.details',(vendor,json.dumps(value)))
    return value

def limits(item, submit):
    for key in ('age','weight'):
        lo,hi=item.get(key+'_min'),item.get(key+'_max')
        if lo is not None: number(lo,key+' minimum',0,300)
        if hi is not None: number(hi,key+' maximum',0,300)
        if submit and (lo is None or hi is None): raise ValueError('Supply age and weight limits for every variant or item.')
        if lo is not None and hi is not None and lo>hi: raise ValueError('Minimum '+key+' cannot exceed maximum.')

def validate(db,vendor,kind,d,submit,ident=None):
    if kind not in ('single','package'): raise ValueError('Choose Single Adventure or Adventure Package.')
    if not isinstance(d,dict): raise ValueError('Invalid service.')
    for key in ('media_description','title','category','about','medical','participant_rules','weather_policy','offer_text'):
        d[key]=text(d.get(key,''),5000,submit and key in ('title','category','about','medical','participant_rules','weather_policy'))
    for key in ('highlights','inclusions','exclusions','operating_days','times','blackouts','photos','variants','items'):
        if not isinstance(d.get(key,[]),list) or len(d.get(key,[]))>60: raise ValueError('Invalid '+key+'.')
        d.setdefault(key,[])
    for key in ('highlights','inclusions','exclusions'):
        d[key]=[text(v,1000,True) for v in d[key]]
    for key in ('duration_min','duration_max','taxes','advance_percent','cutoff_hours','free_cancel_hours','late_refund','no_show_refund','capacity'):
        if d.get(key) is not None: number(d[key],key,1 if key in ('duration_min','duration_max','capacity') else 0,100 if key in ('taxes','advance_percent','late_refund','no_show_refund') else 1000000)
        elif submit: raise ValueError('Complete '+key.replace('_',' ')+'.')
    if d.get('duration_min') is not None and d.get('duration_max') is not None and d['duration_min']>d['duration_max']: raise ValueError('Minimum duration cannot exceed maximum.')
    if d.get('capacity') is not None and int(d['capacity'])!=d['capacity']: raise ValueError('Capacity must be a whole number.')
    if type(d.get('waiver_required',False)) is not bool: raise ValueError('Choose a waiver requirement.')
    if any(type(v) is not int or v not in range(7) for v in d['operating_days']): raise ValueError('Choose operating days.')
    if any(not isinstance(v,str) or not re.fullmatch(r'(?:[01]\d|2[0-3]):[0-5]\d',v) for v in d['times']): raise ValueError('Enter valid time slots.')
    for v in d['blackouts']: date.fromisoformat(v)
    if submit and (not d['operating_days'] or not d['times']): raise ValueError('Set operating days and time slots.')
    if d.get('offer_text'):
        expiry=date.fromisoformat(d.get('offer_expiry',''))
        if expiry<=date.today(): raise ValueError('Offer expiry must be in the future.')
    for media in d['photos']+[d.get('video','')]:
        if media.startswith('/api/media/'):
            f=db.execute('SELECT 1 FROM vendor_files WHERE id=? AND vendor=? AND kind=\'media\'',(media.split('/')[-1],vendor)).fetchone()
            if not f: raise ValueError('Choose your own uploaded media.')
        else: url(media)
    if submit and not d['photos']: raise ValueError('Add at least one photo.')
    if kind=='single':
        if d.get('spot_id'): owned(db,'vendor_spots',vendor,d['spot_id'])
        elif submit: raise ValueError('Choose an adventure spot.')
        if submit and not d['variants']: raise ValueError('Add at least one variant.')
        for v in d['variants']:
            text(v.get('name',''),100,submit); limits(v,submit)
            if v.get('price') is not None: number(v['price'],'variant price',0.01)
            elif submit: raise ValueError('Set every variant price.')
    else:
        if d.get('price') is not None: number(d['price'],'package price',0.01)
        elif submit: raise ValueError('Set a package price.')
        if submit and len(d['items'])<2: raise ValueError('A package requires at least two activities.')
        for item in d['items']:
            text(item.get('name',''),100,submit); limits(item,submit)
            if item.get('spot_id'): owned(db,'vendor_spots',vendor,item['spot_id'])
            elif submit: raise ValueError('Choose a spot for every package item.')
            if item.get('duration') is not None: number(item['duration'],'item duration',1)
            elif submit: raise ValueError('Supply each item duration.')
            if item.get('linked_service_id'):
                linked=owned(db,'vendor_services',vendor,item['linked_service_id'])
                if linked['type']!='single': raise ValueError('Link only single adventures.')
    return d

def simple_fields(data, publish):
    if not isinstance(data, dict):
        raise ValueError('Invalid listing.')
    fields = {}
    for key,limit in [('title',100), ('availability',500), ('policy',2000)]:
        fields[key] = text(data.get(key,''),limit,publish)
    price = data.get('price')
    if price is None and publish:
        raise ValueError('Enter a price per guest.')
    fields['price'] = None if price is None else number(price,'price',0.01)
    return fields

def unpack(row):
    result=dict(row); result['details']=json.loads(result['details']); return result

def handle(db,vendor,data):
    action=data['action']
    if action=='workspace-state':
        from vendor_desk import vendors
        p=db.execute('SELECT details FROM vendor_profiles WHERE vendor=?',(vendor,)).fetchone()
        return dict(profile=json.loads(p[0]) if p else dict(business_name=vendors(db)[vendor]),spots=[unpack(r) for r in db.execute('SELECT * FROM vendor_spots WHERE vendor=? AND deleted=0',(vendor,))],services=[unpack(r) for r in db.execute('SELECT * FROM vendor_services WHERE vendor=? AND deleted=0 ORDER BY updated DESC',(vendor,))],documents=[dict(r) for r in db.execute("SELECT id,name,mime FROM vendor_files WHERE vendor=? AND kind='document'",(vendor,))])
    if action=='workspace-profile': return dict(profile=save_profile(db,vendor,data['details']))
    if action=='workspace-upload':
        kind=data.get('kind'); mime=data.get('mime'); name=text(data.get('name',''),200,True)
        permitted={'media':('image/jpeg','image/png','image/webp','video/mp4','video/webm'),'document':('application/pdf','image/jpeg','image/png')}
        if mime not in permitted.get(kind,()): raise ValueError('Unsupported file format.')
        try: content=base64.b64decode(data.get('content',''),validate=True)
        except Exception: raise ValueError('Invalid file.')
        if not 0<len(content)<=8*1024*1024: raise ValueError('File must be under 8 MB.')
        signatures={'image/jpeg':content.startswith(b'\xff\xd8\xff'),'image/png':content.startswith(b'\x89PNG\r\n\x1a\n'),'image/webp':content.startswith(b'RIFF') and content[8:12]==b'WEBP','application/pdf':content.startswith(b'%PDF-'),'video/mp4':content[4:8]==b'ftyp','video/webm':content.startswith(b'\x1aE\xdf\xa3')}
        if not signatures.get(mime): raise ValueError('File content does not match its format.')
        ident=uuid.uuid4().hex
        db.execute('INSERT INTO vendor_files VALUES(?,?,?,?,?,?)',(ident,vendor,kind,name,mime,content))
        return dict(id=ident,url='/api/media/'+ident)
    if action=='workspace-spot-save':
        ident=data.get('id') or 'spot-'+uuid.uuid4().hex
        if data.get('id'): owned(db,'vendor_spots',vendor,ident)
        d=data['details']; value={k:text(d.get(k,''),500,k in ('name','city','area','map_link')) for k in ('name','city','area','map_link','pickup')}; url(value['map_link'])
        db.execute('INSERT INTO vendor_spots VALUES(?,?,?,0) ON CONFLICT(id) DO UPDATE SET details=excluded.details',(ident,vendor,json.dumps(value)))
        return dict(id=ident)
    if action=='workspace-spot-delete':
        owned(db,'vendor_spots',vendor,data['id'])
        for r in db.execute('SELECT details FROM vendor_services WHERE vendor=? AND deleted=0',(vendor,)):
            d=json.loads(r[0])
            if d.get('spot_id')==data['id'] or any(i.get('spot_id')==data['id'] for i in d.get('items',[])): raise ValueError('This spot is used by a service. Update that service first.')
        db.execute('UPDATE vendor_spots SET deleted=1 WHERE id=? AND vendor=?',(data['id'],vendor)); return dict(ok=True)
    ident=data.get('id')
    row=owned(db,'vendor_services',vendor,ident) if ident else None
    if action=='workspace-simple-save':
        kind=data.get('type')
        if kind not in ('single','package') or (row and kind!=row['type']):
            raise ValueError('Choose a valid listing type.')
        publish=data.get('submit') is True
        details=json.loads(row['details']) if row else {}
        details.update(simple_fields(data.get('details'),publish))
        if 'photos' in data['details']:
            photos=data['details']['photos']
            if not isinstance(photos,list) or len(photos)>60: raise ValueError('Invalid image pack.')
            for photo in photos:
                if not isinstance(photo,str): raise ValueError('Invalid photo.')
                if photo.startswith('/api/media/'):
                    if not db.execute("SELECT 1 FROM vendor_files WHERE id=? AND vendor=? AND kind='media' AND mime LIKE 'image/%'",(photo[11:],vendor)).fetchone(): raise ValueError('Choose your own uploaded photos.')
                else: url(photo)
            details['photos']=photos
        details.update(simple_listing=True,legacy=False)
        ident=ident or 'service-'+uuid.uuid4().hex
        status='published' if publish else 'draft'
        db.execute('INSERT INTO vendor_services VALUES(?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET status=excluded.status,details=excluded.details,updated=excluded.updated',(ident,vendor,kind,status,json.dumps(details),now()))
        return dict(id=ident,status=status)
    if action=='workspace-service-save':
        submit=data.get('submit') is True; kind=data.get('type'); details=validate(db,vendor,kind,copy.deepcopy(data['details']),submit,ident)
        details.pop('legacy',None)
        details.pop('legacy_duration',None)
        ident=ident or 'service-'+uuid.uuid4().hex
        # Saving changes to a live service as draft removes it from discovery explicitly.
        status='published' if submit else 'draft'
        db.execute('INSERT INTO vendor_services VALUES(?,?,?,?,?,?,0) ON CONFLICT(id) DO UPDATE SET type=excluded.type,status=excluded.status,details=excluded.details,updated=excluded.updated',(ident,vendor,kind,status,json.dumps(details),now()))
        db.execute('DELETE FROM package_items WHERE package_id=?',(ident,))
        for order,item in enumerate(details.get('items',[]) if kind=='package' else []):
            db.execute('INSERT INTO package_items VALUES(?,?,?)',(ident,order,json.dumps(item)))
        return dict(id=ident,status=status)
    if not row: raise ValueError('Select a service.')
    if action=='workspace-service-duplicate':
        d=json.loads(row['details']); d['title']=d.get('title','')+' (copy)'
        return handle(db,vendor,dict(action='workspace-service-save',type=row['type'],details=d))
    if action=='workspace-service-delete':
        for other in db.execute('SELECT details FROM vendor_services WHERE vendor=? AND deleted=0 AND type=\'package\'',(vendor,)):
            if any(i.get('linked_service_id')==ident for i in json.loads(other[0]).get('items',[])): raise ValueError('A package links to this service. Remove that link first.')
        db.execute('UPDATE vendor_services SET deleted=1,updated=? WHERE id=? AND vendor=?',(now(),ident,vendor))
    elif action=='workspace-service-status':
        target=data.get('status')
        if target not in ('paused','published'): raise ValueError('Choose Pause or Activate.')
        if target=='published':
            details=json.loads(row['details'])
            if details.get('simple_listing'): simple_fields(details,True)
            else: validate(db,vendor,row['type'],details,True,ident)
        db.execute('UPDATE vendor_services SET status=?,updated=? WHERE id=? AND vendor=?',(target,now(),ident,vendor))
    else: raise ValueError('Unknown workspace action.')
    return dict(ok=True)

def products(db, include_hidden=False):
    result={}
    for r in db.execute('SELECT * FROM vendor_services'):
        if not include_hidden and (r['deleted'] or r['status']!='published'): continue
        d=json.loads(r['details']); spots=[d.get('spot_id')] if r['type']=='single' else [i.get('spot_id') for i in d.get('items',[])]
        locations=[json.loads(x[0]) for sid in spots if (x:=db.execute('SELECT details FROM vendor_spots WHERE id=?',(sid,)).fetchone())]
        variants=d.get('variants',[]) if r['type']=='single' else d.get('items',[])
        price=min((v.get('price') or 0 for v in variants),default=0) if r['type']=='single' else d.get('price',0)
        if d.get('simple_listing'): price=d.get('price')
        result[r['id']]=dict(id=r['id'],name=d.get('title','Untitled'),category=d.get('category','Adventure'),city=', '.join(dict.fromkeys(s['city'] for s in locations)),meeting=locations[0]['name'] if locations else '',image='bungee',photo=(d.get('photos') or [''])[0],price=price or 0,age=max((v.get('age_min') or 0 for v in variants),default=0),duration=d.get('legacy_duration') or str(d.get('duration_min') or '')+'–'+str(d.get('duration_max') or '')+' minutes',description=d.get('about',''),service_type=r['type'],service_details=d,status=r['status'],deleted=bool(r['deleted']))
    return result

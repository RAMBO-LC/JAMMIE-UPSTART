"""Import fictional vendor query fixtures into an initialized demo database.

UIDs must be obtained from the intended Firebase accounts, never inferred from
unverified email addresses. Existing rows are preserved on repeated imports.
"""
import json
from pathlib import Path
from datetime import datetime, timezone

FIXTURE = Path(__file__).with_name('vendor_demo_queries.json')
SERVICES = {
    'service-ddea9d525f1f414ca9fb06529f387be7': ('Sunrise balloon flight', 'Hot Air Balloon', 12500, 5, '60 minutes'),
    'service-9f426985ef4b4146a41de6e4047f3ab7': ('Rafting 26 km', 'Rafting', 2000, None, '5 hours'),
    'service-d5b27e34304c47669b58930b36a2b89d': ('Rafting 16 km (Grade III)', 'Rafting', 1200, None, '3 hours'),
    'service-7e7ba14cee7b4343bb4f2cfab03c025d': ('Tandem skydive (10,000 ft)', 'Skydiving', 26000, 18, 'Half day including briefing'),
}


def seed(db, account_uids):
    fixture = json.loads(FIXTURE.read_text(encoding='utf-8'))
    if set(account_uids) != {v['name'] for v in fixture['vendors']} or len(set(account_uids.values())) != 3 or not all(account_uids.values()):
        raise ValueError('Provide a distinct Firebase UID for each vendor.')
    for vendor in fixture['vendors']:
        vid, name, uid = vendor['id'], vendor['name'], account_uids[vendor['name']]
        existing = db.execute('SELECT id,owner_uid FROM businesses WHERE id=? OR owner_uid=?', (vid, uid)).fetchall()
        if any(row[0] != vid or row[1] != uid for row in existing):
            raise ValueError('A vendor or Firebase account is already linked elsewhere.')
        member = db.execute('SELECT vendor FROM operator_members WHERE uid=?', (uid,)).fetchone()
        if member and member[0] != vid:
            raise ValueError('A Firebase account already belongs to another workspace.')
        db.execute('INSERT OR IGNORE INTO businesses(id,name,owner_uid) VALUES(?,?,?)', (vid,name,uid))
        db.execute('INSERT OR IGNORE INTO operator_members(uid,vendor) VALUES(?,?)', (uid,vid))
        db.execute('INSERT OR IGNORE INTO desk_settings(vendor,handoff_owner) VALUES(?,?)', (vid,name+' desk'))
        db.execute('INSERT OR IGNORE INTO bot_profiles(vendor,name,greeting) VALUES(?,?,?)', (vid,name+' guide','Welcome to '+name+'. How can we help?'))
        products = {q['product'] for q in vendor['published_queries'] + vendor['unanswered_examples'] if q['product']}
        for product in products:
            title,category,price,age,duration = SERVICES[product]
            existing = db.execute('SELECT vendor FROM vendor_services WHERE id=?', (product,)).fetchone()
            if existing and existing[0] != vid:
                raise ValueError('A service belongs to another vendor.')
            details = dict(title=title,category=category,about='Fictional demonstration service.',photos=[],variants=[dict(name='Standard',price=price,age_min=age)],items=[],legacy_duration=duration)
            db.execute('INSERT OR IGNORE INTO vendor_services(id,vendor,type,status,details,updated,deleted) VALUES(?,?,?,?,?,?,0)', (product,vid,'single','published',json.dumps(details),datetime.now(timezone.utc).isoformat()))
        for q in vendor['published_queries']:
            db.execute('INSERT OR IGNORE INTO answers(id,vendor,product,question,variants,answer,active,kind) VALUES(?,?,?,?,?,?,?,?)', (q['id'],vid,q['product'],q['question'],q['variants'],q['answer'],q['active'],q['kind']))
        for index, q in enumerate(vendor['unanswered_examples']):
            ident = 'fixture-'+vid+'-'+str(index)
            visitor = 'fixture-traveller-'+vid+'-'+str(index)
            db.execute('INSERT OR IGNORE INTO asked(vendor,product,question,hits,answered_hits,missed_hits) VALUES(?,?,?,1,0,1)', (vid,q['product'],q['question']))
            db.execute('INSERT OR IGNORE INTO tickets(id,visitor,product,question,context,status,hold,query_ref,assignee,reason) VALUES(?,?,?,?,?,\'Open\',0,?,?,?)', (ident,visitor,q['product'],q['question'],name+' · Fictional demo enquiry',ident,name+' desk','Operator review'))

import copy
import json
import os
import tempfile
import unittest
from datetime import date,timedelta

os.environ['AIDEX_MODE']='demo'
import server
import workspace_services as ws
import operator_access

class WorkspaceTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory();server.DB=server.Path(self.tmp.name)/'test.sqlite3';server.initialize();self.db=server.connection()
        self.claims={'uid':'owner-1','email':'owner@example.test'}
        self.profile=dict(business_name='Test business',legal_name='Test Ltd',contact_person='Test person',phone='1234567890',email='owner@example.test',address='Test address',gst='',pan='')
        with self.db:self.vendor=operator_access.register(self.db,self.claims,self.profile,server.CATALOG,server.clean)
        with self.db:self.spot=ws.handle(self.db,self.vendor,dict(action='workspace-spot-save',details=dict(name='River',city='Pune',area='North',map_link='https://example.test/map',pickup='')))['id']
        self.detail=dict(title='Jump',category='Bungee',spot_id=self.spot,about='Test only',photos=['https://example.test/photo.jpg'],video='',highlights=['Jump'],duration_min=30,duration_max=60,taxes=18,advance_percent=20,inclusions=['Gear'],exclusions=['Travel'],offer_text='',medical='Operator review',participant_rules='Follow instructions',waiver_required=True,operating_days=[0,1],times=['09:00'],capacity=10,blackouts=[],cutoff_hours=24,free_cancel_hours=48,late_refund=50,no_show_refund=0,weather_policy='Reschedule',variants=[dict(name='117m',price=100,age_min=18,age_max=65,weight_min=40,weight_max=100)],items=[])
    def tearDown(self):self.db.close();self.tmp.cleanup()
    def save(self,d=None,kind='single',submit=True,ident=None):
        with self.db:return ws.handle(self.db,self.vendor,dict(action='workspace-service-save',type=kind,details=d if d is not None else copy.deepcopy(self.detail),submit=submit,id=ident))
    def test_business_only_and_reentry(self):
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM vendor_services').fetchone()[0],0)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM business_listings').fetchone()[0],0)
        self.assertEqual(operator_access.register(self.db,self.claims,{},server.CATALOG,server.clean),self.vendor)
    def test_multiple_services_and_persistence(self):
        first=self.save();self.save();d=copy.deepcopy(self.detail);d['title']='Changed';self.save(d,ident=first['id'])
        fresh=server.connection();self.assertEqual(len(ws.handle(fresh,self.vendor,{'action':'workspace-state'})['services']),2);fresh.close()
        self.assertEqual(json.loads(self.db.execute('SELECT details FROM vendor_services WHERE id=?',(first['id'],)).fetchone()[0])['title'],'Changed')
    def test_draft_incomplete_and_hidden(self):
        r=self.save({},submit=False);self.assertNotIn(r['id'],ws.products(self.db))
    def test_package_minimum_and_spots(self):
        d=copy.deepcopy(self.detail);d['price']=150;d['items']=[dict(name='Jump',spot_id=self.spot,duration=30,age_min=18,age_max=65,weight_min=40,weight_max=100)]
        with self.assertRaisesRegex(ValueError,'two'):self.save(d,'package')
        d['items'].append(dict(d['items'][0],name='Swing'));r=self.save(d,'package');self.assertEqual(self.db.execute('SELECT COUNT(*) FROM package_items WHERE package_id=?',(r['id'],)).fetchone()[0],2)
    def test_ownership(self):
        r=self.save()
        for action in ['workspace-service-delete','workspace-service-status','workspace-service-duplicate']:
            with self.assertRaises(ValueError):ws.handle(self.db,'another-vendor',dict(action=action,id=r['id'],status='paused'))
        d=copy.deepcopy(self.detail)
        with self.assertRaises(ValueError):ws.validate(self.db,'another-vendor','single',d,True)
        self.assertEqual(ws.handle(self.db,'ridge',dict(action='workspace-state'))['services'],[])
    def test_used_spot_and_soft_delete(self):
        r=self.save()
        with self.assertRaises(ValueError):ws.handle(self.db,self.vendor,dict(action='workspace-spot-delete',id=self.spot))
        ws.handle(self.db,self.vendor,dict(action='workspace-service-delete',id=r['id']))
        self.assertEqual(self.db.execute('SELECT deleted FROM vendor_services WHERE id=?',(r['id'],)).fetchone()[0],1)
        self.assertNotIn(r['id'],ws.products(self.db))
    def test_validation(self):
        for field,value in [('duration_max',1),('capacity',0),('advance_percent',101),('offer_text','Sale')]:
            d=copy.deepcopy(self.detail);d[field]=value
            with self.assertRaises(ValueError):self.save(d)
        d=copy.deepcopy(self.detail);d['variants'][0]['price']=0
        with self.assertRaises(ValueError):self.save(d)
    def test_migration_preserves_legacy(self):
        original=dict(id='old',name='Old listing',city='Pune',meeting='Gate',description='Legacy',category='Bungee',price=100,age=18,duration='30 minutes')
        self.db.execute('INSERT INTO business_listings VALUES(?,?,?)',('old',self.vendor,json.dumps(original)));self.db.commit();ws.initialize(self.db);ws.initialize(self.db)
        self.assertEqual(json.loads(self.db.execute("SELECT details FROM business_listings WHERE id='old'").fetchone()[0]),original)
        self.assertEqual(self.db.execute("SELECT COUNT(*) FROM vendor_services WHERE id='old'").fetchone()[0],1)
    def test_duplicate_pause_and_media_ownership(self):
        first=self.save()
        duplicate=ws.handle(self.db,self.vendor,dict(action='workspace-service-duplicate',id=first['id']))
        self.assertNotEqual(first['id'],duplicate['id'])
        self.assertEqual(duplicate['status'],'draft')
        ws.handle(self.db,self.vendor,dict(action='workspace-service-status',id=first['id'],status='paused'))
        self.assertNotIn(first['id'],ws.products(self.db))
        import base64
        result=ws.handle(self.db,self.vendor,dict(action='workspace-upload',kind='document',name='test.pdf',mime='application/pdf',content=base64.b64encode(b'%PDF-1.4 test').decode()))
        d=copy.deepcopy(self.detail);d['photos']=['/api/media/'+result['id']]
        with self.assertRaises(ValueError):self.save(d)
    def test_http_ownership(self):
        import threading
        from http.server import ThreadingHTTPServer
        from urllib.request import Request,urlopen
        from urllib.error import HTTPError
        r=self.save();previous=server.MODE;key=server.GATEWAY_KEY
        server.MODE='gateway';server.GATEWAY_KEY='test-key'
        http=ThreadingHTTPServer(('127.0.0.1',0),server.Handler)
        thread=threading.Thread(target=http.serve_forever,daemon=True);thread.start()
        try:
            payload=json.dumps(dict(action='workspace-service-delete',vendor=self.vendor,id=r['id'])).encode()
            request=Request('http://127.0.0.1:'+str(http.server_port)+'/api/action',data=payload,headers={'Content-Type':'application/json','X-Aidex-Gateway-Key':'test-key','X-Aidex-Operator':'ridge','X-Aidex-Visitor':'test'})
            with self.assertRaises(HTTPError) as caught:urlopen(request)
            self.assertEqual(caught.exception.code,403)
        finally:
            http.shutdown();http.server_close();thread.join();server.MODE=previous;server.GATEWAY_KEY=key
    def test_booking_snapshot(self):
        slot=self.db.execute("SELECT id FROM slots WHERE product='raft' LIMIT 1").fetchone()[0]
        server.change(self.db,dict(action='book',reference='booking-1',slot=slot,guests=1,age=30),'traveller')
        before=self.db.execute("SELECT details FROM booking_snapshots WHERE booking='booking-1'").fetchone()[0]
        self.db.execute("INSERT INTO activity_rules(product,age,meeting) VALUES('raft',21,'Changed')")
        self.assertEqual(self.db.execute("SELECT details FROM booking_snapshots WHERE booking='booking-1'").fetchone()[0],before)

if __name__=='__main__':unittest.main()

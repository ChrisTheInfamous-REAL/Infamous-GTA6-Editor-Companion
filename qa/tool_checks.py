"""The apply-now tools and Save edits keep each other's changes, and Restore undoes both."""
import shutil,sys,tempfile,unittest
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ENGINE=ROOT/'src'/'infamous'/'engine'
sys.path[:0]=[str(ENGINE),str(ENGINE/'workers'),str(ENGINE.parent/'vendor')]
import app,money,savedit,tabextras

def dry_land(data):
    for d in tabextras.search_teleports(limit=200)['items']:
        try:
            tabextras.apply_teleport(data,d['x'],d['y'],d['z'],'test');return d['x'],d['y'],d['z']
        except tabextras.TabExtrasError:pass
    raise AssertionError('no destination accepted')

SAVE=ROOT.parent/'artifacts'/'editor-preview'/'demo_SARC0000'


@unittest.skipUnless(SAVE.is_file(),'needs the workspace demo save')
class ToolSaveTests(unittest.TestCase):
    def setUp(self):
        self.dir=Path(tempfile.mkdtemp())
        self.addCleanup(shutil.rmtree,self.dir,True)
        (self.dir/'slot').mkdir()
        self.original=SAVE.read_bytes()
        (self.dir/'slot'/'SARC0000').write_bytes(self.original)
        self.slot={'file':'SARC0000','inner':'SARC0000','dir':str(self.dir/'slot'),'applied':None,'modified':False,'changes':[]}
        before=dict(app.STATE)
        self.addCleanup(lambda:(app.STATE.clear(),app.STATE.update(before)))
        app.STATE.update(session=str(self.dir),localEdit=True,slots=[self.slot])
        for name in ('record_recent_slot','enc_refresh'):
            old=getattr(app,name);setattr(app,name,lambda *a,**k:None);self.addCleanup(setattr,app,name,old)

    def money_edit(self):
        x=next(i for i in money.scan(self.original)['items'] if i['kind']=='bank')
        return {'money':[{'inv':x['inv'],'idx':x['idx'],'value':x['value'],'newValue':x['value']-1,'kind':x['kind']}]}

    def teleport(self):
        return app._tabextras_mut_save('SARC0000','Teleport',lambda raw:tabextras.apply_teleport(raw,*dry_land(self.original),'test'))

    def latest(self):
        return (self.dir/'edited'/'SARC0000').read_bytes()

    def expected(self,edits):
        moved=tabextras.apply_teleport(self.original,*dry_land(self.original),'test')[0]
        return money.repad(savedit.apply(moved,edits)[0])

    def test_tool_then_save_edits_keeps_both(self):
        edits=self.money_edit()
        self.teleport()
        app.patch_prepare('SARC0000',edits)
        self.assertEqual(self.latest(),self.expected(edits))

    def test_save_edits_then_tool_then_save_again(self):
        edits=self.money_edit()
        app.patch_prepare('SARC0000',edits)
        self.teleport()
        self.assertEqual(self.latest(),self.expected(edits))
        app.patch_prepare('SARC0000',edits)                       # was save_stale_item after a tool
        self.assertEqual(self.latest(),self.expected(edits))
        self.assertIn('Teleport',str(self.slot['changes']))
        self.assertEqual(app._pristine(self.slot).read_bytes(),self.original)

    def test_ps5_session_hands_the_tool_result_to_send(self):
        app.STATE.update(localEdit=False)
        sent=[]
        for name,fake in (('start_job',lambda kind,fn:fn()),('stage',lambda *a:None),('date_edited',lambda *a:None),
                          ('patch_finish',lambda ready:sent.append((ready['mod']/'SARC0000').read_bytes()))):
            old=getattr(app,name);setattr(app,name,fake);self.addCleanup(setattr,app,name,old)
        self.teleport()
        self.assertEqual(sent,[tabextras.apply_teleport(self.original,*dry_land(self.original),'test')[0]])


if __name__=='__main__':
    unittest.main()

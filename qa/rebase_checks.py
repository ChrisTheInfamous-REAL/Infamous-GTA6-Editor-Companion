#!/usr/bin/env python3
"""After a save that adds or moves cars, the saved file is the working copy: the added car can be modified and moved
in the next save, and Undo puts the save as it was opened back (app.py GARAGE_STRUCTURE)."""
import sys,tempfile,unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'src'/'infamous'/'engine'))
import app,garage

FIXTURES=sorted((ROOT.parent/'attached_assets').glob('SARC0000*'))


@unittest.skipUnless(FIXTURES,'No SARC0000 save fixture available')
class RebaseTests(unittest.TestCase):
    def test_add_then_move_to_another_garage_then_undo(self):
        original=FIXTURES[-1].read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)/'dec'/'sdimg_SAVEDATASARC0000';folder.mkdir(parents=True)
            (folder/'SARC0000').write_bytes(original)
            slot=app.read_slot(folder.name,folder,standalone=True)
            app.STATE.update(localEdit=True,session=tmp,slots=[slot],encrypted=None)
            app.record_recent_slot=lambda *a,**k:None
            read=lambda:garage.read(app.slot_bytes(slot))
            def save(edit):
                app.patch_prepare(slot['file'],app.patch_edits({'garage':dict(edit,experimental=True)}))

            before=read()
            free=[s for s in before['spots'] if s['free'] and not s['ambient']]
            model=next(m['model'] for m in before['catalogue'] if m.get('donor') and m['class'] in ('Sports','Super'))
            save({'add':[{'spot':free[0]['id'],'model':model,'record':'donor'}]})
            self.assertIsNone(slot['applied'])
            car=next(v for v in read()['vehicles'] if v.get('spotId')==free[0]['id'])
            self.assertTrue(car['moveEdit'] and car['modEdit'])

            other=next(s for s in free if s['property']!=free[0]['property'])
            save({'moves':[{'key':car['key'],'to':other['id']}]})
            after=read()['vehicles']
            self.assertEqual(len(after),len(before['vehicles'])+1)
            self.assertEqual(next(v for v in after if v['guid']==car['guid'])['spotId'],other['id'])
            self.assertGreaterEqual(len(slot['changes']),2)

            # and it can be modified: the saved output carries the change on the added, moved car
            save({'stance':[{'key':car['key'],'set':{'camber_front':5}}]})
            out=garage.read((Path(tmp)/'edited'/slot['inner']).read_bytes())['vehicles']
            moved=next(v for v in out if v['guid']==car['guid'])
            self.assertEqual((moved['spotId'],moved['stance']['camber_front']),(other['id'],5))

            app._unrebase(slot)
            self.assertEqual(app.slot_bytes(slot),original)

    def test_ps5_session_rebases_after_the_import(self):
        original=FIXTURES[-1].read_bytes()
        with tempfile.TemporaryDirectory() as tmp:
            folder=Path(tmp)/'dec'/'sdimg_SAVEDATASARC0000';folder.mkdir(parents=True)
            (folder/'SARC0000').write_bytes(original)
            slot=app.read_slot(folder.name,folder,standalone=True)
            app.STATE.update(localEdit=False,session=tmp,slots=[slot],encrypted=None)
            app.record_recent_slot=lambda *a,**k:None
            app.encrypt_and_import=lambda *a,**k:None
            app.sfo_fields=lambda path:{'_account':None,'SUBTITLE':'test'}
            free=next(s for s in garage.read(original)['spots'] if s['free'] and not s['ambient'])
            model=next(m['model'] for m in garage.read(original)['catalogue'] if m.get('donor') and m['class'] in ('Sports','Super'))
            ready=app.patch_prepare(slot['file'],app.patch_edits({'garage':{'add':[{'spot':free['id'],'model':model,'record':'donor'}]}}))
            self.assertEqual(app.slot_bytes(slot),original)          # nothing changes until the import succeeded
            app.patch_finish(ready)
            self.assertTrue(any(v.get('spotId')==free['id'] for v in garage.read(app.slot_bytes(slot))['vehicles']))
            self.assertIsNone(slot['applied'])
            self.assertEqual(app.saved_edits(Path(tmp),slot['file'])[0],{})
            app._unrebase(slot)
            self.assertEqual(app.slot_bytes(slot),original)


if __name__=='__main__':unittest.main()

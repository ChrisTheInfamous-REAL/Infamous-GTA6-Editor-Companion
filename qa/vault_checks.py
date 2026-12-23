"""Offline regression tests. Run from the source root with python -B qa/vault_checks.py."""
import json,sys,tempfile,unittest,zipfile,os
from pathlib import Path
ROOT_DIR=Path(__file__).resolve().parent.parent
SRC_DIR=ROOT_DIR/'src'
ENGINE_DIR=SRC_DIR/'infamous'/'engine'
sys.path.insert(0,str(SRC_DIR))
sys.path.insert(0,str(ENGINE_DIR))
import vault
import featurelib as fl
import guns
import consumables
import worldstate
class VaultTests(unittest.TestCase):
    def setUp(self):
        self.tmp=tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.base=Path(self.tmp.name)
        self.root=self.base/'vault'
        self.zip=self.base/'a.zip'
    def run_action(self,op,**args):return vault.run(self.root,dict(action=op,**args))
    def make(self,name,data=b'x'):
        with zipfile.ZipFile(self.zip,'w') as z:z.writestr(name,data)
        return self.run_action('import',paths=[self.zip])
    def test_paths(self):
        for p in ('../bad','bad/../../out','C:/windows','/home/m','//server/a','CON','data./f','a:b','a/z ','a\\..\\b','a/NUL.txt','a/PRN.txt','file\u202ecod.exe'):
            with self.subTest(p=p):
                with self.assertRaises(ValueError):self.make(p)
        self.assertEqual(self.run_action('list'),[])
    def test_duplicates(self):
        with zipfile.ZipFile(self.zip,'w') as z:z.writestr('a/b','a');z.writestr('A/B','b')
        with self.assertRaises(ValueError):self.run_action('import',paths=[self.zip])
    def test_links(self):
        zi=zipfile.ZipInfo('sym');zi.external_attr=0o120777<<16;zi.create_system=3
        with self.assertRaises(ValueError):self.make(zi,b'../bad')
    def test_bad_archive(self):
        self.zip.write_bytes(b'PK\x03\x04incomplete')
        with self.assertRaises(ValueError):self.run_action('import',paths=[self.zip])
    def test_size(self):
        old=vault.MAX_BYTES
        try:
            vault.MAX_BYTES=9
            with self.assertRaises(ValueError):self.make('big',b'A'*10)
        finally:vault.MAX_BYTES=old
    def test_duplicate_casefold(self):
        with zipfile.ZipFile(self.zip,'w') as z:z.writestr('e\u0301/x','a');z.writestr('é/x','b')
        with self.assertRaises(ValueError):self.run_action('import',paths=[self.zip])
    def test_preserve(self):
        with zipfile.ZipFile(self.zip,'w') as z:
            z.writestr('PPSA01547/sce_sys/pass.bin',b'side')
            z.writestr('PPSA01547/SARC0001',b'JSAVone')
        src=self.zip.read_bytes()
        d=self.run_action('import',paths=[self.zip]);new=self.base/'edit.bin';new.write_bytes(b'JSAVtwo')
        v=self.run_action('replace',id=d['id'],index=1,replacement=str(new))
        self.assertEqual(v['parent'],d['id'])
        out=self.base/'export.zip'
        self.run_action('export',id=v['id'],dest=str(out))
        with zipfile.ZipFile(out) as z:
            self.assertEqual(z.read('PPSA01547/SARC0001'),b'JSAVtwo')
            self.assertEqual(z.read('PPSA01547/sce_sys/pass.bin'),b'side')
        self.assertEqual(self.zip.read_bytes(),src)
        with self.assertRaises(ValueError):self.run_action('export',id=v['id'],dest=str(self.zip))
    def test_integrity(self):
        d=self.make('data',b'aaa')
        p=Path(self.run_action('path',id=d['id'],index=0));p.write_bytes(b'bbb')
        with self.assertRaises(ValueError):self.run_action('export',id=d['id'],index=0,dest=str(self.base/'out'))
        self.assertFalse((self.base/'out').exists())
    def test_folder(self):
        src=self.base/'PPSA01721';src.mkdir();(src/'SGTA50001').write_bytes(b'1234567')
        row=self.run_action('import',paths=[src])
        self.assertEqual(row['game'],'Grand Theft Auto V')
        v=self.run_action('edit',id=row['id'],index=0,offset=1,bytes=b'AB3456'.hex())
        self.assertEqual(self.run_action('read',id=v['id'],index=0,offset=0),b'1AB3456'.hex())
        self.assertEqual((src/'SGTA50001').read_bytes(),b'1234567')
    def test_unknown(self):
        row=self.make('folder/物語.opaque',bytes(range(255)))
        self.assertEqual(row['files'][0]['kind'],'Data')
        out=self.base/'new';self.run_action('export',id=row['id'],index=0,dest=str(out))
        self.assertEqual(out.read_bytes(),bytes(range(255)))
    def test_metadata(self):
        d=self.make('sce_sys/param.sfo',b'data')
        with self.assertRaises(ValueError):self.run_action('edit',id=d['id'],index=0,offset=0,bytes='01020304')
    def test_tampered_id(self):
        with self.assertRaises(ValueError):self.run_action('info',id='../data')


def _find_save_fixture(prefix='SARC0000'):
    env_path=os.environ.get('INFAMOUS_SAVE_FIXTURE')
    if env_path and prefix=='SARC0000':
        p=Path(env_path)
        if p.is_file():return p
    search_dirs=(
        ROOT_DIR/'qa'/'fixtures',
        ROOT_DIR/'fixtures',
        ROOT_DIR.parent/'attached_assets',
    )
    for d in search_dirs:
        if not d.is_dir():continue
        matches=sorted(p for p in d.glob(f'{prefix}*') if p.is_file())
        if matches:return matches[-1]
    return None


class ExperimentalLabRegressionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.fixture_path=_find_save_fixture('SARC0000')
        if cls.fixture_path is None:
            raise unittest.SkipTest('No SARC0000 save fixture available for experimental lab round-trip tests')
        cls.save_bytes=cls.fixture_path.read_bytes()
        cls.sarc0008_path=_find_save_fixture('SARC0008')
        cls.sarc0008_bytes=cls.sarc0008_path.read_bytes() if cls.sarc0008_path else None

    def _unfilled_pantry_save(self):
        """A main-slot save with room left in the pantry, so the max-stock edit has work to do."""
        for p in sorted((ROOT_DIR.parent/'attached_assets').glob('SARC0000*')):
            data=p.read_bytes()
            row=consumables.read(data)['pantry']['lucia']
            if row.get('available') and not row.get('allFull',True):return data
        self.skipTest('Every SARC0000 fixture already has a full pantry')

    def _assert_valid_save(self,data,check_sections=()):
        s=fl.Save(data)
        self.assertGreater(len(s.ents),0)
        for sec_hash in check_sections:
            if any(e[0]==sec_hash for e in s.ents):
                json.loads(s.text(sec_hash))
        return s

    def test_damage_modes_round_trip_and_idempotency(self):
        dm_before=guns.read(self.save_bytes)['damageModes']['characters']
        self.assertTrue(dm_before['lucia'],'Expected Lucia weapons in SARC0000 fixture')
        self.assertTrue(dm_before['jason'],'Expected Jason weapons in SARC0000 fixture')

        lucia_row=next((r for r in dm_before['lucia'] if r['current']!=0x2fee5748),dm_before['lucia'][0])
        jason_row=next((r for r in dm_before['jason'] if r['current']!=0x892b58a7),dm_before['jason'][0])
        lucia_target=0x2fee5748 if lucia_row['current']!=0x2fee5748 else 0x00000000
        jason_target=0x892b58a7 if jason_row['current']!=0x892b58a7 else 0x00000000

        edits=[
            {'owner':'lucia','guid':lucia_row['guid'],'mode':f'0x{lucia_target:08x}'},
            {'owner':'jason','guid':jason_row['guid'],'mode':jason_target},
        ]
        before_held=guns.held_weapons(self.save_bytes)
        out,log=guns.apply(self.save_bytes,{'damageModes':edits})
        self.assertNotEqual(out,self.save_bytes)
        dm_logs=[entry for entry in log if entry.get('step')=='damageModes']
        self.assertEqual(len(dm_logs),2)
        self._assert_valid_save(out,(guns.SEC,))
        guns.check_kept(before_held,guns.held_weapons(out),strict=True)

        dm_after=guns.read(out)['damageModes']['characters']
        lucia_after={r['guid']:r['current'] for r in dm_after['lucia']}
        jason_after={r['guid']:r['current'] for r in dm_after['jason']}
        self.assertEqual(lucia_after[lucia_row['guid']],lucia_target)
        self.assertEqual(jason_after[jason_row['guid']],jason_target)

        # Unedited weapons must keep their original DamageMode values
        for r in dm_before['lucia']:
            if r['guid']!=lucia_row['guid']:
                self.assertEqual(lucia_after[r['guid']],r['current'])
        for r in dm_before['jason']:
            if r['guid']!=jason_row['guid']:
                self.assertEqual(jason_after[r['guid']],r['current'])

        # Idempotency: re-applying identical DamageModes makes zero changes
        out2,log2=guns.apply(out,{'damageModes':edits})
        self.assertEqual(log2,[])
        self.assertEqual(out2,out)

        # Reject unverified DamageMode hash
        with self.assertRaises(fl.FeatureError) as ctx:
            guns.apply(out,{'damageModes':[{'owner':'lucia','guid':lucia_row['guid'],'mode':'0xdeadbeef'}]})
        self.assertEqual(str(ctx.exception),'bad_request')

    def test_safehouse_pantry_max_stock_round_trip_and_idempotency(self):
        self.save_bytes=self._unfilled_pantry_save()
        before=consumables.read(self.save_bytes)['pantry']
        self.assertTrue(before['lucia']['available'])
        self.assertFalse(before['lucia']['allFull'])
        before_held=guns.held_weapons(self.save_bytes)

        out,log=consumables.apply(self.save_bytes,{'pantry':{'lucia':True,'jason':True}})
        self.assertNotEqual(out,self.save_bytes)
        self.assertTrue(any(entry.get('step')=='pantry' and entry.get('character')=='lucia' for entry in log))
        self._assert_valid_save(out,(consumables.SEC,))
        guns.check_kept(before_held,guns.held_weapons(out),strict=True)

        after=consumables.read(out)['pantry']['lucia']
        self.assertTrue(after['allFull'])
        self.assertEqual(after['stocked'],len(consumables.PANTRY_ITEMS))
        self.assertEqual(after['full'],len(consumables.PANTRY_ITEMS))
        self.assertTrue(all(item['qty']==consumables.PANTRY_MAX for item in after['items']))

        # Idempotency: re-applying pantry max-stock makes zero changes
        out2,log2=consumables.apply(out,{'pantry':{'lucia':True,'jason':True}})
        self.assertEqual(log2,[])
        self.assertEqual(out2,out)

    def test_safehouse_pantry_partial_raise_and_append_on_sarc0008(self):
        if self.sarc0008_bytes is None:
            self.skipTest('No SARC0008 fixture available for partial pantry raise+append check')
        before=consumables.read(self.sarc0008_bytes)['pantry']['lucia']
        self.assertTrue(before['available'])
        self.assertGreater(before['stocked'],0)
        self.assertLess(before['stocked'],before['total'])

        out,log=consumables.apply(self.sarc0008_bytes,{'pantry':{'lucia':True}})
        pantry_log=next(entry for entry in log if entry.get('step')=='pantry' and entry.get('character')=='lucia')
        self.assertGreater(pantry_log['raised'],0)
        self.assertGreater(pantry_log['added'],0)
        self._assert_valid_save(out,(consumables.SEC,))
        after=consumables.read(out)['pantry']['lucia']
        self.assertTrue(after['allFull'])
        self.assertEqual(after['full'],after['total'])

        out2,log2=consumables.apply(out,{'pantry':{'lucia':True}})
        self.assertEqual(log2,[])
        self.assertEqual(out2,out)

    def _verify_worldstate_action(self,action_key,sections):
        before=worldstate.read(self.save_bytes)['actions'][action_key]
        self.assertTrue(before['available'],f'{action_key} should be available on SARC0000')
        self.assertGreater(before['pending'],0,f'{action_key} should have pending work on SARC0000')

        out,log=worldstate.apply(self.save_bytes,{action_key:True})
        self.assertNotEqual(out,self.save_bytes)
        self.assertEqual(len(log),1)
        self.assertEqual(log[0]['action'],action_key)
        self.assertEqual(log[0]['from'],before['pending'])
        self.assertEqual(log[0]['to'],0)
        self._assert_valid_save(out,sections)

        after=worldstate.read(out)['actions'][action_key]
        self.assertEqual(after['pending'],0)

        # Idempotency: re-applying an already completed action makes zero changes
        out2,log2=worldstate.apply(out,{action_key:True})
        self.assertEqual(log2,[])
        self.assertEqual(out2,out)

    def test_finish_gang_ops_round_trip_and_idempotency(self):
        self._verify_worldstate_action('finishGangOps',(worldstate.SEC_ENTERPRISES,))

    def test_finish_side_objectives_round_trip_and_idempotency(self):
        self._verify_worldstate_action('finishSideObjectives',(worldstate.SEC_SCRIPT_SIDE_OBJ,))

    def test_unlock_racing_series_round_trip_and_idempotency(self):
        self._verify_worldstate_action('unlockRacingSeries',(0x6df5d2cf,0x7f587594))

    def test_unlock_arcade_drone_flags_round_trip_and_idempotency(self):
        self._verify_worldstate_action('unlockArcadeDroneFlags',(0x6df5d2cf,0x7f587594))

    def test_combined_experimental_edits_round_trip_and_idempotency(self):
        self.save_bytes=self._unfilled_pantry_save()
        before_held=guns.held_weapons(self.save_bytes)
        dm_before=guns.read(self.save_bytes)['damageModes']['characters']
        lucia_row=next((r for r in dm_before['lucia'] if r['current']!=0x2fee5748),dm_before['lucia'][0])
        dm_edits=[{'owner':'lucia','guid':lucia_row['guid'],'mode':'0x2fee5748'}]
        ws_choice={
            'finishGangOps':True,
            'finishSideObjectives':True,
            'unlockRacingSeries':True,
            'unlockArcadeDroneFlags':True,
        }

        cur,log1=guns.apply(self.save_bytes,{'damageModes':dm_edits})
        self.assertTrue(log1)
        cur,log2=consumables.apply(cur,{'pantry':{'lucia':True,'jason':True}})
        self.assertTrue(log2)
        cur,log3=worldstate.apply(cur,ws_choice)
        self.assertEqual(len(log3),4)

        self._assert_valid_save(cur,(
            guns.SEC,
            worldstate.SEC_ENTERPRISES,
            worldstate.SEC_SCRIPT_SIDE_OBJ,
            0x6df5d2cf,
            0x7f587594,
        ))
        guns.check_kept(before_held,guns.held_weapons(cur),strict=True)

        # Verify all 6 edits persisted together
        dm_after={r['guid']:r['current'] for r in guns.read(cur)['damageModes']['characters']['lucia']}
        self.assertEqual(dm_after[lucia_row['guid']],0x2fee5748)
        self.assertTrue(consumables.read(cur)['pantry']['lucia']['allFull'])
        ws_after=worldstate.read(cur)['actions']
        for k in ws_choice:
            self.assertEqual(ws_after[k]['pending'],0)

        # Re-applying every edit on the combined output must be a strict no-op
        c1,l1=guns.apply(cur,{'damageModes':dm_edits})
        self.assertEqual(l1,[])
        self.assertEqual(c1,cur)
        c2,l2=consumables.apply(cur,{'pantry':{'lucia':True,'jason':True}})
        self.assertEqual(l2,[])
        self.assertEqual(c2,cur)
        c3,l3=worldstate.apply(cur,ws_choice)
        self.assertEqual(l3,[])
        self.assertEqual(c3,cur)


if __name__=='__main__':unittest.main()


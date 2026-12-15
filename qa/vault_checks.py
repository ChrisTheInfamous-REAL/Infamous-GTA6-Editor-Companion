"""Offline regression tests. Run from the source root with python -B qa/vault_checks.py."""
import sys,tempfile,unittest,zipfile,os
from pathlib import Path
sys.path.insert(0,str(Path(__file__).parent.parent/'src'))
import vault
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
if __name__=='__main__':unittest.main()


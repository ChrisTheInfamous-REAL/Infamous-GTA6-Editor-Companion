"""InfamousGTA6 Editor • local, versioned imports. GPL-3.0.
The engine never runs an imported file. Clients address stored entries by UUID and index.
"""
import hashlib, os, re, shutil, stat, sys, tempfile, uuid, json, zipfile
from datetime import datetime, timezone
from pathlib import Path
from unicodedata import normalize

MAX_FILES, MAX_BYTES, BLOCK = 4096, 2 * 1024**3, 1024**2
RESERVED = re.compile(r'(con|prn|aux|nul|conin\$|conout\$|(?:com|lpt)[0-9¹²³])(?:\.|$)',re.I)
TID = re.compile(r'(?:PPSA|CUSA)\d{5}',re.I)
TITLES = {}
def catalog():
    if TITLES: return TITLES
    for name in ('PS5','PS4'):
        with (Path(__file__).parent / 'data' / (name+'_Titles.tsv')).open(encoding='utf-8-sig') as f:
            for row in f:
                parts=row.split('\t')
                if len(parts)>2 and TID.match(parts[0]):
                    TITLES.setdefault(parts[0][:9], parts[2].strip())
    for key in ('PPSA01547','PPSA38500','PPSA29660'): TITLES[key]='Grand Theft Auto VI'
    return TITLES

def clean(name):
    name=normalize('NFC',name.replace('\\','/'))
    parts=name.split('/')
    if len(parts)>18 or len(name)>460 or any(not p or len(p)>180 or p[-1] in '. ' or RESERVED.match(p)
          or re.search(r'[\x00-\x1f:*?"<>|\u202a-\u202e\u2066-\u2069]',p) for p in parts):
        raise ValueError('Unsafe or unsupported path inside this selection. Check the folder names.')
    return name

def check_file(path):
    info=path.lstat()
    if stat.S_ISLNK(info.st_mode) or getattr(info,'st_file_attributes',0)&1024:
        raise ValueError('Links and junctions are not accepted. Choose a local copy.')
    if not (stat.S_ISDIR(info.st_mode) or stat.S_ISREG(info.st_mode)): raise ValueError('Choose regular files.')
    return info
def walk(root,prefix=''):
    for p in sorted(root.iterdir(), key=lambda p:p.name.casefold()):
        st=check_file(p)
        name=clean(prefix+p.name)
        if stat.S_ISDIR(st.st_mode): yield from walk(p,name+'/')
        else: yield name,p
def classify(name,head):
    base=name.rsplit('/',1)[-1].upper()
    if head[:4]==b'JSAV': return 'GTA VI'
    if head[:4]==b'ASAV': return 'GTA VI (ASAV)'
    if head[:4]==b'GFP5' or base.startswith('SDIMG_'):return 'Encrypted image'
    if base in ('PARAM.SFO','ICON0.PNG','KEYSTONE','SCE_ICON0PNG','CHIVES.JSON') or 'sce_sys/' in name.lower():return 'Metadata'
    if re.match(r'(?:SGTA5|SGTA500|SGTA5AUTO)',base):return 'GTA V slot'
    if re.match(r'^SARC\d{4}$',base):return 'Story slot'
    return 'Data'
def safe_id(s):
    if not re.fullmatch(r'[0-9a-f]{32}',str(s)): raise ValueError('Invalid backup ID.')
    return s
def read(root,key):
    folder=root/safe_id(key)
    check_file(folder)
    d=json.loads((folder/'info.json').read_text('utf8'))
    if d['id']!=key: raise ValueError('Mismatched backup.')
    return d
def target(root,d,x):
    if not isinstance(x,int) or not 0<=x<len(d['files']):raise ValueError('Select a file.')
    f=d['files'][x]
    folder=(root/safe_id(d['id'])/'files').resolve()
    p=folder/clean(f['path'])
    check_file(p)
    if not p.resolve().is_relative_to(folder) or p.stat().st_size!=f['size']: raise ValueError('The archive has changed.')
    with p.open('rb') as inp:
        if hashlib.file_digest(inp,'sha256').hexdigest()!=f['hash']: raise ValueError('Stored file failed verification. Import the original again.')
    return p

def ingest(root,paths,original=None,replace=None,title=None):
    if not paths: raise ValueError('Select a file or folder.')
    root.mkdir(parents=True,exist_ok=True)
    stage=Path(tempfile.mkdtemp(prefix='.adding-',dir=root))
    files,seen=[],set()
    total=0
    label=title or (paths[0].name if len(paths)==1 else f'{len(paths)} selected files')
    fmt='File'
    def write(rel,size,src):
        nonlocal total
        name=clean(rel)
        if name.casefold() in seen: raise ValueError('Duplicate paths. Import each save separately.')
        seen.add(name.casefold())
        if size<0 or size+total>MAX_BYTES or len(seen)>MAX_FILES: raise ValueError('The limit per selection is 2 GiB or 4,096 files.')
        if shutil.disk_usage(stage).free<size+32*BLOCK: raise ValueError('Free up some disk space before importing.')
        out=stage/'files'/name
        out.parent.mkdir(parents=True,exist_ok=True)
        h=hashlib.sha256()
        head=b''
        n=0
        with out.open('xb') as dest:
            while part:=src.read(BLOCK):
                n+=len(part)
                if n>size: raise ValueError('A file changed size during import.')
                if not head:head=part[:64]
                h.update(part)
                dest.write(part)
        if n!=size:raise ValueError('Incomplete file.')
        total+=n
        files.append(dict(path=name,kind=classify(name,head),size=n,hash=h.hexdigest()))
    def copy(rel,p):
        st=check_file(p)
        with p.open('rb') as src: write(rel,st.st_size,src)
    try:
        for p in paths:check_file(p)
        if original:
            fmt='Revision'
            if not isinstance(replace,int) or not 0<=replace<len(original['files']):raise ValueError('Choose the entry to replace.')
            for i,f in enumerate(original['files']):
                copy(f['path'],paths[0] if i==replace else target(root,original,i))
            label=original['name']
        elif len(paths)==1 and paths[0].is_file() and zipfile.is_zipfile(paths[0]):
            fmt='ZIP'
            with zipfile.ZipFile(paths[0]) as z:
                listing=z.infolist()
                if len(listing)>MAX_FILES*2: raise ValueError('Too many archive entries.')
                for zi in listing:
                    if '\0' in zi.orig_filename or zi.flag_bits&1: raise ValueError('Password-protected or invalid ZIP. Extract it first.')
                    if stat.S_IFMT(zi.external_attr>>16) not in (0,stat.S_IFREG,stat.S_IFDIR):raise ValueError('Archive links are not accepted.')
                    if zi.is_dir(): clean(zi.filename[:-1]);continue
                    name=clean(zi.filename)
                    if zi.file_size>32*BLOCK and zi.file_size>max(1,zi.compress_size)*800: raise ValueError('Unusual ZIP compression. Check the source and choose an extracted folder.')
                    with z.open(zi) as src:write(name,zi.file_size,src)
        else:
            for p in paths:
                if p.is_dir():
                    fmt='Folder'
                    for name,f in walk(p):copy((p.name+'/' if len(paths)>1 else '')+name,f)
                elif p.suffix.lower()=='.zip' and len(paths)==1:raise ValueError('Invalid ZIP file. Try the original folder.')
                else:copy(p.name,p)
            if len(paths)>1:fmt='Batch'
        if not files: raise ValueError('This selection is empty.')
        kinds={f['kind'] for f in files}
        ids=sorted(set(TID.findall((' '.join([label]+[f['path'] for f in files])).upper())))
        titleId=ids[0] if len(ids)==1 else ''
        game=catalog().get(titleId,'') if titleId else ''
        if not game: game='Grand Theft Auto VI' if ('GTA VI' in kinds or 'GTA VI (ASAV)' in kinds) else 'Grand Theft Auto V' if 'GTA V slot' in kinds else ('Multiple games' if len(ids)>1 else '')
        key=uuid.uuid4().hex
        has_dec = ('GTA VI' in kinds or 'GTA VI (ASAV)' in kinds)
        d=dict(id=key,created=datetime.now(timezone.utc).isoformat(),name=label,format=fmt,files=files,size=total,
            game=game,titleId=titleId,parent=original['id'] if original else '',encrypted=('Encrypted image' in kinds and not has_dec),meta='Metadata' in kinds)
        (stage/'info.json').write_text(json.dumps(d,ensure_ascii=False),encoding='utf8')
        stage.rename(root/key)
        return d
    finally:
        if stage.exists():shutil.rmtree(stage,ignore_errors=True)

def listing(root):
    results=[]
    if root.exists():
        for p in root.iterdir():
            if not re.fullmatch(r'[a-f0-9]{32}',p.name):continue
            try:
                d=read(root,p.name)
                d['count']=len(d.pop('files'))
                results.append(d)
            except (OSError,KeyError,ValueError):continue
    return sorted(results,key=lambda d:d['created'],reverse=True)
def run(root,req):
    action=req['action']
    if action=='list':return listing(root)
    if action=='import':return ingest(root,[Path(p) for p in req['paths']],title=req.get('title'))
    if action=='remove_all':
        found=[read(root,key) for key in req['ids']]
        for d in found:shutil.rmtree(root/d['id'])
        return True
    d=read(root,req['id'])
    if action=='info':return d
    idx=req.get('index')
    if action=='replace':return ingest(root,[Path(req['replacement'])],d,idx)
    if action=='remove':
        shutil.rmtree(root/d['id'])
        return True
    if action in ('read','edit'):
        p=target(root,d,idx)
        offset=req.get('offset')
        size=p.stat().st_size
        if not isinstance(offset,int) or not 0<=offset<size:raise ValueError('Enter a valid byte offset.')
        with p.open('rb') as inp:
            inp.seek(offset)
            block=inp.read(256)
        if action=='read':return block.hex()
        if d['files'][idx]['kind'] in ('GTA VI','Encrypted image','Metadata'):raise ValueError('This file requires its dedicated editor.')
        value=req.get('bytes','')
        if not re.fullmatch('[a-fA-F0-9]{2,512}',value) or len(value)!=2*len(block):raise ValueError('Invalid page size.')
        if block==bytes.fromhex(value):raise ValueError('No byte changes detected.')
        with tempfile.TemporaryDirectory(dir=root) as tmp:
            out=Path(tmp)/'revised'
            shutil.copyfile(p,out)
            with out.open('r+b') as f:f.seek(offset);f.write(bytes.fromhex(value))
            return ingest(root,[out],d,idx)
    if action=='share':
        # Only the game's own save data: console metadata, which holds account details, is left out.
        keep=[(f['path'],i) for i,f in enumerate(d['files']) if f['kind'] in ('GTA VI','GTA VI (ASAV)','GTA V slot') and 'sce_sys/' not in f['path'].lower()]
        if not keep:raise ValueError('There is no decrypted GTA save in this backup to share.')
        with zipfile.ZipFile(req['dest'],'x',compression=zipfile.ZIP_DEFLATED) as z:
            for name,i in keep:z.write(target(root,d,i),name.rsplit('/',1)[-1] if len(keep)==1 else name)
        return len(keep)
    if action=='path':
        if idx is not None:return str(target(root,d,idx))
        for i in range(len(d['files'])):target(root,d,i)
        folder=root/d['id']/'files'
        if {x for x,_ in walk(folder)}!={x['path'] for x in d['files']}: raise ValueError('Unexpected extra files in this backup.')
        while len(list(folder.iterdir()))==1 and (child:=next(folder.iterdir())).is_dir() and child.name.lower()!='sce_sys':
            folder=child
        return str(folder)
    if action=='export':
        dest=Path(req['dest'])
        if dest.exists():raise ValueError('Choose a new filename so that no existing file is overwritten.')
        if dest.resolve().is_relative_to(root.resolve()):raise ValueError('Export outside the vault.')
        with dest.open('xb') as out:
            try:
                if idx is not None:
                    with target(root,d,idx).open('rb') as inp:shutil.copyfileobj(inp,out,BLOCK)
                else:
                    raw_files = [(f['path'], target(root,d,i).read_bytes()) for i,f in enumerate(d['files'])]
                    try:
                        sys.path.insert(0, str(Path(__file__).resolve().parent / 'poc'))
                        import ps5_allocation
                        raw_files, _ = ps5_allocation.normalize(raw_files)
                    except Exception:
                        pass
                    with zipfile.ZipFile(out,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=2) as z:
                        for p, content in raw_files: z.writestr(p, content)
            except Exception:
                out.close()
                dest.unlink(missing_ok=True)
                raise
        return True
    raise ValueError('Unknown action.')

if __name__=='__main__':
    try:
        result=run(Path(sys.argv[1]),json.loads(sys.stdin.buffer.read().decode('utf8')))
        print(json.dumps(dict(ok=True,value=result)))
    except Exception as e:
        print(json.dumps(dict(ok=False,error=str(e)[:340])))

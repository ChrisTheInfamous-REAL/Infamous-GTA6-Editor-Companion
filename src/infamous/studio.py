"""InfamousGTA6 Editor. Loopback-only service with a per-launch capability."""
import sys, os, threading, json, re
from pathlib import Path
base=Path(__file__).resolve().parent
for p in (base/'engine',base/'engine'/'workers',base/'vendor'):
    sys.path.insert(0,str(p))
os.environ.update(SAVEGARAGE_BIND='127.0.0.1',SAVEGARAGE_HOST='127.0.0.1',SAVEGARAGE_ALLOW='127.0.0.1/32',
                  SAVEGARAGE_NO_BROWSER='1',SAVEGARAGE_DESKTOP='1',SAVEGARAGE_PORT='0')
import app
if not app.TOKEN: raise SystemExit('A desktop session token is required.')
app.DATA.mkdir(parents=True,exist_ok=True)
app.load_signin()
app.CFG['infamousExtraArt']=os.environ.get('INFAMOUS_EXTRA_ART')=='1'
threading.Thread(target=app.lifeline_watch,daemon=True).start()
if len(sys.argv)>1:
    input_file=Path(sys.argv[1])
    if not 0<input_file.stat().st_size<=app.MAX_RECOVERY:raise ValueError('Unsupported GTA VI slot size.')
    name=input_file.name
    if not re.fullmatch(r'SARC[0-9]{4}|memory\.dat',name):name='SARC0000'
    raw=input_file.read_bytes()
    if raw[:4]==b'ASAV':
        try:
            import xboxsave
            keys=app._codec_keys()
            if keys is not None:
                jsav,h=xboxsave.decode(raw,keys)
                got={'platform':'ps5','platforms':['ps5'],'kind':'asav','slot':h.slot,'name':name,'title':h.title or '','container':raw}
                app.open_decrypted(name,jsav,h.title or '',{'info':app.platform_public(got,{'fileName':name}),'container':raw,'base':None})
        except Exception:
            pass
    else:
        app.open_decrypted(name,raw)
server=app.ThreadingHTTPServer(('127.0.0.1',0),app.H)
app.PORT=server.server_address[1]
app.COOKIE='sg_session_%d'%app.PORT
app.SRV['s']=server
print('INFAMOUS_READY '+str(app.PORT),flush=True)
server.serve_forever()


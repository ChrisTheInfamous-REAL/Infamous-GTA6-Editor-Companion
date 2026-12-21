// InfamousGTA6 Editor. GPL-3.0. Separate per-user library, no access to other apps' settings.
const { app, BrowserWindow, ipcMain, dialog, shell, safeStorage }=require('electron');
const { randomBytes }=require('node:crypto');
const { spawn }=require('node:child_process');
const { pathToFileURL }=require('node:url');
const path=require('node:path');
const fs=require('node:fs/promises');
const {resourceRoot,pythonBin}=require('./paths.cjs');
const discordAuth=require('./discord_auth.cjs');
const base=path.join(app.getPath('userData'),'Save vault');
const icon=path.join(__dirname,'infamous','skull.png');
const py=(file,params=[],env={})=>spawn(pythonBin(),['-B','-u',path.join(resourceRoot,file),...params],{
  cwd:resourceRoot,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONUTF8:'1',PYTHONDONTWRITEBYTECODE:'1',...env}});
function vault(req) {
  return new Promise((resolve,reject)=>{
    const child=py('vault.py',[base]);
    let out='';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',chunk=>{out+=chunk;if(out.length>12e6)child.kill()});
    child.stderr.resume();
    child.on('error',reject);
    child.stdin.on('error',()=>{});
    child.on('close',()=>{
      let r;
      try {r=JSON.parse(out)}catch{return reject(new Error('The vault could not read this selection. Check free space and file permissions.'))}
      r.ok?resolve(r.value):reject(new Error(r.error));
    });
    child.stdin.end(JSON.stringify(req));
  });
}
module.exports=function setup(win, getSettings){
  let studio=null, launching=false, importing=false;
  const fileUrl=pathToFileURL(path.join(__dirname,'index.html')).href;
  function handler(key,fn){ipcMain.handle('inf:'+key,(ev,...args)=>{
    if(ev.sender!==win.webContents||ev.senderFrame!==win.webContents.mainFrame||ev.senderFrame.url.split('?')[0]!==fileUrl)throw Error('Untrusted view.');
    return fn(...args);
  })}
  function focus(){if(!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();}}
  const notify=copy=>{if(!win.isDestroyed())win.webContents.send('inf:revision',copy)};
  handler('list',()=>vault({action:'list'}));
  handler('info',id=>vault({action:'info',id}));
  handler('path',(id,index)=>vault({action:'path',id,index}));
  handler('pick',async (mode,selection)=>{
    if(importing)throw Error('Wait for the current import to finish.');
    importing=true;
    try{
      let paths;
      if(mode==='drop'||mode==='workspace'){
        if(!Array.isArray(selection)||!selection.length||selection.length>4096||selection.some(s=>typeof s!=='string'||!path.isAbsolute(s)))throw Error('Drop local files from File Explorer.');
        paths=selection;
      }else{
        const result=await dialog.showOpenDialog(win,{title:mode==='folder'?'Import a save folder':'Open saves or ZIP archives',
          properties:mode==='folder'?['openDirectory']:['openFile','multiSelections']});
        if(result.canceled)return null;
        paths=result.filePaths;
      }
      const rows=[];
      if(paths.length>1&&paths.every(p=>/\.zip$/i.test(p))){
        for(const p of paths)rows.push(await vault({action:'import',paths:[p]}));
      }else rows.push(await vault({action:'import',paths,title:mode==='workspace'?'Decrypted workspace':undefined}));
      return rows[0];
    }finally{importing=false}
  });
  handler('replace',async (id,index)=>{
    const choice=await dialog.showOpenDialog(win,{properties:['openFile'],title:'Choose the edited file for a new revision'});
    if(choice.canceled)return;
    return vault({action:'replace',id,index,replacement:choice.filePaths[0]});
  });
  handler('export',async (id,index)=>{
    const d=await vault({action:'info',id});
    const name=index==null?d.name.replace(/\.zip$/i,'')+' - copy.zip':path.basename(d.files[index].path);
    const r=await dialog.showSaveDialog(win,{title:'Export a copy',defaultPath:path.join(app.getPath('downloads'),name.replace(/[<>:"/\\|?*]/g,'_'))});
    if(!r.canceled){
      await vault({action:'export',id,index,dest:r.filePath});
      shell.showItemInFolder(r.filePath);return true;
    }
  });
  handler('readBytes',(id,index,offset)=>vault({action:'read',id,index,offset}));
  handler('editBytes',(id,index,offset,bytes)=>vault({action:'edit',id,index,offset,bytes}));
  handler('remove',async id=>{
    const d=await vault({action:'info',id});
    const resp=await dialog.showMessageBox(win,{type:'warning',message:'Remove this backup from the vault?',detail:d.name+'\nOnly this copy will be removed. Other revisions and the source stay in place.',buttons:['Keep','Remove copy'],cancelId:0,defaultId:0});
    if(resp.response===1)return vault({action:'remove',id});
  });
  handler('credits',()=>shell.openExternal('https://github.com/NotHGM/save-garage'));
  handler('notices',()=>shell.openPath(path.join(resourceRoot,'licenses')));
  const installDir=app.isPackaged?path.dirname(app.getPath('exe')):path.resolve(__dirname,'..','..','..');
  handler('velocity',req=>new Promise((resolve,reject)=>{
    const child=py('infamous/velocity_ctl.py',[],{SAVEGARAGE_DESKTOP:app.isPackaged?'1':'0',INFAMOUS_INSTALL_DIR:installDir});
    let out='';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',c=>{out+=c});
    child.stderr.resume();
    child.on('error',reject);
    child.stdin.on('error',()=>{});
    child.on('close',()=>{
      let r;
      try{r=JSON.parse(out)}catch{return reject(new Error('Could not read backend status.'))}
      r.ok?resolve(r.value):reject(new Error(r.error||'Request failed.'));
    });
    child.stdin.end(JSON.stringify(req||{action:'state'}));
  }));
  handler('pickNpcFolder',async()=>{
    const r=await dialog.showOpenDialog(win,{title:'Select your local Custom NPC Builder folder',properties:['openDirectory']});
    return r.canceled||!r.filePaths.length?'':r.filePaths[0];
  });
  handler('openExternal',async url=>{
    const u=String(url||'').trim();
    if(/^https?:\/\//i.test(u))await shell.openExternal(u);
    return true;
  });
  const secretPath=path.join(app.getPath('userData'),'infamous-secrets.json');
  const ALLOWED_SECRETS=new Set(['discordToken','ownerGistToken']);
  async function readSecrets(){
    try{return JSON.parse(await fs.readFile(secretPath,'utf8'))||{}}catch{return {}}
  }
  async function writeSecrets(obj){
    await fs.writeFile(secretPath,JSON.stringify(obj),{encoding:'utf8',mode:0o600});
  }
  handler('secretGet',async key=>{
    if(!ALLOWED_SECRETS.has(key))return '';
    const map=await readSecrets();
    const entry=map[key];
    if(!entry||typeof entry!=='object'||!entry.data)return '';
    try{
      if(entry.enc&&safeStorage.isEncryptionAvailable()){
        return safeStorage.decryptString(Buffer.from(entry.data,'base64'));
      }
      return '';
    }catch{return ''}
  });
  handler('secretSet',async(key,val)=>{
    if(!ALLOWED_SECRETS.has(key))return false;
    const text=String(val||'').trim();
    const map=await readSecrets();
    if(!text){delete map[key];await writeSecrets(map);return true}
    if(!safeStorage.isEncryptionAvailable())throw Error('OS credential encryption is unavailable on this machine.');
    map[key]={enc:true,data:safeStorage.encryptString(text).toString('base64')};
    await writeSecrets(map);
    return true;
  });
  handler('secretDelete',async key=>{
    if(!ALLOWED_SECRETS.has(key))return false;
    const map=await readSecrets();
    if(key in map){delete map[key];await writeSecrets(map)}
    return true;
  });
  handler('discordSignIn',async opts=>discordAuth.signIn(opts||{}));
  handler('discordCheck',async opts=>discordAuth.checkAccess(opts||{}));
  handler('gistAdminLoad',async opts=>discordAuth.gistAdminLoad(opts||{}));
  handler('gistAdminSave',async opts=>discordAuth.gistAdminSave(opts||{}));
  handler('discordDefaults',()=>({
    hasClientId:Boolean(discordAuth.DEFAULT_CLIENT_ID),
    hasAllowlist:Boolean(discordAuth.DEFAULT_ALLOWLIST_URL),
    ownerId:discordAuth.OWNER_DISCORD_ID,
    redirectUri:discordAuth.REDIRECT_URI,
  }));
  let npcWin=null, npcLaunching=false;
  handler('npcBuilder',async()=>{
    if(npcLaunching)throw Error("Infamous's NPC Builder is starting.");
    if(npcWin&&!npcWin.win.isDestroyed()){
      if(npcWin.win.isMinimized())npcWin.win.restore();
      npcWin.win.show();npcWin.win.focus();
      return true;
    }
    npcLaunching=true;
    let child,nw;
    try{
      child=py('infamous/npc_standalone.py',[],{SAVEGARAGE_DESKTOP:app.isPackaged?'1':'0',INFAMOUS_INSTALL_DIR:installDir});
      const port=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{try{child.kill()}catch{}reject(Error("Infamous's NPC Builder took too long to start."))},95000);
        let buf='';
        child.stdout.on('data',d=>{
          buf=(buf+d.toString()).slice(-2000);
          const errM=buf.match(/NPC_ERROR ([^\r\n]+)/);
          if(errM){clearTimeout(timer);reject(Error(errM[1]));return}
          const m=buf.match(/NPC_READY (\d+)\r?\n/);
          if(m){clearTimeout(timer);resolve(Number(m[1]))}
        });
        child.stderr.resume();
        child.on('error',e=>{clearTimeout(timer);reject(e)});
        child.on('exit',()=>{clearTimeout(timer);reject(Error("Infamous's NPC Builder could not start. Check your local Custom NPC Builder folder in Settings."))});
      });
      const origin='http://127.0.0.1:'+port;
      nw=new BrowserWindow({parent:win,show:false,width:1470,height:975,minWidth:1024,minHeight:700,autoHideMenuBar:true,
        backgroundColor:'#080506',title:"Infamous's NPC Builder",icon,
        webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false,partition:'npc-'+port}});
      const ses=nw.webContents.session;
      ses.on('will-download',(_,item)=>{
        let fn=path.basename(item.getFilename()||'SARC0000');
        if(/^SARC\d{4}\.txt$/i.test(fn))fn=fn.slice(0,-4);
        item.setSaveDialogOptions({title:'Save Custom NPC file',defaultPath:path.join(app.getPath('downloads'),fn),filters:[{name:'All Files',extensions:['*']}]});
      });
      nw.on('closed',()=>{try{child.stdin.end()}catch{}npcWin=null;focus()});
      nw.once('ready-to-show',()=>nw.show());
      npcWin={win:nw,child,origin};
      await nw.loadURL(origin+'/');
      return true;
    }catch(e){
      if(child)try{child.stdin.end()}catch{}
      if(nw&&!nw.isDestroyed())nw.destroy();
      throw e;
    }finally{npcLaunching=false}
  });
  handler('studio',async (id,index,art)=>{
    if(launching)throw Error('GTA VI Studio is starting.');
    if(studio){
      if(studio.win.isMinimized())studio.win.restore();studio.win.show();studio.win.focus();
      if(id&&(studio.id!==id||studio.index!==index))throw Error('Close the current GTA VI window before opening another save.');
      return;
    }
    launching=true;
    let child,editor;
    try{
      let file;
      if(id){
        const d=await vault({action:'info',id});
        if(!['GTA VI','GTA VI (ASAV)'].includes(d.files[index]?.kind))throw Error('Choose a decrypted GTA VI (JSAV or ASAV) slot first.');
        file=await vault({action:'path',id,index});
      }
      const token=randomBytes(32).toString('hex');
      const allowArt=art!==false;
      const gs=typeof getSettings==='function'?(getSettings()||{}):{};
      const garlicEnv={};
      if(gs.workerKey)garlicEnv.INFAMOUS_GARLIC_KEY=String(gs.workerKey).trim();
      if(gs.installationId)garlicEnv.INFAMOUS_GARLIC_INSTALL=String(gs.installationId).trim();
      if(gs.authorizedUser)garlicEnv.INFAMOUS_GARLIC_USER=String(gs.authorizedUser).trim();
      if(gs.serverUrl)garlicEnv.INFAMOUS_GARLIC_URL=String(gs.serverUrl).trim();
      if(gs.proxyUrl)garlicEnv.INFAMOUS_GARLIC_PROXY=String(gs.proxyUrl).trim();
      child=py('infamous/studio.py',file?[file]:[],{SAVEGARAGE_TOKEN:token,INFAMOUS_EXTRA_ART:allowArt?'1':'0',INFAMOUS_INSTALL_DIR:installDir,...garlicEnv});
      const port=await new Promise((resolve,reject)=>{
        const timer=setTimeout(()=>{child.kill();reject(Error('The GTA VI engine took too long to start.'))},45000);
        let buffer='';
        child.stdout.on('data',d=>{
          buffer=(buffer+d.toString()).slice(-1000);
          const m=buffer.match(/INFAMOUS_READY (\d+)\r?\n/);
          if(m){clearTimeout(timer);resolve(Number(m[1]))}
        });
        child.stderr.on('data',chunk=>{if(!app.isPackaged)console.warn(chunk.toString().slice(-350))});
        child.on('error',e=>{clearTimeout(timer);reject(e)});
        child.on('exit',()=>{clearTimeout(timer);reject(Error('The GTA VI engine could not open this save. Check the format and try a decrypted story slot.'))});
      });
      const origin='http://127.0.0.1:'+port;
      editor=new BrowserWindow({parent:win,show:false,width:1470,height:975,minWidth:960,minHeight:680,autoHideMenuBar:true,
        backgroundColor:'#0c090a',title:'InfamousGTA6 Editor • GTA VI Studio',icon,
        webPreferences:{additionalArguments:allowArt?['--infamous-extra-art']:[],sandbox:true,contextIsolation:true,nodeIntegration:false,preload:path.join(__dirname,'studio-preload.cjs'),partition:'studio-'+port}});
      const page=editor.webContents;
      const ses=page.session;
      ses.setPermissionRequestHandler((wc,perm,cb)=>cb(false));
      await ses.cookies.set({url:origin,name:'sg_session_'+port,value:token,httpOnly:true,sameSite:'strict'});
      page.setWindowOpenHandler(({url})=>{
        if(/^https:\/\/([a-z0-9-]+\.)*(buymeacoffee\.com|github\.com|garlicsaves\.com|savegarage\.dev|six\.mics\.dev|vicecustom\.net|discord\.gg|paypal\.com|ko-fi\.com|stripe\.com)(\/|$)/i.test(url))void shell.openExternal(url);
        return {action:'deny'};
      });
      page.on('will-navigate',(ev,url)=>{
        if(new URL(url).origin!==origin){
          ev.preventDefault();
          if(/^https:\/\/([a-z0-9-]+\.)*(buymeacoffee\.com|github\.com|garlicsaves\.com|savegarage\.dev|six\.mics\.dev|vicecustom\.net|discord\.gg|paypal\.com|ko-fi\.com|stripe\.com)(\/|$)/i.test(url))void shell.openExternal(url);
        }
      });
      ses.on('will-download',(_,item)=>{
        let fn=path.basename(item.getFilename()||'SARC0000');
        if(/^SARC\d{4}\.txt$/i.test(fn))fn=fn.slice(0,-4);
        const filters=fn.toLowerCase().endsWith('.zip')
          ? [{name:'ZIP Archive',extensions:['zip']},{name:'All Files',extensions:['*']}]
          : [{name:'All Files',extensions:['*']}];
        item.setSaveDialogOptions({title:'Export a GTA VI copy',defaultPath:path.join(app.getPath('downloads'),fn),filters});
      });
      editor.on('closed',()=>{child.stdin.end();studio=null;focus()});
      editor.once('ready-to-show',()=>editor.show());
      studio={win:editor,child,token,origin,id,index};
      await editor.loadURL(origin+'/');
    }catch(e){
      if(child)child.stdin.end();
      if(editor&&!editor.isDestroyed())editor.destroy();
      throw e;
    }finally{launching=false}
  });
  const authorized=e=>studio&&!studio.win.isDestroyed()&&e.sender===studio.win.webContents&&e.senderFrame===e.sender.mainFrame&&e.senderFrame.url.startsWith(studio.origin+'/');
  ipcMain.handle('studio:home',e=>{if(authorized(e)){studio.win.minimize();focus()}});
  ipcMain.handle('studio:snapshot',async (e,selection)=>{
    if(!authorized(e))throw Error('Unknown editor window.');
    const c=studio;
    const headers={'X-SaveGarage-Token':c.token};
    const get=async url=>{const r=await fetch(c.origin+url,{headers,redirect:'error'});if(!r.ok)throw Error('The open slot changed. Reopen your save.');return r};
    const state=await (await get('/api/state')).json();
    if(!state.localEdit||state.selectionId!==selection||state.job?.status==='running')throw Error('Finish saving the current slot first.');
    const bytes=Buffer.from(await (await get('/api/local-file?selectionId='+encodeURIComponent(selection))).arrayBuffer());
    if(bytes.subarray(0,4).toString()!=='JSAV')throw Error('This is not a GTA VI save.');
    const tmp=await fs.mkdtemp(path.join(app.getPath('temp'),'Infamous-'));
    try{
      const name=path.basename(state.slots?.[0]?.inner||'SARC0000');
      const replacement=path.join(tmp,name);
      await fs.writeFile(replacement,bytes,{flag:'wx'});
      const copy=c.id&&c.selection===selection?await vault({action:'replace',id:c.id,index:c.index,replacement}):await vault({action:'import',paths:[replacement]});
      c.id=copy.id;c.selection=selection;if(!copy.parent)c.index=0;
      notify(copy);return copy.id;
    }finally{await fs.rm(tmp,{recursive:true,force:true})}
  });
  ipcMain.handle('studio:bind',async (e,selection)=>{
    if(!authorized(e)||!studio.id||studio.selection!==undefined)return;
    studio.selection=selection;
  });
  win.on('closed',()=>{if(studio){studio.child.stdin.end();if(!studio.win.isDestroyed())studio.win.destroy()}});
};

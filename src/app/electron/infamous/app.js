// InfamousGTA6 Editor • desktop workspace. GPL-3.0.
(()=>{
'use strict';
const api=window.infamous, doc=document, $=id=>doc.getElementById(id);
const ic=n=>window.infIcons[n]||'', clean=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bytes=n=>n<1024?n+' B':n<1048576?(n/1024).toFixed(1)+' KB':n<1073741824?(n/1048576).toFixed(1)+' MB':(n/1073741824).toFixed(1)+' GB';
const time=t=>new Date(t).toLocaleString([], {month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'});
const privacy=()=>!!window.YouTubeMode?.enabled;
const title=d=>privacy()?'Private backup':clean(d.name);
const hub=$('infhub'),side=$('infside'),bar=$('infbar');
const btn=(a,label,icon,cls='')=>`<button class="if-btn ${cls}" data-do="${a}" type="button">${ic(icon)}${label}</button>`;
const ib=(a,label,icon)=>`<button type="button" class="if-icon" title="${label}" aria-label="${label}" data-do="${a}">${ic(icon)}</button>`;
const links=[
 ['Workspace'],['home','Overview','layout-dashboard'],['vault','Save vault','archive'],['cloud','Cloud vault','cloud-upload'],['savedb','Save DB','cloud-download'],['community','Infernal Circle','flame'],['npcBuilder',"Infamous's NPC Builder",'user-round'],
 ['Games'],['vi','GTA VI Studio','car-front'],['v','GTA V','car'],
 ['PS5 transfer'],['console','My console','gamepad-2'],['download','Pull saves','arrow-down-to-line'],['upload','Return saves','arrow-up-from-line'],['library','Save library','library-big'],['cryptoTools','Save tools','key-round'],['history','Activity','history'],
 ['Jailbroken PS5'],['jb','InfamousJB','flame'],
 ['Preferences'],['settings','Settings','settings'],['checkUpdates','Check for updates','arrow-down-to-line'],['help','Help & support','circle-question-mark']
];
const actions=[...links.filter(x=>x.length>1),['files','Open a file or ZIP','file-up'],['folder','Import a folder','folder-open'],['auth','Authorize GarlicSaves','user-round'],['decrypt','Decrypt an encrypted save','lock-open'],['encrypt','Encrypt an edited folder or ZIP','lock-keyhole'],['resign','Resign a save to your account','fingerprint'],['launch','GTA VI editor • garage • wardrobe • money • 3D • map • NPC','flame'],['about','About & licenses','shield-check']];
const label=k=>actions.find(x=>x[0]===k)?.[1]||'Overview';
let active='home',rows=[],detail=null,selected=0,paused=localStorage.getItem('infMotion')==='off'||(!localStorage.getItem('infMotion')&&matchMedia('(prefers-reduced-motion: reduce)').matches),busy=false;
let cloudData=null,cloudLoading=false,cloudError='',cloudQuery='',cloudFilter='all',cloudProgress=null;
let savedbTitle=localStorage.getItem('infSaveDbTitle')||'PPSA38500',savedbInput=savedbTitle,savedbPage=1,savedbData=null,savedbLoading=false,savedbError='',savedbSuggestions=[];
const SAVEDB_QUICK=[['PPSA38500','GTA VI (PSN)'],['PPSA01547','GTA VI (US)'],['PPSA29660','GTA VI (JP)'],['PPSA03420','GTA V (PS5)'],['CUSA00419','GTA V (PS4)']];
side.innerHTML=`<button type="button" class="if-logo" data-do="home"><img alt="" src="infamous/skull.png"><span>Infamous<small>GTA6 EDITOR</small></span></button>
<nav aria-label="Workspace navigation">${links.map(([k,t,i])=>t?`<button type="button" class="if-link" data-go="${k}"${k==='npcBuilder'?' hidden':''}>${ic(i)}${t}</button>`:`<div class="if-group">${k}</div>`).join('')}</nav>`;
doc.querySelector('.sidebar').insertAdjacentHTML('beforeend',`<button type="button" class="if-about" data-do="about">${ic('flame')} Infamous <span></span></button>`);
// The one version number is app/package.json; never type it in here.
let appVersion='';
window.saveTransfer.version().then(v=>{appVersion=v;doc.querySelector('.if-about span').textContent='v'+v});
bar.innerHTML=`<div class="if-crumb"><span id="if-title">Overview</span><span id="if-busy" role="status" hidden>Working…</span></div>
<button data-do="search" class="if-search" type="button">${ic('search')}Search tools and saves<kbd>Ctrl K</kbd></button>
<div class="if-navright"><span id="if-live"><i></i>Local mode</span>${ib('motion','Pause motion','pause')}${btn('auth','Connect GarlicSaves','fingerprint','if-login')}</div>`;
doc.body.insertAdjacentHTML('beforeend',`<aside class="if-toast" role="status" id="if-toast" hidden></aside><div class="if-drop-overlay" hidden id="if-drop">${ic('folder-input')}<strong>Drop to import</strong><span>Keep the original and review a local copy</span></div>
<dialog class="if-dialog" id="if-dialog"></dialog>`);
const dialog=$('if-dialog');
$('infExternalArt').checked=localStorage.getItem('extraArt')!=='no';
$('infExternalArt').onchange=e=>localStorage.setItem('extraArt',e.target.checked?'yes':'no');
function modal(t,html){
  dialog.innerHTML=`<div class="if-modal-top"><h2>${t}</h2>${ib('close','Close','x')}</div>${html}`;
  if(!dialog.open)dialog.showModal();
}
let toastTimer;
function say(t,error=false){
  const x=$('if-toast');clearTimeout(toastTimer);
  x.hidden=false;x.textContent=t;x.classList.toggle('warn',error);
  toastTimer=setTimeout(()=>x.hidden=true,error?8200:4200);
}
async function task(text,fn){
  if(busy){say('Finish the current operation first.');return}
  busy=true;$('if-busy').textContent=text;$('if-busy').hidden=false;
  try{return await fn()}catch(err){say(String(err?.message||err).replace(/^Error invoking remote method .*?: (?:Error: )?/,'').slice(0,240),true)}
  finally{busy=false;$('if-busy').hidden=true}
}
let velActive=false;
function signed(){
  if(velActive){
    $('if-live').innerHTML=`<i></i>Velocity`;
    bar.querySelector('[data-do="auth"]').innerHTML=ic('badge-check')+'Velocity (api.vty.dev)';
    return;
  }
  const on=!!$('installationId')?.value;
  $('if-live').innerHTML=`<i></i>${on?'Authorized':'Local mode'}`;
  bar.querySelector('[data-do="auth"]').innerHTML=ic(on?'badge-check':'fingerprint')+(on?'GarlicSaves':'Connect GarlicSaves');
  if(on&&active==='cloud'&&!cloudData&&!cloudLoading&&!cloudError)refreshCloud(true);
  if(on&&active==='savedb'&&!savedbData&&!savedbLoading&&!savedbError)loadSaveDb(savedbTitle,1,true);
}
function heading(t,a='',button='',extra=''){
  return `<div class="if-row-head"><h2>${t}</h2>${extra}${a?`<button data-do="${a}" type="button" class="if-action">${button} ${ic('arrow-right')}</button>`:''}</div>`
}
function tools(k,t,sub,n){
  return `<button type="button" data-go="${k}" class="if-tile t${n}"><span class="if-art"></span><span class="if-tile-box">${ic('arrow-up-right')}</span><strong>${t}</strong><span class="if-sub">${sub}</span></button>`
}
function foot(){
  return '';
}
function item(d){
  return `<button data-open="${d.id}" class="if-record" type="button">
    <span class="if-fileic">${ic(d.encrypted?'file-lock-2':d.format==='ZIP'?'file-archive':d.format==='Folder'?'folder':'file-check-2')}</span>
    <span><strong>${title(d)}</strong><small>${clean(d.game||d.format)} · ${d.count} file${d.count===1?'':'s'}</small></span><span class="if-tag">${d.parent?'Revision':d.encrypted?'Encrypted':d.meta?'Folder set':d.format}</span>
    <span>${bytes(d.size)}</span><span>${time(d.created)}</span>${ic('chevron-right')}</button>`
}
const drop=()=>`<button data-do="files" class="if-empty" type="button">${ic('inbox')}<span><b>Drop a save, ZIP or folder here</b><small>Imports stay on this PC until you choose a transfer or remote job.</small></span>${ic('plus')}</button>`;
function location(k){
  active=k;
  doc.querySelectorAll('.if-link').forEach(b=>{b.classList.toggle('current',b.dataset.go===k);if(b.dataset.go===k)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current')});
  $('if-title').textContent=label(k);
}
let frame;
function render(){
  cancelAnimationFrame(frame);
  const k=active;
  doc.body.classList.toggle('if-five',k==='v'||(k==='vault'&&detail?.game==='Grand Theft Auto V'));
  if(!doc.body.dataset.hub)return;
  let content='';
  if(['home','vi','v'].includes(k)){
    const home=k==='home',five=k==='v';
    const list=home?rows:rows.filter(r=>r.game===('Grand Theft Auto '+(five?'V':'VI')));
    content=`<section class="if-hero ${home?'hero-home':five?'hero-v':'hero-vi'}">
      <div class="if-scene" aria-hidden="true"><div class="if-seal"></div><div class="if-portrait"></div></div>
      <canvas id="if-fire" aria-hidden="true"></canvas>
      <div class="if-hero-body">
      ${home?`<h1>Infamous</h1><div class="if-edition">GTA6 EDITOR</div>`:
        `<div class="if-edition">${five?'LOS SANTOS':'LEONIDA'}</div><h1>GTA ${five?'V':'VI'}</h1>
        <p>${five?'Manage story slots, inspect decrypted files and return compatible console saves.':'Customize your garage, outfits, cash and world in a decrypted story save.'}</p>`}
      <div class="if-buttons">${btn(home||five?'files':'launch',home||five?'Open save':'Launch editor',home||five?'folder-open':'flame','hot') }${btn(home?'folder':five?'library':'files',home?'Import folder':five?'Save library':'Open save',home?'folder-up':five?'library':'folder-open')}</div>
      ${home?' <p class="if-hint">Or drag and drop files, folders or ZIPs anywhere</p>':''}
      </div>
    </section>
    ${heading(home?'Quick access':five?'GTA V tools':'Studio tools')}
    <div class="if-tiles">${home?
      tools('vi','GTA VI Studio','Story save editor',0)+tools('v','GTA V','Manage saves',1)+tools('console','PS5 transfer','Pull & return saves',2)+tools('cryptoTools','Save tools','Decrypt, encrypt & resign',3):
      (five?tools('files','Open slots','Files or ZIP archives',1):tools('launch','Edit a save','Garage, money & outfits',0))+
      tools('folder','Import folder','Keep every file',five?0:1)+tools('download','Pull from PS5','Choose a title',2)+tools('cryptoTools','Save tools','Encrypt or decrypt',3)}</div>
    ${!home?`<p class="if-note">${ic('shield-check')}${five?'Open a GTA V story slot and choose Inspect bytes to edit a copy. Keep the original folder and metadata for encryption.':'Import a decrypted JSAV to edit directly. For an encrypted save, decrypt in Save library, then choose Copy to vault.'}</p>`:''}
    ${heading('Recent saves','vault','View vault',k==='vi'&&list.length?btn('removeAll','Delete all','trash-2'):'')}<div class="if-list">${list.length?list.slice(0,4).map(item).join(''):drop()}</div>`;
  }else if(k==='vault'){
    content=`<div class="if-banner"><div><h1>Save vault</h1><p>Local copies and revisions · ${rows.length} stored</p></div><div class="if-buttons">${btn('files','Open save','file-up','hot')}${btn('folder','Import folder','folder-up')}</div></div>`;
    if(detail){
      const d=detail, f=d.files[selected];
      content+=`<div class="if-panel"><div class="if-row-head"><h2>${title(d)}</h2>${ib('dismiss','Close details','x')}</div><p>${clean(d.game||'Local backup')} ${clean(d.titleId)} · ${d.files.length} files · ${bytes(d.size)} · ${time(d.created)}</p>
       <div class="if-grid"><div class="if-members"><div class="if-filter">${ic('search')}<input id="if-filter" autocomplete="off" placeholder="Find a file" aria-label="Filter files"></div><div class="if-members-scroll">${d.files.map((entry,i)=>`<button type="button" data-index="${i}" class="${i===selected?'chosen':''}">${ic(entry.kind==='GTA VI'||entry.kind==='GTA VI (ASAV)'?'flame':entry.kind==='Metadata'?'file-code-2':'file')}<span>${privacy()?'File '+(i+1):clean(entry.path)}</span><small>${bytes(entry.size)}</small></button>`).join('')}</div></div>
        <div class="if-inspect"><span class="if-tag">${clean(f.kind)}</span><h3>${privacy()?'Selected file':clean(f.path)}</h3><small>SHA-256</small><code>${f.hash}</code><div class="if-buttons">
          ${f.kind==='GTA VI'||f.kind==='GTA VI (ASAV)'?btn('edit','Edit in GTA VI','flame','hot'):f.kind==='Encrypted image'?btn('decfile','Decrypt','lock-open','hot'):''}
          ${f.size?btn('bytes','Inspect bytes','file-code-2'):''}${btn('replace','Replace in copy','refresh-cw')}${btn('exportfile','Export file','arrow-down-to-line')}</div>
        <p>${f.kind==='GTA VI'?'Apply your edits in Studio and choose Save to vault to keep the rest of the folder intact.':f.kind==='GTA VI (ASAV)'?'PS5 PFS-decrypted GTA VI save (inner ASAV container). Opens directly in Studio when your GTA VI ASAV keys are loaded, or use GarlicSaves to unpack to JSAV.':f.kind==='Encrypted image'?'Decrypt creates a workspace in Save library. Your encrypted copy stays here.':'Unknown formats stay intact. Encryption requires the complete supported save structure.'}</p>
        </div></div>
       <div class="if-buttons if-bottom">${btn('export','Export ZIP','file-archive','hot') }${btn('vaultToCloud','Back up to Cloud','cloud-upload')}${d.encrypted?btn('return','Prepare return','monitor-up'):btn('encfolder','Prepare encryption','lock-keyhole') }${ib('remove','Remove this copy','trash-2')}</div></div>`;
    }
    content+=`${heading('All backups','','',rows.length?btn('removeAll','Delete all','trash-2'):'')}<div class="if-list">${rows.length?rows.map(item).join(''):drop()}</div>`;
  }else if(k==='cloud'){
    content=renderCloudPage();
  }else if(k==='savedb'){
    content=renderSaveDbPage();
  }else if(k==='community'){
    content='<div id="inf-community"></div>';
  }else if(k==='cryptoTools'){
    content=`<header class="inf-cmd-head inf-hub-cmd-head"><div class="inf-cmd-copy"><div class="inf-console-kicker">PS5 TRANSFER · CRYPTOGRAPHY</div><h2>Save Tools</h2><p class="inf-cmd-sub">Decrypt, re-seal, and resign PlayStation saves using authorized GarlicSaves keys.</p></div><div class="inf-cmd-actions">${btn('auth',$('installationId').value?'Manage connection':'Connect GarlicSaves','fingerprint','hot')}</div></header>
    <div class="if-op-grid inf-tools-grid">${[['decrypt','lock-open','Decrypt','Open an encrypted save in the file editor.'],['encrypt','lock-keyhole','Encrypt','Prepare a complete decrypted folder or ZIP.'],['resign','fingerprint','Resign','Select a library save and choose the receiving account.']].map(([a,i,t,p])=>`<button type="button" class="if-op" data-do="${a}">${ic(i)}<strong>${t}</strong><span>${p}</span>${ic('arrow-up-right')}</button>`).join('')}</div>
    <div class="if-panel inf-ritual-panel"><div class="inf-dock-title">RITUAL SAFEGUARDS</div><h2>Before you return a save</h2><ol><li>Keep an independent backup of the original console save.</li><li>Authorize this installation through GarlicSaves in your browser. Remote jobs send selected save data to its workers.</li><li>For a decrypted save, keep the whole folder including metadata. Replace the edited file in a new revision.</li><li>Check the target title and account before you confirm a return. A console transfer can overwrite data.</li></ol><div class="if-buttons">${btn('vault','Open vault','archive')}${btn('library','Save library','library-big')}</div></div>`;
  }
  hub.innerHTML=`<div class="if-in">${content}${foot()}</div>`;
  if($('if-fire'))fire($('if-fire'));
  if($('inf-community'))window.infCommunity.mount($('inf-community'));
  const filter=$('if-filter');
  if(filter)filter.addEventListener('input',()=>doc.querySelectorAll('[data-index]').forEach(b=>b.hidden=!b.textContent.toLowerCase().includes(filter.value.toLowerCase())));
  const cq=$('inf-cloud-search');
  if(cq)cq.addEventListener('input',()=>{cloudQuery=cq.value;updateCloudListOnly()});
  const sdb=$('inf-savedb-input');
  if(sdb){
    let sdbTimer;
    sdb.addEventListener('input',()=>{
      savedbInput=sdb.value;
      clearTimeout(sdbTimer);
      const q=savedbInput.trim();
      if(/^(PPSA|CUSA)\d{5}$/i.test(q)||q.length<2){
        savedbSuggestions=[];
        const box=$('inf-savedb-sugg');if(box)box.innerHTML='';
        return;
      }
      sdbTimer=setTimeout(async()=>{
        if(typeof api.savedbSearchTitles!=='function')return;
        try{
          savedbSuggestions=await api.savedbSearchTitles(q);
          const box=$('inf-savedb-sugg');
          if(box)box.innerHTML=savedbSuggestionsHtml();
        }catch{}
      },160);
    });
    sdb.addEventListener('keydown',e=>{
      if(e.key==='Enter'){
        e.preventDefault();
        const q=sdb.value.trim().toUpperCase();
        if(/^(PPSA|CUSA)\d{5}$/.test(q)){loadSaveDb(q,1)}
        else if(savedbSuggestions.length){loadSaveDb(savedbSuggestions[0].title_id,1)}
        else{say('Enter a Title ID like PPSA38500 or pick a game from the suggestions.',true)}
      }
    });
  }
}
function savedbSuggestionsHtml(){
  if(!savedbSuggestions.length)return '';
  return savedbSuggestions.map(s=>`<button type="button" class="inf-sdb-sugg" data-sdb-pick="${clean(s.title_id)}"><span class="inf-cloud-tid">${clean(s.title_id)}</span><strong>${clean(s.name)}</strong><small>${clean(s.platform.toUpperCase())}</small></button>`).join('');
}
function savedbRowsHtml(){
  const list=savedbData?.entries||[];
  if(!list.length){
    return `<div class="inf-cloud-empty">${ic('inbox')}<div><strong>No community saves found for ${clean(savedbData?.title_id||savedbTitle)}</strong><small>Try another region Title ID (for example PPSA38500 vs PPSA01547) or search by game name above.</small></div></div>`;
  }
  return list.map(e=>{
    const sc=Number(e.score||0);
    const scClass=sc>0?'is-pos':sc<0?'is-neg':'';
    const scText=sc>0?`+${sc}`:String(sc);
    const plat=(e.platform||'ps5').toUpperCase();
    return `<article class="inf-cloud-row" data-sdb-id="${e.id}">
      <div class="inf-cloud-main">
        <span class="if-fileic">${ic('file-archive')}</span>
        <div class="inf-cloud-meta">
          <div class="inf-cloud-name-line">
            <strong>${clean(e.title||'Community Save')}</strong>
            <span class="inf-cloud-tid">${clean(e.title_id)}</span>
            <span class="inf-sdb-plat">${clean(plat)}</span>
            <span class="inf-sdb-score ${scClass}">Score ${scText}</span>
          </div>
          <small>Save DB #${e.id}</small>
          ${e.description?`<p class="inf-cloud-desc">${clean(e.description)}</p>`:''}
        </div>
      </div>
      <div class="inf-cloud-actions">
        <button type="button" class="if-btn hot" data-sdb-act="pull" data-sdb-id="${e.id}" title="Download and import straight into your local Save Vault">${ic('archive')}Pull to Vault</button>
        <button type="button" class="if-btn" data-sdb-act="disk" data-sdb-id="${e.id}" title="Download ZIP to your PC">${ic('cloud-download')}Save ZIP</button>
      </div>
    </article>`;
  }).join('');
}
async function loadSaveDb(titleId=savedbTitle,page=1,silent=false){
  const tid=String(titleId||'').trim().toUpperCase();
  if(!/^(PPSA|CUSA)\d{5}$/.test(tid)){
    if(!silent)say('Enter a valid Title ID (PPSA or CUSA followed by 5 digits).',true);
    return;
  }
  savedbTitle=tid;savedbInput=tid;savedbPage=page;savedbSuggestions=[];
  try{localStorage.setItem('infSaveDbTitle',tid)}catch{}
  if(!isCloudConnected()){savedbData=null;savedbError='';if(active==='savedb')render();return}
  savedbLoading=true;savedbError='';
  if(active==='savedb'&&!silent)render();
  try{
    savedbData=await api.savedbList({titleId:tid,page});
  }catch(err){
    savedbError=String(err?.message||err).replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
    if(!silent)say(savedbError,true);
  }finally{
    savedbLoading=false;
    if(active==='savedb')render();
  }
}
function renderSaveDbPage(){
  const connected=isCloudConnected();
  const statusPill=connected?'<span class="inf-cloud-pill is-ok">GarlicSaves Save DB</span>':'<span class="inf-cloud-pill is-off">Not connected</span>';
  let body=`<header class="inf-cmd-head inf-hub-cmd-head">
    <div class="inf-cmd-copy">
      <div class="inf-console-kicker">INFAMOUS · COMMUNITY SAVES</div>
      <h2>Save DB</h2>
      <p class="inf-cmd-sub">Browse community saves by Title ID or game name and pull them straight into your local Save Vault.</p>
    </div>
    <div class="inf-cmd-actions">
      ${statusPill}
      ${connected?btn('savedbRefresh','Refresh','refresh-cw'):btn('auth','Connect GarlicSaves','fingerprint','hot')}
    </div>
  </header>
  <div id="inf-cloud-prog-host">${cloudProgressHtml(cloudProgress)}</div>`;
  if(!connected){
    return body+`<div class="if-panel inf-cloud-gate">
      <div class="inf-dock-title">AUTHORIZATION REQUIRED</div>
      <h3>Connect GarlicSaves to browse Save DB</h3>
      <p>Authorize this installation once in your browser to search and download community saves from GarlicSaves Save DB.</p>
      <div class="if-buttons">${btn('auth','Connect GarlicSaves','fingerprint','hot')}${btn('vault','Open Local Vault','archive')}</div>
    </div>`;
  }
  body+=`<section class="inf-sdb-bar">
    <div class="inf-sdb-search-wrap">
      <div class="if-filter">${ic('search')}<input id="inf-savedb-input" autocomplete="off" value="${clean(savedbInput)}" placeholder="Enter Title ID (e.g. PPSA38500) or type a game name…" aria-label="Search Save DB by Title ID or game name"></div>
      <button type="button" class="if-btn hot" data-do="savedbGo">${ic('search')}Browse</button>
    </div>
    <div class="inf-sdb-sugg-list" id="inf-savedb-sugg">${savedbSuggestionsHtml()}</div>
    <div class="inf-sdb-quick">
      <span>Quick picks:</span>
      ${SAVEDB_QUICK.map(([tid,lbl])=>`<button type="button" class="inf-cfilt ${savedbTitle===tid?'active':''}" data-sdb-pick="${tid}">${lbl} · ${tid}</button>`).join('')}
    </div>
  </section>`;
  if(savedbError){
    body+=`<div class="if-panel inf-cloud-alert">
      <div class="inf-dock-title">SAVE DB NOTICE</div>
      <h3>Could not load Save DB</h3>
      <p>${clean(savedbError)}</p>
      <div class="if-buttons">${btn('savedbRefresh','Try again','refresh-cw','hot')}${btn('auth','Manage connection','fingerprint')}</div>
    </div>`;
  }else if(savedbLoading&&!savedbData){
    body+=`<div class="if-panel inf-cloud-loading">${ic('loader-circle')}<span>Loading Save DB for ${clean(savedbTitle)}…</span></div>`;
  }else if(savedbData){
    const count=(savedbData.entries||[]).length;
    body+=`<div class="inf-sdb-meta">
      <span>Showing <strong>${count}</strong> save${count===1?'':'s'} for <strong>${clean(savedbData.title_id)}</strong> · Page ${savedbData.page} (sorted by score, newest first)</span>
      <div class="inf-sdb-pager">
        <button type="button" class="if-btn" data-sdb-page="${savedbData.page-1}" ${savedbData.page<=1?'disabled':''}>${ic('chevron-left')}Prev</button>
        <button type="button" class="if-btn" data-sdb-page="${savedbData.page+1}" ${savedbData.has_next?'':'disabled'}>Next${ic('chevron-right')}</button>
      </div>
    </div>
    <div class="inf-cloud-list" id="inf-savedb-list">${savedbRowsHtml()}</div>`;
  }
  return body;
}
function isCloudConnected(){return !!($('installationId')?.value||$('workerKey')?.value)}
function cloudProgressHtml(p){
  if(!p||p.phase==='done')return '';
  const pct=p.total>0?Math.min(100,Math.round((p.loaded/p.total)*100)):0;
  const phaseMap={packaging:'Packaging local vault ZIP…',starting:'Preparing secure transfer…',uploading:p.parts>1?`Uploading part ${p.part}/${p.parts}…`:'Uploading to Cloud Vault…',finishing:'Verifying parts on server…',downloading:'Downloading from Cloud Vault…',importing:'Importing into local Save Vault…'};
  const labelText=phaseMap[p.phase]||'Transferring…';
  const nameText=privacy()?'Private backup':clean(p.name||'');
  const sizeText=p.total>0?`${bytes(p.loaded)} / ${bytes(p.total)} (${pct}%)`:'';
  return `<div class="inf-cloud-progress" id="inf-cloud-progress"><div class="inf-cloud-prog-top"><span>${ic('loader-circle')}<strong>${labelText}</strong> ${nameText}</span><small>${sizeText}</small></div><div class="inf-cloud-prog-track"><div class="inf-cloud-prog-fill" style="width:${pct}%"></div></div></div>`;
}
function filteredCloudBackups(){
  const list=cloudData?.backups||[];
  const q=cloudQuery.trim().toLowerCase();
  return list.filter(b=>{
    if(cloudFilter==='ready'&&b.state!=='ready')return false;
    if(cloudFilter==='uploading'&&b.state==='ready')return false;
    if(!q)return true;
    const hay=[b.name,b.title_id||'',b.state,b.description||''].join(' ').toLowerCase();
    return hay.includes(q);
  });
}
function cloudRowsHtml(){
  const list=filteredCloudBackups();
  const canWrite=!!cloudData?.write;
  if(!list.length){
    return `<div class="inf-cloud-empty">${ic('cloud-upload')}<div><strong>${(cloudData?.backups||[]).length?'No matching cloud backups':'Your Cloud Vault is empty'}</strong><small>${(cloudData?.backups||[]).length?'Clear your search or filter to see all backups.':'Upload a save file, ZIP, or send a copy straight from your local Save Vault.'}</small></div></div>`;
  }
  return list.map(b=>{
    const ready=b.state==='ready';
    const bName=privacy()?'Private cloud backup':clean(b.name);
    const tid=b.title_id?`<span class="inf-cloud-tid">${clean(b.title_id)}</span>`:'<span class="inf-cloud-tid is-none">No Title ID</span>';
    const st=ready?'<span class="inf-cloud-state is-ready">Ready</span>':'<span class="inf-cloud-state is-up">Uploading</span>';
    const noteHtml=b.description&&!privacy()?`<p class="inf-cloud-desc">${clean(b.description)}</p>`:'';
    return `<article class="inf-cloud-row" data-cloud-id="${clean(b.id)}">
      <div class="inf-cloud-main">
        <span class="if-fileic">${ic(ready?'file-archive':'loader-circle')}</span>
        <div class="inf-cloud-meta">
          <div class="inf-cloud-name-line"><strong>${bName}</strong>${tid}${st}</div>
          <small>${bytes(b.size_bytes)} · ${b.created_at?time(b.created_at):'Pending'}</small>
          ${noteHtml}
        </div>
      </div>
      <div class="inf-cloud-actions">
        ${ready?`<button type="button" class="if-btn hot" data-cloud-act="pull" data-cloud-id="${clean(b.id)}" title="Download directly into your local Save Vault">${ic('archive')}Pull to Vault</button>`:''}
        ${ready?`<button type="button" class="if-btn" data-cloud-act="disk" data-cloud-id="${clean(b.id)}" title="Save a copy to your PC">${ic('cloud-download')}Save to PC</button>`:''}
        <button type="button" class="if-btn" data-cloud-act="note" data-cloud-id="${clean(b.id)}" ${canWrite?'':'disabled'} title="${canWrite?'Edit backup note':'Plan is read-only'}">${ic('file-code-2')}Note</button>
        <button type="button" class="if-icon" data-cloud-act="delete" data-cloud-id="${clean(b.id)}" title="${ready?'Delete cloud backup':'Cancel unfinished upload'}" aria-label="${ready?'Delete cloud backup':'Cancel unfinished upload'}">${ic('trash-2')}</button>
      </div>
    </article>`;
  }).join('');
}
function updateCloudListOnly(){
  const wrap=$('inf-cloud-list');
  if(wrap)wrap.innerHTML=cloudRowsHtml();
}
function renderCloudPage(){
  const connected=isCloudConnected();
  const canWrite=!!cloudData?.write;
  const userLabel=cloudData?.authorizedUser?(privacy()?'Private account':'@'+clean(cloudData.authorizedUser)):'';
  const statusPill=!connected?'<span class="inf-cloud-pill is-off">Not connected</span>'
    :cloudData?.write?'<span class="inf-cloud-pill is-ok">Read &amp; Write</span>'
    :cloudData?.read?'<span class="inf-cloud-pill is-warn">Read-only grace period</span>'
    :'<span class="inf-cloud-pill is-off">Unavailable</span>';
  let body=`<header class="inf-cmd-head inf-hub-cmd-head">
    <div class="inf-cmd-copy">
      <div class="inf-console-kicker">INFAMOUS · CLOUD STORAGE</div>
      <h2>Cloud Vault</h2>
      <p class="inf-cmd-sub">Offsite GarlicSaves cloud backups with direct Local Vault sync, 32 MiB multi-part transfers, and size verification. ${userLabel?`Signed in as <strong>${userLabel}</strong>.`:''}</p>
    </div>
    <div class="inf-cmd-actions">
      ${statusPill}
      ${connected?`<button type="button" class="if-btn hot" data-do="cloudUploadFile" ${canWrite?'':'disabled'}>${ic('cloud-upload')}Upload file / ZIP</button>`:''}
      ${connected?`<button type="button" class="if-btn" data-do="cloudUploadVault" ${canWrite&&rows.length?'':'disabled'}>${ic('archive')}Send from Vault</button>`:''}
      ${connected?btn('cloudRefresh','Refresh','refresh-cw'):btn('auth','Connect GarlicSaves','fingerprint','hot')}
    </div>
  </header>`;
  body+=`<div id="inf-cloud-prog-host">${cloudProgressHtml(cloudProgress)}</div>`;
  if(!connected){
    return body+`<div class="if-panel inf-cloud-gate">
      <div class="inf-dock-title">AUTHORIZATION REQUIRED</div>
      <h3>Connect GarlicSaves to unlock Cloud Vault</h3>
      <p>Cloud Vault stores up to 25 GB and 500 private backups on your GarlicSaves account. Authorize this installation once in your browser — your device credential stays encrypted on this PC.</p>
      <div class="if-buttons">${btn('auth','Connect GarlicSaves','fingerprint','hot')}${btn('vault','Open Local Vault','archive')}</div>
    </div>`;
  }
  if(cloudError){
    body+=`<div class="if-panel inf-cloud-alert">
      <div class="inf-dock-title">CLOUD VAULT NOTICE</div>
      <h3>Could not reach Cloud Vault</h3>
      <p>${clean(cloudError)}</p>
      <div class="if-buttons">${btn('cloudRefresh','Try again','refresh-cw','hot')}${btn('auth','Manage connection','fingerprint')}</div>
    </div>`;
  }
  if(cloudLoading&&!cloudData){
    return body+`<div class="if-panel inf-cloud-loading">${ic('loader-circle')}<span>Connecting to GarlicSaves Cloud Vault…</span></div>`;
  }
  if(cloudData){
    const quota=cloudData.quota||25000000000, used=cloudData.used||0, rem=Math.max(0,quota-used);
    const pct=quota>0?Math.min(100,(used/quota)*100):0;
    const hot=pct>=85;
    const slots=cloudData.count||0, maxSlots=cloudData.maxBackups||500;
    body+=`<section class="inf-cloud-telemetry">
      <div class="inf-cloud-stat">
        <div class="inf-cloud-stat-top"><span>Storage Forge</span><strong>${bytes(used)} <small>/ ${bytes(quota)}</small></strong></div>
        <div class="inf-cloud-gauge"><div class="inf-cloud-gauge-fill ${hot?'is-hot':''}" style="width:${pct.toFixed(1)}%"></div></div>
        <div class="inf-cloud-stat-foot"><span>${bytes(rem)} remaining</span><span>${pct.toFixed(1)}% used</span></div>
      </div>
      <div class="inf-cloud-stat">
        <div class="inf-cloud-stat-top"><span>Backup Slots</span><strong>${slots} <small>/ ${maxSlots}</small></strong></div>
        <div class="inf-cloud-gauge"><div class="inf-cloud-gauge-fill ${slots>=maxSlots*0.85?'is-hot':''}" style="width:${Math.min(100,(slots/maxSlots)*100).toFixed(1)}%"></div></div>
        <div class="inf-cloud-stat-foot"><span>${Math.max(0,maxSlots-slots)} slots open</span><span>${cloudData.expiry?'Plan until '+clean(cloudData.expiry):'No expiry listed'}</span></div>
      </div>
    </section>`;
    if(!cloudData.write&&cloudData.read){
      body+=`<div class="inf-cloud-grace">${ic('triangle-alert')}<span><strong>Read-only grace period:</strong> Your plan expired, so uploads and note edits are paused. You can still pull, download, or delete existing backups during the 30-day window.</span></div>`;
    }
    const readyCount=(cloudData.backups||[]).filter(b=>b.state==='ready').length;
    const upCount=(cloudData.backups||[]).length-readyCount;
    body+=`<div class="inf-cloud-toolbar">
      <div class="if-filter">${ic('search')}<input id="inf-cloud-search" autocomplete="off" value="${clean(cloudQuery)}" placeholder="Filter by filename, Title ID (PPSA / CUSA) or note…" aria-label="Filter cloud backups"></div>
      <div class="inf-cloud-filters">
        <button type="button" class="inf-cfilt ${cloudFilter==='all'?'active':''}" data-cloud-filter="all">All (${(cloudData.backups||[]).length})</button>
        <button type="button" class="inf-cfilt ${cloudFilter==='ready'?'active':''}" data-cloud-filter="ready">Ready (${readyCount})</button>
        <button type="button" class="inf-cfilt ${cloudFilter==='uploading'?'active':''}" data-cloud-filter="uploading">Uploading (${upCount})</button>
      </div>
    </div>
    <div class="inf-cloud-list" id="inf-cloud-list">${cloudRowsHtml()}</div>`;
  }
  return body;
}
async function refreshCloud(silent=false){
  if(!isCloudConnected()){cloudData=null;cloudError='';if(active==='cloud')render();return}
  cloudLoading=true;cloudError='';
  if(active==='cloud'&&!silent)render();
  try{
    cloudData=await api.cloudList();
  }catch(err){
    cloudError=String(err?.message||err).replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
    if(!silent)say(cloudError,true);
  }finally{
    cloudLoading=false;
    if(active==='cloud')render();
  }
}
function openCloudUploadFileModal(){
  if(!isCloudConnected())return auth();
  task('Choosing file',async()=>{
    const picked=await api.cloudPickFile();
    if(!picked)return;
    modal('Upload to Cloud Vault',`<p>Selected <strong>${clean(picked.name)}</strong> (${bytes(picked.size)}). Uploads stream in 32 MiB parts straight to storage with no credentials sent to storage.</p>
      <div class="inf-cloud-form">
        <label>Backup filename<input id="inf-cu-name" value="${clean(picked.name)}" maxlength="200"></label>
        <label>Title ID (optional, e.g. PPSA38500 or CUSA00419)<input id="inf-cu-tid" value="${clean((picked.name.match(/(PPSA|CUSA)\d{5}/i)||[''])[0].toUpperCase())}" placeholder="PPSA38500" maxlength="9"></label>
      </div>
      <div class="if-buttons"><button type="button" class="if-btn hot" id="inf-cu-go">${ic('cloud-upload')}Upload now</button>${btn('close','Cancel')}</div>`);
    $('inf-cu-go').onclick=()=>{
      const name=$('inf-cu-name').value.trim(), titleId=$('inf-cu-tid').value.trim().toUpperCase();
      if(titleId&&!/^(PPSA|CUSA)\d{5}$/.test(titleId)){say('Title ID must be PPSA or CUSA plus 5 digits.',true);return}
      dialog.close();
      task('Uploading to Cloud Vault',async()=>{
        try{
          await api.cloudUploadFile({filePath:picked.filePath,name,titleId});
          say('Uploaded to Cloud Vault.');
          await refreshCloud(true);
        }finally{cloudProgress=null;const h=$('inf-cloud-prog-host');if(h)h.innerHTML=''}
      });
    };
  });
}
function openCloudUploadVaultModal(preselectId=''){
  if(!isCloudConnected())return auth();
  if(!rows.length){say('Your local Save Vault is empty. Import a save first.',true);return}
  const initial=rows.find(r=>r.id===preselectId)||rows[0];
  const defaultName=initial.name.replace(/\.zip$/i,'')+'.zip';
  const defaultTid=/^(PPSA|CUSA)\d{5}$/i.test(String(initial.titleId||''))?String(initial.titleId).toUpperCase():'';
  modal('Send from Local Vault to Cloud',`<p>Packages the chosen local vault backup into a ZIP and uploads it to your GarlicSaves Cloud Vault.</p>
    <div class="inf-cloud-form">
      <label>Local vault backup<select id="inf-cv-id">${rows.map(r=>`<option value="${clean(r.id)}" ${r.id===initial.id?'selected':''}>${title(r)} (${bytes(r.size)})</option>`).join('')}</select></label>
      <label>Cloud filename (.zip)<input id="inf-cv-name" value="${clean(defaultName)}" maxlength="200"></label>
      <label>Title ID (optional)<input id="inf-cv-tid" value="${clean(defaultTid)}" placeholder="PPSA38500" maxlength="9"></label>
    </div>
    <div class="if-buttons"><button type="button" class="if-btn hot" id="inf-cv-go">${ic('cloud-upload')}Package &amp; Upload</button>${btn('close','Cancel')}</div>`);
  $('inf-cv-id').onchange=()=>{
    const r=rows.find(x=>x.id===$('inf-cv-id').value);
    if(!r)return;
    $('inf-cv-name').value=r.name.replace(/\.zip$/i,'')+'.zip';
    $('inf-cv-tid').value=/^(PPSA|CUSA)\d{5}$/i.test(String(r.titleId||''))?String(r.titleId).toUpperCase():'';
  };
  $('inf-cv-go').onclick=()=>{
    const vaultId=$('inf-cv-id').value, name=$('inf-cv-name').value.trim(), titleId=$('inf-cv-tid').value.trim().toUpperCase();
    if(titleId&&!/^(PPSA|CUSA)\d{5}$/.test(titleId)){say('Title ID must be PPSA or CUSA plus 5 digits.',true);return}
    dialog.close();
    task('Uploading Vault backup to Cloud',async()=>{
      try{
        await api.cloudUploadVault({vaultId,name,titleId});
        say('Local Vault backup uploaded to Cloud Vault.');
        if(active==='cloud')await refreshCloud(true);
      }finally{cloudProgress=null;const h=$('inf-cloud-prog-host');if(h)h.innerHTML=''}
    });
  };
}
function openCloudNoteModal(b){
  modal('Cloud Backup Note',`<p>Add or clear a note for <strong>${privacy()?'Private backup':clean(b.name)}</strong> (up to 1,500 characters).</p>
    <div class="inf-cloud-form">
      <label>Note<textarea id="inf-cn-text" rows="5" maxlength="1500" placeholder="Story progress, slot notes, mod setup…">${clean(b.description||'')}</textarea></label>
      <small id="inf-cn-count">${(b.description||'').length} / 1500</small>
    </div>
    <div class="if-buttons"><button type="button" class="if-btn hot" id="inf-cn-save">${ic('save')}Save note</button><button type="button" class="if-btn" id="inf-cn-clear">Clear</button>${btn('close','Cancel')}</div>`);
  const ta=$('inf-cn-text'), cnt=$('inf-cn-count');
  ta.oninput=()=>{cnt.textContent=`${ta.value.length} / 1500`};
  $('inf-cn-clear').onclick=()=>{ta.value='';cnt.textContent='0 / 1500'};
  $('inf-cn-save').onclick=()=>{
    const description=ta.value;
    dialog.close();
    task('Saving backup note',async()=>{
      await api.cloudDescribe({id:b.id,description});
      b.description=description;
      say(description?'Backup note saved.':'Backup note cleared.');
      if(active==='cloud')render();
    });
  };
}
function openCloudDeleteModal(b){
  const ready=b.state==='ready';
  modal(ready?'Delete cloud backup?':'Cancel unfinished upload?',`<p>${ready?'Permanently remove':'Cancel and remove'} <strong>${privacy()?'Private backup':clean(b.name)}</strong> (${bytes(b.size_bytes)}) from your GarlicSaves Cloud Vault? This cannot be undone.</p>
    <div class="if-buttons"><button type="button" class="if-btn hot" id="inf-cd-yes">${ic('trash-2')}${ready?'Delete permanently':'Cancel upload'}</button>${btn('close','Keep')}</div>`);
  $('inf-cd-yes').onclick=()=>{
    dialog.close();
    task(ready?'Deleting cloud backup':'Cancelling upload',async()=>{
      await api.cloudDelete({id:b.id});
      say(ready?'Cloud backup deleted.':'Unfinished upload cancelled.');
      await refreshCloud(true);
    });
  };
}
function fire(canvas){
  if(paused)return;
  const ctx=canvas.getContext('2d'),N=85,ps=Array.from({length:N},()=>[Math.random(),Math.random(),Math.random(),Math.random()*6]);
  let last=0;
  function step(now){
    if(!canvas.isConnected||paused)return;
    frame=requestAnimationFrame(step);
    if(doc.hidden||now-last<32)return;
    last=now;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(canvas.width!==w||canvas.height!==h){canvas.width=w;canvas.height=h}
    ctx.clearRect(0,0,w,h);
    const t=now/1000;
    ctx.globalCompositeOperation='lighter';ctx.shadowBlur=6;
    for(const [u,v,r,s] of ps){
      const p=(v+t*(.04+.14*r))%1,x=u*w+Math.sin(s+t)*16+45*p,y=h*(1-p),a=Math.sin(Math.PI*p)*(.65+.24*Math.cos(t*4+s));
      ctx.strokeStyle=ctx.shadowColor=active==='v'?`rgba(186,88,255,${a})`:`rgba(255,${65+r*110},44,${a})`;
      ctx.lineWidth=.6+r*1.3;ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x+r*2,y-1-r*3);ctx.stroke();
    }
  }
  frame=requestAnimationFrame(step);
}
function motion(){
  doc.body.classList.toggle('if-still',paused);
  const b=bar.querySelector('[data-do="motion"]');b.innerHTML=ic(paused?'play':'pause');b.title=paused?'Play motion':'Pause motion';b.setAttribute('aria-label',b.title);
}
const PIPE_STAGES=['console','download','library','upload'];
function syncPipeline(k=active){
  const pipe=$('infPipelineBar');
  if(!pipe)return;
  const idx=PIPE_STAGES.indexOf(k);
  const onHub=!!doc.body.dataset.hub;
  pipe.hidden=onHub||idx<0;
  if(!pipe.hidden){
    pipe.querySelectorAll('.inf-pipe-step').forEach(b=>{
      const s=PIPE_STAGES.indexOf(b.dataset.pipe);
      b.classList.toggle('active',s===idx);
      b.classList.toggle('done',s>=0&&s<idx);
      if(s===idx)b.setAttribute('aria-current','step');else b.removeAttribute('aria-current');
    });
  }
  const host=$('transferConsoleHost')?.value?.trim()||'';
  const sideName=$('sidebarConsoleName')?.textContent?.trim()||'';
  const linked=!!host;
  const pill=$('infPipeTarget'),txt=$('infPipeTargetText');
  if(pill&&txt){
    pill.classList.toggle('is-linked',linked);
    txt.textContent=linked?(sideName&&sideName!=='Not connected'?`${sideName} · ${host}`:host):'No PS5 linked';
  }
}
function setSettingsTab(tab){
  const page=$('settingsPage');
  if(!page)return;
  const key=['general','storage','oracle','advanced','secret'].includes(tab)?tab:'general';
  page.querySelectorAll('.inf-stab').forEach(b=>b.classList.toggle('active',b.dataset.stab===key));
  page.querySelectorAll('.inf-spanel').forEach(p=>{const on=p.dataset.spanel===key;p.classList.toggle('active',on);p.hidden=!on});
  try{localStorage.setItem('infSettingsTab',key)}catch{}
}
function openFixer(){
  go('help');
  requestAnimationFrame(()=>{
    const card=$('ps5FixerCard');
    if(!card)return;
    card.scrollIntoView({behavior:'smooth',block:'center'});
    card.classList.remove('inf-fixer-pulse');
    void card.offsetWidth;
    card.classList.add('inf-fixer-pulse');
  });
}
function open(k){
  location(k);doc.body.dataset.hub=k;signed();render();syncPipeline(k);hub.scrollTop=0;
}
function leave(k){
  cancelAnimationFrame(frame);
  delete doc.body.dataset.hub;doc.body.classList.remove('if-five');location(k);signed();syncPipeline(k);
}
window.infNav={leave,syncPipeline,setSettingsTab,openFixer};
function go(k){
  if(k==='npcBuilder'){task("Starting Infamous's NPC Builder…",()=>api.npcBuilder());return}
  if(k==='checkUpdates'){go('settings');setSettingsTab('general');requestAnimationFrame(()=>{$('updateCheckBtn')?.scrollIntoView({block:'center'});$('updateCheckBtn')?.click()});return}
  if(['home','vi','v','vault','cloud','savedb','community','cryptoTools'].includes(k)){open(k);if(k==='cloud')refreshCloud();if(k==='savedb')loadSaveDb(savedbTitle,savedbPage);return}
  if(['download','console','upload','library','settings','help','history','jb'].includes(k)){
    doc.querySelector(`.nav-item[data-page="${k}"]`)?.click();
    if(k==='library')showLibraryWorkspace();
    return
  }
  run(k)
}
async function view(d){
  if(!d)return;
  rows=await api.list();detail=d;
  selected=Math.max(0,d.files.findIndex(f=>['GTA VI','Encrypted image','GTA V slot'].includes(f.kind)));
  open('vault');
  if(d.files.length>1)say(`${d.files.length} files kept together. Choose a slot to edit.`);
}
function search(){
  modal('Find tools & saves',`<div class="if-filter">${ic('search')}<input autofocus id="if-query" placeholder="Search by game, tool or filename…" aria-label="Search tools and saves"></div><div id="if-results"></div>`);
  const query=$('if-query');
  const update=()=>{
    const q=query.value.toLowerCase().trim();
    $('if-results').innerHTML=actions.filter(([a,t])=>t.toLowerCase().includes(q)).map(([a,t,i])=>`<button type="button" data-go="${a}">${ic(i)} ${t} ${ic('arrow-up-right')}</button>`).join('')+rows.filter(d=>!privacy()&&[d.name,d.titleId,d.game].join(' ').toLowerCase().includes(q)).slice(0,25).map(item).join('')||'<p>No matching tools or saves.</p>'
  };
  update();query.addEventListener('input',update);query.addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();$('if-results').querySelector('button')?.click()}});query.focus();
}
function auth(){
  if($('installationId').value){go('settings');setSettingsTab('oracle');$('authorizeDeviceBtn').scrollIntoView({block:'center'});return}
  modal('Connect GarlicSaves',`<p>Approve this installation in your browser. The app stores its device credential using Windows encryption. Your password stays with GarlicSaves.</p><p>Remote decryption, encryption and resigning send the selected save to GarlicSaves workers. You can use the vault and edit local GTA VI slots offline.</p><div class="if-buttons">${btn('authorize','Continue in browser','fingerprint','hot')}${btn('close','Cancel')}</div>`);
}
function bytesPanel(d,n,offset){
  return task('Verifying file',async()=>{
    const f=d.files[n],raw=await api.readBytes(d.id,n,offset);
    const readOnly=['GTA VI','Encrypted image','Metadata'].includes(f.kind);
    const addr=i=>i.toString(16).toUpperCase().padStart(8,'0');
    const block=raw.toUpperCase().match(/.{1,32}/g).map((v,i)=>{
      const vals=v.match(/../g);
      const printable=vals.map(b=>{const c=parseInt(b,16);return c>31&&c<127?String.fromCharCode(c):'·'}).join('');
      return `<div class="bytes-row"><code>${addr(offset+i*16)}</code><input aria-label="Hex at ${addr(offset+i*16)}" spellcheck="false" maxlength="${vals.length*3-1}" value="${vals.join(' ')}" ${readOnly?'readonly':''}><code>${clean(printable)}</code></div>`;
    }).join('');
    modal(d.game==='Grand Theft Auto V'?'GTA V · Slot inspector':'File inspector',`<div class="if-addr"><button id="if-prev" ${!offset?'disabled':''}>‹ Back</button><span>Offset 0x</span><input id="if-offset" aria-label="Hex offset" maxlength="8" value="${addr(offset)}"><button id="if-jump">Go</button><button id="if-next" ${offset+256>=f.size?'disabled':''}>Next ›</button></div>
    <div class="if-bytes">${block}</div><p id="if-hex-msg">${readOnly?'Read only. This format has a dedicated workflow.':'Edit hex pairs to create a new copy. This preserves length. Game-specific checksums are not recalculated.'}</p>
    ${readOnly?'':`<button id="if-apply-bytes" class="if-btn hot" disabled>Create revision</button>`}`);
    const fields=[...dialog.querySelectorAll('.bytes-row input')],apply=$('if-apply-bytes');
    const value=()=>fields.map(x=>x.value.replace(/\s/g,'')).join('').toLowerCase();
    fields.forEach(x=>x.oninput=()=>{
      if(!apply)return;
      for(const q of fields)q.classList.toggle('altered',q.value!==q.defaultValue);
      apply.disabled=value()===raw||!fields.every(q=>q.value.length===q.maxLength&&/^[a-fA-F0-9]{2}( [a-fA-F0-9]{2})*$/.test(q.value));
    });
    const jump=t=>{
      if(!Number.isSafeInteger(t)||t>=f.size||t<0){$('if-hex-msg').textContent='Offset outside this file.';return}
      if(value()!==raw&&!confirm('Discard unsaved changes to this page?'))return;
      bytesPanel(d,n,t);
    };
    $('if-jump').onclick=()=>jump(Number('0x'+$('if-offset').value));
    $('if-prev').onclick=()=>jump(Math.max(0,offset-256));$('if-next').onclick=()=>jump(offset+256);
    if(apply)apply.onclick=()=>task('Saving a revision',async()=>{
      const result=await api.editBytes(d.id,n,offset,value());
      dialog.close();await view(result);selected=n;render();say('Edited copy saved. The previous version is still in your vault.');
    });
  })
}
function run(k){
  const d=detail,n=selected;
  if(k==='close')return dialog.close();
  if(k==='search')return search();
  if(k==='about')return modal('InfamousGTA6 Editor',`<p>${clean(appVersion)} · Windows x64</p><p>InfamousGTA6 Editor desktop workspace and save studio. Not affiliated with or endorsed by Sony Interactive Entertainment or Rockstar Games.</p>`);
  if(k==='bytes')return bytesPanel(d,n,0);
  if(k==='credits')return api.credits();
  if(k==='notices')return api.notices();
  if(k==='auth')return auth();
  if(k==='authorize'){go('settings');setSettingsTab('oracle');$('authorizeDeviceBtn').scrollIntoView({block:'center'});$('authorizeDeviceBtn').click();return}
  if(k==='motion'){paused=!paused;localStorage.setItem('infMotion',paused?'off':'on');motion();if(!paused&&$('if-fire'))fire($('if-fire'));return}
  if(k==='files'||k==='folder')return task('Importing',async()=>view(await api.choose(k==='folder')));
  if(k==='dismiss'){detail=null;return render()}
  if(k==='launch'||k==='edit')return task('Starting Studio',()=>k==='launch'?api.studio():api.studio(d.id,n));
  if(k==='export'||k==='exportfile')return task('Verifying copy',async()=>{if(await api.exportCopy(d.id,k==='export'?null:n))say('Copy exported.')});
  if(k==='vaultToCloud')return openCloudUploadVaultModal(d?.id||'');
  if(k==='cloudRefresh')return refreshCloud();
  if(k==='savedbRefresh')return loadSaveDb(savedbTitle,savedbPage);
  if(k==='savedbGo'){
    const q=($('inf-savedb-input')?.value||savedbInput||'').trim().toUpperCase();
    if(/^(PPSA|CUSA)\d{5}$/.test(q))return loadSaveDb(q,1);
    if(savedbSuggestions.length)return loadSaveDb(savedbSuggestions[0].title_id,1);
    return say('Enter a Title ID like PPSA38500 or pick a game from the suggestions.',true);
  }
  if(k==='cloudUploadFile')return openCloudUploadFileModal();
  if(k==='cloudUploadVault')return openCloudUploadVaultModal();
  if(k==='replace')return task('Making revision',async()=>view(await api.replace(d.id,n)));
  if(k==='remove')return task('Checking backup',async()=>{if(await api.remove(d.id)){detail=null;rows=await api.list();open('vault')}});
  if(k==='removeAll')return task('Deleting saves',async()=>{if(await api.removeAll(active==='vi'?'Grand Theft Auto VI':'')){detail=null;rows=await api.list();render();say('Saves deleted.')}});
  if(k==='return')return modal('Prepare a return',`<p>First check the destination console, title and account. Returning a save can overwrite existing data. This step prepares your encrypted selection for review.</p><div class="if-buttons">${btn('stage','Prepare selection','monitor-up','hot')}${btn('close','Cancel')}</div>`);
  if(k==='stage')return task('Checking save',async()=>{
    const entries=d.files.map((f,i)=>[f,i]).filter(([f])=>f.kind==='Encrypted image');
    const folder=await api.resolve(d.id,entries.length===1?entries[0][1]:null);
    go('upload');await startUpload({external:{folder,titleId:d.titleId||''}});
  });
  if(k==='resign'){
    go('library');say('Select a save in your library, then choose Resign and check the receiving account.');return
  }
  if(k==='encrypt'||k==='decrypt'||k==='encfolder'||k==='decfile'){
    if(k==='decrypt'||k==='decfile'){
      if(!$('installationId').value&&!$('workerKey').value)return auth();
      
    }
    return task('Opening save tools',async()=>{
      let path;
      if(k==='decfile'||k==='encfolder')path=await api.resolve(d.id,k==='decfile'?n:null);
      const action=k==='decrypt'||k==='decfile'?'decrypt-save':'encrypt-save';
      showLibraryWorkspace();
      await window.GarlicUiActions.run(action,{path});
    })
  }
  if(actions.some(([id])=>id===k))go(k);
}
doc.addEventListener('click',e=>{
  const sp=e.target.closest('[data-sdb-pick]');
  if(sp&&sp.closest('#infhub')){loadSaveDb(sp.dataset.sdbPick,1);return}
  const spg=e.target.closest('[data-sdb-page]');
  if(spg&&spg.closest('#infhub')){const p=Number(spg.dataset.sdbPage);if(p>=1)loadSaveDb(savedbTitle,p);return}
  const sa=e.target.closest('[data-sdb-act]');
  if(sa&&sa.closest('#infhub')){
    const act=sa.dataset.sdbAct, eid=Number(sa.dataset.sdbId);
    const entry=(savedbData?.entries||[]).find(x=>x.id===eid);
    if(!entry)return;
    return task(act==='pull'?'Pulling Save DB archive to Vault':'Downloading Save DB ZIP',async()=>{
      try{
        const res=await api.savedbDownload({entryId:entry.id,titleId:entry.title_id,title:entry.title,mode:act==='pull'?'vault':'disk'});
        if(res?.canceled)return;
        if(act==='pull'&&res?.record){await view(res.record);say('Community save pulled into your local Save Vault. Remember to resign for your PSN account before returning.')}
        else if(res?.ok){say('Save DB ZIP downloaded to your PC.')}
      }finally{cloudProgress=null;const h=$('inf-cloud-prog-host');if(h)h.innerHTML=''}
    });
  }
  const cf=e.target.closest('[data-cloud-filter]');
  if(cf&&cf.closest('#infhub')){cloudFilter=cf.dataset.cloudFilter;render();return}
  const ca=e.target.closest('[data-cloud-act]');
  if(ca&&ca.closest('#infhub')){
    const act=ca.dataset.cloudAct, cid=ca.dataset.cloudId;
    const b=(cloudData?.backups||[]).find(x=>x.id===cid);
    if(!b)return;
    if(act==='note')return openCloudNoteModal(b);
    if(act==='delete')return openCloudDeleteModal(b);
    if(act==='pull'||act==='disk'){
      return task(act==='pull'?'Pulling to Local Vault':'Saving to PC',async()=>{
        try{
          const res=await api.cloudDownload({id:b.id,name:b.name,size_bytes:b.size_bytes,mode:act==='pull'?'vault':'disk'});
          if(res?.canceled)return;
          if(act==='pull'&&res?.record){await view(res.record);say('Cloud backup pulled into your local Save Vault.')}
          else if(res?.ok){say('Cloud backup saved to your PC.')}
        }finally{cloudProgress=null;const h=$('inf-cloud-prog-host');if(h)h.innerHTML=''}
      });
    }
    return;
  }
  const b=e.target.closest('[data-do],[data-go],[data-open],[data-index]');
  if(!b||!b.closest('#infhub,#infside,#infbar,#if-dialog,.if-about'))return;
  if(dialog.open&&dialog.contains(b))dialog.close();
  const {do:a,go:k,open:id,index}=b.dataset;
  if(a)return run(a);
  if(k)return go(k);
  if(id)return task('Reading backup',async()=>view(await api.info(id)));
  if(index!=null){
    const scroll=hub.querySelector('.if-members-scroll').scrollTop,q=$('if-filter').value,y=hub.scrollTop;
    selected=Number(index);render();$('if-filter').value=q;$('if-filter').dispatchEvent(new Event('input'));hub.querySelector('.if-members-scroll').scrollTop=scroll;hub.scrollTop=y;
  }
});
doc.addEventListener('keydown',e=>{
  if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();search()}
  if(!dialog.open&&(e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='o'){e.preventDefault();run('files')}
});
let depth=0;
const clear=()=>{depth=0;$('if-drop').hidden=true};
for(const type of ['dragenter','dragover','drop','dragleave'])window.addEventListener(type,e=>{
  if(!doc.body.dataset.hub||!Array.from(e.dataTransfer?.types||[]).includes('Files'))return;
  e.preventDefault();e.stopImmediatePropagation();
  if(type==='dragenter'){depth++;$('if-drop').hidden=false}
  if(type==='dragover')e.dataTransfer.dropEffect='copy';
  if(type==='dragleave'&&--depth<=0)clear();
  if(type==='drop'){
    clear();const files=[...e.dataTransfer.files];
    if(files.length)task('Checking & copying',async()=>view(await api.importFiles(files)));
  }
},true);
window.addEventListener('blur',clear);
$('infCollect').onclick=()=>{
  if(!decryptedWorkspace)return say('Open a decrypted save first.');
  if(editorDirty)return say('Apply the pending file edits first.');
  return task('Copying workspace',async()=>view(await api.archiveWorkspace(decryptedWorkspace)));
};
doc.addEventListener('click',e=>{
  const pipeBtn=e.target.closest('.inf-pipe-step[data-pipe]');
  if(pipeBtn){go(pipeBtn.dataset.pipe);return}
  if(e.target.closest('[data-pipe-fixer]')){openFixer();return}
  const stab=e.target.closest('.inf-stab[data-stab]');
  if(stab){setSettingsTab(stab.dataset.stab);return}
});
function renderSecretToggle(st){
  velActive=Boolean(st&&st.primary==='velocity');
  signed();
  if(!$('velUnlockedCard'))return;
  const isVel=velActive;
  $('velUseGarlicBtn')?.classList.toggle('btn-primary',!isVel);
  $('velUseVelocityBtn')?.classList.toggle('btn-primary',isVel);
  const badge=$('velActiveBadge');
  if(badge)badge.textContent=isVel
    ? 'Active PS5 backend: Velocity ('+(st.url||'https://api.vty.dev')+') — active across Pairing, Download, Upload, Browse Saves & GTA VI Studio.'
    : 'Active PS5 backend: GarlicSaves (Default) — click Velocity above to switch all PS5 transfer & save tools.';
}
async function refreshSecretToggle(){
  if(!api.velocity)return;
  try{renderSecretToggle(await api.velocity({action:'state'}))}catch{}
}
if($('velUseVelocityBtn')){
  const doSwitch=async to=>{
    const msg=$('velStatus');
    if(msg)msg.textContent='Switching backend…';
    try{
      const st=await api.velocity({action:'switch',primary:to});
      renderSecretToggle(st);
      if(msg)msg.textContent=to==='velocity'?'Switched to Velocity (https://api.vty.dev).':'Switched back to GarlicSaves.';
    }catch(e){
      if(msg)msg.textContent=e.message||'Could not switch backend.';
    }
  };
  $('velUseGarlicBtn').onclick=()=>doSwitch('garlic');
  $('velUseVelocityBtn').onclick=()=>doSwitch('velocity');
  $('velTestBtn').onclick=async()=>{
    const msg=$('velStatus');
    if(msg)msg.textContent='Testing https://api.vty.dev…';
    try{
      const r=await api.velocity({action:'test'});
      if(msg)msg.textContent=r.detail||(r.ok?'Velocity online.':'Velocity unreachable.');
    }catch(e){
      if(msg)msg.textContent=e.message||'Velocity test failed.';
    }
  };
  refreshSecretToggle();
}
function renderNpcFeatures(st){
  const unlocked=$('npcFeatUnlockedCard');
  const open=Boolean(st&&st.npcBuilderUnlocked);
  const navBtn=side.querySelector('[data-go="npcBuilder"]');
  if(navBtn)navBtn.hidden=!open;
  if(st&&st.included===false){const card=$('discordSignInBtn')?.closest('.card');if(card)card.hidden=true;const admin=$('ownerAdminCard');if(admin)admin.style.display='none';}
  if(!unlocked)return;
  unlocked.hidden=!open;
  if(open){
    const inp=$('npcFeatPathInput'), badge=$('npcFeatDetectBadge');
    if(inp)inp.value=st.npcBuilderPath||'';
    if(badge){
      if(st.ready)badge.textContent='Local Custom NPC Builder detected and ready at: '+st.detectedRoot;
      else if(st.found)badge.textContent='Found Custom-Build at '+st.detectedRoot+', but gta6-extract/sixng_out/clothes2 is missing next to it.';
      else badge.textContent='Not found yet — move your "Custom NPC Builder" folder into the InfamousGTA6 Editor install folder or pick it below.';
    }
  }
}
async function refreshNpcFeatures(){
  if(!api.velocity)return;
  try{renderNpcFeatures(await api.velocity({action:'npc_state'}))}catch{}
}
if($('npcFeatBrowseBtn')){
  $('npcFeatBrowseBtn').addEventListener('click',async()=>{
    if(!api.pickNpcFolder)return;
    const picked=await api.pickNpcFolder();
    if(picked&&$('npcFeatPathInput'))$('npcFeatPathInput').value=picked;
  });
  $('npcFeatSavePathBtn')?.addEventListener('click',async()=>{
    const msg=$('npcFeatStatus'), p=($('npcFeatPathInput')?.value||'').trim();
    if(msg)msg.textContent='Checking folder…';
    try{
      const st=await api.velocity({action:'npc_set_path',path:p});
      renderNpcFeatures(st);
      if(msg)msg.textContent=st.ready?'Saved and verified!':'Folder saved (check gta6-extract next to Custom-Build).';
    }catch(e){
      if(msg)msg.textContent=e.message||'Invalid folder.';
    }
  });
  $('npcFeatResetPathBtn')?.addEventListener('click',async()=>{
    const msg=$('npcFeatStatus');
    try{
      const st=await api.velocity({action:'npc_set_path',path:''});
      renderNpcFeatures(st);
      if(msg)msg.textContent='Reset to auto-detect inside the InfamousGTA6 Editor install folder.';
    }catch(e){
      if(msg)msg.textContent=e.message||'Could not reset folder.';
    }
  });
}
// Standalone EXE-only Discord Sign-In & live JSON allowlist sync
const DISCORD_TOKEN_KEY='infDiscordToken', DISCORD_USER_KEY='infDiscordUser', DISCORD_CID_KEY='infDiscordClientId', DISCORD_ALLOW_KEY='infDiscordAllowlistUrl', OWNER_GIST_TOKEN_KEY='infOwnerGistToken';
const OWNER_ID='818129246102355998';
let ownerEntries=[];
function renderOwnerAllowlist(){
  const tbody=$('ownerAllowlistRows');
  if(!tbody)return;
  if(!ownerEntries.length){
    tbody.innerHTML='<tr><td colspan="3" class="hint">No Discord IDs in allowlist.json yet.</td></tr>';
    return;
  }
  tbody.innerHTML=ownerEntries.map(e=>{
    const isMe=e.id===OWNER_ID;
    const escId=String(e.id).replace(/[<>&"]/g,'');
    const escNote=String(e.note||'').replace(/[<>&"]/g,c=>({'<':'&lt;','>':'&gt;','&':'&amp;','"':'&quot;'}[c]));
    return `<tr><td><code>${escId}</code></td><td>${escNote||(isMe?'Owner':'')}</td><td>${isMe?'<span class="hint">Owner</span>':`<button type="button" data-owner-del="${escId}">Revoke</button>`}</td></tr>`;
  }).join('');
}
function renderDiscordState(user){
  window.infCommunity?.setUser(user&&user.id?user:null);
  const badge=$('discordUserBadge'), inBtn=$('discordSignInBtn'), refBtn=$('discordRefreshBtn'), outBtn=$('discordSignOutBtn'), adminCard=$('ownerAdminCard');
  if(!badge)return;
  if(user&&user.id){
    badge.textContent=`Signed in as ${user.displayName||user.username} (@${user.username} · ID ${user.id})`;
    if(inBtn)inBtn.hidden=true;
    if(refBtn)refBtn.hidden=false;
    if(outBtn){outBtn.disabled=false;outBtn.title='Sign out of Discord';}
    if(adminCard)adminCard.hidden=String(user.id)!==OWNER_ID;
  }else{
    badge.textContent='Sign in with your Discord account to link your profile.';
    if(inBtn)inBtn.hidden=false;
    if(refBtn)refBtn.hidden=true;
    if(outBtn){outBtn.disabled=true;outBtn.title='You are not signed in';}
    if(adminCard)adminCard.hidden=true;
  }
}
async function getStoredSecret(secretKey,legacyStorageKey){
  const legacy=localStorage.getItem(legacyStorageKey)||'';
  if(legacy){
    localStorage.removeItem(legacyStorageKey);
    if(api.secretSet){try{await api.secretSet(secretKey,legacy)}catch{}}
    return legacy;
  }
  if(api.secretGet){try{return (await api.secretGet(secretKey))||''}catch{return ''}}
  return '';
}
async function setStoredSecret(secretKey,legacyStorageKey,value){
  localStorage.removeItem(legacyStorageKey);
  if(api.secretSet){await api.secretSet(secretKey,value)}
}
async function clearStoredSecret(secretKey,legacyStorageKey){
  localStorage.removeItem(legacyStorageKey);
  if(api.secretDelete){try{await api.secretDelete(secretKey)}catch{}}
}
async function syncDiscordAccess(silent=false){
  const token=await getStoredSecret('discordToken',DISCORD_TOKEN_KEY);
  const allowlistUrl=($('discordAllowlistInput')?.value||localStorage.getItem(DISCORD_ALLOW_KEY)||'').trim();
  const msg=$('discordStatus');
  if(!token){
    renderDiscordState(null);
    if(api.velocity){try{renderNpcFeatures(await api.velocity({action:'npc_set_unlocked',unlocked:false}))}catch{}}
    return;
  }
  if(!api.discordCheck){
    try{renderDiscordState(JSON.parse(localStorage.getItem(DISCORD_USER_KEY)||'null'))}catch{}
    refreshNpcFeatures();
    return;
  }
  try{
    const res=await api.discordCheck({token,allowlistUrl});
    if(res&&res.user){
      localStorage.setItem(DISCORD_USER_KEY,JSON.stringify(res.user));
      renderDiscordState(res.user);
      if(api.velocity)renderNpcFeatures(await api.velocity({action:'npc_set_unlocked',unlocked:Boolean(res.features&&res.features.npcBuilder)}));
      if(!silent&&msg)msg.textContent='Access refreshed.';
    }
  }catch(e){
    const errText=String(e?.message||e||'');
    if(/expired/i.test(errText)){
      await clearStoredSecret('discordToken',DISCORD_TOKEN_KEY);localStorage.removeItem(DISCORD_USER_KEY);
      renderDiscordState(null);
      if(api.velocity)try{renderNpcFeatures(await api.velocity({action:'npc_set_unlocked',unlocked:false}))}catch{}
      if(!silent&&msg)msg.textContent='Discord session expired — please sign in again.';
      return;
    }
    try{renderDiscordState(JSON.parse(localStorage.getItem(DISCORD_USER_KEY)||'null'))}catch{}
    refreshNpcFeatures();
    if(!silent&&msg)msg.textContent=errText;
  }
}
window.infCommunity.connect({
  api,
  token:()=>getStoredSecret('discordToken',DISCORD_TOKEN_KEY),
  signIn:()=>$('discordSignInBtn').onclick(),
  signOut:()=>$('discordSignOutBtn').click(),
  signInMessage:()=>$('discordStatus')?.textContent||''
});
if($('discordSignInBtn')){
  // Forget the previous Discord application if it was saved on this PC.
  if(localStorage.getItem(DISCORD_CID_KEY)==='1583215607908929738')localStorage.removeItem(DISCORD_CID_KEY);
  if($('discordClientIdInput'))$('discordClientIdInput').value=localStorage.getItem(DISCORD_CID_KEY)||'';
  if($('discordAllowlistInput'))$('discordAllowlistInput').value=localStorage.getItem(DISCORD_ALLOW_KEY)||'';
  $('discordClientIdInput')?.addEventListener('change',e=>localStorage.setItem(DISCORD_CID_KEY,(e.target.value||'').trim()));
  $('discordAllowlistInput')?.addEventListener('change',e=>localStorage.setItem(DISCORD_ALLOW_KEY,(e.target.value||'').trim()));
  if(api.discordDefaults){
    api.discordDefaults().then(d=>{
      if(d&&d.hasClientId&&d.hasAllowlist&&$('discordConfigRow'))$('discordConfigRow').hidden=true;
    }).catch(()=>{});
  }
  $('discordSignInBtn').onclick=async()=>{
    const msg=$('discordStatus');
    const clientId=($('discordClientIdInput')?.value||localStorage.getItem(DISCORD_CID_KEY)||'').trim();
    const allowlistUrl=($('discordAllowlistInput')?.value||localStorage.getItem(DISCORD_ALLOW_KEY)||'').trim();
    if(clientId)localStorage.setItem(DISCORD_CID_KEY,clientId);
    if(allowlistUrl)localStorage.setItem(DISCORD_ALLOW_KEY,allowlistUrl);
    if(msg)msg.textContent='Opening Discord in your browser…';
    try{
      const res=await api.discordSignIn({clientId,allowlistUrl});
      await setStoredSecret('discordToken',DISCORD_TOKEN_KEY,res.token);
      localStorage.setItem(DISCORD_USER_KEY,JSON.stringify(res.user||{}));
      renderDiscordState(res.user);
      if(api.velocity)renderNpcFeatures(await api.velocity({action:'npc_set_unlocked',unlocked:Boolean(res.features&&res.features.npcBuilder)}));
      if(msg)msg.textContent='Signed in with Discord!';
    }catch(e){
      if(msg)msg.textContent=String(e?.message||e||'Discord sign-in failed.').replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
    }
  };
  $('discordRefreshBtn')?.addEventListener('click',()=>{
    if($('discordStatus'))$('discordStatus').textContent='Refreshing access…';
    syncDiscordAccess(false);
  });
  $('discordSignOutBtn')?.addEventListener('click',async()=>{
    await clearStoredSecret('discordToken',DISCORD_TOKEN_KEY);
    localStorage.removeItem(DISCORD_USER_KEY);
    renderDiscordState(null);
    if(api.velocity)try{renderNpcFeatures(await api.velocity({action:'npc_set_unlocked',unlocked:false}))}catch{}
    if($('discordStatus'))$('discordStatus').textContent='Signed out.';
  });
  // Owner-only GitHub Gist allowlist controls
  if($('ownerGistTokenInput')){
    getStoredSecret('ownerGistToken',OWNER_GIST_TOKEN_KEY).then(v=>{if($('ownerGistTokenInput'))$('ownerGistTokenInput').value=v||''}).catch(()=>{});
    const cleanErr=e=>String(e?.message||e||'Request failed.').replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
    const loadGist=async()=>{
      const tok=($('ownerGistTokenInput').value||'').trim(), msg=$('ownerAdminStatus');
      if(!tok){if(msg)msg.textContent='Paste your GitHub Gist token first.';return}
      await setStoredSecret('ownerGistToken',OWNER_GIST_TOKEN_KEY,tok);
      if(msg)msg.textContent='Loading allowlist.json from GitHub Gist…';
      try{
        const res=await api.gistAdminLoad({token:tok});
        ownerEntries=res.entries||[];
        renderOwnerAllowlist();
        if($('ownerAdminBody'))$('ownerAdminBody').hidden=false;
        if(msg)msg.textContent=`Loaded ${ownerEntries.length} allowed user(s).`;
      }catch(e){
        if(msg)msg.textContent=cleanErr(e);
      }
    };
    const saveGist=async(nextEntries,okMsg)=>{
      const tok=($('ownerGistTokenInput').value||'').trim(), msg=$('ownerAdminStatus');
      if(!tok){if(msg)msg.textContent='Paste your GitHub Gist token first.';return}
      if(msg)msg.textContent='Saving to GitHub Gist…';
      try{
        const res=await api.gistAdminSave({token:tok,entries:nextEntries});
        ownerEntries=res.entries||nextEntries;
        renderOwnerAllowlist();
        if(msg)msg.textContent=okMsg||'Saved to GitHub Gist!';
      }catch(e){
        if(msg)msg.textContent=cleanErr(e);
      }
    };
    $('ownerAdminLoadBtn')?.addEventListener('click',loadGist);
    $('ownerAddUserBtn')?.addEventListener('click',()=>{
      const id=($('ownerAddIdInput')?.value||'').trim();
      const note=($('ownerAddNoteInput')?.value||'').trim().slice(0,60);
      const msg=$('ownerAdminStatus');
      if(!/^\d{17,22}$/.test(id)){if(msg)msg.textContent='Discord User ID must be a 17–22 digit number.';return}
      const next=[{id,note},...ownerEntries.filter(e=>e.id!==id)];
      if($('ownerAddIdInput'))$('ownerAddIdInput').value='';
      if($('ownerAddNoteInput'))$('ownerAddNoteInput').value='';
      saveGist(next,`Added ${id} to allowlist.json!`);
    });
    $('ownerAllowlistRows')?.addEventListener('click',ev=>{
      const id=ev.target?.dataset?.ownerDel;
      if(!id||id===OWNER_ID)return;
      saveGist(ownerEntries.filter(e=>e.id!==id),`Revoked ${id} from allowlist.json.`);
    });
  }
  syncDiscordAccess(true);
}else{
  refreshNpcFeatures();
}
setSettingsTab(localStorage.getItem('infSettingsTab')||'general');
api.revision(d=>{view(d);say('GTA VI revision saved to your vault.')});
if(typeof api.onCloudProgress==='function'){
  api.onCloudProgress(info=>{
    cloudProgress=info&&info.phase!=='done'?info:null;
    const host=$('inf-cloud-prog-host');
    if(host)host.innerHTML=cloudProgressHtml(cloudProgress);
  });
}
motion();
const startPage=new URLSearchParams(window.location.search).get('page');
{
  const KEY='infamous-ps5-tested';
  const AREAS=['Money','Weapons and ammo','Weapon part swaps','Cars and garages','Wardrobe and outfits','Lucia and Jason','Teleport','100% and trophies','Fix a problem','Send to PS5'];
  let done=[];try{done=JSON.parse(localStorage.getItem(KEY))||[]}catch{}
  $('helpPage')?.insertAdjacentHTML('beforeend',`<div class="card inf-xfer-card" id="ps5TestedCard" style="margin-top:16px"><div class="inf-dock-title">YOUR PS5 TEST LOG</div><h3>Tested on my PS5</h3><p class="card-hint">Tick a feature once you have checked it in game.</p><div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:8px">${AREAS.map(a=>`<label><input type="checkbox" value="${a}"${done.includes(a)?' checked':''}> ${a}</label>`).join('')}</div></div>`);
  $('ps5TestedCard')?.addEventListener('change',()=>localStorage.setItem(KEY,JSON.stringify([...$('ps5TestedCard').querySelectorAll('input:checked')].map(i=>i.value))));
}
if(['console','download','upload','library','settings','help','history'].includes(startPage))go(startPage);
else if(['home','vi','v','vault','cloud','savedb','cryptoTools'].includes(startPage)){open(startPage);if(startPage==='cloud')refreshCloud();if(startPage==='savedb')loadSaveDb(savedbTitle,1);}
else open('home');
api.list().then(r=>{rows=r;render()}).catch(err=>say(err.message,true));
setInterval(()=>{signed();syncPipeline()},2000);
new MutationObserver(signed).observe($('deviceAuthStatus'),{childList:true,subtree:true});
if($('sidebarConsoleName'))new MutationObserver(()=>syncPipeline()).observe($('sidebarConsoleName'),{childList:true,subtree:true,characterData:true});
})();

// The Infernal Circle page. Buttons shown here are a convenience: the server checks every action.
(()=>{
'use strict';
const RANK={member:0,creator:1,moderator:2,admin:3,owner:4};
const NAMES={member:'Member',creator:'Creator',moderator:'Moderator',admin:'Admin',owner:'Owner'};
const esc=t=>String(t??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let ctx=null, root=null, discord=null, state={}, busy=false, round=0;
const KINDS={save:'Save',car:'Car build',outfit:'Outfit',handling:'Handling preset',garage:'Garage setup',modded:'Modded car'};
const view={tab:'forge',scope:'all',kind:'',q:'',form:null,shots:[],images:{},ask:null};

const reason=e=>String(e?.message||e||'Request failed.').replace(/^Error invoking remote method .*?: (?:Error: )?/,'');
const call=async(action,options={})=>ctx.api.community({...options,action,discordToken:await ctx.token()});

// Staff also get everything waiting for approval at the top of "Everything", so a new upload is seen at once.
async function listUploads(me){
  const ask=async scope=>(await call('uploads',{scope,kind:view.kind,q:view.q})).uploads;
  const staff=RANK[me.role]>=RANK.moderator&&!me.timeoutUntil;
  if(!staff||view.scope!=='all')return ask(view.scope);
  const [waiting,shown]=await Promise.all([ask('queue'),ask('all')]);
  return [...waiting,...shown.filter(u=>!waiting.some(w=>w.id===u.id))];
}

async function load(){
  if(!ctx||!root?.isConnected)return;
  const mine=++round;
  const next={q:state.q||'',note:state.note};
  state.loading=true;draw();
  try{
    next.online=(await ctx.api.community({action:'status'})).online;
    if(discord&&next.online){
      next.me=(await call('me')).user;
      if(next.me.username&&!next.me.banned){
        next.news=(await call('announcements')).announcements;
        if(RANK[next.me.role]>=RANK.moderator&&!next.me.timeoutUntil)next.members=(await call('members',{q:next.q})).members;
        if(view.tab==='forge')try{next.uploads=await listUploads(next.me)}catch(e){next.forgeError=reason(e)}
      }
    }
  }catch(e){next.error=reason(e)}
  if(mine!==round)return;
  state=next;draw();
}

async function act(fn,done){
  if(busy)return;
  busy=true;
  try{const note=(await fn())?.note||done;state.note=note;await load();state.note=note;draw()}
  catch(e){state.note=reason(e);draw()}
  finally{busy=false}
}

const avatar=u=>u.avatar?`<img class="cm-avatar" src="${esc(u.avatar)}" alt="">`:`<span class="cm-avatar">${esc((u.username||u.displayName||'?').slice(0,1).toUpperCase())}</span>`;
const badge=role=>`<span class="cm-role is-${esc(role)}">${NAMES[role]||'Member'}</span>`;
const signOut='<button type="button" class="if-btn" data-cm="signout">Sign out</button>';
const panel=(title,body)=>`<section class="if-panel cm-panel"><h2>${title}</h2>${body}</section>`;

function memberRow(m,me){
  const mine=RANK[me.role], can=m.id!==me.id&&RANK[m.role]<mine;
  const roles=Object.keys(NAMES).filter(r=>RANK[r]<mine);
  const status=m.banned?'Banned':m.timeoutUntil?'Timed out until '+new Date(m.timeoutUntil).toLocaleString():'';
  let actions='';
  if(can){
    if(mine>=RANK.admin&&!me.rolesInDiscord)actions+=`<select data-cm-role="${esc(m.id)}" aria-label="Role for ${esc(m.username||m.displayName)}">${roles.map(r=>`<option value="${r}"${r===m.role?' selected':''}>${NAMES[r]}</option>`).join('')}</select>`;
    actions+=m.timeoutUntil?`<button type="button" data-cm="untimeout" data-id="${esc(m.id)}">End timeout</button>`:`<button type="button" data-cm="timeout" data-id="${esc(m.id)}">Time out 24h</button>`;
    if(mine>=RANK.admin)actions+=`<button type="button" class="cm-danger" data-cm="${m.banned?'unban':'ban'}" data-id="${esc(m.id)}">${m.banned?'Unban':'Ban'}</button>`;
  }
  return `<li class="cm-member">${avatar(m)}<div class="cm-who"><strong>${esc(m.username||'No username yet')}</strong><small>${esc(m.displayName)}${status?' · '+esc(status):''}</small></div>${badge(m.role)}<div class="cm-actions">${actions}</div></li>`;
}

const size=n=>n<1048576?Math.max(1,Math.round(n/1024))+' KB':(n/1048576).toFixed(1)+' MB';
const options=(list,chosen)=>Object.entries(list).map(([v,t])=>`<option value="${v}"${v===chosen?' selected':''}>${t}</option>`).join('');

function shareForm(){
  const f=view.form;
  const source=f.kind==='modded'
    ?`<textarea name="xml" rows="5" required spellcheck="false" aria-label="Leonida vehicle XML" placeholder="Paste Leonida &lt;Vehicle&gt; XML">${esc(f.xml)}</textarea><div class="cm-actions"><button type="button" data-cm="xml">Read XML</button><span class="cm-hint">${f.car?f.car.parts.length+' parts read':'It also appears under Modded/Community Vehicles in GTA VI Studio. To post a car from your garage, use that tab.'}</span></div>${f.car?`<select name="model" required aria-label="Car model"><option value="">Choose the car model</option>${f.car.models.map(m=>`<option value="${esc(m.model)}"${m.model===f.model?' selected':''}>${esc(m.label)}</option>`).join('')}</select>`:''}`
    :f.kind==='save'
    ?`<select name="vaultId" required aria-label="Save from your vault"><option value="">Choose a save from your vault</option>${f.vault.map(v=>`<option value="${esc(v.id)}"${v.id===f.vaultId?' selected':''}>${esc(v.name)} · ${esc(v.game||v.format)}</option>`).join('')}</select><p class="cm-hint">Only the decrypted GTA save data is sent. Account and console files are left out.</p>`
    :`<textarea name="code" rows="4" required aria-label="Code from the editor" placeholder="Paste the code you copied in GTA VI Studio">${esc(f.code)}</textarea>`;
  return `<form class="cm-share" data-cm-form="share"><select name="kind" data-cm-kind aria-label="What are you sharing?">${options(KINDS,f.kind)}</select>${source}<input name="title" required minlength="3" maxlength="80" placeholder="Title" aria-label="Title" value="${esc(f.title)}"><textarea name="description" rows="2" maxlength="1000" placeholder="Description (optional)" aria-label="Description">${esc(f.description)}</textarea><div class="cm-actions"><button type="button" data-cm="shots">Add screenshots</button><span class="cm-hint">${view.shots.length?view.shots.map(esc).join(', '):'Up to 5, 8 MB each'}</span></div><div class="cm-actions"><button type="submit" class="if-btn hot">Share it</button><button type="button" data-cm="cancel">Cancel</button></div></form>`;
}

function card(u,me){
  const staff=RANK[me.role]>=RANK.moderator&&!me.timeoutUntil;
  const button=(cm,text,cls='')=>`<button type="button" class="${cls}" data-cm="${cm}" data-id="${u.id}">${text}</button>`;
  // Green works on PS5, yellow waits for approval, red is crashing or not approved.
  const tag=(text,cls='')=>`<span class="cm-role ${cls}">${text}</span>`;
  const tags=(u.status==='pending'?tag('Waiting for approval','is-wait'):u.status==='rejected'?tag('Not approved','is-bad'):staff||u.mine?tag('Approved'):'')
    +(u.verified?tag('Working on PS5','is-ok'):u.broken?tag('Crashing / doesn\u2019t work','is-bad'):'');
  // Older server files have no "broken" mark, so the button only shows once the server sends it.
  const marks=u.kind==='modded'&&staff?button('verify',u.verified?'Remove PS5 mark':'Mark Working on PS5')+(u.broken===undefined?'':button('broken',u.broken?'Remove broken mark':'Mark broken')):'';
  const reject=staff&&!u.mine&&(u.status==='pending'||(u.status==='approved'&&u.reports?.length));
  const ask=view.ask&&view.ask.id===String(u.id)?view.ask:null;
  return `<li class="cm-upload"><div class="cm-head"><strong>${esc(u.title)}</strong><span class="cm-role">${KINDS[u.kind]||'Upload'}</span>${tags}</div>
  <small>${esc(u.author||'Member')} · ${new Date(u.createdAt).toLocaleDateString()}${u.game?' · '+esc(u.game):''}${u.kind==='save'?' · '+size(u.size):''} · ${u.downloads} download${u.downloads===1?'':'s'}</small>
  ${u.description?`<p class="cm-desc">${esc(u.description)}</p>`:''}${u.note?`<p class="cm-hint">Staff note: ${esc(u.note)}</p>`:''}${u.reports?.length?`<p class="cm-note">Reported: ${u.reports.map(esc).join(' · ')}</p>`:''}
  ${(view.images[u.id]||[]).map(src=>`<img class="cm-shot" src="${esc(src)}" alt="Screenshot of ${esc(u.title)}" title="Click to close" data-cm="hide" data-id="${u.id}">`).join('')}
  ${u.kind==='modded'?'<p class="cm-hint">Add it to your save in GTA VI Studio: Garage, then Modded/Community Vehicles.</p>':''}
  <div class="cm-actions">${u.kind==='modded'?marks:button(u.kind==='save'?'pull':'copy',u.kind==='save'?'Pull to Vault':'Copy code','cm-main')}${button('like',(u.liked?'♥ ':'♡ ')+u.likes)}${view.images[u.id]?button('hide','Close screenshots'):u.shots?button('images',`Screenshots (${u.shots})`):''}${u.mine?'':button('report','Report')}${staff&&u.status!=='approved'?button('approve','Approve'):''}${reject?button('reject','Reject'):''}${u.reports?.length?button('dismiss','Dismiss reports'):''}${u.mine||staff?button('delete','Delete','cm-danger'):''}</div>
  ${ask?`<form class="cm-form" data-cm-form="${ask.what}"><input name="text" required minlength="3" maxlength="300" placeholder="${ask.what==='report'?'What is wrong with it?':'Why is it not approved?'}" aria-label="Reason"><button type="submit" class="if-btn">Send</button></form>`:''}</li>`;
}

function forge(me){
  const staff=RANK[me.role]>=RANK.moderator&&!me.timeoutUntil;
  const scopes={all:'Everything',mine:'My uploads',...(staff?{queue:'Waiting for approval',reported:'Reported'}:{})};
  const list=state.forgeError?`<p class="cm-note">${esc(state.forgeError)}</p>`:`<ul class="cm-uploads">${(state.uploads||[]).map(u=>card(u,me)).join('')||'<li>Nothing here yet.</li>'}</ul>`;
  const share=view.form?shareForm():me.timeoutUntil?'':`<div class="cm-actions"><button type="button" class="if-btn hot" data-cm="new">Share something</button>${RANK[me.role]<RANK.creator?'<span class="cm-hint">Staff approve your uploads before others see them.</span>':''}</div>`;
  return panel('The Forge',`${share}<form class="cm-form" data-cm-form="filter"><select name="scope" aria-label="Show">${options(scopes,view.scope)}</select><select name="kind" aria-label="Type">${options({'':'All types',...KINDS},view.kind)}</select><input name="q" maxlength="60" value="${esc(view.q)}" placeholder="Search" aria-label="Search uploads"><button type="submit" class="if-btn">Search</button></form>${list}`);
}

function body(){
  const me=state.me;
  if(!discord)return panel('Join the circle',`<p>Sign in with Discord to pick your username and join.</p><div class="cm-actions"><button type="button" class="if-btn hot" data-cm="signin">Sign in with Discord</button></div>`);
  const local=`<div class="cm-profile">${avatar(discord)}<div class="cm-who"><strong>${esc(discord.displayName||discord.username)}</strong><small>Signed in with Discord</small></div><div class="cm-actions">${signOut}</div></div>`;
  if(!me){
    if(state.loading)return panel('Your account',local+'<p role="status">Loading the community…</p>');
    return panel('Your account',local+`<p>${esc(state.error||"The community server isn't online yet. Your profile and username arrive once it is published.")}</p>${state.error?'<div class="cm-actions"><button type="button" class="if-btn" data-cm="retry">Try again</button></div>':''}`);
  }
  const profile=`<div class="cm-profile">${avatar(me)}<div class="cm-who"><strong>${esc(me.username||me.displayName)}</strong><small>${esc(me.displayName)} · joined ${new Date(me.joined).toLocaleDateString()}</small></div>${badge(me.role)}<div class="cm-actions">${signOut}</div></div>`;
  if(me.banned)return panel('Your profile',profile+`<p>This account is banned from the community.${me.banReason?' Reason: '+esc(me.banReason):''}</p>`);
  const tabs=me.username?`<div class="cm-actions cm-tabs"><button type="button" class="if-btn${view.tab==='forge'?' hot':''}" data-cm="tab" data-id="forge">The Forge</button><button type="button" class="if-btn${view.tab==='circle'?' hot':''}" data-cm="tab" data-id="circle">${RANK[me.role]>=RANK.moderator&&!me.timeoutUntil?'Profile and members':'Profile'}</button></div>`:'';
  if(me.username&&view.tab==='forge')return tabs+forge(me);
  const nameForm=`<form class="cm-form" data-cm-form="username"><input name="username" maxlength="20" minlength="3" required pattern="[A-Za-z0-9_]+" placeholder="3–20 letters, numbers or _" aria-label="Username" value="${esc(me.username||'')}"><button type="submit" class="if-btn hot">${me.username?'Change username':'Claim username'}</button></form>`;
  let html=tabs+panel(me.username?'Your profile':'Pick your username',profile+nameForm+(me.timeoutUntil?`<p>You are timed out until ${esc(new Date(me.timeoutUntil).toLocaleString())}.</p>`:'')+'');
  if(!me.username)return html;
  const admin=RANK[me.role]>=RANK.admin&&!me.timeoutUntil;
  const news=(state.news||[]).map(n=>`<li><p>${esc(n.body)}</p><small>${esc(n.author||'Staff')} · ${new Date(n.createdAt).toLocaleString()}</small>${admin?`<button type="button" data-cm="unannounce" data-id="${n.id}">Remove</button>`:''}</li>`).join('');
  html+=panel('Announcements',`${admin?'<form class="cm-form" data-cm-form="announce"><textarea name="body" maxlength="1000" rows="2" required placeholder="Tell the circle something…" aria-label="New announcement"></textarea><button type="submit" class="if-btn">Post</button></form>':''}<ul class="cm-news">${news||'<li><p>Nothing posted yet.</p></li>'}</ul>`);
  if(state.members)html+=panel('Members',`${me.rolesInDiscord?'<p class="cm-hint">Roles are managed in your Discord server.</p>':''}<form class="cm-form" data-cm-form="search"><input name="q" value="${esc(state.q)}" maxlength="40" placeholder="Search by name or Discord ID" aria-label="Search members"><button type="submit" class="if-btn">Search</button></form><ul class="cm-members">${state.members.map(m=>memberRow(m,me)).join('')||'<li>No members found.</li>'}</ul>`);
  return html;
}

function draw(){
  if(!root?.isConnected)return;
  root.innerHTML=`<div class="if-banner"><div><h1>The Infernal Circle</h1><p>The InfamousGTA6 community</p></div><div class="if-buttons"><button type="button" class="if-btn" data-cm="discord">Support Discord</button></div></div><p class="cm-note" role="status">${esc(state.note||(state.me?state.error:'')||'')}</p>${body()}`;
}

// A pasted XML car is read by the editor's engine, which also works out the model.
async function readXml(){
  const f=view.form, xml=f.xml||'';
  const car=await call('xmlCar',{xml});
  if(car.error)throw Error(car.error);
  f.car=car;f.read=xml;f.model=car.model;
}
async function moddedMeta(){
  const f=view.form;
  if(!f.car||f.read!==f.xml){
    await readXml();
    if(!f.model){draw();throw Error('Choose the car model, then share it.')}
  }
  if(!f.model)throw Error('Choose the car model.');
  const {parts,plate,neon}=f.car;
  return {kind:'modded',title:f.title,description:f.description,code:JSON.stringify({format:'infamous-modded-car',version:1,model:f.model,parts,plate,neon})};
}

// Refreshes the list by itself, so cars posted from GTA VI Studio show up without reopening the page.
async function refresh(){
  if(busy||state.loading||!root?.isConnected||document.hidden||view.tab!=='forge'||view.form||view.ask||!state.me?.username||root.contains(document.activeElement))return;
  const mine=round;
  try{
    const uploads=await listUploads(state.me);
    if(mine===round&&!view.form&&!view.ask&&JSON.stringify(uploads)!==JSON.stringify(state.uploads)){state.uploads=uploads;draw()}
  }catch{}
}
window.addEventListener('focus',refresh);
setInterval(refresh,10000);

async function click(e){
  const b=e.target.closest('[data-cm]');
  if(!b)return;
  const {cm,id}=b.dataset;
  if(cm==='discord'){window.saveTransfer.openSupport('discord');return}
  if(cm==='signin'){
    state.note='Opening Discord in your browser…';draw();
    await ctx.signIn();
    state.note=discord?'':ctx.signInMessage();draw();
    return;
  }
  if(cm==='signout'){ctx.signOut();return}
  if(cm==='retry')return load();
  if(cm==='tab'){view.tab=id;state.note='';return load()}
  if(cm==='cancel'){view.form=null;view.shots=[];draw();call('clearShots').catch(()=>{});return}
  if(cm==='new'){
    const vault=await ctx.api.list().catch(()=>[]);
    view.form={kind:'save',vault,vaultId:'',code:'',xml:'',car:null,model:'',title:'',description:''};view.shots=[];
    await call('clearShots').catch(()=>{});draw();return;
  }
  if(cm==='xml'){
    keep();
    try{await readXml();state.note=''}catch(err){state.note=reason(err)}
    draw();return;
  }
  if(cm==='shots'){
    keep();
    try{view.shots=(await call('pickShots')).names;state.note=''}catch(err){state.note=reason(err)}
    draw();return;
  }
  const item=(state.uploads||[]).find(u=>String(u.id)===id);
  if(cm==='report'||cm==='reject'){view.ask={id,what:cm};draw();return}
  if(item&&cm==='like')return act(()=>call('like',{id,on:!item.liked}),'');
  if(item&&cm==='approve')return act(()=>call('review',{id,status:'approved'}),'Upload approved.');
  if(item&&cm==='verify')return act(()=>call('verify',{id,verified:!item.verified}),'PS5 mark updated.');
  if(item&&cm==='broken')return act(()=>call('verify',{id,verified:item.broken?false:'broken'}),'Broken mark updated.');
  if(cm==='hide'){delete view.images[id];draw();return}
  if(cm==='dismiss')return act(()=>call('dismiss',{id}),'Reports dismissed.');
  if(cm==='delete'){if(confirm('Delete this upload from the Forge?'))await act(()=>call('remove',{id}),'Upload deleted.');return}
  if(item&&cm==='pull')return act(()=>call('pull',{id,title:item.title}),'Added to your Save Vault.');
  if(item&&cm==='copy')return act(async()=>{await navigator.clipboard.writeText(item.code);await call('copied',{id})},'Code copied. Paste it into GTA VI Studio.');
  if(item&&cm==='images')return act(async()=>{view.images[id]=await Promise.all(Array.from({length:item.shots},async(_,n)=>(await call('shot',{id,n})).url))},'');
  if(cm==='ban'&&!confirm('Ban this member from the community?'))return;
  if(cm==='unannounce'){if(confirm('Remove this announcement?'))await act(()=>call('unannounce',{id}),'Announcement removed.');return}
  const change={ban:{banned:true},unban:{banned:false},timeout:{timeoutMinutes:1440},untimeout:{timeoutMinutes:0}}[cm];
  if(change)await act(()=>call('member',{id,change}),'Member updated.');
}

function keep(){
  const form=root.querySelector('[data-cm-form="share"]');
  if(form)Object.assign(view.form,Object.fromEntries(new FormData(form)));
}

function submit(e){
  const form=e.target.closest('[data-cm-form]');
  if(!form)return;
  e.preventDefault();
  const data=new FormData(form);
  const kind=form.dataset.cmForm;
  if(kind==='filter'){Object.assign(view,{scope:data.get('scope'),kind:data.get('kind'),q:String(data.get('q')||'')});load();return}
  if(kind==='report'||kind==='reject'){
    const {id}=view.ask, text=String(data.get('text'));
    act(async()=>{await call(kind==='report'?'report':'review',kind==='report'?{id,reason:text}:{id,status:'rejected',note:text});view.ask=null},kind==='report'?'Report sent to staff.':'Upload rejected.');
  }
  if(kind==='share'){
    keep();
    const {vaultId,vault,xml,car,read,model,...meta}=view.form;
    state.note='Sharing…';
    const note=root.querySelector('.cm-note');if(note)note.textContent=state.note;
    act(async()=>{
      const {status}=await call('upload',{meta:meta.kind==='modded'?await moddedMeta():meta,vaultId});
      view.form=null;view.shots=[];view.scope='mine';
      return {note:status==='approved'?'Shared with the circle.':'Sent to staff for approval.'};
    });
  }
  if(form.dataset.cmForm==='username')act(()=>call('username',{username:data.get('username')}),'Username saved.');
  if(form.dataset.cmForm==='announce')act(()=>call('announce',{body:data.get('body')}),'Announcement posted.');
  if(form.dataset.cmForm==='search'){state.q=String(data.get('q')||'');load()}
}

function change(e){
  if(e.target.closest('[data-cm-kind]')){keep();draw();return}
  const select=e.target.closest('[data-cm-role]');
  if(select)act(()=>call('member',{id:select.dataset.cmRole,change:{role:select.value}}),'Role updated.');
}

window.infCommunity={
  connect(value){ctx=value},
  setUser(user){
    const changed=(discord?.id||'')!==(user?.id||'');
    discord=user;
    if(changed){state={};Object.assign(view,{form:null,shots:[],images:{},ask:null,scope:'all'});load()}
  },
  mount(element){
    root=element;
    root.addEventListener('click',click);
    root.addEventListener('submit',submit);
    root.addEventListener('change',change);
    draw();load();
  }
};
})();

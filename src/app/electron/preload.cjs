const { contextBridge, ipcRenderer } = require('electron');

// Function Jailbroken PS5 Bridge
contextBridge.exposeInMainWorld('jbTools', {
  status: (...args) => ipcRenderer.invoke('jb:status', ...args),
  scan: (...args) => ipcRenderer.invoke('jb:scan', ...args),
  saveMgrGet: (...args) => ipcRenderer.invoke('jb:savemgr-get', ...args),
  saveMgrStart: (...args) => ipcRenderer.invoke('jb:savemgr-start', ...args),
  saves: (...args) => ipcRenderer.invoke('jb:saves', ...args),
  backup: (...args) => ipcRenderer.invoke('jb:backup', ...args),
  backupAll: (...args) => ipcRenderer.invoke('jb:backup-all', ...args),
  backupDec: (...args) => ipcRenderer.invoke('jb:save-backup-dec', ...args),
  pullToVault: (...args) => ipcRenderer.invoke('jb:save-pull-to-vault', ...args),
  backupTitle: (...args) => ipcRenderer.invoke('jb:save-backup-title', ...args),
  mountSave: (...args) => ipcRenderer.invoke('jb:save-mount', ...args),
  unmountSave: (...args) => ipcRenderer.invoke('jb:save-unmount', ...args),
  saveFileDownload: (...args) => ipcRenderer.invoke('jb:save-file-download', ...args),
  saveFileUpload: (...args) => ipcRenderer.invoke('jb:save-file-upload', ...args),
  saveFileDelete: (...args) => ipcRenderer.invoke('jb:save-file-delete', ...args),
  addSaveDecrypted: (...args) => ipcRenderer.invoke('jb:save-add-decrypted', ...args),
  addSaveEncrypted: (...args) => ipcRenderer.invoke('jb:save-add-encrypted', ...args),
  importUsbSave: (...args) => ipcRenderer.invoke('jb:save-import-usb', ...args),
  dumpUsb: (...args) => ipcRenderer.invoke('jb:save-dump-usb', ...args),
  dumpTitleUsb: (...args) => ipcRenderer.invoke('jb:save-dump-title-usb', ...args),
  deleteSave: (...args) => ipcRenderer.invoke('jb:save-delete', ...args),
  deleteTitle: (...args) => ipcRenderer.invoke('jb:save-delete-title', ...args),
  replace: (...args) => ipcRenderer.invoke('jb:replace', ...args),
  openBackups: (...args) => ipcRenderer.invoke('jb:open-backups', ...args),
  files: (...args) => ipcRenderer.invoke('jb:files-list', ...args),
  download: (...args) => ipcRenderer.invoke('jb:files-download', ...args),
  upload: (...args) => ipcRenderer.invoke('jb:files-upload', ...args),
  replaceFile: (...args) => ipcRenderer.invoke('jb:files-replace', ...args),
  openFile: (...args) => ipcRenderer.invoke('jb:files-open', ...args),
  editPage: (...args) => ipcRenderer.invoke('jb:edit-page', ...args),
  editWrite: (...args) => ipcRenderer.invoke('jb:edit-write', ...args),
  editFind: (...args) => ipcRenderer.invoke('jb:edit-find', ...args),
  editSave: (...args) => ipcRenderer.invoke('jb:edit-save', ...args),
  editClose: (...args) => ipcRenderer.invoke('jb:edit-close', ...args),
  mkdir: (...args) => ipcRenderer.invoke('jb:files-mkdir', ...args),
  rename: (...args) => ipcRenderer.invoke('jb:files-rename', ...args),
  remove: (...args) => ipcRenderer.invoke('jb:files-delete', ...args),
  library: (...args) => ipcRenderer.invoke('jb:library', ...args),
  updates: (...args) => ipcRenderer.invoke('jb:updates', ...args),
  update: (...args) => ipcRenderer.invoke('jb:update', ...args),
  layout: (...args) => ipcRenderer.invoke('jb:layout', ...args),
  missing: (...args) => ipcRenderer.invoke('jb:missing', ...args),
  addMissing: (...args) => ipcRenderer.invoke('jb:add-missing', ...args),
  libraryAdd: (...args) => ipcRenderer.invoke('jb:library-add', ...args),
  libraryRemove: (...args) => ipcRenderer.invoke('jb:library-remove', ...args),
  libraryStartup: (...args) => ipcRenderer.invoke('jb:library-startup', ...args),
  launch: (...args) => ipcRenderer.invoke('jb:launch', ...args),
  startup: (...args) => ipcRenderer.invoke('jb:startup', ...args),
  processes: (...args) => ipcRenderer.invoke('jb:processes', ...args),
  stop: (...args) => ipcRenderer.invoke('jb:stop', ...args),
  workerState: (...args) => ipcRenderer.invoke('jb:worker-state', ...args),
  workerDetails: (...args) => ipcRenderer.invoke('jb:worker-details', ...args),
  workerKeep: (...args) => ipcRenderer.invoke('jb:worker-keep', ...args),
  workerStart: (...args) => ipcRenderer.invoke('jb:worker-start', ...args),
  workerStop: (...args) => ipcRenderer.invoke('jb:worker-stop', ...args),
  workerGet: (...args) => ipcRenderer.invoke('jb:worker-get', ...args),
});

// Function Account Bridge
contextBridge.exposeInMainWorld('saveAccounts', {
  getState: () => ipcRenderer.invoke('accounts:get'),
  add: (id, name = '') => ipcRenderer.invoke('accounts:add', id, name),
  rename: (id, name) => ipcRenderer.invoke('accounts:rename', id, name),
  remove: id => ipcRenderer.invoke('accounts:remove', id),
  select: id => ipcRenderer.invoke('accounts:select', id),
  setDisplayMode: mode => ipcRenderer.invoke('accounts:display-mode', mode),
  setUseCurrent: value => ipcRenderer.invoke('accounts:use-current', value),
  onBeforeClose: (flush, resume) => {
    if (typeof flush !== 'function' || typeof resume !== 'function') throw new TypeError('Account close callbacks are required.');
    const listener = async (_event, token) => {
      if (typeof token !== 'string' || token.length > 128) return;
      try {
        await flush();
        ipcRenderer.send('accounts:flushed', token, { ok: true });
      } catch (error) {
        ipcRenderer.send('accounts:flushed', token, { ok: false, error: String(error?.message || 'Could not save account names.').slice(0, 2048) });
      }
    };
    const canceled = () => resume();
    ipcRenderer.on('accounts:flush', listener);
    ipcRenderer.on('accounts:close-cancelled', canceled);
    ipcRenderer.send('accounts:ready');
    return () => {
      ipcRenderer.removeListener('accounts:flush', listener);
      ipcRenderer.removeListener('accounts:close-cancelled', canceled);
    };
  },
});

contextBridge.exposeInMainWorld('saveTransfer', {
  appearanceReady: () => ipcRenderer.send('app:appearance-ready'),
  confirm: (message) => ipcRenderer.invoke('app:confirm', message),
  garlicStatus: (force = false) => ipcRenderer.invoke('garlic:status', { force }),
  watchGarlicStatus: on => ipcRenderer.invoke('garlic:status-watch', { on: on === true }),
  onGarlicStatus: callback => {
    const listener = (_event, update) => callback(update);
    ipcRenderer.on('garlic:status-update', listener);
    return () => ipcRenderer.removeListener('garlic:status-update', listener);
  },
  openGarlicStats: () => ipcRenderer.invoke('garlic:open-stats'),
  bugReport: (log, problem) => ipcRenderer.invoke('help:bug-report', log, problem),
  bugSummary: problem => ipcRenderer.invoke('help:bug-summary', problem),
  openIssues: () => ipcRenderer.invoke('help:open-issues'),
  openErrorLookup: code => ipcRenderer.invoke('help:error-lookup', code),
  networkCheck: ps5 => ipcRenderer.invoke('network:check', ps5),
  networkRepair: () => ipcRenderer.invoke('network:repair'),
  history: () => ipcRenderer.invoke('history:list'),
  clearHistory: () => ipcRenderer.invoke('history:clear'),
  getSkins: () => ipcRenderer.invoke('skins:list'),
  getSkinMascot: (id) => ipcRenderer.invoke('skins:mascot', id),
  getSkinTheme: (id) => ipcRenderer.invoke('skins:theme', id),
  openSkinsFolder: () => ipcRenderer.invoke('skins:open'),
  pairingAvailable: true,
  firewallAvailable: process.platform === 'win32',
  networkStatusAvailable: process.platform === 'win32' || process.platform === 'linux',
  runFirewallHelper: () => ipcRenderer.invoke('windows:firewall-helper'),
  runPs5NetworkFixer: ps5Ip => ipcRenderer.invoke('windows:ps5-network-fixer', ps5Ip),
  savePs5NetworkFixer: () => ipcRenderer.invoke('windows:save-ps5-network-fixer'),
  getNetworkStatus: host => ipcRenderer.invoke('windows:network-status', host),
  openAdapterProperties: (host, interfaceIndex) => ipcRenderer.invoke('windows:adapter-properties', host, interfaceIndex),
  setNetworkProfile: (host, interfaceIndex, profile) => ipcRenderer.invoke('windows:set-network-profile', host, interfaceIndex, profile),
  chooseOutput: () => ipcRenderer.invoke('dialog:output'),
  chooseMetadata: () => ipcRenderer.invoke('dialog:metadata'),
  chooseAssets: () => ipcRenderer.invoke('dialog:assets'),
  chooseExternalFolder: () => ipcRenderer.invoke('dialog:external-folder'),
  chooseExternalSave: () => ipcRenderer.invoke('dialog:external-save'),
  chooseExternalZip: (output) => ipcRenderer.invoke('dialog:external-zip', { output }),
  externalInfo: (image) => ipcRenderer.invoke('upload:external-info', { image }),
  useDroppedUploadItem: (droppedPath, output) => ipcRenderer.invoke('upload:dropped-item', { droppedPath, output }),
  exportEntryZip: (output, entryId, suggestedName, storage = false) => ipcRenderer.invoke('dialog:export-zip', { output, entryId, suggestedName, storage }),
  pair: (options) => ipcRenderer.invoke('transfer:pair', options),
  pairingStatus: (identity) => ipcRenderer.invoke('transfer:pair-status', identity),
  pairingInfo: (identity) => ipcRenderer.invoke('transfer:pair-info', identity),
  pairingInfos: (identities) => ipcRenderer.invoke('transfer:pair-infos', identities),
  forgetPairing: (identity) => ipcRenderer.invoke('transfer:forget-pairing', identity),
  clearPairings: () => ipcRenderer.invoke('transfer:clear-pairings'),
  supportLinks: () => ipcRenderer.invoke('support:links'),
  openSupport: (id) => ipcRenderer.invoke('support:open', id),
  priorityStatus: () => ipcRenderer.invoke('priority:status'),
  priorityOpen: (kind) => ipcRenderer.invoke('priority:open', kind),
  download: (options) => ipcRenderer.invoke('transfer:download', options),
  openDownloadFolder: (selected) => ipcRenderer.invoke('transfer:open-download-folder', selected),
  select: (entryIds) => ipcRenderer.invoke('transfer:select', entryIds),
  finish: () => ipcRenderer.invoke('transfer:finish'),
  upload: (options) => ipcRenderer.invoke('transfer:upload', options),
  users: (metadataPath) => ipcRenderer.invoke('transfer:users', metadataPath),
  inventory: (metadataPath) => ipcRenderer.invoke('transfer:inventory', metadataPath),
  localSaves: (assets) => ipcRenderer.invoke('local:inventory', assets),
  localProfiles: (assets) => ipcRenderer.invoke('local:profiles', assets),
  storageState: () => ipcRenderer.invoke('storage:state'),
  storageInventory: () => ipcRenderer.invoke('storage:inventory'),
  exportLocalSave: (options) => ipcRenderer.invoke('local:export', options),
  importLocalSave: (options) => ipcRenderer.invoke('local:import', options),
  discover: (options) => ipcRenderer.invoke('transfer:discover', options),
  power: () => ipcRenderer.invoke('transfer:power'),
  cancel: () => ipcRenderer.invoke('transfer:cancel'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  saveSettings: (settings) => ipcRenderer.invoke('settings:set', settings),
  setWorkerMode: enabled => ipcRenderer.invoke('settings:worker-mode', enabled),
  setYouTubeMode: enabled => ipcRenderer.invoke('settings:youtube-mode', enabled),
  testProxy: (options) => ipcRenderer.invoke('settings:test-proxy', options),
  authorizeDevice: (options) => ipcRenderer.invoke('device:authorize', options),
  onDeviceEvent: (callback) => {
    const listener = (_event, detail) => callback(detail);
    ipcRenderer.on('device:event', listener);
    return () => ipcRenderer.removeListener('device:event', listener);
  },
  reloadLanguage: () => ipcRenderer.invoke('settings:reload-language'),
  version: () => ipcRenderer.invoke('app:version'),
  checkForUpdates: () => ipcRenderer.invoke('updates:check'),
  openUpdate: (downloadUrl) => ipcRenderer.invoke('updates:open', downloadUrl),
  onEvent: (callback) => {
    const listener = (_event, detail) => callback(detail);
    ipcRenderer.on('transfer:event', listener);
    return () => ipcRenderer.removeListener('transfer:event', listener);
  },
});

function remoteJob(channel,options){
  if(!window.confirm('Send this save to GarlicSaves for remote processing? Only continue for saves and accounts you control.'))return Promise.reject(Error('Remote processing cancelled.'));
  return ipcRenderer.invoke(channel,options);
}
contextBridge.exposeInMainWorld('saveEditor', {
  cancel: () => ipcRenderer.invoke('save-editor:cancel'),
  chooseInput: () => ipcRenderer.invoke('save-editor:choose-input'),
  chooseSaveZip: () => ipcRenderer.invoke('save-editor:choose-zip'),
  chooseKeystone: () => ipcRenderer.invoke('save-editor:choose-keystone'),
  readKeystone: path => ipcRenderer.invoke('save-editor:read-keystone', path),
  prepareExternalEncrypt: path => ipcRenderer.invoke('save-editor:prepare-external-encrypt', path),
  encryptExternal: options => remoteJob('save-editor:encrypt-external', options),
  openLocalFolder: root => ipcRenderer.invoke('save-editor:localfolder-open', root),
  clearUserSaves: options => ipcRenderer.invoke('save-editor:clear-user-saves', options),
  publishLocalFolder: options => ipcRenderer.invoke('save-editor:publish-localfolder', options),
  prepareResign: options => remoteJob('save-editor:prepare-resign', options),
  decryptSelection: options => remoteJob('save-editor:decrypt-selection', options),
  exportOriginalSelection: options => ipcRenderer.invoke('save-editor:export-original-selection', options),
  finishResign: options => ipcRenderer.invoke('save-editor:finish-resign', options),
  releaseResign: id => ipcRenderer.invoke('save-editor:release-resign', id),
  chooseWorkspace: () => ipcRenderer.invoke('save-editor:choose-workspace'),
  chooseOutput: (defaultPath) => ipcRenderer.invoke('save-editor:choose-output', defaultPath),
  localFile: (options) => ipcRenderer.invoke('save-editor:local-file', options),
  backupLocal: (options) => ipcRenderer.invoke('save-editor:backup-local', options),
  encryptLocal: (options) => remoteJob('save-editor:encrypt-local', options),
  info: (root) => ipcRenderer.invoke('save-editor:info', root),
  read: (options) => ipcRenderer.invoke('save-editor:read', options),
  write: (options) => ipcRenderer.invoke('save-editor:write', options),
  readPage: (options) => ipcRenderer.invoke('save-editor:read-page', options),
  askAssistant: options => ipcRenderer.invoke('save-editor:ask-assistant', options),
  wildsInventory: options => ipcRenderer.invoke('save-editor:wilds-inventory', options),
  writePages: (options) => ipcRenderer.invoke('save-editor:write-pages', options),
  add: (root) => ipcRenderer.invoke('save-editor:add', { root }),
  replace: (options) => ipcRenderer.invoke('save-editor:replace', options),
  replaceWithFile: (options) => ipcRenderer.invoke('save-editor:replace-with-file', options),
  delete: (options) => ipcRenderer.invoke('save-editor:delete', options),
  downloadFile: (options) => ipcRenderer.invoke('save-editor:download-file', options),
  // Function = Export Decrypted ZIP
  exportDecrypted: (temporaryId) => ipcRenderer.invoke('save-editor:export-decrypted', temporaryId),
  downloadArchive: (archivePath) => ipcRenderer.invoke('save-editor:download-archive', { archivePath }),
  show: (path) => ipcRenderer.invoke('save-editor:show', path),
  run: (options) => remoteJob('save-editor:job', options),
  releaseTemporary: (id) => ipcRenderer.invoke('save-editor:release-temporary', id),
  onEvent: (callback) => {
    const listener = (_event, detail) => callback(detail);
    ipcRenderer.on('save-editor:event', listener);
    return () => ipcRenderer.removeListener('save-editor:event', listener);
  },
});

// Infamous desktop. File.path was removed in Electron 32.
const {webUtils}=require('electron');
const actualPath=file=>{try{return webUtils.getPathForFile(file)}catch{return ''}};
const callInf=(key,...args)=>ipcRenderer.invoke('inf:'+key,...args);
contextBridge.exposeInMainWorld('infamous',{
  actualPath,
  readBytes:(id,index,offset)=>callInf('readBytes',id,index,offset),
  editBytes:(id,index,offset,bytes)=>callInf('editBytes',id,index,offset,bytes),
  list:()=>callInf('list'),
  info:id=>callInf('info',id),
  importFiles:files=>callInf('pick','drop',files.map(actualPath)),
  choose:folder=>callInf('pick',folder?'folder':'files'),
  archiveWorkspace:root=>callInf('pick','workspace',[root]),
  replace:(id,n)=>callInf('replace',id,n),
  exportCopy:(id,n)=>callInf('export',id,n),
  resolve:(id,n)=>callInf('path',id,n),
  remove:id=>callInf('remove',id),
  removeAll:game=>callInf('removeAll',game),
  studio:(id,n)=>callInf('studio',id,n,window.localStorage.getItem('extraArt')!=='no'),
  credits:()=>callInf('credits'),
  notices:()=>callInf('notices'),
  velocity:req=>callInf('velocity',req),
  pickNpcFolder:()=>callInf('pickNpcFolder'),
  openExternal:url=>callInf('openExternal',url),
  secretGet:key=>callInf('secretGet',key),
  secretSet:(key,val)=>callInf('secretSet',key,val),
  secretDelete:key=>callInf('secretDelete',key),
  discordSignIn:opts=>callInf('discordSignIn',opts),
  discordCheck:opts=>callInf('discordCheck',opts),
  gistAdminLoad:opts=>callInf('gistAdminLoad',opts),
  gistAdminSave:opts=>callInf('gistAdminSave',opts),
  discordDefaults:()=>callInf('discordDefaults'),
  community:req=>callInf('community',req),
  npcBuilder:()=>callInf('npcBuilder'),
  cloudList:()=>callInf('cloudList'),
  cloudPickFile:()=>callInf('cloudPickFile'),
  cloudUploadFile:opts=>callInf('cloudUploadFile',opts),
  cloudUploadVault:opts=>callInf('cloudUploadVault',opts),
  cloudDownload:opts=>callInf('cloudDownload',opts),
  cloudDescribe:opts=>callInf('cloudDescribe',opts),
  cloudDelete:opts=>callInf('cloudDelete',opts),
  savedbSearchTitles:query=>callInf('savedbSearchTitles',query),
  savedbList:opts=>callInf('savedbList',opts),
  savedbDownload:opts=>callInf('savedbDownload',opts),
  onCloudProgress:cb=>{
    const listener=(_,info)=>cb(info);
    ipcRenderer.on('inf:cloudProgress',listener);
    return ()=>ipcRenderer.removeListener('inf:cloudProgress',listener);
  },
  revision:cb=>{ipcRenderer.on('inf:revision',(_,copy)=>cb(copy))}
});

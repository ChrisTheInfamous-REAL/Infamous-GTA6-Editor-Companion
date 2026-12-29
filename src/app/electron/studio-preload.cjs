const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('infamousStudio',{
  art:process.argv.includes('--infamous-extra-art'),
  bind: selection=>ipcRenderer.invoke('studio:bind',selection),
  snapshot: selection=>ipcRenderer.invoke('studio:snapshot',selection),
  home: ()=>ipcRenderer.invoke('studio:home'),
  community: req=>ipcRenderer.invoke('studio:community',req)
});

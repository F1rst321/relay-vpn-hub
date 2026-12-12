const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('relaySite',{
  state:()=>ipcRenderer.invoke('site-state'),add:()=>ipcRenderer.invoke('site-add'),close:()=>ipcRenderer.invoke('site-close'),
  subscribe:callback=>{const handler=(_event,data)=>callback(data);ipcRenderer.on('site-update',handler);return()=>ipcRenderer.removeListener('site-update',handler);}
});

const {contextBridge,ipcRenderer} = require('electron');
const invoke = name => (...args) => ipcRenderer.invoke(name,...args);
contextBridge.exposeInMainWorld('potok',{
  state:invoke('state'),import:invoke('import'),importFile:invoke('import-file'),
  refreshSubscriptions:invoke('refresh-subscriptions'),
  planetModel:invoke('planet-model'),
  saveSiteRules:invoke('save-site-rules'),
  takeExternalLink:invoke('take-external-link'),registerLinks:invoke('register-links'),openSubscriptionSite:invoke('open-subscription-site'),
  onExternalLink:callback=>{const handler=()=>callback();ipcRenderer.on('external-link-available',handler);return()=>ipcRenderer.removeListener('external-link-available',handler);},
  onSiteImported:callback=>{const handler=(_event,result)=>callback(result);ipcRenderer.on('site-imported',handler);return()=>ipcRenderer.removeListener('site-imported',handler);},
  selectProfile:invoke('select-profile'),deleteProfile:invoke('delete-profile'),renameProfile:invoke('rename-profile'),
  discoverApps:invoke('discover-apps'),pickApps:invoke('pick-apps'),saveRules:invoke('save-rules'),
  connect:invoke('connect'),disconnect:invoke('disconnect'),latency:invoke('latency'),externalIp:invoke('external-ip'),qualityCheck:invoke('quality-check'),qualitySave:invoke('quality-save'),
  elevate:invoke('elevate'),
  theme:invoke('theme'),
  createProxy:invoke('create-proxy'),
  happScan:invoke('happ-scan'),transferClipboard:invoke('transfer-clipboard'),transferFile:invoke('transfer-file'),transferImport:invoke('transfer-import'),
  zapretState:invoke('zapret-state'),zapretImport:invoke('zapret-import'),zapretRelease:invoke('zapret-release'),zapretDownload:invoke('zapret-download'),zapretConfigure:invoke('zapret-configure'),zapretStart:invoke('zapret-start'),zapretStop:invoke('zapret-stop'),zapretTest:invoke('zapret-test'),zapretCancel:invoke('zapret-cancel'),zapretReleases:invoke('zapret-releases'),automationSave:invoke('automation-save'),automationStart:invoke('automation-start'),
  subscribe:callback=>{const listener=(_event,data)=>callback(data);ipcRenderer.on('update',listener);return()=>ipcRenderer.removeListener('update',listener);}
});

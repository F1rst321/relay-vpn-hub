const {app,BrowserWindow,ipcMain,dialog,safeStorage,nativeTheme,Tray,Menu,nativeImage,Notification,shell,clipboard} = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const crypto=require('node:crypto');
const {spawn,execFile,execFileSync} = require('node:child_process');
const {promisify} = require('node:util');
const {parseImport,normalizePaths,normalizeRouting,createProxy,buildConfig} = require('./core.cjs');
const {ZapretManager}=require('./zapret.cjs');
const {parseTransfer,findHapp}=require('./transfer.cjs');
const {fetchSubscription}=require('./subscription.cjs');
const {mergeSubscriptionProfiles,publicSubscriptions}=require('./subscriptions-store.cjs');
const {SubscriptionWindow}=require('./site-window.cjs');
const {parseRelayLink,launchLink}=require('./links.cjs');
const {deviceIdentity}=require('./subscription-device.cjs');
const {removePlaceholders}=require('./placeholders.cjs');
const {normalizeDomains}=require('./domains.cjs');
const {allocateProbe,checkIp,checkSpeed}=require('./tunnel-probe.cjs');
const exec = promisify(execFile);

let win, engine, tray, zapret, busy = false, quitting = false, connectedAt = null;
let monitorTimer, monitorBusy=false, healthFailures=0, fallbackActive=false, automationPaused=false;
let qualityTimer, qualityBusy=false, qualityBadSamples=0;
let automationStatus='idle';
let pendingFallbackReason=null;
let activeServiceBypass=false,pendingRoutingRefresh=false;
let subscriptionWindow,pendingExternalLink=null,rendererReady=false;
let subscriptionDevice;
const transferSessions=new Map();
let connection = 'disconnected', lastError = '', logs = [];
let externalIp = null, externalIpCheckedAt = null;
let quality = {mbps:null,latencyMs:null,checkedAt:null};
let activeProbe=null;
let state = {profiles:[],subscriptions:[],bypassDomains:[],selectedId:null,exclusions:[],vpnApps:[],defaultRoute:'vpn',bypassEnabled:true,qualityAlerts:false,automation:{enabled:false,autoStart:false,zapretAutoStart:false,fallbackProfileId:null}};
const dataFile = () => path.join(app.getPath('userData'),'settings.encrypted');
const configFile = () => path.join(app.getPath('userData'),'runtime.json');
const engineFile = () => path.join(app.isPackaged ? process.resourcesPath : path.join(__dirname,'..'),'engine','sing-box.exe');
let isAdmin = false;
if (!app.isPackaged && process.env.POTOK_TEST_DATA_DIR) app.setPath('userData',process.env.POTOK_TEST_DATA_DIR);

function publicState() {
  return {...state,subscriptions:publicSubscriptions(state.subscriptions),profiles:state.profiles.map(({outbound,...p})=>p),connection,connectedAt,lastError,logs,externalIp,externalIpCheckedAt,quality,engineReady:fs.existsSync(engineFile()),isAdmin,version:app.getVersion(),zapret:zapret?.snapshot(),automationStatus,fallbackActive,automationPaused,serviceBypassActive:!!engine&&activeServiceBypass};
}
function publish() { if (win && !win.isDestroyed()) win.webContents.send('update',publicState());if(tray)updateTray(); }
function showMain(){if(win&&!win.isDestroyed()){if(win.isMinimized())win.restore();win.show();win.focus();}}
function receiveExternalLink(value){
  if(!value)return;
  try{pendingExternalLink=parseRelayLink(value);if(rendererReady)win.webContents.send('external-link-available');}
  catch{lastError='Не удалось открыть ссылку Relay. Используйте relay://import?url=… с HTTPS‑адресом подписки.';publish();}
  showMain();
}
function registerRelayProtocol(){
  if(process.env.POTOK_TEST_MODE==='1')return false;
  const executable=app.isPackaged?(process.env.PORTABLE_EXECUTABLE_FILE||process.execPath):process.execPath;
  const args=app.isPackaged?[]:[path.resolve(__dirname,'..')];
  if(!path.isAbsolute(executable)||!fs.existsSync(executable))throw new Error('Не найден Relay.exe для открытия ссылок.');
  if(!app.setAsDefaultProtocolClient('relay',executable,args))throw new Error('Windows не зарегистрировала ссылки Relay. Повторите запуск приложения.');
  return true;
}
function log(message,level='info') {
  logs = [...logs,{time:new Date().toISOString(),message:String(message).slice(0,1000),level}].slice(-150);
  publish();
}
function save() {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Windows не предоставила защищённое хранилище. Перезапустите приложение в своей учётной записи.');
  const tmp = dataFile()+'.tmp';
  fs.writeFileSync(tmp,safeStorage.encryptString(JSON.stringify(state)));
  fs.renameSync(tmp,dataFile());
}
function load() {
  if (!fs.existsSync(dataFile())) return;
  try {
    const saved = JSON.parse(safeStorage.decryptString(fs.readFileSync(dataFile())));
    if (!Array.isArray(saved.profiles)) throw new Error('Invalid settings');
    const routing=normalizeRouting({direct:saved.exclusions,vpn:saved.vpnApps,defaultRoute:saved.defaultRoute});
    state = {profiles:saved.profiles,subscriptions:Array.isArray(saved.subscriptions)?saved.subscriptions:[],bypassDomains:normalizeDomains(saved.bypassDomains||[]),selectedId:saved.selectedId,exclusions:routing.direct,vpnApps:routing.vpn,defaultRoute:routing.defaultRoute,bypassEnabled:saved.bypassEnabled !== false,qualityAlerts:saved.qualityAlerts===true,automation:{enabled:!!saved.automation?.enabled,autoStart:!!saved.automation?.autoStart,zapretAutoStart:saved.automation?.zapretAutoStart===undefined?!!saved.automation?.autoStart:!!saved.automation.zapretAutoStart,fallbackProfileId:saved.automation?.fallbackProfileId || null}};
  } catch {
    fs.copyFileSync(dataFile(),dataFile()+'.unreadable-'+Date.now());
    lastError='Не удалось открыть сохранённые настройки. Резервная копия сохранена; импортируйте подключения заново.';
  }
}
function cleanConfig() { try { fs.unlinkSync(configFile()); } catch {} }
function selected() { return state.profiles.find(p=>p.id === state.selectedId); }

async function stop() {
  const child = engine;
  if (!child) { connection='disconnected';connectedAt=null;activeServiceBypass=false;activeProbe=null;externalIp=null;externalIpCheckedAt=null;quality={mbps:null,latencyMs:null,checkedAt:null};cleanConfig();publish();return; }
  connection='disconnecting';publish();
  await new Promise(resolve=>{
    if (child.exitCode !== null) return resolve();
    const timer=setTimeout(()=>{child.kill();resolve();},4000);
    child.once('exit',()=>{clearTimeout(timer);resolve();});
    // Killing the owned core closes TUN and removes its automatic routes.
    child.kill();
  });
  if (engine === child) engine=null;
  connection='disconnected';connectedAt=null;activeServiceBypass=false;activeProbe=null;externalIp=null;externalIpCheckedAt=null;quality={mbps:null,latencyMs:null,checkedAt:null};cleanConfig();publish();
}

async function start() {
  if(zapret?.testing)throw new Error('Дождитесь проверки стратегий Zapret или остановите её.');
  if(engine)throw new Error('VPN уже запущен.');
  if (process.platform !== 'win32') throw new Error('TUN‑режим этой сборки предназначен для Windows.');
  if (!isAdmin) throw new Error('Для VPN‑туннеля нужны права администратора. Нажмите «Перезапустить с правами администратора».');
  if (!fs.existsSync(engineFile())) throw new Error('Не найден sing-box.exe. Пересоберите приложение по инструкции README.');
  const profile=selected();
  const probe=await allocateProbe();
  const zapretActive=zapretIsActive()&&!fallbackActive;
  const config=buildConfig(profile,state.exclusions,state.bypassEnabled,probe.port,{vpnApps:state.vpnApps,defaultRoute:state.defaultRoute,bypassDomains:state.bypassDomains,forceDiscord:fallbackActive,zapretActive,healthAuth:probe});
  fs.writeFileSync(configFile(),JSON.stringify(config,null,2));
  try { await exec(engineFile(),['check','-c',configFile()],{windowsHide:true,timeout:10000}); }
  catch (e) { cleanConfig();throw new Error('Ядро отклонило конфигурацию: '+String(e.stderr || e.message).replace(/\x1b\[[0-9;]*m/g,'').slice(0,700)); }
  connection='connecting';lastError='';publish();
  const child=spawn(engineFile(),['run','-c',configFile()],{windowsHide:true,stdio:['ignore','pipe','pipe']});
  engine=child;
  try {
    await new Promise((resolve,reject)=>{
      let ready=false, buffer='', fatal='';
      const timer=setTimeout(()=>reject(new Error('Ядро не запустило туннель за 20 секунд. Откройте диагностику.')),20000);
      // Some sing-box builds do not print the literal "started" line. If the
      // process remains alive without a fatal log, treat it as ready after a
      // short grace period instead of reporting a false startup failure.
      const aliveTimer=setTimeout(()=>{
        if(!ready && child.exitCode===null && !fatal){ready=true;clearTimeout(timer);resolve();}
      },3000);
      const lines = chunk=>{
        buffer+=chunk.toString();
        const parts=buffer.split(/\r?\n/);buffer=parts.pop();
        for (const raw of parts) {
          const line=raw.replace(/\x1b\[[0-9;]*m/g,'');
          if (/sing-box started|started service|tun.*started/i.test(line) && !ready) {ready=true;clearTimeout(timer);clearTimeout(aliveTimer);resolve();}
          // Keep lifecycle/errors, not browsing destinations or imported credentials.
          if (/FATAL|ERROR/i.test(line)) {fatal=line;log(line.replace(/(?:vless|vmess|trojan|ss):\/\/\S+/gi,'[скрытая ссылка]'),'error');if(!ready){clearTimeout(timer);clearTimeout(aliveTimer);}}
        }
        if(fatal&&!ready)reject(new Error('VPN‑ядро сообщило об ошибке запуска. Откройте диагностику.'));
      };
      child.stdout.on('data',lines);child.stderr.on('data',lines);
      child.once('error',()=>{clearTimeout(timer);reject(new Error('Не удалось запустить VPN‑ядро.'));});
      child.once('exit',code=>{
        clearTimeout(timer);clearTimeout(aliveTimer);
        if (!ready) reject(new Error('VPN‑ядро завершилось с кодом '+code+'. Подробности в диагностике.'));
        const unexpected=connection === 'connected';
        if (engine === child) {engine=null;connection='disconnected';connectedAt=null;cleanConfig();}
        if (unexpected) {lastError='VPN‑туннель остановился. Проверьте подключение и диагностику.';if(fallbackActive){fallbackActive=false;automationStatus='error';notify(lastError);}else offerAlternative(lastError).catch(error=>log(error.message,'error'));log(lastError,'error');}
        publish();
      });
    });
    if (child.exitCode !== null) throw new Error('VPN‑ядро завершилось во время запуска.');
    activeProbe=probe;activeServiceBypass=zapretActive;connection='connected';connectedAt=Date.now();log('Туннель запущен. '+(zapretActive?'YouTube и Discord идут напрямую через Zapret.':'Прямых маршрутов: '+(state.bypassEnabled ? state.exclusions.length : 0)+'.'));publish();
    setTimeout(()=>{if(connection==='connected'&&engine&&activeProbe)externalIpCheck().catch(error=>log('Проверка внешнего IP через VPN: '+error.message,'error'));},500);
  } catch (e) { await stop();throw e; }
}

async function exclusive(work) {
  if (busy) throw new Error('Дождитесь завершения текущей операции.');
  busy=true;
  try {return await work();} finally {busy=false;if(pendingRoutingRefresh){pendingRoutingRefresh=false;await refreshServiceRouting().catch(e=>{lastError=e.message;log(e.message,'error');});}}
}

function externalIpCheck() {
  if(connection!=='connected' || !engine || !activeProbe) throw new Error('Сначала подключите VPN.');
  return checkIp(activeProbe,{timeout:10000}).then(result=>{externalIp=result.ip;externalIpCheckedAt=result.checkedAt;log('Внешний IP проверен через активный туннель.');publish();return result;});
}

function tunnelQualityCheck() {
  if(connection!=='connected' || !engine || !activeProbe) throw new Error('Сначала подключите VPN.');
  return checkSpeed(activeProbe,{timeout:12000});
}

async function monitorQuality() {
  if(qualityBusy || !state.qualityAlerts || connection!=='connected' || !engine || quitting)return;
  qualityBusy=true;
  try{
    const result=await tunnelQualityCheck();const previous=quality.mbps;quality=result;
    if(previous && result.mbps<Math.max(1,previous*.45))qualityBadSamples++;else qualityBadSamples=0;
    if(qualityBadSamples>=2){qualityBadSamples=0;await offerAlternative(`Скорость VPN заметно снизилась: ${result.mbps} Мбит/с вместо примерно ${previous} Мбит/с.`);}
    publish();
  }catch(error){qualityBadSamples++;log('Проверка качества VPN: '+error.message,'error');if(qualityBadSamples>=2){qualityBadSamples=0;await offerAlternative('Проверка качества VPN не проходит два раза подряд.');}}
  finally{qualityBusy=false;publish();}
}

async function refreshServiceRouting(){
  if(quitting || !engine || connection!=='connected')return;
  if(activeServiceBypass===(zapretIsActive()&&!fallbackActive))return;
  if(busy){pendingRoutingRefresh=true;return;}
  await exclusive(async()=>{await stop();await start();});
}
function zapretIsActive(){return zapret?.status==='running' || (zapret?.status==='stopping' && !!zapret.child);}
async function zapretExited(reason){
  if(state.automation.enabled&&!automationPaused)await fallback(reason);
  else await refreshServiceRouting();
}
async function toggleZapret(starting){
  if(zapret.testing)throw new Error('Сначала остановите проверку стратегий.');
  return exclusive(async()=>{
    const hadVPN=!!engine,wasFallback=fallbackActive;if(hadVPN)await stop();
    try{
      if(starting){automationPaused=false;fallbackActive=false;await zapret.locked(()=>zapret.start());}
      else {automationPaused=true;automationStatus='paused';await zapret.locked(()=>zapret.stop());}
    }catch(e){fallbackActive=wasFallback;throw e;}finally{if(hadVPN)await start();}
    return zapret.snapshot();
  });
}

async function subscription(url) {return (await fetchSubscription(url,{getDeviceId:subscriptionDevice})).parsed;}

async function importContent(input,kind='links') {
  let content=String(input || '').trim();
  let metadata;
  let parsed;
  if (kind === 'subscription'||/^happ:\/\//i.test(content)) {const response=await fetchSubscription(content,{getDeviceId:subscriptionDevice});metadata={url:content,userAgent:response.userAgent};parsed=response.parsed;}
  const result=parsed||parseImport(content);
  return addProfiles(result,metadata);
}
function addProfiles(result,metadata){
  const added=mergeSubscriptionProfiles(state,result,metadata);
  save();publish();
  return added;
}
async function refreshStoredSubscriptions(){
  let added=0,updated=0;const errors=[];
  for(const item of [...state.subscriptions]){
    try{const response=await fetchSubscription(item.url,{userAgent:item.userAgent,getDeviceId:subscriptionDevice});const parsed=response.parsed;const result=mergeSubscriptionProfiles(state,parsed,{url:item.url,name:item.name,userAgent:response.userAgent});added+=result.added;updated++;errors.push(...parsed.errors);}
    catch(error){errors.push(error.code?.startsWith('SUBSCRIPTION_')?error.message:'Одну подписку не удалось обновить. Сохранённые серверы оставлены без изменений.');}
  }
  if(!updated&&errors.length)throw new Error(errors[0]);
  save();publish();return {added,updated,errors};
}

async function consumePendingSubscription(){
  const importRoot=!app.isPackaged&&process.env.POTOK_TEST_DATA_DIR?app.getPath('userData'):app.getPath('appData');
  const file=path.join(importRoot,'Potok','pending-subscription.encrypted');
  if(!fs.existsSync(file))return;
  try{
    const payload=JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
    if(!Array.isArray(payload.profiles) || !payload.profiles.length || payload.profiles.length>1000)throw new Error('Invalid import');
    for(const profile of payload.profiles)if(!profile.id || !profile.outbound?.type || !profile.outbound?.server)throw new Error('Invalid profile');
    const url=new URL(payload.subscription?.url);if(url.protocol!=='https:')throw new Error('Invalid source');
    const result=mergeSubscriptionProfiles(state,{profiles:payload.profiles,errors:[]},payload.subscription);
    save();fs.unlinkSync(file);log('Локальная подписка добавлена. Новых серверов: '+result.added+'.');
  }catch{lastError='Не удалось добавить подготовленную подписку. Исходный зашифрованный файл сохранён.';}
}

function transferPreview(result){
  const id=crypto.randomUUID();transferSessions.clear();transferSessions.set(id,result);
  return {id,profileCount:result.profiles.length,subscriptionCount:result.subscriptions.length,profiles:result.profiles.slice(0,30).map(p=>({name:p.name,protocol:p.protocol})),errors:result.errors.slice(0,5),found:!!result.locations?.length,binaryDatabase:!!result.binaryDatabase};
}

const discoveryScript = `
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$items = [System.Collections.Generic.List[object]]::new()
Get-Process -ErrorAction SilentlyContinue | ForEach-Object { try { if ($_.Path -and $_.Path.EndsWith('.exe')) { $items.Add(@{path=$_.Path;name=$_.ProcessName;running=$true}) } } catch {} }
$shell = New-Object -ComObject WScript.Shell
$menus = @([Environment]::GetFolderPath('CommonStartMenu'),[Environment]::GetFolderPath('StartMenu'))
foreach ($menu in $menus) {
  if ([System.IO.Directory]::Exists($menu)) {
    foreach ($link in [System.IO.Directory]::EnumerateFiles($menu,'*.lnk',[System.IO.SearchOption]::AllDirectories)) {
      try { $target=$shell.CreateShortcut($link).TargetPath; if ($target -and $target.EndsWith('.exe') -and [System.IO.File]::Exists($target)) { $items.Add(@{path=$target;name=[System.IO.Path]::GetFileNameWithoutExtension($link);running=$false}) } } catch {}
    }
  }
}
ConvertTo-Json -InputObject @($items.ToArray()) -Compress
`;

async function discoverApps() {
  const {stdout}=await exec('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(discoveryScript,'utf16le').toString('base64')],{windowsHide:true,encoding:'utf8',timeout:30000,maxBuffer:4*1024*1024});
  let items;try {items=JSON.parse(stdout.replace(/^\uFEFF/,''));} catch {throw new Error('Не удалось прочитать список программ. Добавьте .exe вручную.');}
  const found=new Map();
  for (const item of items) {
    if (!item.path || /(?:unins\d*|uninstall|setup|installer)\.exe$/i.test(item.path)) continue;
    const key=item.path.toLowerCase();
    const previous=found.get(key);
    if (!previous || (!item.running && previous.running)) found.set(key,{...item,running:!!item.running || !!previous?.running});
  }
  const list=[...found.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru')).slice(0,700);
  await Promise.all(list.map(async item=>{
    try {item.icon=(await app.getFileIcon(item.path,{size:'small'})).toDataURL();} catch {}
  }));
  return list;
}

function notify(message){if(Notification.isSupported())new Notification({title:'Relay',body:message}).show();}
let switchPromptBusy=false;
function probeProfile(profile,timeout=3500){
  return new Promise(resolve=>{
    const started=Date.now();const socket=net.connect({host:profile.server,port:profile.port});let done=false;
    const finish=value=>{if(done)return;done=true;socket.destroy();resolve(value);};
    socket.setTimeout(timeout,()=>finish(null));socket.on('connect',()=>finish(Date.now()-started));socket.on('error',()=>finish(null));
  });
}
async function offerAlternative(reason){
  if(switchPromptBusy || quitting || !win || win.isDestroyed())return notify(reason);
  const alternatives=state.profiles.filter(profile=>profile.id!==state.selectedId);
  if(!alternatives.length)return notify(reason);
  switchPromptBusy=true;
  try{
    notify('VPN отключился. Проверьте Relay: доступно переключение на другой профиль.');
    const measured=await Promise.all(alternatives.map(async profile=>({profile,latency:await probeProfile(profile)})));
    const available=measured.filter(item=>item.latency!==null).sort((a,b)=>a.latency-b.latency);
    const target=(available[0]||measured[0]).profile;
    const detail=available.length?`Профиль «${target.name}» отвечает за ${available[0].latency} мс.`:'Другие профили пока не ответили на TCP‑проверку.';
    const result=await dialog.showMessageBox(win,{type:'warning',title:'Relay · VPN отключён',message:'Переключиться на более стабильный VPN?',detail:`${reason}\n\n${detail}`,buttons:['Переключиться','Нет'],defaultId:0,cancelId:1,noLink:true});
    if(result.response!==0)return;
    await exclusive(async()=>{state.selectedId=target.id;save();await start();});
    notify('Relay переключился на «'+target.name+'».');
  }catch(error){lastError='Не удалось переключиться на другой VPN: '+error.message;log(lastError,'error');notify(lastError);publish();}
  finally{switchPromptBusy=false;}
}
function updateTray(){
  if(!tray)return;
  tray.setToolTip('Relay · '+(fallbackActive?'Резервный VPN':connection==='connected'?'VPN включён':zapret?.status==='running'?'Zapret включён':'Не подключено'));
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Открыть Relay',click:()=>{win.show();win.focus();}},
    {label:connection==='connected'?'VPN включён':zapret?.status==='running'?'Zapret включён':'Не подключено',enabled:false},
    {type:'separator'},
    {label:'Запустить автозащиту',enabled:!monitorBusy,click:()=>activateAutomation().catch(e=>{lastError=e.message;notify(e.message);publish();})},
    {label:'Приостановить автозащиту',click:()=>{automationPaused=true;automationStatus='paused';publish();}},
    {type:'separator'},
    {label:'Выйти и отключить',click:()=>{quitting=true;app.quit();}}
  ]));
}
async function fallback(reason){
  if(fallbackActive || !state.automation.enabled || automationPaused || quitting)return;
  if(busy){pendingFallbackReason=reason;automationStatus='waiting';publish();return;}
  pendingFallbackReason=null;
  const profile=state.profiles.find(p=>p.id===(state.automation.fallbackProfileId || state.selectedId));
  if(!profile){automationStatus='needs-profile';lastError='Zapret недоступен. Добавьте и выберите резервное VPN / прокси‑подключение.';notify(lastError);publish();return;}
  fallbackActive=true;automationStatus='switching';publish();
  try{
    await exclusive(async()=>{await zapret.stop();if(engine)await stop();state.selectedId=profile.id;save();await start();});
    automationStatus='vpn';log('Автопереход на VPN: '+reason);notify('Zapret недоступен. Включён резервный VPN.');
  }catch(e){fallbackActive=false;automationStatus='error';lastError='Не удалось включить резервный VPN: '+e.message;log(lastError,'error');notify(lastError);}
  publish();
}
async function activateAutomation(){
  if(monitorBusy)throw new Error('Автозащита уже запускается.');
  monitorBusy=true;automationPaused=false;healthFailures=0;automationStatus='starting';publish();
  try{
    if(busy || zapret.testing || zapret.busy)throw new Error('Дождитесь завершения текущей операции.');
    const resumeVPN=!!engine&&!fallbackActive;
    if(fallbackActive || engine){await exclusive(stop);fallbackActive=false;}
    if(zapret.settings.autoUpdate){
      try{
        const latest=await zapret.releaseInfo();
        if(zapret.settings.installed?.version!==latest.version){if(zapret.child)await zapret.stop();await zapret.downloadLatest();}
      }catch(e){log('Не удалось обновить Zapret: '+e.message,'error');if(!zapret.settings.installed)throw e;}
    }
    if(!zapret.settings.installed)throw new Error('Добавьте архив Zapret или скачайте его из GitHub.');
    if(!zapret.child)await zapret.locked(()=>zapret.start());
    if(resumeVPN)await exclusive(start);
    automationStatus='zapret';log('Автозащита: Zapret запущен.');
  }catch(e){automationStatus='error';lastError=e.message;log(e.message,'error');monitorBusy=false;await fallback(e.message);}
  finally{monitorBusy=false;publish();}
}
async function monitor(){
  if(monitorBusy || busy || !state.automation.enabled || automationPaused || quitting || fallbackActive || zapret.testing || zapret.busy)return;
  if(pendingFallbackReason){await fallback(pendingFallbackReason);return;}
  if(zapret.status!=='running')return;
  monitorBusy=true;
  try{
    const checks=await zapret.discordHealth();
    if(quitting || automationPaused || zapret.status!=='running')return;
    if(checks.every(check=>check.ok)){healthFailures=0;automationStatus='zapret';}
    else {healthFailures++;automationStatus='checking';log('Проверка Discord не прошла: '+healthFailures+'/3.','error');}
    publish();
  }finally{monitorBusy=false;}
  if(healthFailures>=3)await fallback('Discord не прошёл три проверки доступности подряд.');
}

async function setAutostart(enabled){
  if(!app.isPackaged)throw new Error('Автозапуск доступен в собранном .exe, чтобы Windows запускала готовое приложение.');
  if(!isAdmin)throw new Error('Для настройки автозапуска нужны права администратора.');
  const taskName='Potok VPN Hub';
  const startupExe=process.env.PORTABLE_EXECUTABLE_FILE || process.execPath;
  if(!path.isAbsolute(startupExe) || !startupExe.toLowerCase().endsWith('.exe') || !fs.existsSync(startupExe))throw new Error('Не удалось определить путь .exe для автозапуска.');
  try{
    const {stdout}=await exec('schtasks.exe',['/Query','/TN',taskName,'/XML'],{windowsHide:true,timeout:10000});
    const xmlCommand=stdout.match(/<Command>([\s\S]*?)<\/Command>/)?.[1]?.replaceAll('&amp;','&').replaceAll('&quot;','"');
    if(!xmlCommand || xmlCommand.replace(/^"|"$/g,'').toLowerCase()!==startupExe.toLowerCase())throw new Error('Имя задачи автозапуска занято другой программой или другой копией Relay.');
  }catch(e){if(e.message.includes('занято'))throw e;if(Number(e.code)!==1 && !/cannot find|не удается найти|не найден/i.test(String(e.stderr || e.stdout || '')))throw e;}
  if(enabled){
    // XML avoids shell quoting, runs in this user's interactive session with elevation.
    const identity=(await exec('whoami.exe',[],{windowsHide:true,encoding:'utf8'})).stdout.trim();
    const xml=s=>String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
    const document=`<?xml version="1.0" encoding="UTF-16"?><Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Triggers><LogonTrigger><Enabled>true</Enabled><UserId>${xml(identity)}</UserId></LogonTrigger></Triggers><Principals><Principal id="User"><UserId>${xml(identity)}</UserId><LogonType>InteractiveToken</LogonType><RunLevel>HighestAvailable</RunLevel></Principal></Principals><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><StartWhenAvailable>true</StartWhenAvailable></Settings><Actions Context="User"><Exec><Command>${xml(startupExe)}</Command><Arguments>--background</Arguments></Exec></Actions></Task>`;
    const file=path.join(app.getPath('userData'),'startup-task.xml');fs.writeFileSync(file,'\uFEFF'+document,'utf16le');
    try{await exec('schtasks.exe',['/Create','/TN',taskName,'/XML',file,'/F'],{windowsHide:true,timeout:15000});}finally{try{fs.unlinkSync(file);}catch{}}
  }else await exec('schtasks.exe',['/Delete','/TN',taskName,'/F'],{windowsHide:true,timeout:15000}).catch(e=>{if(Number(e.code)!==1)throw e;});
}

function register() {
  const handle=(channel,fn)=>ipcMain.handle(channel,async(event,...args)=>{
    if (!win || event.sender !== win.webContents || event.senderFrame !== win.webContents.mainFrame) throw new Error('Источник запроса не разрешён.');
    const readOnly=['state','planet-model','take-external-link'].includes(channel);
    try {if(!readOnly)lastError='';const value=await fn(...args);if(!readOnly)publish();return {ok:true,value};} catch(e) {lastError=e.message;publish();return {ok:false,error:e.message};}
  });
  handle('state',()=>publicState());
  handle('planet-model',()=>fs.readFileSync(path.join(__dirname,'../assets/planet/mars.glb')));
  handle('theme',mode=>{if(!['light','dark'].includes(mode))throw new Error('Неизвестная тема.');nativeTheme.themeSource=mode;});
  handle('create-proxy',input=>exclusive(()=>{
    const profile=createProxy(input);state.profiles.push(profile);state.selectedId ||= profile.id;save();publish();return profile.id;
  }));
  handle('import',(input,kind)=>exclusive(()=>importContent(input,kind)));
  handle('take-external-link',()=>{const value=pendingExternalLink;pendingExternalLink=null;return value;});
  handle('register-links',()=>registerRelayProtocol());
  handle('open-subscription-site',url=>subscriptionWindow.open(url));
  handle('refresh-subscriptions',()=>exclusive(refreshStoredSubscriptions));
  handle('save-site-rules',input=>exclusive(async()=>{const domains=normalizeDomains(input),running=connection==='connected';if(running)await stop();state.bypassDomains=domains;save();publish();if(running)await start();return domains;}));
  handle('happ-scan',async()=>transferPreview(await findHapp(process.env.LOCALAPPDATA,process.env.APPDATA)));
  handle('transfer-clipboard',()=>transferPreview(parseTransfer(clipboard.readText())));
  handle('transfer-file',async()=>{
    const result=await dialog.showOpenDialog(win,{title:'Экспорт из Happ или другого VPN‑клиента',properties:['openFile'],filters:[{name:'Экспорт конфигураций',extensions:['json','happ','txt']} ]});
    if(result.canceled)return null;
    if(fs.statSync(result.filePaths[0]).size>16*1024*1024)throw new Error('Файл переноса больше 16 МБ.');
    return transferPreview(parseTransfer(fs.readFileSync(result.filePaths[0])));
  });
  handle('transfer-import',id=>exclusive(async()=>{
    const result=transferSessions.get(id);if(!result)throw new Error('Выберите источник переноса заново.');
    if(result.subscriptions.length>20)throw new Error('В одном переносе поддерживается до 20 подписок.');
    const profiles=[...result.profiles],errors=[...result.errors];
    for(const url of result.subscriptions){try{const parsed=await subscription(url);profiles.push(...parsed.profiles);errors.push(...parsed.errors);}catch{errors.push('Одну подписку не удалось загрузить. Её адрес не выводится в журнал.');}}
    if(!profiles.length)throw new Error(errors[0] || 'В этом источнике нет доступных подключений. Выберите текстовый / JSON‑экспорт из Happ.');
    const imported=addProfiles({profiles,errors});transferSessions.delete(id);return imported;
  }));
  handle('import-file',()=>exclusive(async()=>{
    const result=await dialog.showOpenDialog(win,{title:'Импорт подключений',properties:['openFile'],filters:[{name:'Текстовые ссылки / подписка',extensions:['txt','conf']} ]});
    if(result.canceled)return null;
    if(fs.statSync(result.filePaths[0]).size>2*1024*1024)throw new Error('Файл больше 2 МБ.');
    return importContent(fs.readFileSync(result.filePaths[0],'utf8'));
  }));
  handle('select-profile',id=>exclusive(async()=>{
    if(!state.profiles.some(p=>p.id===id))throw new Error('Подключение не найдено.');
    const running=connection==='connected';if(running)await stop();state.selectedId=id;save();publish();if(running)await start();return publicState();
  }));
  handle('rename-profile',(id,name)=>exclusive(()=>{
    const profile=state.profiles.find(p=>p.id===id);if(!profile)throw new Error('Подключение не найдено.');
    name=String(name || '').trim().slice(0,100);if(!name)throw new Error('Введите название.');profile.name=name;save();publish();
  }));
  handle('delete-profile',id=>exclusive(async()=>{
    if(state.selectedId===id && engine)await stop();state.profiles=state.profiles.filter(p=>p.id!==id);
    if(state.automation.fallbackProfileId===id)state.automation.fallbackProfileId=null;
    if(state.selectedId===id)state.selectedId=state.profiles[0]?.id || null;save();publish();
  }));
  handle('discover-apps',discoverApps);
  handle('pick-apps',async()=>{
    const result=await dialog.showOpenDialog(win,{title:'Выберите программы, которые будут работать без VPN',properties:['openFile','multiSelections'],filters:[{name:'Приложения Windows',extensions:['exe']}]});
    if(result.canceled)return [];
    return normalizePaths(result.filePaths.map(p=>({path:p,name:path.basename(p,'.exe')})));
  });
  handle('save-rules',(items,enabled,options={})=>exclusive(async()=>{
    const routing=normalizeRouting({direct:items,vpn:options.vpnApps,defaultRoute:options.defaultRoute}), running=connection==='connected';
    if(running)await stop();state.exclusions=routing.direct;state.vpnApps=routing.vpn;state.defaultRoute=routing.defaultRoute;state.bypassEnabled=!!enabled;save();publish();
    if(running)await start();log('Правила приложений сохранены: '+(routing.direct.length+routing.vpn.length)+'.');return publicState();
  }));
  handle('connect',()=>{automationPaused=true;automationStatus='paused';fallbackActive=false;return exclusive(start);});handle('disconnect',()=>{automationPaused=true;automationStatus='paused';fallbackActive=false;return exclusive(stop);});
  handle('zapret-state',()=>zapret.snapshot());
  handle('zapret-import',async()=>{
    const result=await dialog.showOpenDialog(win,{title:'ZIP‑архив Zapret',properties:['openFile'],filters:[{name:'Zapret ZIP',extensions:['zip']}]});
    if(result.canceled)return null;return zapret.installArchive(result.filePaths[0]);
  });
  handle('zapret-release',()=>zapret.releaseInfo());
  handle('zapret-download',()=>zapret.downloadLatest());
  handle('zapret-configure',options=>zapret.configure(options));
  handle('zapret-start',()=>toggleZapret(true));
  handle('zapret-stop',()=>toggleZapret(false));
  handle('zapret-test',()=>{if(engine)throw new Error('Отключите VPN перед проверкой Zapret: иначе тест измерит VPN‑соединение.');return zapret.runTests();});
  handle('zapret-cancel',()=>zapret.cancelTests());
  handle('zapret-releases',()=>shell.openExternal('https://github.com/Flowseal/zapret-discord-youtube/releases'));
  handle('automation-save',async options=>{
    if(options.fallbackProfileId && !state.profiles.some(p=>p.id===options.fallbackProfileId))throw new Error('Резервное подключение не найдено.');
    if(!!options.autoStart!==state.automation.autoStart)await setAutostart(!!options.autoStart);
    state.automation={enabled:!!options.enabled,autoStart:!!options.autoStart,zapretAutoStart:!!options.zapretAutoStart,fallbackProfileId:options.fallbackProfileId || null};
    if(!state.automation.enabled){automationPaused=true;automationStatus='paused';}save();publish();return publicState();
  });
  handle('automation-start',()=>activateAutomation());
  handle('latency',id=>{
    const p=state.profiles.find(p=>p.id===id);if(!p)throw new Error('Подключение не найдено.');
    return new Promise(resolve=>{const started=Date.now();const socket=net.connect({host:p.server,port:p.port});let done=false;const finish=value=>{if(done)return;done=true;socket.destroy();resolve(value);};socket.setTimeout(5000,()=>finish(null));socket.on('connect',()=>finish(Date.now()-started));socket.on('error',()=>finish(null));});
  });
  handle('external-ip',externalIpCheck);
  handle('quality-check',async()=>{const result=await tunnelQualityCheck();quality=result;qualityBadSamples=0;publish();return result;});
  handle('quality-save',enabled=>{state.qualityAlerts=!!enabled;qualityBadSamples=0;save();publish();return publicState();});
  handle('elevate',()=>{
    if(isAdmin)return;
    const quote=s=>"'"+s.replaceAll("'","''")+"'";
    const args=app.isPackaged ? '' : ' -ArgumentList '+quote(path.join(__dirname,'..'));
    const command='Start-Process -FilePath '+quote(process.execPath)+args+' -Verb RunAs';
    app.releaseSingleInstanceLock();
    return exec('powershell.exe',['-NoProfile','-NonInteractive','-EncodedCommand',Buffer.from(command,'utf16le').toString('base64')],{windowsHide:true}).then(()=>app.quit()).catch(()=>{app.requestSingleInstanceLock();throw new Error('Перезапуск отменён. Разрешите запуск в окне контроля учётных записей Windows.');});
  });
}

const locked=app.requestSingleInstanceLock();
if(!locked)app.quit();
else {
  app.on('second-instance',(_event,argv)=>{receiveExternalLink(launchLink(argv));showMain();});
  app.on('open-url',(event,url)=>{event.preventDefault();receiveExternalLink(url);});
  app.whenReady().then(()=>{
    return initialize();
  });
  async function initialize(){
    try {isAdmin=/S-1-16-(12288|16384)/.test(execFileSync('whoami.exe',['/groups'],{windowsHide:true,encoding:'utf8'}));} catch {}
    load();cleanConfig();await consumePendingSubscription();
    subscriptionDevice=deviceIdentity(app.getPath('userData'));
    const removedPlaceholders=removePlaceholders(state);if(removedPlaceholders){save();log('Удалена служебная заглушка подписки. Загружаем настоящие серверы.');}
    const managedRoot=!app.isPackaged && process.env.POTOK_TEST_DATA_DIR?path.join(app.getPath('userData'),'zapret'):path.join(app.getPath('appData'),'Potok','zapret');
    zapret=new ZapretManager({root:managedRoot,isAdmin:()=>isAdmin,onChange:publish,onLog:log,onUnexpectedExit:reason=>zapretExited(reason).catch(e=>{lastError=e.message;publish();})});
    await zapret.init();register();
    win=new BrowserWindow({width:1320,height:900,minWidth:960,minHeight:700,show:!process.argv.includes('--background') && (app.isPackaged || process.env.POTOK_TEST_MODE!=='1'),title:'Relay · VPN‑хаб',icon:path.join(__dirname,'../assets/icon.png'),backgroundColor:'#08090b',autoHideMenuBar:true,webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    subscriptionWindow=new SubscriptionWindow({parent:win,importSubscription:url=>exclusive(()=>importContent(url,'subscription')),onImported:result=>{win.webContents.send('site-imported',result);showMain();}});
    win.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    win.webContents.on('will-navigate',event=>event.preventDefault());
    if(process.env.POTOK_TEST_MODE!=='1'){
      tray=new Tray(nativeImage.createFromPath(path.join(__dirname,'../assets/icon.png')));tray.on('double-click',()=>{win.show();win.focus();});updateTray();
      win.on('close',event=>{if(!quitting){event.preventDefault();win.hide();}});
    }
    win.webContents.on('did-finish-load',()=>{rendererReady=true;if(pendingExternalLink)win.webContents.send('external-link-available');});
    win.loadFile(path.join(__dirname,'..','renderer','index.html'));
    receiveExternalLink(launchLink(process.argv));
    if(removedPlaceholders&&state.subscriptions.length)setTimeout(()=>exclusive(refreshStoredSubscriptions).then(result=>log('Подписка восстановлена. Добавлено серверов: '+result.added+'.')).catch(error=>{lastError=error.message;publish();}),500);
    try{if(app.isPackaged)registerRelayProtocol();}catch{log('Ссылки Relay не зарегистрированы. Повторите регистрацию в окне добавления VPN.','error');}
    monitorTimer=setInterval(()=>monitor().catch(e=>{log('Проверка автозащиты: '+e.message,'error');}),15000);
    qualityTimer=setInterval(()=>monitorQuality().catch(e=>log('Проверка качества VPN: '+e.message,'error')),60000);
    if((state.automation.enabled || state.automation.zapretAutoStart) && process.env.POTOK_TEST_MODE!=='1')setTimeout(()=>activateAutomation().catch(e=>{lastError=e.message;publish();}),1200);
  }
  app.on('window-all-closed',()=>app.quit());
  let shutdownStarted=false,shutdownComplete=false;
  app.on('before-quit',event=>{
    if(shutdownComplete)return;event.preventDefault();if(shutdownStarted)return;
    shutdownStarted=true;quitting=true;subscriptionWindow?.close();clearInterval(monitorTimer);clearInterval(qualityTimer);if(zapret){zapret.closing=true;zapret.cancelTests();}
    Promise.allSettled([stop(),zapret?.stop()]).finally(()=>{shutdownComplete=true;app.quit();});
  });
  process.on('exit',()=>{if(engine)engine.kill();if(zapret?.child)zapret.child.kill();cleanConfig();});
}

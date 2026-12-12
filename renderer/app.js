const $ = selector => document.querySelector(selector);
const $$ = selector => [...document.querySelectorAll(selector)];
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const icons = {
  grid:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/>',
  layers:'<path d="m12 3 10 5-10 5L2 8l10-5ZM2 12l10 5 10-5M2 16l10 5 10-5"/>',
  apps:'<rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><path d="M14 17.5h7M17.5 14v7"/>',
  activity:'<path d="M2 12h4l3-8 6 16 3-8h4"/>',
  monitor:'<rect x="3" y="3" width="18" height="13" rx="2"/><path d="M8 21h8M12 16v5"/>',
  plus:'<path d="M12 5v14M5 12h14"/>',
  power:'<path d="M12 2v10M6.3 5.3a9 9 0 1 0 11.4 0"/>',
  shield:'<path d="m12 3 8 3v6c0 5-8 9-8 9s-8-4-8-9V6l8-3Z"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  'arrow-right':'<path d="M4 12h16m-6-6 6 6-6 6"/>',
  'arrow-left':'<path d="M20 12H4m6-6-6 6 6 6"/>',
  'arrow-up-right':'<path d="M6 18 18 6M6 6h12v12"/>',
  lock:'<rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3M12 14v3"/>',
  search:'<circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/>',
  refresh:'<path d="M20 7v5h-5M4 17v-5h5M5 7a8 8 0 0 1 13-2l2 3M4 16l2 3a8 8 0 0 0 13-2"/>',
  link:'<path d="m10 13 4-4M8 16l-2 2a4.2 4.2 0 0 1-6-6l4-4a4.2 4.2 0 0 1 6 0m4 0 2-2a4.2 4.2 0 0 1 6 6l-4 4a4.2 4.2 0 0 1-6 0" transform="translate(1 0) scale(.92)"/>',
  file:'<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8l-6-6ZM14 2v6h6M8 13h8M8 17h6"/>',
  edit:'<path d="m16 3 5 5M3 21l5-1 13-13a3.5 3.5 0 0 0-5-5L3 15v6Z"/>',
  trash:'<path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/>',
  check:'<path d="m5 12 4 4L19 6"/>'
};
Object.assign(icons,{
  palette:'<circle cx="12" cy="12" r="9"/><circle cx="8" cy="9" r=".7"/><circle cx="13" cy="7" r=".7"/><circle cx="17" cy="11" r=".7"/><path d="M12 21c-4-4 5-4 1-7-3-2-7 3-10-2"/>',
  sliders:'<path d="M4 7h7m4 0h5M4 17h3m4 0h9"/><circle cx="13" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  sun:'<circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5"/>',
  moon:'<path d="M20.5 13.3A9 9 0 0 1 10.7 3.5a9 9 0 1 0 9.8 9.8Z"/>'
});
const icon = name => `<svg viewBox="0 0 24 24" aria-hidden="true">${icons[name] || icons.apps}</svg>`;
function renderIcons(root=document) {root.querySelectorAll('[data-icon]').forEach(element=>element.innerHTML=icon(element.dataset.icon));}
renderIcons();

let state = {profiles:[],selectedId:null,exclusions:[],vpnApps:[],defaultRoute:'vpn',bypassEnabled:true,automation:{enabled:false,autoStart:false,fallbackProfileId:null},connection:'disconnected',logs:[],engineReady:false,isAdmin:false};
let page='overview', apps=[], draft=[], draftEnabled=true, draftDefault='vpn', appsLoaded=false, loadingApps=false, appFilter='all', importKind='links', busy=false, renameId=null, deleteId=null, zapretActionBusy=false;
let toastTimer;
const latencies=new Map();
const api=window.potok;
function toast(message,error=false) {const el=$('#toast');el.textContent=message;el.classList.toggle('error',error);el.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>el.hidden=true,error ? 9000 : 5000);}
async function call(method,...args) {
  if(!api)throw new Error('Откройте Relay как Windows‑приложение. В браузере доступен только просмотр интерфейса.');
  const result=await api[method](...args);
  if(!result.ok)throw new Error(result.error);
  return result.value;
}
async function task(work) {
  if(busy)return;
  busy=true;document.body.classList.add('busy');renderConnection();
  try {return await work();} catch(e) {toast(e.message,true);} finally {busy=false;document.body.classList.remove('busy');renderConnection();if(page==='apps')renderSelection();}
}
function currentProfile() {return state.profiles.find(p=>p.id===state.selectedId);}
const normalize=p=>p.toLocaleLowerCase('en');
function savedRules(){return [...state.exclusions.map(x=>({...x,route:'direct'})),...(state.vpnApps || []).map(x=>({...x,route:'vpn'}))];}
function sameRules(a,b) {return JSON.stringify(a.map(x=>normalize(x.path)+'|'+x.route).sort())===JSON.stringify(b.map(x=>normalize(x.path)+'|'+x.route).sort());}
function isDirty() {return !sameRules(draft,savedRules()) || draftEnabled!==state.bypassEnabled || draftDefault!==state.defaultRoute;}
function syncDraft() {draft=savedRules();draftEnabled=state.bypassEnabled;draftDefault=state.defaultRoute;}

function navigate(next) {
  const previous=page;
  page=next;
  $$('.page').forEach(element=>element.hidden=element.id!=='page-'+page);
  $$('.nav-item').forEach(element=>element.classList.toggle('active',element.dataset.page===page || (page==='import' && element.dataset.page==='connections')));
  const titles={overview:'Обзор',connections:'Подключения',apps:'Приложения',diagnostics:'Диагностика',import:'Добавить VPN',appearance:'Оформление',proxy:'Добавить прокси',zapret:'Zapret',transfer:'Перенести из Happ'};
  $('#breadcrumb').textContent='Рабочее пространство / '+titles[page];
  if(page==='sites'){$('#breadcrumb').textContent='Рабочее пространство / Сайты';renderSites();}
  if(page==='apps') {if(!appsLoaded && !loadingApps)loadApps();else renderApps();}
  if(page==='connections')renderProfiles();
  if(page==='zapret')renderZapret();
  if(page==='import')setTimeout(()=>$('#import-content').focus(),0);
  window.scrollTo({top:0});
  if(previous!==next)animatePage($('#page-'+next));
}
$$('[data-page]').forEach(button=>button.addEventListener('click',()=>navigate(button.dataset.page)));
$$('[data-nav]').forEach(button=>button.addEventListener('click',()=>navigate(button.dataset.nav)));
$$('[data-action="add"]').forEach(button=>button.addEventListener('click',()=>navigate('import')));
$('.brand').addEventListener('click',event=>{event.preventDefault();navigate('overview');});

function renderConnection() {
  const profile=currentProfile(), connected=state.connection==='connected', transitioning=['connecting','disconnecting'].includes(state.connection);
  $('#current-profile').textContent=profile?.name || 'Начните с подключения';
  $('#current-detail').textContent=profile ? `${profile.protocol.toUpperCase()} · ${profile.server}:${profile.port}` : 'Добавьте ссылку от вашего VPN‑сервиса';
  const statuses={connected:'VPN включён',connecting:'Создаём туннель…',disconnecting:'Отключаем VPN…',disconnected:'VPN выключен'};
  $('#connection-status').innerHTML='<span class="status-dot"></span>'+statuses[state.connection];
  $('#connection-panel').className='connection-panel '+state.connection;
  document.dispatchEvent(new CustomEvent('relay-connection',{detail:{connection:state.connection}}));
  $('#connect-label').textContent=connected ? 'Отключить' : transitioning ? (state.connection==='connecting' ? 'Подключение…' : 'Отключение…') : 'Подключить';
  $('#connect').disabled=!profile || transitioning || busy;
  $('#connection-hint').textContent=connected ? 'Туннель запущен · '+formatDuration(state.connectedAt) : profile ? 'Режим TUN · всё устройство' : 'Подключение пока не выбрано';
  $('#route-caption').textContent=state.serviceBypassActive?'YouTube и Discord — напрямую через Zapret. Остальное — по правилам.':connected ? 'Маршрутизация активна. Правила применяются к новым соединениям.' : 'Правила начнут действовать после подключения VPN.';
  $('#route-excluded').textContent=state.bypassEnabled ? state.exclusions.length ? `${state.exclusions.length} ${plural(state.exclusions.length,'приложение','приложения','приложений')} без VPN` : 'Приложения из исключений' : 'Исключения выключены';
  $('.vpn-route>span:not(.route-node):not([data-icon])').textContent=state.defaultRoute==='vpn'?'Остальные и выбранные приложения':`${state.vpnApps?.length || 0} выбранных приложений`;
  if(state.defaultRoute==='direct')$('#route-excluded').textContent='Остальные и выбранные приложения';
  $('#footer-status').textContent=connected ? 'VPN включён' : statuses[state.connection];
  $('#footer-dot').classList.toggle('connected',connected);
}
function plural(n,one,few,many) {return n%10===1 && n%100!==11 ? one : n%10>=2 && n%10<=4 && !(n%100>=12 && n%100<=14) ? few : many;}
function formatDuration(start) {if(!start)return '00:00';const secs=Math.floor((Date.now()-start)/1000);return `${Math.floor(secs/3600).toString().padStart(2,'0')}:${Math.floor(secs/60%60).toString().padStart(2,'0')}:${(secs%60).toString().padStart(2,'0')}`;}
function renderState(next) {
  const dirty=isDirty();state=next;if(!dirty)syncDraft();
  $('#profile-count').textContent=state.profiles.length;$('#app-count').textContent=state.exclusions.length+(state.vpnApps?.length || 0);
  $('#site-count').textContent=(state.bypassDomains||[]).length;if(page==='sites')renderSites();
  $('#version').textContent='Relay для Windows · '+(state.version || '0.1.0');
  $('#global-error').hidden=!state.lastError;$('#global-error').textContent=state.lastError || '';
  $('#admin-notice').hidden=state.isAdmin || !api;
  $('#footer-rules').textContent='Правила без VPN: приложений '+(state.bypassEnabled?state.exclusions.length:0)+' · сайтов '+(state.bypassDomains||[]).length;
  $('#engine-status').textContent=state.engineReady ? 'sing-box 1.12.25 · готово' : 'Ядро не найдено';
  $('#admin-status').textContent=state.isAdmin ? 'Есть' : 'Нужны для подключения';
  $('#external-ip').textContent=state.externalIp || 'Не проверен';
  $('#check-external-ip').disabled=state.connection!=='connected' || busy;
  $('#quality-alerts').checked=!!state.qualityAlerts;
  $('#quality-check').disabled=state.connection!=='connected' || busy;
  const q=state.quality || {};$('#quality-status').textContent=q.mbps?`Последняя проверка: ${q.mbps} Мбит/с · ${q.latencyMs} мс`:(state.qualityAlerts?'Мониторинг включён. Следующая проверка — автоматически.':'Проверка выключена. При включении Relay дважды проверит скорость перед предложением сменить профиль.');
  renderConnection();renderPreview();renderLogs();
  if(page==='connections')renderProfiles();
  if(page==='apps')renderApps();
  if(page==='zapret')renderZapret();
  $('#zapret-nav-status').classList.toggle('running',state.zapret?.status==='running');
}

function appIcon(item) {return item.icon && /^data:image\/png;base64,/.test(item.icon) ? `<img src="${escapeHTML(item.icon)}" alt="">` : icon('apps');}
function renderPreview() {
  const target=$('#excluded-preview');
  if(!state.exclusions.length)target.innerHTML=`<div class="empty-preview"><span data-icon="apps">${icon('apps')}</span><div><strong>VPN можно обойти для отдельных программ</strong><p>Например, для игры, рабочего браузера или банковского приложения.</p></div><button class="text-button" id="preview-add">Выбрать приложения ${icon('plus')}</button></div>`;
  else target.innerHTML=`<div class="preview-chips">${state.exclusions.slice(0,6).map(item=>{const found=apps.find(a=>normalize(a.path)===normalize(item.path));return `<div class="app-chip">${appIcon(found || item)}<span>${escapeHTML(item.name)}</span></div>`;}).join('')}${state.exclusions.length>6 ? `<button class="text-button" id="preview-add">Ещё ${state.exclusions.length-6}</button>` : ''}</div>`;
  $('#preview-add')?.addEventListener('click',()=>navigate('apps'));
}

$('#connect').addEventListener('click',()=>task(async()=>{
  await call(state.connection==='connected' ? 'disconnect' : 'connect');
}));
$('#elevate').addEventListener('click',()=>task(()=>call('elevate')));
$('#check-external-ip').addEventListener('click',()=>task(async()=>{const result=await call('externalIp');toast('Внешний IP через VPN: '+result.ip);}));
$('#quality-check').addEventListener('click',()=>task(async()=>{const result=await call('qualityCheck');toast(`Скорость через VPN: ${result.mbps} Мбит/с · ${result.latencyMs} мс`);}));
$('#quality-alerts').addEventListener('change',()=>task(async()=>{const next=await call('qualitySave',$('#quality-alerts').checked);state=next;renderState(next);toast(next.qualityAlerts?'Мониторинг качества включён':'Мониторинг качества выключен');}));

function renderProfiles() {
  $('#refresh-subscriptions').hidden=!state.subscriptions?.length;
  const query=$('#profile-search').value.toLowerCase();
  const filtered=state.profiles.filter(p=>`${p.name} ${p.server} ${p.protocol}`.toLowerCase().includes(query));
  $('#profiles-total').textContent=state.profiles.length+' '+plural(state.profiles.length,'подключение','подключения','подключений');
  $('#profile-list').innerHTML=!state.profiles.length ? `<div class="empty-state"><span data-icon="layers">${icon('layers')}</span><h2>Ваш первый VPN — по ссылке</h2><p>Добавьте подключение от провайдера. Можно сохранить несколько сервисов и переключаться между ними.</p><button class="button primary" id="empty-add">${icon('plus')}Добавить VPN</button></div>` : !filtered.length ? '<div class="empty-state"><h2>Ничего не найдено</h2><p>Попробуйте другое название или адрес сервера.</p></div>' : filtered.map(p=>`<div class="profile-row ${p.id===state.selectedId?'selected':''}"><button class="profile-select" data-select="${p.id}" aria-pressed="${p.id===state.selectedId}" title="Выбрать подключение"><span class="radio-dot"></span><span class="profile-details"><strong>${escapeHTML(p.name)}</strong><p>${escapeHTML(p.server)}:${p.port}</p></span></button><span class="profile-protocol">${escapeHTML(p.protocol.toUpperCase())}</span><div class="row-actions"><span class="latency">${latencies.has(p.id)?latencies.get(p.id):''}</span><button class="icon-button" data-ping="${p.id}" aria-label="Проверить TCP‑отклик ${escapeHTML(p.name)}" title="TCP‑отклик: доступность сервера">${icon('activity')}</button><button class="icon-button" data-rename="${p.id}" aria-label="Переименовать ${escapeHTML(p.name)}" title="Переименовать">${icon('edit')}</button><button class="icon-button" data-delete="${p.id}" aria-label="Удалить ${escapeHTML(p.name)}" title="Удалить">${icon('trash')}</button></div></div>`).join('');
  $('#empty-add')?.addEventListener('click',()=>navigate('import'));
  $$('[data-select]').forEach(button=>button.addEventListener('click',()=>task(()=>call('selectProfile',button.dataset.select))));
  $$('[data-ping]').forEach(button=>button.addEventListener('click',async()=>{
    const id=button.dataset.ping;button.disabled=true;latencies.set(id,'…');renderProfiles();
    try {const value=await call('latency',id);latencies.set(id,value===null?'Нет ответа':value+' мс');}
    catch(e){latencies.delete(id);toast(e.message,true);}renderProfiles();
  }));
  $$('[data-rename]').forEach(button=>button.addEventListener('click',()=>{
    renameId=button.dataset.rename;$('#rename-input').value=state.profiles.find(p=>p.id===renameId).name;$('#rename-dialog').showModal();$('#rename-input').select();
  }));
  $$('[data-delete]').forEach(button=>button.addEventListener('click',()=>{
    deleteId=button.dataset.delete;const p=state.profiles.find(p=>p.id===deleteId);$('#delete-description').textContent=`«${p.name}» будет удалено из хаба. ${p.id===state.selectedId && state.connection==='connected' ? 'Активный VPN отключится. ' : ''}Ссылку можно импортировать снова.`;$('#delete-dialog').showModal();
  }));
}
$('#profile-search').addEventListener('input',renderProfiles);
$('#refresh-subscriptions').addEventListener('click',()=>task(async()=>{
  const button=$('#refresh-subscriptions');button.disabled=true;
  try{const result=await call('refreshSubscriptions');toast(`Обновлено подписок: ${result.updated}. Новых серверов: ${result.added}.`+(result.errors.length?' '+result.errors[0]:''),!!result.errors.length);}
  finally{button.disabled=false;}
}));
$('#rename-cancel').addEventListener('click',()=>$('#rename-dialog').close());
$('#delete-cancel').addEventListener('click',()=>$('#delete-dialog').close());
$('#rename-form').addEventListener('submit',event=>{event.preventDefault();task(async()=>{await call('renameProfile',renameId,$('#rename-input').value);$('#rename-dialog').close();toast('Название сохранено');});});
$('#delete-confirm').addEventListener('click',()=>task(async()=>{await call('deleteProfile',deleteId);$('#delete-dialog').close();toast('Подключение удалено');}));

$$('[data-import-kind]').forEach(button=>button.addEventListener('click',()=>{
  importKind=button.dataset.importKind;$$('[data-import-kind]').forEach(b=>b.classList.toggle('selected',b===button));
  $('#import-label').textContent=importKind==='links'?'Ссылка или несколько ссылок':'Ссылка на подписку';
  $('#import-content').placeholder=importKind==='links'?'vless://…\nvmess://…\ntrojan://…':'https://ваш-сервис/подписка/…';
  $('#import-help').textContent=importKind==='links'?'Несколько подключений — каждое с новой строки. Подойдёт и текст подписки в base64.':'Хаб загрузит список серверов по этой ссылке. Она может содержать личный токен — не передавайте её другим.';
  $('#import-error').hidden=true;
  $('#open-subscription-site').hidden=importKind!=='subscription';
}));
function imported(result) {
  if(!result)return;
  $('#import-content').value='';
  const message=`Добавлено: ${result.added}.`+(result.skipped?` Уже в хабе: ${result.skipped}.`:'')+(result.errors.length?`\nПропущено строк: ${result.errors.length}. ${result.errors[0]}`:'');
  navigate('connections');toast(message,!!result.errors.length);
}
$('#import-form').addEventListener('submit',event=>{event.preventDefault();task(async()=>{
  $('#import-error').hidden=true;$('#import-submit').disabled=true;$('#import-submit').textContent=importKind==='subscription'?'Загружаем подписку…':'Импортируем…';
  try {imported(await call('import',$('#import-content').value,importKind));}
  catch(e){$('#import-error').textContent=e.message;$('#import-error').hidden=false;}
  finally {$('#import-submit').disabled=false;$('#import-submit').innerHTML=icon('plus')+'Импортировать';}
});});
$('#import-file').addEventListener('click',()=>task(async()=>imported(await call('importFile'))));
$('#open-subscription-site').addEventListener('click',()=>task(async()=>{await call('openSubscriptionSite',$('#import-content').value.trim());}));
$('#register-links').addEventListener('click',()=>task(async()=>{await call('registerLinks');$('#register-links-status').textContent='Готово: ссылки relay:// будут открываться в этом Relay.exe.';}));
async function receiveExternalImport(){
  const link=await call('takeExternalLink');if(!link)return;
  $('[data-import-kind="subscription"]').click();$('#import-content').value=link.value;navigate('import');
  toast('Подписка передана в Relay. Нажмите «Импортировать», чтобы добавить серверы.');
}
if(api){api.onExternalLink(()=>receiveExternalImport().catch(e=>toast(e.message,true)));api.onSiteImported(imported);receiveExternalImport().catch(e=>toast(e.message,true));}

async function loadApps() {
  if(loadingApps)return;loadingApps=true;renderApps();$('#refresh-apps').disabled=true;
  try {apps=await call('discoverApps');appsLoaded=true;renderPreview();}
  catch(e) {toast(e.message,true);appsLoaded=true;}
  finally {loadingApps=false;$('#refresh-apps').disabled=false;renderApps();}
}
function allApps() {
  const merged=new Map(apps.map(a=>[normalize(a.path),a]));
  for(const item of [...savedRules(),...draft])if(!merged.has(normalize(item.path)))merged.set(normalize(item.path),item);
  return [...merged.values()].sort((a,b)=>a.name.localeCompare(b.name,'ru'));
}
function renderSelection() {
  $('#bypass-enabled').checked=draftEnabled;
  $('#bypass-description').textContent=draftEnabled?'У каждого приложения может быть свой маршрут.':'Отдельные маршруты выключены. Для всех действует общее правило.';
  $('#default-route').value=draftDefault;
  $('#selection-summary').textContent=draft.length ? `Отдельных правил: ${draft.length}${isDirty()?' · не сохранено':''}` : isDirty()?'Нет отдельных правил · не сохранено':'Нет отдельных правил';
  $('#excluded-apps-count').textContent=draft.filter(x=>x.route==='direct').length;
  $('#vpn-apps-count').textContent=draft.filter(x=>x.route==='vpn').length;
  $('#save-rules').disabled=!isDirty() || busy;
  $('#reset-selection').disabled=!draft.length;
}
function renderApps() {
  renderSelection();const list=allApps();$('#all-apps-count').textContent=list.length;
  if(loadingApps && !list.length){$('#apps-list').innerHTML='<div class="apps-loading">Ищем установленные и запущенные программы…<br>Это может занять несколько секунд.</div>';return;}
  const selected=new Map(draft.map(a=>[normalize(a.path),a.route])), query=$('#app-search').value.toLowerCase();
  const filtered=list.filter(a=>(!query || `${a.name} ${a.path}`.toLowerCase().includes(query)) && (appFilter==='all' || (appFilter==='excluded' && selected.get(normalize(a.path))==='direct') || (appFilter==='vpn' && selected.get(normalize(a.path))==='vpn') || (appFilter==='running' && a.running)));
  if(!filtered.length){$('#apps-list').innerHTML=`<div class="apps-loading">${query?'По этому запросу ничего не найдено.':appFilter==='excluded'?'Пока нет выбранных приложений.':appFilter==='running'?'Запущенных программ не найдено.':'Список программ пока пуст.'}<br>${query?'Измените запрос или добавьте .exe вручную.':'Используйте «Добавить .exe» или обновите список.'}</div>`;return;}
  $('#apps-list').innerHTML=filtered.map(item=>`<div class="app-row ${selected.get(normalize(item.path))==='direct'?'excluded':selected.get(normalize(item.path))==='vpn'?'app-vpn':''}"><span class="app-image">${appIcon(item)}</span><span class="app-identity"><span class="app-name"><span>${escapeHTML(item.name)}</span>${item.running?'<span class="running-dot" title="Программа запущена"></span>':''}</span><span class="app-path" title="${escapeHTML(item.path)}">${escapeHTML(item.path)}</span></span><select class="app-route" data-path="${escapeHTML(item.path)}" aria-label="Маршрут ${escapeHTML(item.name)}"><option value="default" ${!selected.has(normalize(item.path))?'selected':''}>По общему правилу</option><option value="vpn" ${selected.get(normalize(item.path))==='vpn'?'selected':''}>Через VPN / прокси</option><option value="direct" ${selected.get(normalize(item.path))==='direct'?'selected':''}>Напрямую, без VPN</option></select></div>`).join('');
  $$('#apps-list select').forEach(input=>input.addEventListener('change',()=>{
    const item=list.find(a=>normalize(a.path)===normalize(input.dataset.path));
    draft=draft.filter(a=>normalize(a.path)!==normalize(item.path));if(input.value!=='default')draft.push({path:item.path,name:item.name,route:input.value});
    input.closest('.app-row').classList.toggle('excluded',input.value==='direct');input.closest('.app-row').classList.toggle('app-vpn',input.value==='vpn');renderSelection();
    if(['excluded','vpn'].includes(appFilter))renderApps();
  }));
}
$('#app-search').addEventListener('input',renderApps);
$('#refresh-apps').addEventListener('click',loadApps);
$$('[data-app-filter]').forEach(button=>button.addEventListener('click',()=>{appFilter=button.dataset.appFilter;$$('[data-app-filter]').forEach(b=>b.classList.toggle('selected',b===button));renderApps();}));
$('#bypass-enabled').addEventListener('change',()=>{draftEnabled=$('#bypass-enabled').checked;renderSelection();});
$('#default-route').addEventListener('change',()=>{draftDefault=$('#default-route').value;renderSelection();});
$('#reset-selection').addEventListener('click',()=>{draft=[];renderApps();});
$('#pick-apps').addEventListener('click',()=>task(async()=>{
  const picked=await call('pickApps');if(!picked.length)return;
  for(const item of picked) {if(!apps.some(a=>normalize(a.path)===normalize(item.path)))apps.push(item);if(!draft.some(a=>normalize(a.path)===normalize(item.path)))draft.push({...item,route:'direct'});}
  appFilter='all';$$('[data-app-filter]').forEach(b=>b.classList.toggle('selected',b.dataset.appFilter==='all'));$('#app-search').value='';renderApps();toast('Программы выбраны. Сохраните исключения.');
}));
$('#save-rules').addEventListener('click',()=>task(async()=>{
  $('#save-rules').disabled=true;$('#save-rules').textContent=state.connection==='connected'?'Перезапускаем туннель…':'Сохраняем…';
  try {const next=await call('saveRules',draft.filter(x=>x.route==='direct'),draftEnabled,{vpnApps:draft.filter(x=>x.route==='vpn'),defaultRoute:draftDefault});state=next;syncDraft();renderState(next);toast('Правила сохранены'+(state.connection==='connected'?'. Туннель перезапущен.':'.'));}
  finally {$('#save-rules').textContent='Сохранить правила';renderSelection();}
}));

function renderLogs() {
  $('#logs').innerHTML=state.logs.length?state.logs.slice().reverse().map(line=>`<div class="log-line ${line.level==='error'?'error':''}"><span class="log-time">${new Date(line.time).toLocaleTimeString('ru-RU')}</span><span class="log-message">${escapeHTML(line.message)}</span></div>`).join(''):'<p class="log-empty">Событий пока нет. Здесь появится информация о подключениях и ошибках.</p>';
}

$('#proxy-type').addEventListener('change',()=>{$('#proxy-port').value=$('#proxy-type').value==='socks5'?'1080':$('#proxy-type').value==='https'?'443':'8080';});
$('#proxy-form').addEventListener('submit',event=>{event.preventDefault();task(async()=>{
  await call('createProxy',{name:$('#proxy-name').value,type:$('#proxy-type').value,host:$('#proxy-host').value,port:Number($('#proxy-port').value),username:$('#proxy-user').value,password:$('#proxy-password').value});
  $('#proxy-form').reset();navigate('connections');toast('Прокси добавлен в хаб');
});});

let zapretSettingsKey='';
function renderZapret(){
  const z=state.zapret || {strategies:[],results:[],status:'stopped'},installed=z.installed,blocked=zapretActionBusy || z.busy || z.testing;
  $('#zapret-status').textContent=z.testing?'Проверяем стратегии':z.status==='running'?'Zapret включён':z.status==='starting'?'Запускаем…':installed?'Zapret выключен':'Не установлен';
  $('#zapret-version').textContent=installed?'Zapret '+installed.version:'Добавьте сборку Zapret';
  $('#zapret-source').textContent=installed?(installed.verified?'Официальный GitHub · SHA‑256 проверен':'Локальный ZIP · происхождение не проверено')+(z.latest && z.latest.version!==installed.version?' · доступен '+z.latest.version:''):'Официальный GitHub или ваш ZIP‑архив';
  $('#zapret-error').hidden=!z.error;$('#zapret-error').textContent=z.error || '';
  const key=JSON.stringify([installed,z.selected,z.gameFilter,z.youtubeWS,z.ipset,z.autoUpdate,state.automation,state.profiles.map(p=>[p.id,p.name])]);
  if(key!==zapretSettingsKey){
    zapretSettingsKey=key;
    $('#zapret-strategy').innerHTML=z.strategies?.length?z.strategies.map(s=>`<option value="${escapeHTML(s.id)}" ${s.id===z.selected?'selected':''} ${!s.compatible?'disabled':''}>${escapeHTML(s.name)}${!s.compatible?' — не поддерживается':''}</option>`).join(''):'<option value="">Сначала добавьте сборку</option>';
    $('#zapret-game').value=z.gameFilter || 'disabled';$('#zapret-ipset').value=z.ipset || 'loaded';$('#zapret-ws').value=z.youtubeWS || 'disabled';$('#zapret-auto-update').checked=z.autoUpdate!==false;
    $('#automation-startup').checked=!!state.automation?.autoStart;$('#zapret-startup').checked=!!state.automation?.zapretAutoStart;$('#automation-enabled').checked=!!state.automation?.enabled;
    $('#fallback-profile').innerHTML='<option value="">Выбранное в хабе</option>'+state.profiles.map(p=>`<option value="${p.id}">${escapeHTML(p.name)} · ${escapeHTML(p.protocol.toUpperCase())}</option>`).join('');
    $('#fallback-profile').value=state.automation?.fallbackProfileId || '';
  }
  for(const id of ['zapret-import','zapret-check','zapret-download','zapret-save','zapret-test','automation-save','automation-run'])$('#'+id).disabled=!!blocked;
  for(const id of ['zapret-strategy','zapret-ws'])$('#'+id).disabled=!!blocked || z.status==='running' || !installed;
  for(const id of ['zapret-game','zapret-ipset']){$('#'+id).disabled=true;$('#'+id).title='Общие фильтры выключены: Zapret работает только для YouTube и Discord.';}
  $('#service-scope-text').textContent=state.fallbackActive?'Zapret остановлен. YouTube и Discord направляются через резервный VPN; исключение из туннеля снято.':state.serviceBypassActive?'YouTube и Discord исключены из активного VPN. Остальные программы используют свои маршруты.':'При работающем Zapret YouTube и Discord обходят VPN. Остальные программы сохраняют свои маршруты. Голосовую связь Discord проверьте в реальном звонке.';
  $('#zapret-toggle').disabled=!!blocked || !installed;
  $('#zapret-toggle').textContent=z.status==='running'?'Остановить':'Включить Zapret';
  $('#zapret-download').textContent=zapretActionBusy && !z.testing?'Подождите…':installed?'Установить актуальную':'Скачать из GitHub';
  $('#zapret-test').hidden=!!z.testing;$('#zapret-test').disabled=!!blocked || !installed;
  $('#zapret-cancel').hidden=!z.testing;
  $('#zapret-progress').textContent=z.progress?`${z.progress.name} · ${z.progress.current}/${z.progress.total}`:z.results?.length?'Проверка HTTPS завершена. Выберите стратегию по результатам.':'';
  const automationMessages={idle:'Автозащита не запущена.',starting:'Запускаем Zapret и проверяем обновления…',zapret:'Zapret работает. Discord проверяется каждые 15 секунд.',checking:'Discord не ответил. Проверяем повторно перед переключением.',switching:'Переключаем Discord на резервный VPN…',vpn:'Включён резервный VPN. Возврат на Zapret — по кнопке «Запустить».',paused:'Автозащита приостановлена вручную.',error:'Ошибка автозащиты. Подробности — в диагностике.',waiting:'Ждём завершения операции перед переходом на VPN.','needs-profile':'Нужно добавить резервное VPN / прокси‑подключение.'};
  $('#automation-status').textContent=state.automationStatus==='zapret'&&!state.automation?.enabled?'Zapret работает без VPN. Автоматический резерв выключен.':automationMessages[state.automationStatus] || automationMessages.idle;
  $('#zapret-results').innerHTML=z.results?.length?z.results.map(result=>`<div class="zapret-result"><details><summary><strong>${escapeHTML(result.name)}</strong><span>${result.passed}/${result.total} доступны</span><span>${result.error?'Ошибка запуска':result.ms+' мс'}</span>${result.recommended?'<span class="result-recommended">Лучший результат</span>':''}</summary><div class="result-details">${result.error?escapeHTML(result.error):(result.checks || []).map(check=>`<p><span>${escapeHTML(check.name)}</span><span>${check.ok?'Доступен':'Не ответил'} · ${check.ms} мс${check.status?' · HTTP '+check.status:''}</span></p>`).join('')}</div></details>${result.id!=='baseline'&&!result.error?`<button class="text-button" data-zapret-choose="${escapeHTML(result.id)}" ${blocked?'disabled':''}>Выбрать</button>`:''}</div>`).join(''):'<p class="log-empty">Проверки ещё не запускались. На время тестирования отключите VPN.</p>';
  $$('[data-zapret-choose]').forEach(button=>button.addEventListener('click',()=>zapretAction(async()=>{if(state.zapret.status==='running')await call('zapretStop');await call('zapretConfigure',{selected:button.dataset.zapretChoose});toast('Стратегия выбрана. Нажмите «Включить Zapret».');})));
}
async function zapretAction(work){
  if(zapretActionBusy)return;zapretActionBusy=true;renderZapret();
  try{return await work();}catch(e){toast(e.message,true);}finally{zapretActionBusy=false;renderZapret();}
}
$('#zapret-import').addEventListener('click',()=>zapretAction(async()=>{const result=await call('zapretImport');if(result)toast('Сборка Zapret импортирована');}));
$('#zapret-check').addEventListener('click',()=>zapretAction(async()=>{const release=await call('zapretRelease');toast('Актуальный релиз: '+release.version);}));
$('#zapret-download').addEventListener('click',()=>zapretAction(async()=>{await call('zapretDownload');toast('Zapret загружен, SHA‑256 проверен');}));
$('#zapret-save').addEventListener('click',()=>zapretAction(async()=>{await call('zapretConfigure',{selected:$('#zapret-strategy').value,gameFilter:$('#zapret-game').value,ipset:$('#zapret-ipset').value,youtubeWS:$('#zapret-ws').value});toast('Стратегия и правила сохранены');}));
$('#zapret-toggle').addEventListener('click',()=>zapretAction(()=>call(state.zapret?.status==='running'?'zapretStop':'zapretStart')));
$('#zapret-test').addEventListener('click',()=>zapretAction(()=>call('zapretTest')));
$('#zapret-cancel').addEventListener('click',()=>call('zapretCancel').catch(e=>toast(e.message,true)));
async function saveAutomation(){
  const options={enabled:$('#automation-enabled').checked,autoStart:$('#automation-startup').checked,zapretAutoStart:$('#zapret-startup').checked,fallbackProfileId:$('#fallback-profile').value};
  const autoUpdate=$('#zapret-auto-update').checked;
  await call('zapretConfigure',{autoUpdate});await call('automationSave',options);
}
$('#automation-save').addEventListener('click',()=>zapretAction(async()=>{await saveAutomation();toast('Настройки автозащиты сохранены');}));
$('#automation-run').addEventListener('click',()=>zapretAction(async()=>{await saveAutomation();await call('automationStart');}));

let transferId=null;
function showTransfer(result){
  if(!result)return;transferId=result.id;
  const count=result.profileCount+result.subscriptionCount;
  $('#transfer-result').hidden=false;
  $('#transfer-result').textContent=count?`Найдено подключений: ${result.profileCount}. Подписок для загрузки: ${result.subscriptionCount}.`:
    result.binaryDatabase?'Happ найден, но подписки находятся в закрытой бинарной базе. Доступных подключений для прямого переноса нет. Выберите файл экспорта из Happ.':result.found?'Happ найден, но поддерживаемых конфигураций не обнаружено. Попробуйте файл экспорта или буфер обмена.':'Поддерживаемые данные не найдены. Выберите файл экспорта или скопированную конфигурацию.';
  $('#transfer-candidates').innerHTML=result.profiles.map(p=>`<div class="transfer-candidate"><strong>${escapeHTML(p.name)}</strong><span>${escapeHTML(p.protocol.toUpperCase())}</span></div>`).join('')+(result.errors.length?`<p class="field-help">${escapeHTML(result.errors.join(' '))}</p>`:'');
  $('#transfer-confirm').hidden=!count;
}
$('#happ-scan').addEventListener('click',()=>task(async()=>showTransfer(await call('happScan'))));
$('#transfer-file').addEventListener('click',()=>task(async()=>showTransfer(await call('transferFile'))));
$('#transfer-clipboard').addEventListener('click',()=>task(async()=>showTransfer(await call('transferClipboard'))));
$('#transfer-confirm').addEventListener('click',()=>task(async()=>{const result=await call('transferImport',transferId);transferId=null;$('#transfer-confirm').hidden=true;$('#transfer-result').hidden=true;$('#transfer-result').textContent='';$('#transfer-candidates').replaceChildren();imported(result);}));

if(api){api.subscribe(renderState);call('state').then(next=>{state=next;syncDraft();renderState(next);}).catch(e=>toast(e.message,true));}
else {renderState(state);$('#global-error').hidden=false;$('#global-error').textContent='Просмотр интерфейса. Импорт и маршрутизация работают в Windows‑приложении Relay.';}
setInterval(()=>{if(state.connection==='connected')renderConnection();},1000);

let appearance={version:2,color:'#e4e6ed',mode:'dark',reduce:false,motion:true,transition:'slide'};
try {const saved=JSON.parse(localStorage.getItem('potok-appearance') || '{}');if(saved.version===2){if(/^#[0-9a-f]{6}$/i.test(saved.color))appearance.color=saved.color;if(saved.mode==='light')appearance.mode='light';appearance.motion=saved.motion!==false;if(['slide','depth','orbit','none'].includes(saved.transition))appearance.transition=saved.transition;}appearance.reduce=!!saved.reduce;} catch {}
function applyAppearance() {
  const rgb=appearance.color.slice(1).match(/../g).map(x=>parseInt(x,16));
  const linear=n=>{n/=255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4);};
  const luminance=values=>values.reduce((sum,n,i)=>sum+linear(n)*[.2126,.7152,.0722][i],0);
  const adjusted=[...rgb];while(1.05/(luminance(adjusted)+.05)<4.6)for(let i=0;i<3;i++)adjusted[i]*=.94;
  const root=document.documentElement;
  const hex=values=>'#'+values.map(n=>Math.round(n).toString(16).padStart(2,'0')).join('');
  root.style.setProperty('--accent',hex(adjusted));root.style.setProperty('--accent-hover',hex(adjusted.map(n=>n*.85)));
  root.style.setProperty('--chosen-color',appearance.color);
  const whiteContrast=1.05/(luminance(rgb)+.05),blackContrast=(luminance(rgb)+.05)/.05;
  root.style.setProperty('--primary-bg',appearance.color);root.style.setProperty('--primary-ink',whiteContrast>blackContrast?'#ffffff':'#111216');
  root.dataset.mode=appearance.mode;root.classList.toggle('reduce-transparency',appearance.reduce);
  root.classList.toggle('reduce-motion',!appearance.motion);document.dispatchEvent(new Event('relay-appearance'));
  $('#custom-color').value=appearance.color;
  $$('.color-swatch').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.color===appearance.color)));
  $$('button[data-mode]').forEach(button=>{button.classList.toggle('selected',button.dataset.mode===appearance.mode);button.setAttribute('aria-pressed',String(button.dataset.mode===appearance.mode));});
  $('#reduce-transparency').checked=appearance.reduce;
  $('#cosmos-motion').checked=appearance.motion;
  $('#page-transition').value=appearance.transition;
  try {localStorage.setItem('potok-appearance',JSON.stringify(appearance));} catch {}
  if(api?.theme)api.theme(appearance.mode).catch(()=>{});
}
$$('[data-color]').forEach(button=>button.addEventListener('click',()=>{appearance.color=button.dataset.color;applyAppearance();}));
$$('button[data-mode]').forEach(button=>button.addEventListener('click',()=>{appearance.mode=button.dataset.mode;applyAppearance();}));
$('#custom-color').addEventListener('input',event=>{appearance.color=event.target.value;applyAppearance();});
$('#reduce-transparency').addEventListener('change',event=>{appearance.reduce=event.target.checked;applyAppearance();});
$('#cosmos-motion').addEventListener('change',event=>{appearance.motion=event.target.checked;applyAppearance();});
$('#page-transition').addEventListener('change',event=>{appearance.transition=event.target.value;applyAppearance();});
applyAppearance();

let pageAnimation;
function animatePage(element){
  pageAnimation?.cancel();
  if(!element||!appearance.motion||appearance.transition==='none'||matchMedia('(prefers-reduced-motion: reduce)').matches)return;
  const variants={
    slide:{frames:[{opacity:.65,transform:'translateY(14px)'},{opacity:1,transform:'translateY(0)'}],duration:320},
    depth:{frames:[{opacity:.6,transform:'perspective(1100px) rotateX(2deg) scale(.972)',filter:'blur(2px)'},{opacity:1,transform:'perspective(1100px) rotateX(0) scale(1)',filter:'blur(0)'}],duration:440},
    orbit:{frames:[{opacity:.65,transform:'translateX(24px) rotate(.35deg)',clipPath:'ellipse(85% 130% at 0% 50%)'},{opacity:1,transform:'translateX(0) rotate(0)',clipPath:'ellipse(160% 150% at 0% 50%)'}],duration:520}
  };
  const choice=variants[appearance.transition]||variants.slide;
  pageAnimation=element.animate(choice.frames,{duration:choice.duration,easing:'cubic-bezier(.22,1,.36,1)'});
}
document.addEventListener('relay-appearance',()=>pageAnimation?.finish());
document.addEventListener('visibilitychange',()=>{if(document.hidden)pageAnimation?.cancel();});

function renderSites(){
  const domains=state.bypassDomains||[];$('#sites-total').textContent='Доменов: '+domains.length;
  $('#sites-list').innerHTML=domains.length?domains.map(domain=>`<div class="site-rule"><div><strong>${escapeHTML(domain)}</strong><p>Напрямую · все поддомены включены</p></div><button class="icon-button" data-remove-site="${escapeHTML(domain)}" aria-label="Удалить ${escapeHTML(domain)}">${icon('trash')}</button></div>`).join(''):'<div class="empty-preview"><div><strong>Добавьте первый сайт</strong><p>Пока все сайты следуют общим правилам VPN и приложений.</p></div></div>';
  $$('[data-remove-site]').forEach(button=>button.addEventListener('click',()=>task(async()=>{await call('saveSiteRules',domains.filter(domain=>domain!==button.dataset.removeSite));toast('Правило сайта удалено');})));
}
$('#sites-form').addEventListener('submit',event=>{event.preventDefault();task(async()=>{
  $('#sites-error').hidden=true;
  try{const input=$('#sites-input').value.split(/[\s,;]+/).filter(Boolean);await call('saveSiteRules',[...(state.bypassDomains||[]),...input]);$('#sites-input').value='';toast('Сайты и их поддомены будут идти без VPN');}
  catch(error){$('#sites-error').textContent=error.message;$('#sites-error').hidden=false;}
});});

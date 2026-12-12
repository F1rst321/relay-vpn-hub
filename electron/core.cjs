const crypto = require('node:crypto');
const {SERVICE_DOMAINS,DISCORD_PROCESSES}=require('./services.cjs');
const {isPlaceholder}=require('./placeholders.cjs');
const {normalizeDomains}=require('./domains.cjs');

const SUPPORTED = ['vless', 'vmess', 'trojan', 'ss', 'socks5', 'socks', 'http', 'https'];
const decode64 = value => Buffer.from(value.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf8');
const text = (value, max = 256) => String(value || '').trim().slice(0, max);

function parseLink(input) {
  const raw = text(input, 16384);
  const scheme = raw.match(/^([a-z0-9]+):\/\//i)?.[1]?.toLowerCase();
  if (!SUPPORTED.includes(scheme)) throw new Error('Эта ссылка не поддерживается. Нужна VLESS, VMess, Trojan, Shadowsocks, SOCKS5 или HTTP proxy.');
  let outbound, label;
  if (scheme === 'vmess') {
    let data;
    try { data = JSON.parse(decode64(raw.slice(8))); } catch { throw new Error('Не удалось прочитать VMess‑ссылку. Скопируйте её целиком.'); }
    outbound = {type:'vmess',server:text(data.add),server_port:Number(data.port),uuid:text(data.id),security:text(data.scy) || 'auto',alter_id:Number(data.aid || 0)};
    if (data.tls === 'tls') outbound.tls = {enabled:true, server_name:text(data.sni || data.host || data.add)};
    applyTransport(outbound, data.net || 'tcp', {path:data.path,host:data.host});
    label = text(data.ps);
  } else if (scheme === 'ss') {
    const body = raw.slice(5).split('#')[0];
    if (/\?plugin=/.test(body)) throw new Error('Shadowsocks с плагинами пока не поддерживается.');
    const decoded = body.includes('@') ? body : decode64(body);
    const at = decoded.lastIndexOf('@');
    if (at < 0) throw new Error('В Shadowsocks‑ссылке нет адреса сервера.');
    let user = decoded.slice(0, at);
    if (!user.includes(':')) user = decode64(user);
    else user = decodeURIComponent(user);
    const colon = user.indexOf(':');
    const address = new URL('http://' + decoded.slice(at + 1));
    outbound = {type:'shadowsocks',server:address.hostname.replace(/^\[|\]$/g,''),server_port:Number(address.port),method:user.slice(0,colon),password:user.slice(colon + 1)};
    if (colon < 1) throw new Error('В Shadowsocks‑ссылке нет метода шифрования.');
    label = decodeURIComponent(raw.split('#')[1] || '');
  } else {
    let url;
    try { url = new URL(raw); } catch { throw new Error('Некорректная ссылка подключения.'); }
    const q = url.searchParams;
    outbound = {type:scheme === 'socks5' || scheme === 'socks' ? 'socks' : scheme === 'https' ? 'http' : scheme,server:url.hostname.replace(/^\[|\]$/g,''),server_port:Number(url.port || (scheme === 'https' ? 443 : scheme === 'http' ? 80 : 0))};
    if (scheme === 'vless') {
      outbound.uuid = decodeURIComponent(url.username);
      if (q.get('flow')) outbound.flow = q.get('flow');
      if (q.has('encryption') && !['none',''].includes(q.get('encryption'))) throw new Error('Этот вариант шифрования VLESS пока не поддерживается.');
    } else if (scheme === 'trojan') outbound.password = decodeURIComponent(url.username);
    else {
      if (url.username) outbound.username = decodeURIComponent(url.username);
      if (url.password) outbound.password = decodeURIComponent(url.password);
      if (outbound.type === 'socks') outbound.version = '5';
    }
    const security = q.get('security') || (scheme === 'trojan' || scheme === 'https' ? 'tls' : 'none');
    if (!['none','tls','reality'].includes(security)) throw new Error('Неизвестный тип защиты соединения: ' + security);
    if (security !== 'none') {
      outbound.tls = {enabled:true,server_name:q.get('sni') || q.get('peer') || outbound.server};
      if (q.get('alpn')) outbound.tls.alpn = q.get('alpn').split(',');
      if (q.get('fp')) outbound.tls.utls = {enabled:true,fingerprint:q.get('fp')};
      if (security === 'reality') {
        if (!q.get('pbk')) throw new Error('В Reality‑ссылке отсутствует публичный ключ pbk.');
        outbound.tls.reality = {enabled:true,public_key:q.get('pbk'),short_id:q.get('sid') || ''};
        outbound.tls.utls ||= {enabled:true,fingerprint:'chrome'};
      }
    }
    applyTransport(outbound,q.get('type') || 'tcp',{path:q.get('path'),host:q.get('host'),serviceName:q.get('serviceName')});
    label = decodeURIComponent(url.hash.slice(1));
  }
  if (!outbound.server || /[\s\x00-\x1f]/.test(outbound.server) || !Number.isInteger(outbound.server_port) || outbound.server_port < 1 || outbound.server_port > 65535) throw new Error('В ссылке некорректный адрес или порт сервера.');
  if (['vless','vmess'].includes(outbound.type) && !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(outbound.uuid)) throw new Error('В ссылке некорректный UUID.');
  if (outbound.type === 'trojan' && !outbound.password) throw new Error('В Trojan‑ссылке нет пароля.');
  if(isPlaceholder({outbound}))throw new Error('Сервис вернул информационную заглушку, а не VPN‑сервер. Импортируйте HTTPS‑адрес подписки или ссылку Happ через «Подписка HTTPS».');
  return {id:crypto.randomUUID(),name:label || outbound.server,protocol:outbound.type,server:outbound.server,port:outbound.server_port,outbound,createdAt:new Date().toISOString()};
}

function applyTransport(outbound, type, params) {
  if (type === 'tcp' || type === 'none') return;
  if (type === 'ws') outbound.transport = {type:'ws',path:params.path || '/',...(params.host ? {headers:{Host:params.host}} : {})};
  else if (type === 'grpc') outbound.transport = {type:'grpc',service_name:params.serviceName || ''};
  else if (type === 'http' || type === 'h2') outbound.transport = {type:'http',path:params.path || '/',...(params.host ? {host:[params.host]} : {})};
  else throw new Error('Транспорт ' + type + ' пока не поддерживается. Запросите у сервиса ссылку TCP, WebSocket или gRPC.');
}

function parseImport(content) {
  let data = String(content || '').trim();
  if (!data || data.length > 2 * 1024 * 1024) throw new Error('Вставьте ссылку или подписку размером до 2 МБ.');
  if (!data.includes('://')) {
    try { data = decode64(data); } catch { throw new Error('Не удалось прочитать подписку.'); }
  }
  const lines = data.split(/\r?\n/).map(x=>x.trim()).filter(x=>x && !x.startsWith('#'));
  const profiles = [], errors = [];
  for (const [i,line] of lines.entries()) {
    try { profiles.push(parseLink(line)); } catch (e) { errors.push('Строка ' + (i+1) + ': ' + e.message); }
  }
  if (!profiles.length) throw new Error(errors[0] || 'В подписке не найдены поддерживаемые подключения.');
  return {profiles,errors};
}

function normalizePaths(items) {
  if (!Array.isArray(items) || items.length > 1000) throw new Error('Некорректный список приложений.');
  return [...new Map(items.map(item=>{
    const path = String(item.path || '').trim();
    if (!/^[a-z]:\\[^\x00-\x1f]*\.exe$/i.test(path) || path.includes('..\\')) throw new Error('Выберите полный путь к .exe‑файлу.');
    return [path.toLowerCase(),{path,name:text(item.name || path.split('\\').pop(),100)}];
  })).values()];
}

function normalizeRouting(input = {}) {
  const direct = normalizePaths(input.direct || []), vpn = normalizePaths(input.vpn || []);
  const paths = new Set(direct.map(a=>a.path.toLowerCase()));
  if (vpn.some(a=>paths.has(a.path.toLowerCase()))) throw new Error('Для одного приложения нельзя одновременно задать прямой маршрут и VPN.');
  const defaultRoute=input.defaultRoute || 'vpn';
  if(!['vpn','direct'].includes(defaultRoute))throw new Error('Неизвестный маршрут по умолчанию.');
  return {direct,vpn,defaultRoute};
}

function createProxy(input) {
  if (!input || !['socks5','http','https'].includes(input.type)) throw new Error('Выберите SOCKS5, HTTP или HTTPS.');
  const host=String(input.host || '').trim().replace(/^\[|\]$/g,'');
  const port=Number(input.port);
  if(!host || /[\s/@?#\\\x00-\x1f]/.test(host) || !Number.isInteger(port) || port<1 || port>65535)throw new Error('Введите адрес прокси без протокола и порт от 1 до 65535.');
  const auth=input.username || input.password ? encodeURIComponent(String(input.username || ''))+':'+encodeURIComponent(String(input.password || ''))+'@' : '';
  return parseLink(`${input.type}://${auth}${host.includes(':')?'['+host+']':host}:${port}#${encodeURIComponent(text(input.name,100))}`);
}

function buildConfig(profile, exclusions, bypassEnabled = true, mixedPort = 0, options = {}) {
  if (!profile?.outbound) throw new Error('Сначала выберите VPN‑подключение.');
  const routing = normalizeRouting({direct:exclusions,vpn:options.vpnApps,defaultRoute:options.defaultRoute});
  const apps = routing.direct;
  const domains=normalizeDomains(options.bypassDomains||[]);
  const rules = [];
  const serviceRoute=options.zapretActive?'direct':options.forceDiscord?'vpn':null;
  if(serviceRoute){
    rules.push({port:53,action:'hijack-dns'});
    rules.push({process_name:DISCORD_PROCESSES,action:'route',outbound:serviceRoute});
    rules.push({action:'sniff',sniffer:['http','tls','quic'],timeout:'300ms'});
    rules.push({domain_suffix:SERVICE_DOMAINS,action:'route',outbound:serviceRoute});
  }
  if(domains.length){
    if(!serviceRoute){rules.push({port:53,action:'hijack-dns'});rules.push({action:'sniff',sniffer:['http','tls','quic'],timeout:'300ms'});}
    rules.push({domain_suffix:domains,action:'route',outbound:'direct'});
  }
  // Windows may resolve DNS through its shared DNS Client service; process routes cover connections.
  if (bypassEnabled && apps.length) rules.push({process_path:apps.map(a=>a.path),action:'route',outbound:'direct'});
  rules.push({protocol:'dns',action:'hijack-dns'});
  if(bypassEnabled && routing.vpn.length)rules.push({process_path:routing.vpn.map(a=>a.path),action:'route',outbound:'vpn'});
  const inbounds = [{type:'tun',tag:'tun-in',interface_name:'Relay',address:['172.31.255.1/30','fdfe:706f:746f::1/126'],auto_route:true,strict_route:true,stack:'mixed'}];
  if (mixedPort) inbounds.push({type:'mixed',tag:'health-in',listen:'127.0.0.1',listen_port:mixedPort,...(options.healthAuth?{users:[{username:options.healthAuth.username,password:options.healthAuth.password}]}:{})});
  return {
    log:{level:'info',timestamp:true},
    // sing-box 1.12 rejects an explicit `detour: "direct"` on the new UDP
    // DNS server format at runtime ("detour to an empty direct outbound").
    // Omitting detour gives the DNS server its normal direct dialer. Keep the
    // VPN detour explicit so remote DNS still follows the tunnel.
    dns:{servers:[{type:'udp',tag:'remote-dns',server:'1.1.1.1',server_port:53,detour:'vpn'},{type:'local',tag:'local-dns'},...(serviceRoute==='direct'?[{type:'udp',tag:'service-dns',server:'1.1.1.1',server_port:53}]:[]),...(domains.length?[{type:'udp',tag:'bypass-dns',server:'1.1.1.1',server_port:53}]:[])],...(serviceRoute||domains.length?{rules:[...(serviceRoute?[{domain_suffix:SERVICE_DOMAINS,action:'route',server:serviceRoute==='direct'?'service-dns':'remote-dns'}]:[]),...(domains.length?[{domain_suffix:domains,action:'route',server:'bypass-dns'}]:[])],reverse_mapping:true}:{}),final:routing.defaultRoute==='direct'?'local-dns':'remote-dns',strategy:'prefer_ipv4'},
    inbounds,
    outbounds:[{...profile.outbound,tag:'vpn'},{type:'direct',tag:'direct'}],
    route:{rules,final:routing.defaultRoute,auto_detect_interface:true,default_domain_resolver:'local-dns'}
  };
}

module.exports = {parseLink,parseImport,normalizePaths,normalizeRouting,createProxy,buildConfig};

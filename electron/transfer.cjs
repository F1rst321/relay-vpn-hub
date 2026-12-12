const fs=require('node:fs/promises');
const path=require('node:path');
const zlib=require('node:zlib');
const {parseLink,parseImport}=require('./core.cjs');
const CONNECTION=/^(?:vless|vmess|trojan|ss|socks5?|https?):\/\//i;
const INTERNAL=new Set(['127.0.0.1','localhost','::1','0.0.0.0']);

function fromOutbound(raw){
  const type=raw.type || raw.protocol;
  if(!['vless','vmess','trojan','shadowsocks','socks','http'].includes(type))return null;
  const settings=raw.settings || {},remote=settings.vnext?.[0] || settings.servers?.[0],user=remote?.users?.[0];
  const server=raw.server || remote?.address,port=raw.server_port || remote?.port;
  if(!server || !port || INTERNAL.has(String(server).replace(/^\[|\]$/g,'')))return null;
  const transport=raw.transport || {},stream=raw.streamSettings || {};
  const network=transport.type || stream.network || 'tcp';
  const tls=raw.tls || {},reality=tls.reality || stream.realitySettings;
  const security=tls.enabled?(reality?.enabled?'reality':'tls'):(stream.security || 'none');
  const tlsInfo=stream.tlsSettings || {},realityInfo=reality || {};
  const query=new URLSearchParams({type:network,security});
  const sni=tls.server_name || tlsInfo.serverName || realityInfo.serverName;if(sni)query.set('sni',sni);
  if(security==='reality'){query.set('pbk',realityInfo.public_key || realityInfo.publicKey || '');query.set('sid',realityInfo.short_id || realityInfo.shortId || '');}
  const fp=tls.utls?.fingerprint || realityInfo.fingerprint || tlsInfo.fingerprint;if(fp)query.set('fp',fp);
  const ws=stream.wsSettings || {},grpc=stream.grpcSettings || {};
  if(transport.path || ws.path)query.set('path',transport.path || ws.path);
  if(transport.headers?.Host || ws.headers?.Host)query.set('host',transport.headers?.Host || ws.headers.Host);
  if(transport.service_name || grpc.serviceName)query.set('serviceName',transport.service_name || grpc.serviceName);
  const name=String(raw.name || raw.remark || raw.ps || raw.tag || server);
  const address=String(server).includes(':')?'['+server+']':server;
  if(type==='vmess')return parseLink('vmess://'+Buffer.from(JSON.stringify({add:server,port,id:raw.uuid || user?.id,aid:raw.alter_id || user?.alterId || 0,scy:raw.security || user?.security || 'auto',net:network,tls:security==='tls'?'tls':'',sni,path:query.get('path'),host:query.get('host'),ps:name})).toString('base64'));
  if(type==='shadowsocks'){const method=raw.method || remote?.method,password=raw.password || remote?.password;if(!method || !password)throw new Error('В Shadowsocks нет метода или пароля.');return parseLink('ss://'+Buffer.from(method+':'+password).toString('base64url')+'@'+address+':'+port+'#'+encodeURIComponent(name));}
  if(type==='vless' && (raw.flow || user?.flow))query.set('flow',raw.flow || user.flow);
  const scheme=type==='socks'?'socks5':type==='http'&&security==='tls'?'https':type;
  const auth=['vless','trojan'].includes(type)?encodeURIComponent(type==='vless'?(raw.uuid || user?.id || ''):(raw.password || remote?.password || '')):encodeURIComponent(raw.username || remote?.users?.[0]?.user || '')+':'+encodeURIComponent(raw.password || remote?.users?.[0]?.pass || '');
  return parseLink(`${scheme}://${auth}@${address}:${port}?${query}#${encodeURIComponent(name)}`);
}

function parseTransfer(input){
  let buffer=Buffer.isBuffer(input)?input:Buffer.from(String(input));
  if(buffer.length>16*1024*1024)throw new Error('Файл переноса больше 16 МБ.');
  if(buffer[0]===0x1f && buffer[1]===0x8b)buffer=zlib.gunzipSync(buffer,{maxOutputLength:16*1024*1024});
  const source=buffer.toString('utf8').replace(/^\uFEFF/,'').trim();
  const profiles=[],subscriptions=[],errors=[];let nodes=0;
  function addString(value,key=''){
    value=value.trim();if(value.startsWith('happ://')){errors.push('Зашифрованные ссылки happ:// не поддерживаются. Нужен доступный экспорт конфигураций.');return;}
    if(/^https:\/\//i.test(value)){
      let url;try{url=new URL(value);}catch{errors.push('Одна ссылка в экспорте некорректна.');return;}
      if(!url.username){if(key==='' || /^(?:url|subscription_?url|subscriptionUrl|subUrl|source|link)$/i.test(key))subscriptions.push(value);return;}
    }
    if(CONNECTION.test(value)){try{profiles.push(...parseImport(value).profiles);}catch(e){errors.push(e.message);}}
  }
  function visit(value,key='',depth=0){
    if(depth>16 || ++nodes>60000)throw new Error('Структура файла переноса слишком сложная.');
    if(typeof value==='string'){addString(value,key);return;}
    if(!value || typeof value!=='object')return;
    if(!Array.isArray(value) && (value.type || value.protocol)){
      try{const profile=fromOutbound(value);if(profile)profiles.push(profile);}catch(e){errors.push('Одна конфигурация пропущена: '+e.message);}
    }
    if(Array.isArray(value))value.forEach(item=>visit(item,key,depth+1));
    else for(const [name,item] of Object.entries(value))if(!['log','dns','routing','route','inbounds','rules'].includes(name))visit(item,name,depth+1);
  }
  if(source.startsWith('{') || source.startsWith('[')){try{visit(JSON.parse(source));}catch(e){throw new Error('Не удалось прочитать JSON‑экспорт: '+e.message);}}
  else if(source.startsWith('https://') && !source.includes('\n'))addString(source);
  else if(source.startsWith('happ://'))addString(source);
  else {try{const result=parseImport(source);profiles.push(...result.profiles);errors.push(...result.errors);}catch{throw new Error('Формат файла не распознан. Нужен текстовый или JSON‑экспорт Happ; закрытый бинарный формат не поддерживается.');}}
  const uniqueProfiles=[...new Map(profiles.map(profile=>[JSON.stringify(profile.outbound),profile])).values()];
  return {profiles:uniqueProfiles,subscriptions:[...new Set(subscriptions)],errors};
}

async function findHapp(localAppData,roamingAppData){
  const profiles=[],subscriptions=[],errors=[],locations=[];let binaryDatabase=false;
  for(const root of [...new Set([localAppData,roamingAppData].filter(Boolean).map(base=>path.join(base,'Happ'))) ]){
    let entries;try{entries=await fs.readdir(root,{withFileTypes:true});}catch{continue;}locations.push(root);
    binaryDatabase ||= entries.some(e=>e.isFile() && e.name==='subs.db');
    for(const entry of entries){
      if(!entry.isFile() || !/^(?:config|subscriptions?|profiles?|servers?)\.(?:json|txt|happ)$/i.test(entry.name))continue;
      const file=path.join(root,entry.name);try{const stat=await fs.stat(file);if(stat.size>16*1024*1024)continue;const result=parseTransfer(await fs.readFile(file));profiles.push(...result.profiles);subscriptions.push(...result.subscriptions);errors.push(...result.errors);}catch{errors.push('Один локальный файл Happ не удалось прочитать.');}
    }
  }
  return {profiles:[...new Map(profiles.map(p=>[JSON.stringify(p.outbound),p])).values()],subscriptions:[...new Set(subscriptions)],errors,locations,binaryDatabase};
}
module.exports={parseTransfer,fromOutbound,findHapp};

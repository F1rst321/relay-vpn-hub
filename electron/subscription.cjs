const {parseImport}=require('./core.cjs');
const {unwrapHapp,pageSubscriptions}=require('./happ.cjs');
const CLIENT_AGENT='Relay/0.1.8',HAPP_AGENT='Happ/4.8.17';
const isHTML=body=>/^\s*(?:<!doctype\s+html|<html\b)/i.test(body);
function problem(message,code='SUBSCRIPTION_FORMAT'){const error=new Error(message);error.code=code;return error;}
const enabled=value=>/^(true|1|yes)$/i.test(value||'');
async function requestSubscription(url,userAgent,{fetchImpl,getDeviceId}){
  let current;try{current=new URL(url);}catch{throw problem('Некорректная ссылка подписки.');}
  let identify=false;
  for(let redirects=0;redirects<5;redirects++){
    if(current.protocol!=='https:'||current.username||current.password)throw problem('Ссылка подписки должна начинаться с https:// и не содержать логин или пароль.');
    const headers={'User-Agent':userAgent,'Accept':'text/plain,application/json'};
    if(identify){
      const id=getDeviceId?.(current.href);
      if(!/^[a-z0-9=-]{10,64}$/i.test(id||''))throw problem('Провайдер требует постоянный ID устройства. Откройте подписку в обновлённом Relay.','SUBSCRIPTION_DEVICE_REQUIRED');
      headers['x-hwid']=id;headers['x-device-os']='Windows';headers['x-device-model']='Relay';
    }
    let response;
    try{response=await fetchImpl(current,{redirect:'manual',signal:AbortSignal.timeout(15000),headers});}catch{throw problem('Не удалось загрузить подписку. Проверьте соединение и повторите.','SUBSCRIPTION_NETWORK');}
    if([301,302,303,307,308].includes(response.status)){
      const location=response.headers.get('location');await response.body?.cancel();
      try{if(!location)throw new Error();current=new URL(location,current);}catch{throw problem('Сервис вернул некорректное перенаправление.');}continue;
    }
    if(enabled(response.headers.get('x-hwid-not-supported'))){
      await response.body?.cancel();
      if(identify)throw problem('Провайдер не принял ID этого устройства. Проверьте привязку в личном кабинете.','SUBSCRIPTION_DEVICE_REQUIRED');
      identify=true;continue;
    }
    if(enabled(response.headers.get('x-hwid-max-devices-reached'))||enabled(response.headers.get('x-hwid-limit'))){await response.body?.cancel();throw problem('Достигнут лимит устройств подписки. Освободите место в личном кабинете провайдера и повторите импорт.','SUBSCRIPTION_DEVICE_LIMIT');}
    if(!response.ok){await response.body?.cancel();throw problem('Сервис подписки ответил HTTP '+response.status+'.','SUBSCRIPTION_NETWORK');}
    if(!response.body)throw problem('Сервис вернул пустой ответ.');
    const reader=response.body.getReader(),chunks=[];let total=0;
    try{while(true){const {done,value}=await reader.read();if(done)break;total+=value.length;if(total>2*1024*1024)throw problem('Подписка больше 2 МБ.');chunks.push(Buffer.from(value));}}
    finally{await reader.cancel();}
    return {content:Buffer.concat(chunks).toString('utf8'),userAgent};
  }
  throw problem('Слишком много перенаправлений в ссылке подписки.');
}
async function fetchSubscription(input,{userAgent,fetchImpl=fetch,getDeviceId}={}){
  const visited=new Set();
  async function resolve(url,depth=0){
    if(depth>2||visited.has(url))throw problem('Страница подписки перенаправляет обратно на себя.');visited.add(url);
    let lastError;
    for(const agent of [...new Set([userAgent||CLIENT_AGENT,CLIENT_AGENT,HAPP_AGENT])]){
      const response=await requestSubscription(url,agent,{fetchImpl,getDeviceId});
      if(!isHTML(response.content)){
        try{return {...response,parsed:parseImport(response.content)};}catch(error){lastError=error;continue;}
      }
      const sources=pageSubscriptions(response.content).filter(source=>source!==url&&!visited.has(source));
      if(sources.length){
        const profiles=[],errors=[];let loaded=0;
        for(const source of sources)try{const result=await resolve(source,depth+1);profiles.push(...result.parsed.profiles);errors.push(...result.parsed.errors);loaded++;}catch(error){errors.push(error.message);}
        if(profiles.length)return {content:'',parsed:{profiles,errors},userAgent:agent,sourceCount:loaded};
        throw problem(errors[0]||'На странице не найдены доступные серверы.');
      }
      lastError=problem('Адрес открывает веб‑страницу, а не поддерживаемую подписку. Серверы не импортированы.');
    }
    throw lastError||problem('Сервис не выдал поддерживаемые подключения.');
  }
  return resolve(unwrapHapp(String(input||'').trim()));
}
module.exports={fetchSubscription,isHTML,HAPP_AGENT};

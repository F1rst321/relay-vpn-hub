const MAX_LINK=8192;
function subscriptionURL(value){
  if(typeof value!=='string'||value.length>MAX_LINK)throw new Error('Ссылка подписки слишком длинная или некорректна.');
  let url;try{url=new URL(value.trim());}catch{throw new Error('Введите полную HTTPS‑ссылку на страницу подписки.');}
  if(url.protocol!=='https:'||!url.hostname||url.username||url.password)throw new Error('Для подписки нужна HTTPS‑ссылка без логина и пароля в адресе.');
  url.hash='';return url.href;
}
function parseRelayLink(value){
  if(typeof value!=='string'||value.length>MAX_LINK)throw new Error('Некорректная ссылка Relay.');
  let link;try{link=new URL(value);}catch{throw new Error('Некорректная ссылка Relay.');}
  if(link.protocol!=='relay:'||link.hostname!=='import'||!['','/'].includes(link.pathname)||link.username||link.password||link.port)throw new Error('Поддерживается ссылка relay://import?url=…');
  if(link.searchParams.getAll('url').length!==1)throw new Error('В ссылке Relay должен быть один адрес подписки.');
  return {kind:'subscription',value:subscriptionURL(link.searchParams.get('url'))};
}
function launchLink(argv){return argv.find(value=>typeof value==='string'&&/^relay:/i.test(value));}
module.exports={subscriptionURL,parseRelayLink,launchLink};

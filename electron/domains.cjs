const net=require('node:net');
function normalizeDomains(input){
  const values=Array.isArray(input)?input:String(input||'').split(/[\s,;]+/);if(values.length>500)throw new Error('Можно добавить до 500 сайтов.');
  const result=[];
  for(let value of values){
    value=String(value||'').trim();if(!value)continue;value=value.replace(/^\*\./,'');
    let url;try{url=new URL(value.includes('://')?value:'https://'+value);}catch{throw new Error('Некорректный адрес сайта. Вставьте домен или HTTP(S)‑ссылку.');}
    if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Нужен адрес сайта без логина и пароля.');
    const host=url.hostname.toLowerCase().replace(/\.$/,'');
    if(net.isIP(host.replace(/^\[|\]$/g,''))||host.length>253||!host.includes('.')||!host.split('.').every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))throw new Error('Укажите домен сайта, например example.com. IP‑адреса здесь не используются.');
    result.push(host);
  }
  return [...new Set(result)].sort().filter((host,_i,all)=>!all.some(parent=>parent!==host&&host.endsWith('.'+parent)));
}
module.exports={normalizeDomains};

// Local wire-format interoperability. No remote decryption API, eval, or emulation.
const crypto=require('node:crypto');
const {chacha20poly1305}=require('@noble/ciphers/chacha.js');
const keyData=require('./data/happ-crypt5-keys.json');
const {subscriptionURL}=require('./links.cjs');
const keyCache=new Map();
function base64(text){
  if(typeof text!=='string'||text.length>32768||!/^[a-z0-9+/_=\s-]*$/i.test(text))throw new Error('Invalid encoded data');
  return Buffer.from(text.replace(/\s/g,''),'base64');
}
function pairs(input,block=2){
  const result=Buffer.from(input),half=block/2;
  for(let i=0;i+block<=result.length;i+=block)for(let j=0;j<half;j++)[result[i+j],result[i+j+half]]=[result[i+j+half],result[i+j]];
  return result;
}
function unwrapRSA(ciphertext,key){
  const block=crypto.privateDecrypt({key,padding:crypto.constants.RSA_NO_PADDING},ciphertext);
  const end=block.indexOf(0,2);
  if(block[0]!==0||block[1]!==2||end<10)throw new Error('Invalid RSA wrapper');
  return block.subarray(end+1);
}
function decryptBody(body,key,salted){
  const start=salted?22:12;if(body.length<=start)throw new Error('Truncated wrapper');
  let end=start;while(end<body.length&&body[end]>=48&&body[end]<=57)end++;
  const count=Number(body.subarray(start,end).toString('ascii')),packed=body.subarray(end);
  if(end===start||!Number.isSafeInteger(count)||count<1||count>=packed.length)throw new Error('Invalid wrapper length');
  const encrypted=base64(packed.subarray(1,count+1).toString('ascii'));
  const rsa=base64(packed.subarray(count+1).toString('ascii'));
  const secret=base64(pairs(unwrapRSA(rsa,key)).toString('ascii'));
  if(secret.length!==32||encrypted.length<17)throw new Error('Invalid cipher');
  if(salted)for(let i=0;i<32;i++)secret[i]^=body[14+i%8];
  // Electron's BoringSSL omits this cipher in node:crypto. Use the same portable
  // authenticated primitive on Windows and in Node-based tests.
  const decoded=Buffer.from(chacha20poly1305(secret,body.subarray(0,12)).decrypt(encrypted));
  return subscriptionURL(base64(pairs(decoded).toString('ascii')).toString('utf8'));
}
function unwrapHapp(value){
  if(typeof value!=='string'||value.length>32768)throw new Error('Ссылка Happ слишком длинная.');
  value=value.trim();if(/^https:\/\//i.test(value))return subscriptionURL(value);
  if(/^http:\/\//i.test(value))throw new Error('Ссылка подписки должна начинаться с https://.');
  if(/^happ:\/\/add\//i.test(value))return subscriptionURL(value.slice('happ://add/'.length));
  if(!/^happ:\/\/crypt5\//i.test(value))throw new Error('Этот формат Happ пока не поддерживается. Нужна ссылка crypt5 или HTTPS‑подписка.');
  try{
    const data=pairs(Buffer.from(value.slice('happ://crypt5/'.length),'utf8'),4);
    if(data.length<24)throw new Error('Short wrapper');
    const marker=Buffer.concat([data.subarray(0,4),data.subarray(-4)]).toString('ascii');
    if(!Object.hasOwn(keyData,marker))throw new Error('Unknown format');
    if(!keyCache.has(marker))keyCache.set(marker,crypto.createPrivateKey({key:Buffer.from(keyData[marker],'base64'),format:'der',type:'pkcs8'}));
    const body=data.subarray(4,-4),preferSalted=!(body[12]>=48&&body[12]<=57);
    for(const salted of [preferSalted,!preferSalted])try{return decryptBody(body,keyCache.get(marker),salted);}catch{}
  }catch{}
  throw new Error('Не удалось расшифровать ссылку Happ локально. Этот вариант формата не поддерживается; исходные ключи сохранены.');
}
function pageSubscriptions(html){
  if(typeof html!=='string'||html.length>2*1024*1024)return [];
  const documents=[html];
  // Decode only literal base64 script wrappers; never execute the resulting script.
  for(const match of html.matchAll(/atob\(\s*['"]([a-z0-9+/=]{32,65536})['"]\s*\)/gi)){
    if(documents.length>=17)break;documents.push(Buffer.from(match[1],'base64').toString('utf8'));
  }
  const links=[];
  for(const document of documents){
    for(const match of document.matchAll(/happ:\/\/(?:crypt5|add)\/[^\s'"<>]+/gi))links.push(match[0].replaceAll('&amp;','&'));
    // A provider can obfuscate its button attributes with a literal XOR key.
    const key=document.match(/\b(?:var|const|let)\s+k\s*=\s*['"]([a-z0-9]{16,128})['"]/i)?.[1];
    if(!key||!document.replace(/\s/g,'').includes('b.charCodeAt(i)^k.charCodeAt(i%k.length)'))continue;
    for(const match of html.matchAll(/\bdata-e=['"]([a-z0-9+/=]{16,32768})['"]/gi)){
      const bytes=Buffer.from(match[1],'base64');for(let i=0;i<bytes.length;i++)bytes[i]^=key.charCodeAt(i%key.length);
      const link=bytes.toString('utf8');if(/^happ:\/\/(?:crypt5|add)\//i.test(link))links.push(link);
    }
  }
  const urls=[];for(const link of [...new Set(links)].slice(0,16))try{urls.push(unwrapHapp(link));}catch{}
  return [...new Set(urls)].slice(0,8);
}
module.exports={unwrapHapp,pageSubscriptions};

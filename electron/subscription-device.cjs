const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
function deviceIdentity(directory){
  const file=path.join(directory,'subscription-device-id');
  let seed;try{seed=fs.readFileSync(file,'utf8').trim();}catch(error){if(error.code!=='ENOENT')throw error;}
  if(!seed){seed=crypto.randomUUID();try{fs.writeFileSync(file,seed,{flag:'wx',mode:0o600});}catch(error){if(error.code!=='EEXIST')throw error;seed=fs.readFileSync(file,'utf8').trim();}}
  if(!/^[a-z0-9-]{36}$/i.test(seed))throw new Error('Не удалось прочитать идентификатор Relay для подписок.');
  // Anonymous per-provider installation ID, not a copied Happ ID or hardware serial.
  return url=>crypto.createHmac('sha256',seed).update(new URL(url).origin).digest('hex');
}
module.exports={deviceIdentity};

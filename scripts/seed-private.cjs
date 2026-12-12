// Receives private data through a one-use local pipe, never through argv or source literals.
const {app,safeStorage}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const net=require('node:net');
let input='';
let stage='starting';
const pipe=process.argv.find(arg=>arg.startsWith('--seed-pipe='))?.slice(12);
const readInput=new Promise((resolve,reject)=>{
  if(!pipe || !pipe.startsWith('\\\\.\\pipe\\potok-seed-'))return reject(new Error('Invalid local pipe'));
  const socket=net.createConnection(pipe);socket.setEncoding('utf8');socket.setTimeout(15000,()=>socket.destroy(new Error('timeout')));
  socket.on('data',chunk=>{input+=chunk;if(input.length>2*1024*1024)socket.destroy(new Error('Too large'));});socket.on('end',resolve);socket.on('error',reject);
});
Promise.all([app.whenReady(),readInput]).then(()=>{
  stage='validating';
  const payload=JSON.parse(input);input='';stage='profile-validation';
  if(!Array.isArray(payload.profiles) || payload.profiles.length!==3 || !payload.subscription?.url?.startsWith('https://'))throw new Error('Invalid seed');
  stage='secure-storage';if(!safeStorage.isEncryptionAvailable())throw new Error('Secure storage unavailable');
  const directory=path.join(app.getPath('appData'),'Potok');fs.mkdirSync(directory,{recursive:true});
  const file=path.join(directory,'pending-subscription.encrypted');stage='writing';
  fs.writeFileSync(file+'.tmp',safeStorage.encryptString(JSON.stringify(payload)));fs.renameSync(file+'.tmp',file);
  const check=JSON.parse(safeStorage.decryptString(fs.readFileSync(file)));
  if(check.profiles.length!==3 || check.subscription.url!==payload.subscription.url)throw new Error('Verification failed');
  console.log(JSON.stringify({saved:true,encrypted:true,profiles:check.profiles.length,file}));app.quit();
}).catch(()=>{console.error('Private subscription could not be saved securely at '+stage+'.');app.exit(1);});

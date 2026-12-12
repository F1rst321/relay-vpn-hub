const net=require('node:net');
const tls=require('node:tls');
const crypto=require('node:crypto');

const MAX_BODY=1024*1024;
const IP_TARGETS=[
  {host:'api.ipify.org',path:'/?format=json'},
  {host:'api64.ipify.org',path:'/?format=json'}
];

function allocateProbe(){
  return new Promise((resolve,reject)=>{
    const server=net.createServer();
    server.once('error',reject);
    server.listen(0,'127.0.0.1',()=>{
      const port=server.address().port;server.close(error=>{
        if(error)return reject(error);
        resolve({port,username:crypto.randomBytes(10).toString('hex'),password:crypto.randomBytes(24).toString('hex')});
      });
    });
  });
}

function deadline(signal,ms){
  const controller=new AbortController();const started=Date.now();let timer=setTimeout(()=>controller.abort(),ms);
  const stop=()=>{clearTimeout(timer);};
  if(signal?.aborted)controller.abort();
  else signal?.addEventListener('abort',()=>controller.abort(),{once:true});
  return {signal:controller.signal,stop,started};
}

function connectProxy(probe,host,port,signal){
  return new Promise((resolve,reject)=>{
    if(!probe?.port) return reject(new Error('VPN‑проверка недоступна без активного туннеля.'));
    const socket=net.connect({host:'127.0.0.1',port:probe.port});let settled=false,buffer=Buffer.alloc(0);
    const finish=(error,value)=>{if(settled)return;settled=true;socket.removeAllListeners();error?reject(error):resolve(value);};
    const onAbort=()=>{socket.destroy();finish(new Error('Проверка VPN отменена.'));};
    signal?.addEventListener('abort',onAbort,{once:true});
    socket.setTimeout(8000,()=>finish(new Error('Истёк срок подключения к VPN‑проверке.')));
    socket.once('connect',()=>{
      const auth=Buffer.from(`${probe.username}:${probe.password}`).toString('base64');
      socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nProxy-Authorization: Basic ${auth}\r\nConnection: keep-alive\r\n\r\n`);
    });
    const onConnectData=chunk=>{
      buffer=Buffer.concat([buffer,chunk]);const end=buffer.indexOf('\r\n\r\n');if(end<0){if(buffer.length>8192)finish(new Error('Некорректный ответ VPN‑проверки.'));return;}
      const head=buffer.subarray(0,end).toString('latin1');if(!/^HTTP\/1\.[01] 200\b/i.test(head))return finish(new Error('VPN‑туннель не открыл HTTPS‑соединение.'));
      socket.removeListener('data',onConnectData);socket.pause();const secure=tls.connect({socket,servername:host,rejectUnauthorized:true});
      secure.setTimeout(8000,()=>secure.destroy(new Error('Истёк срок HTTPS‑проверки через VPN.')));
      secure.once('secureConnect',()=>finish(null,secure));secure.once('error',error=>finish(error));
    };
    socket.on('data',onConnectData);
    socket.on('error',error=>finish(error));
  });
}

async function requestViaProbe(probe,target,{signal,timeout=10000,bodyLimit=MAX_BODY}={}){
  const clock=deadline(signal,timeout);let secure;
  try{
    secure=await connectProxy(probe,target.host,443,clock.signal);
    return await new Promise((resolve,reject)=>{
      let buffer=Buffer.alloc(0),headerEnd=-1,headers=null,body=Buffer.alloc(0),settled=false;
      const finish=(error,value)=>{if(settled)return;settled=true;secure.removeAllListeners();secure.destroy();error?reject(error):resolve(value);};
      secure.on('error',error=>finish(error));
      secure.on('data',chunk=>{
        if(settled)return;buffer=Buffer.concat([buffer,chunk]);
        if(headerEnd<0){headerEnd=buffer.indexOf('\r\n\r\n');if(headerEnd<0){if(buffer.length>16384)finish(new Error('Некорректный HTTP‑ответ через VPN.'));return;}const raw=buffer.subarray(0,headerEnd).toString('latin1');const status=Number(raw.match(/^HTTP\/1\.[01] (\d{3})/i)?.[1] || 0);if(status<200||status>=300)return finish(new Error('Сервис проверки ответил кодом '+status+'.'));headers=raw.split('\r\n').slice(1).reduce((map,line)=>{const index=line.indexOf(':');if(index>0)map[line.slice(0,index).toLowerCase()]=line.slice(index+1).trim();return map;},{});buffer=buffer.subarray(headerEnd+4);}
        if(buffer.length){body=Buffer.concat([body,buffer]);buffer=Buffer.alloc(0);if(body.length>bodyLimit)finish(new Error('Ответ VPN‑проверки слишком большой.'));}
      });
      secure.once('end',()=>finish(null,{status:200,headers,body,latencyMs:Date.now()-clock.started}));
      secure.write(`GET ${target.path} HTTP/1.1\r\nHost: ${target.host}\r\nUser-Agent: Relay/${target.agent || 'probe'}\r\nAccept: application/json,text/plain,*/*\r\nConnection: close\r\n\r\n`);
    });
  }finally{clock.stop();if(secure?.destroyed===false)secure.destroy();}
}

async function checkIp(probe,options={}){
  for(const target of IP_TARGETS){
    try{
      const response=await requestViaProbe(probe,target,{...options,bodyLimit:8192});const text=response.body.toString('utf8').trim();const value=JSON.parse(text).ip;
      if(!/^\d{1,3}(?:\.\d{1,3}){3}$|^[0-9a-f:]+$/i.test(value))throw new Error('Сервис вернул некорректный IP.');
      return {ip:value,checkedAt:Date.now(),latencyMs:response.latencyMs};
    }catch(error){if(!probe)throw error;}
  }
  throw new Error('Не удалось проверить внешний IP через VPN.');
}

async function checkSpeed(probe,options={}){
  const response=await requestViaProbe(probe,{host:'speed.cloudflare.com',path:'/__down?bytes=262144'},{...options,bodyLimit:1024*1024});
  const elapsed=Math.max(1,response.latencyMs);return {mbps:Number((response.body.length*8/elapsed/1000).toFixed(2)),latencyMs:elapsed,checkedAt:Date.now()};
}

module.exports={allocateProbe,checkIp,checkSpeed,requestViaProbe};

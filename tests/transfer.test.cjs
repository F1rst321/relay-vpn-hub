const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const os=require('node:os');
const path=require('node:path');
const zlib=require('node:zlib');
const {parseTransfer,findHapp}=require('../electron/transfer.cjs');
const uuid='a1b2c3d4-1234-4321-8765-123456789abc';
const profile={protocol:'vless',tag:'Exported server',settings:{vnext:[{address:'example.com',port:443,users:[{id:uuid,encryption:'none'}]}]},streamSettings:{network:'ws',security:'tls',tlsSettings:{serverName:'example.com'},wsSettings:{path:'/ws',headers:{Host:'example.com'}}}};

test('Happ/Xray JSON exports convert into safe supported outbounds and drop local bridges',()=>{
  const result=parseTransfer(JSON.stringify({outbounds:[profile,{type:'socks',server:'127.0.0.1',server_port:10001},{protocol:'freedom',tag:'direct'}]}));
  assert.equal(result.profiles.length,1);const p=result.profiles[0];assert.equal(p.name,'Exported server');assert.equal(p.outbound.uuid,uuid);assert.equal(p.outbound.tls.enabled,true);assert.equal(p.outbound.transport.path,'/ws');
  assert.equal(result.subscriptions.length,0);
});

test('transfer separates subscription addresses, deduplicates profiles and never loads subscriptions during parsing',()=>{
  const link=`vless://${uuid}@example.com:443?security=tls#Export`;
  const result=parseTransfer(JSON.stringify({items:[{subscriptionUrl:'https://example.com/sub/private',links:[link,link]}],homepage:'https://example.com/help'}));
  assert.equal(result.profiles.length,1);assert.deepEqual(result.subscriptions,['https://example.com/sub/private']);
});

test('binary and encrypted Happ data are reported instead of pretending to import',()=>{
  assert.throws(()=>parseTransfer(Buffer.from([0,2,4,0,9,10,20,255])),/не распознан/);
  const result=parseTransfer('happ://crypt5/encrypted-data');assert.equal(result.profiles.length,0);assert.match(result.errors[0],/Зашифрованные/);
  const unsupported=structuredClone(profile);unsupported.streamSettings.network='xhttp';const r=parseTransfer(JSON.stringify(unsupported));assert.equal(r.profiles.length,0);assert.match(r.errors[0],/Транспорт/);
});

test('gzip plaintext export works without importing arbitrary sing-box routing or file paths',()=>{
  const result=parseTransfer(zlib.gzipSync(Buffer.from(JSON.stringify({outbounds:[profile],route:{rules:[{url:'https://example.com/not-subscription'}]},log:{output:'private-file'}}))));
  assert.equal(result.profiles.length,1);assert.equal(result.subscriptions.length,0);assert.equal('route' in result.profiles[0].outbound,false);
});

test('local discovery reads only known Happ files and leaves their contents unchanged',async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'potok-happ-test-'));
  try{
    const happ=path.join(root,'Happ');await fs.mkdir(happ);const source=JSON.stringify({outbounds:[{type:'socks',server:'127.0.0.1',server_port:10001}]});await fs.writeFile(path.join(happ,'config.json'),source);await fs.writeFile(path.join(happ,'subs.db'),'opaque database');
    const empty=await findHapp(root,null);assert.equal(empty.binaryDatabase,true);assert.equal(empty.profiles.length,0);assert.equal(empty.locations.length,1);
    await fs.writeFile(path.join(happ,'profiles.json'),JSON.stringify([profile]));const result=await findHapp(root,null);assert.equal(result.profiles.length,1);assert.equal(await fs.readFile(path.join(happ,'config.json'),'utf8'),source);
  }finally{assert.equal(path.dirname(root),os.tmpdir());await fs.rm(root,{recursive:true,force:true});}
});

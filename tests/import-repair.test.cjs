const {test}=require('node:test'),assert=require('node:assert/strict');
const crypto=require('node:crypto'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path');
const {unwrapHapp,pageSubscriptions}=require('../electron/happ.cjs');
const {fetchSubscription}=require('../electron/subscription.cjs');
const {parseImport}=require('../electron/core.cjs');
const {removePlaceholders}=require('../electron/placeholders.cjs');
const {deviceIdentity}=require('../electron/subscription-device.cjs');
const [marker,key]=Object.entries(require('../electron/data/happ-crypt5-keys.json'))[0];
function swap(input,n=2){const b=Buffer.from(input);for(let i=0;i+n<=b.length;i+=n)for(let k=0;k<n/2;k++)[b[i+k],b[i+k+n/2]]=[b[i+k+n/2],b[i+k]];return b;}
function wrap(url,salted=false){
  const secret=crypto.randomBytes(32),nonce=Buffer.from('123456789012'),salt=Buffer.from('salt1234'),rsaSecret=Buffer.from(secret);
  if(salted)for(let i=0;i<32;i++)rsaSecret[i]^=salt[i%8];
  const rsa=crypto.publicEncrypt({key:crypto.createPublicKey({key:Buffer.from(key,'base64'),format:'der',type:'pkcs8'}),padding:crypto.constants.RSA_PKCS1_PADDING},swap(Buffer.from(rsaSecret.toString('base64'))));
  const cipher=crypto.createCipheriv('chacha20-poly1305',secret,nonce,{authTagLength:16});
  const encrypted=Buffer.concat([cipher.update(swap(Buffer.from(Buffer.from(url).toString('base64')))),cipher.final(),cipher.getAuthTag()]).toString('base64');
  const body=Buffer.concat([nonce,...(salted?[Buffer.from('!!'),salt]:[]),Buffer.from(encrypted.length+'|'+encrypted+rsa.toString('base64'))]);
  return 'happ://crypt5/'+swap(Buffer.concat([Buffer.from(marker.slice(0,4)),body,Buffer.from(marker.slice(4))]),4).toString();
}
test('local Happ decoder authenticates legacy and salted links without any remote API',()=>{
  const url='https://example.com/sub/fixture?key=a%2Bb';for(const salted of [false,true]){const link=wrap(url,salted);assert.equal(unwrapHapp(link),url);assert.throws(()=>unwrapHapp(link.slice(0,-6)+'xxxxxx'),/локально/);}
  assert.equal(unwrapHapp('happ://add/'+url),url);assert.throws(()=>unwrapHapp('happ://crypt5/invalid'),/локально/);
});
test('provider-page extraction statically decodes buttons, deduplicates URLs and never evaluates scripts',()=>{
  const link=wrap('https://example.com/sub/fixture',true),xor='1234567890abcdef1234567890abcdef';
  const encoded=Buffer.from([...Buffer.from(link)].map((c,i)=>c^xor.charCodeAt(i%xor.length))).toString('base64');
  const script="var k='"+xor+"';var demo='b.charCodeAt(i)^k.charCodeAt(i%k.length)';throw new Error('must never execute');";
  const html='<html><button data-e="'+encoded+'"></button><button data-e="'+encoded+'"></button><script>eval(decodeURIComponent(escape(atob(\''+Buffer.from(script).toString('base64')+'\'))))</script></html>';
  assert.deepEqual(pageSubscriptions(html),['https://example.com/sub/fixture']);
});
test('missing-device responses retry with a stable provider-specific ID and respect slot limits',async()=>{
  const dir=await fs.mkdtemp(path.join(os.tmpdir(),'relay-device-'));
  try{
    const identity=deviceIdentity(dir);assert.equal(identity('https://example.com/a'),deviceIdentity(dir)('https://example.com/b'));assert.notEqual(identity('https://one.test'),identity('https://two.test'));
    let calls=0;const loaded=await fetchSubscription('https://example.com/sub',{getDeviceId:identity,fetchImpl:async(_url,{headers})=>{calls++;return calls===1?new Response('notice',{headers:{'x-hwid-not-supported':'true','x-hwid-limit':'true'}}):(assert.match(headers['x-hwid'],/^[a-f0-9]{64}$/),new Response('socks5://example.com:1080'));}});
    assert.equal(calls,2);assert.equal(loaded.parsed.profiles.length,1);
    await assert.rejects(fetchSubscription('https://example.com/sub',{getDeviceId:identity,fetchImpl:async()=>new Response('notice',{headers:{'x-hwid-max-devices-reached':'true'}})}),/лимит устройств/);
  }finally{assert.equal(path.dirname(dir),os.tmpdir());await fs.rm(dir,{recursive:true,force:true});}
});
test('page URLs resolve to the genuine subscription instead of importing loopback notices',async()=>{
  const target='https://example.com/sub/genuine',link=wrap(target),calls=[];
  const result=await fetchSubscription('https://example.com/page',{fetchImpl:async url=>{calls.push(String(url));return new Response(String(url).endsWith('/page')?'<html><a href="'+link+'">Add</a></html>':'socks5://server.example.com:443');}});
  assert.deepEqual(calls,['https://example.com/page',target]);assert.equal(result.parsed.profiles[0].server,'server.example.com');
  const fake='vless://11111111-1111-4111-8111-111111111111@127.0.0.1:1#Browser';assert.throws(()=>parseImport(fake),/заглушку/);
  const state={profiles:[{id:'bad',outbound:{type:'vless',server:'127.0.0.1',server_port:1}},{id:'valid',outbound:{type:'socks',server:'127.0.0.1',server_port:1080}}],subscriptions:[{profileIds:['bad','valid']}],selectedId:'bad',automation:{fallbackProfileId:'bad'}};
  assert.equal(removePlaceholders(state),1);assert.equal(state.selectedId,'valid');assert.deepEqual(state.subscriptions[0].profileIds,['valid']);assert.equal(state.automation.fallbackProfileId,null);
});

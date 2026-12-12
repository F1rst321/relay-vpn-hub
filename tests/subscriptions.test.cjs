const {test}=require('node:test');const assert=require('node:assert/strict');
const {fetchSubscription,HAPP_AGENT}=require('../electron/subscription.cjs');
const {mergeSubscriptionProfiles,publicSubscriptions}=require('../electron/subscriptions-store.cjs');
test('subscription pages retry as a compatible client without executing page scripts',async()=>{
  const calls=[];const result=await fetchSubscription('https://example.com/private',{fetchImpl:async(url,options)=>{calls.push({url:String(url),agent:options.headers['User-Agent']});return new Response(calls.length===1?'<!DOCTYPE html><html><script>doNotExecute()</script></html>':'c29ja3M1Oi8vZXhhbXBsZS5jb206MTA4MA==');}});
  assert.equal(calls.length,2);assert.equal(calls[0].url,calls[1].url);assert.equal(calls[1].agent,HAPP_AGENT);assert.equal(result.userAgent,HAPP_AGENT);assert.equal(result.content.startsWith('<'),false);
});
test('saved compatible client is reused on refresh and unchanged HTML fails clearly',async()=>{
  let calls=0;await fetchSubscription('https://example.com/sub',{userAgent:HAPP_AGENT,fetchImpl:async(_url,options)=>{calls++;assert.equal(options.headers['User-Agent'],HAPP_AGENT);return new Response('socks5://example.com:1080');}});assert.equal(calls,1);
  await assert.rejects(fetchSubscription('https://example.com/sub',{fetchImpl:async()=>new Response('<html>Page only</html>')}),/веб‑страницу/);
});
test('subscription fetch blocks downgrade redirects, oversized replies and secret-bearing network errors',async()=>{
  await assert.rejects(fetchSubscription('http://example.com/sub'),/https/);
  await assert.rejects(fetchSubscription('https://example.com/sub',{fetchImpl:async()=>new Response('',{status:302,headers:{location:'http://example.com/sub'}})}),/https/);
  await assert.rejects(fetchSubscription('https://example.com/sub',{fetchImpl:async()=>new Response('x'.repeat(2*1024*1024+1))}),/2 МБ/);
  await assert.rejects(fetchSubscription('https://example.com/private-token',{fetchImpl:async()=>{throw new Error('https://example.com/private-token');}}),e=>!e.message.includes('private-token'));
});
test('merging a saved subscription deduplicates profiles and exposes no secret source URL',()=>{
  const state={profiles:[],subscriptions:[],selectedId:null};const p={id:'p1',name:'Test',outbound:{type:'socks',server:'example.com',server_port:1080}};
  assert.equal(mergeSubscriptionProfiles(state,{profiles:[p],errors:[]},{url:'https://example.com/private-token',name:'Test subscription',userAgent:HAPP_AGENT}).added,1);
  assert.equal(mergeSubscriptionProfiles(state,{profiles:[{...p,id:'p2'}],errors:[]},{url:'https://example.com/private-token',userAgent:HAPP_AGENT}).added,0);
  assert.equal(state.profiles.length,1);assert.equal(state.subscriptions.length,1);assert.equal(state.selectedId,'p1');assert.equal(publicSubscriptions(state.subscriptions)[0].profileCount,1);assert.equal(JSON.stringify(publicSubscriptions(state.subscriptions)).includes('private-token'),false);
});

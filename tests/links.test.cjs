const {test}=require('node:test');const assert=require('node:assert/strict');
const {subscriptionURL,parseRelayLink,launchLink}=require('../electron/links.cjs');
test('Relay links preserve encoded subscription queries without including unrelated command-line arguments',()=>{
  const source='https://example.com/sub/private?key=a%2Bb&mode=one';
  const link='relay://import?url='+encodeURIComponent(source);
  assert.deepEqual(parseRelayLink(link),{kind:'subscription',value:source});
  assert.equal(launchLink(['Relay.exe','--background',link]),link);
  assert.equal(launchLink(['Relay.exe','https://example.com']),undefined);
});
test('external import rejects command protocols, credentials, duplicate sources and oversized input',()=>{
  for(const source of ['http://example.com','file:///C:/Windows/system32/cmd.exe','javascript:alert(1)','https://user:password@example.com'])assert.throws(()=>subscriptionURL(source));
  for(const link of ['relay://connect?url=https://example.com','relay://import/exec?url=https://example.com','relay://import?url=https://one.test&url=https://two.test','relay://user@import?url=https://example.com','relay://import?url='+encodeURIComponent('file:///C:/secret'),'x'.repeat(8193)])assert.throws(()=>parseRelayLink(link));
});

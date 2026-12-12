const {test}=require('node:test');
const assert=require('node:assert/strict');
const {allocateProbe,checkIp}=require('../electron/tunnel-probe.cjs');

test('health probe allocates a loopback port and ephemeral credentials',async()=>{
  const first=await allocateProbe(),second=await allocateProbe();
  assert.ok(first.port>0 && first.port<65536);
  assert.ok(first.username && first.password && first.username!==second.username);
  assert.notEqual(first.port,second.port);
});

test('IP check fails closed when the authenticated VPN proxy is unavailable',async()=>{
  await assert.rejects(checkIp({port:1,username:'probe',password:'probe'},{timeout:250}),/VPN|HTTPS|подключения/i);
});

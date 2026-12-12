const {test}=require('node:test'),assert=require('node:assert/strict');
const {normalizeDomains}=require('../electron/domains.cjs');
const {buildConfig,parseLink}=require('../electron/core.cjs');
test('sites accept pasted URLs, IDN and wildcard notation; parent covers subdomains',()=>{
  assert.deepEqual(normalizeDomains('HTTPS://Example.com/path?a=1\nchat.example.com *.example.com;пример.рф'),['example.com','xn--e1afmkfd.xn--p1ai']);
  for(const input of ['file:///C:/Windows','https://user:pass@example.com','127.0.0.1','*.com','-invalid.example'])assert.throws(()=>normalizeDomains(input));
});
test('website bypass and DNS rules precede a browser forced through VPN, while service fallback retains priority',()=>{
  const profile=parseLink('socks5://example.com:1080');
  const config=buildConfig(profile,[],true,0,{vpnApps:[{path:'C:\\Apps\\Browser.exe'}],bypassDomains:['example.org']});
  const domain=config.route.rules.findIndex(rule=>rule.domain_suffix?.includes('example.org'));
  const browser=config.route.rules.findIndex(rule=>rule.process_path?.includes('C:\\Apps\\Browser.exe'));
  assert.ok(domain<browser);assert.equal(config.route.rules[domain].outbound,'direct');assert.equal(config.dns.rules[0].server,'bypass-dns');assert.equal(config.dns.servers.find(s=>s.tag==='bypass-dns').detour,undefined);assert.equal(config.dns.reverse_mapping,true);
  const fallback=buildConfig(profile,[],true,0,{forceDiscord:true,bypassDomains:['discord.com']});assert.equal(fallback.route.rules.find(rule=>rule.domain_suffix?.includes('discord.com')).outbound,'vpn');
});

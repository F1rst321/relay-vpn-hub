const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const {parseLink,parseImport,normalizePaths,normalizeRouting,createProxy,buildConfig} = require('../electron/core.cjs');
const uuid='a1b2c3d4-1234-4321-8765-123456789abc';
const links=[
  `vless://${uuid}@example.com:443?security=reality&sni=example.com&fp=chrome&pbk=9NLwX4IyWwEGjYJkBcGz5WLVl0vLW0s6tVj4XWb0TDU&sid=abcd&type=tcp&flow=xtls-rprx-vision#Example`,
  `vless://${uuid}@example.com:443?security=tls&type=ws&path=%2Fproxy&host=example.com#WS`,
  'vmess://'+Buffer.from(JSON.stringify({v:'2',ps:'VMess',add:'example.com',port:'443',id:uuid,aid:'0',net:'ws',tls:'tls',path:'/ws',host:'example.com'})).toString('base64'),
  'trojan://test-secret@example.com:443?security=tls&type=grpc&serviceName=tunnel#Trojan',
  'ss://'+Buffer.from('aes-128-gcm:test-secret').toString('base64')+'@example.com:8388#SS',
  'ss://'+Buffer.from('aes-256-gcm:test-secret@example.com:8388').toString('base64')+'#Legacy',
  'socks5://user:pass@example.com:1080#SOCKS',
  'https://user:pass@example.com:443#HTTP'
];

test('import common protocols preserving transport and TLS',()=>{
  const profiles=links.map(parseLink);
  assert.equal(profiles[0].outbound.tls.reality.short_id,'abcd');
  assert.equal(profiles[0].outbound.tls.utls.fingerprint,'chrome');
  assert.equal(profiles[1].outbound.transport.path,'/proxy');
  assert.equal(profiles[2].outbound.uuid,uuid);
  assert.equal(profiles[3].outbound.transport.service_name,'tunnel');
  assert.equal(profiles[4].outbound.password,'test-secret');
  assert.equal(profiles[5].outbound.method,'aes-256-gcm');
  assert.equal(profiles[6].outbound.version,'5');
  assert.equal(profiles[7].outbound.tls.enabled,true);
});

test('parse subscription and report unsupported lines without discarding valid ones',()=>{
  const result=parseImport(Buffer.from(links[0]+'\nwireguard://unsupported\n'+links[4]).toString('base64'));
  assert.equal(result.profiles.length,2);assert.equal(result.errors.length,1);
  assert.throws(()=>parseImport('wireguard://unsupported'),/не поддерживается/);
});

test('reject invalid UUIDs, ports, plugins and unsupported transports',()=>{
  assert.throws(()=>parseLink('vless://invalid@example.com:443'),/UUID/);
  assert.throws(()=>parseLink(`vless://${uuid}@example.com:0`),/порт/);
  assert.throws(()=>parseLink(`vless://${uuid}@example.com:443?type=xhttp`),/Транспорт/);
  assert.throws(()=>parseLink(links[4].replace('#SS','?plugin=obfs-local')),/плагинами/);
});

test('exact paths are deduplicated case-insensitively and precede DNS interception',()=>{
  const apps=normalizePaths([{path:'C:\\Apps\\Browser.exe',name:'Browser'},{path:'c:\\apps\\browser.exe',name:'Browser'}]);
  assert.equal(apps.length,1);
  const config=buildConfig(parseLink(links[0]),apps);
  assert.equal(config.route.rules[0].outbound,'direct');
  assert.deepEqual(config.route.rules[0].process_path,['c:\\apps\\browser.exe']);
  assert.equal(config.route.rules[1].action,'hijack-dns');
  assert.equal(config.route.final,'vpn');
  assert.equal(config.route.auto_detect_interface,true);
  assert.equal(config.inbounds[0].strict_route,true);
});

test('disabling bypass retains only the global VPN routing rules',()=>{
  const config=buildConfig(parseLink(links[0]),[{path:'C:\\Apps\\Game.exe',name:'Game'}],false);
  assert.equal(config.route.rules.length,1);
  assert.equal(config.route.final,'vpn');
  assert.throws(()=>normalizePaths([{path:'Game.exe'}]),/полный путь/);
  assert.throws(()=>normalizePaths([{path:'C:\\..\\Game.exe'}]),/полный путь/);
});

test('explicit VPN routes coexist with direct defaults and Discord failover wins over exclusions',()=>{
  const config=buildConfig(parseLink(links[0]),[{path:'C:\\Apps\\Discord.exe',name:'Discord'}],true,0,{vpnApps:[{path:'C:\\Apps\\Browser.exe',name:'Browser'}],defaultRoute:'direct',forceDiscord:true});
  assert.equal(config.route.final,'direct');assert.equal(config.dns.final,'local-dns');
  assert.equal(config.route.rules.find(r=>r.process_name)?.outbound,'vpn');assert.ok(config.route.rules.find(r=>r.process_name).process_name.includes('Discord.exe'));
  assert.equal(config.route.rules.find(r=>r.process_path?.includes('C:\\Apps\\Discord.exe'))?.outbound,'direct');
  assert.ok(config.route.rules.find(r=>r.domain_suffix)?.domain_suffix.includes('googlevideo.com'));
  assert.throws(()=>normalizeRouting({direct:[{path:'C:\\Apps\\A.exe'}],vpn:[{path:'c:\\apps\\a.exe'}]}),/одновременно/);
  assert.throws(()=>normalizeRouting({defaultRoute:'unexpected'}),/маршрут/);
});

test('active Zapret bypasses only service domains and Discord, ahead of browser VPN routes',()=>{
  const config=buildConfig(parseLink(links[0]),[],true,0,{vpnApps:[{path:'C:\\Apps\\chrome.exe'}],zapretActive:true});
  const names=config.route.rules.find(r=>r.process_name),domains=config.route.rules.find(r=>r.domain_suffix),browser=config.route.rules.find(r=>r.process_path);
  assert.equal(names.outbound,'direct');assert.equal(domains.outbound,'direct');assert.equal(browser.outbound,'vpn');
  assert.ok(config.route.rules.indexOf(domains)<config.route.rules.indexOf(browser));
  for(const domain of ['youtube.com','googlevideo.com','discord.com','discord.media'])assert.ok(domains.domain_suffix.includes(domain));
  for(const domain of ['google.com','googleapis.com','gstatic.com','example.com'])assert.equal(domains.domain_suffix.includes(domain),false);
  assert.equal(config.dns.rules[0].server,'service-dns');assert.equal(config.dns.servers.find(s=>s.tag==='service-dns').detour,undefined);assert.equal(config.dns.reverse_mapping,true);assert.ok(config.route.rules.some(r=>r.action==='sniff'));
  const fallback=buildConfig(parseLink(links[0]),[],true,0,{forceDiscord:true});assert.equal(fallback.route.rules.find(r=>r.domain_suffix).outbound,'vpn');assert.equal(fallback.dns.rules[0].server,'remote-dns');
  const off=buildConfig(parseLink(links[0]),[]);assert.equal(off.route.rules.some(r=>r.domain_suffix),false);
});

test('proxy form preserves passwords and IPv6 and rejects host injection',()=>{
  const p=createProxy({type:'socks5',host:'::1',port:1080,username:'user@name',password:'p:a/ss#',name:'Proxy'});
  assert.equal(p.outbound.server,'::1');assert.equal(p.outbound.username,'user@name');assert.equal(p.outbound.password,'p:a/ss#');
  assert.equal(createProxy({type:'https',host:'example.com',port:443}).outbound.tls.enabled,true);
  assert.throws(()=>createProxy({type:'http',host:'x.com@evil.com',port:80}),/адрес/);
});

test('the bundled engine accepts every generated protocol configuration', {skip:process.platform!=='win32' || !fs.existsSync(path.join(__dirname,'../engine/sing-box.exe'))},()=>{
  const directory=fs.mkdtempSync(path.join(os.tmpdir(),'potok-config-test-'));
  try {
    for (const [i,link] of links.entries()) {
      const file=path.join(directory,`${i}.json`);
      fs.writeFileSync(file,JSON.stringify(buildConfig(parseLink(link),[{path:'C:\\Apps\\Game.exe',name:'Game'}])));
      execFileSync(path.join(__dirname,'../engine/sing-box.exe'),['check','-c',file],{windowsHide:true,stdio:'pipe'});
    }
    const file=path.join(directory,'routing.json');fs.writeFileSync(file,JSON.stringify(buildConfig(parseLink(links[0]),[{path:'C:\\Apps\\A.exe'}],true,0,{vpnApps:[{path:'C:\\Apps\\B.exe'}],defaultRoute:'direct',forceDiscord:true})));
    execFileSync(path.join(__dirname,'../engine/sing-box.exe'),['check','-c',file],{windowsHide:true,stdio:'pipe'});
    fs.writeFileSync(file,JSON.stringify(buildConfig(parseLink(links[0]),[],true,0,{zapretActive:true})));
    execFileSync(path.join(__dirname,'../engine/sing-box.exe'),['check','-c',file],{windowsHide:true,stdio:'pipe'});
  } finally {fs.rmSync(directory,{recursive:true,force:true});}
});

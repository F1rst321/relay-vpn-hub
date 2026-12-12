const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const {ZapretManager,parseStrategy,splitCommand,safeTarget,extractZip}=require('../electron/zapret.cjs');
const sample='@echo off\nset "BIN=%~dp0bin\\"\nstart "zapret" /min "%BIN%winws2.exe" --wf-tcp-out=443,%GameFilterTCP% %YoutubeWSOptions% ^\n--lua-init=@"%LUA%blobs.lua" ^\n%YoutubeWSProfile% ^\n--hostlist="%LISTS%list-general.txt" --name="Discord Voice"';

test('strategy parser preserves complete arguments and expands supported filters without a shell',()=>{
  const root=path.join(os.tmpdir(),'Potok Test');const p=parseStrategy(sample,root,{gameFilter:'all',youtubeWS:'ws-disorder'});
  assert.equal(p.executable,path.join(root,'bin','winws2.exe'));
  assert.ok(p.args.includes('--wf-tcp-out=80,443,2053,2083,2087,2096,8443'));assert.ok(p.args.includes('--name=Discord Voice'));
  assert.ok(p.args.some(arg=>arg.startsWith('--hostlist-domains=')&&arg.includes('youtube.com')));
  assert.ok(p.args.includes('--lua-desync=wssize_first_retry'));
  assert.throws(()=>parseStrategy(sample+' & malicious-command',root),/команды/);
  assert.throws(()=>parseStrategy(sample+' %UnknownVariable%',root),/переменная/);
  assert.throws(()=>splitCommand('--arg="unclosed'),/кавычка/);
});

test('archive destinations reject traversal, alternate data streams and Windows device names',()=>{
  const base=path.join(os.tmpdir(),'potok-safe');
  for(const name of ['../escape','C:/escape','/absolute','bin/CON.exe','bin/thing:stream','bin/file.','bin/../x'])assert.throws(()=>safeTarget(base,name));
  assert.equal(safeTarget(base,'bin/winws2.exe'),path.join(base,'bin','winws2.exe'));
});

test('official release imports all shipped ALT strategies without executing them',async t=>{
  const archive=path.join(__dirname,'../.cache/zapret-source/release.zip');
  try{await fs.access(archive);}catch{t.skip('Official release fixture not downloaded');return;}
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'potok-zapret-test-'));
  try{
    const manager=new ZapretManager({root,isAdmin:()=>false});await manager.init();
    await manager.installArchive(archive,{version:'2.0.0',source:'fixture',verified:true});
    assert.ok(manager.strategies.length>=20);assert.deepEqual(manager.strategies.filter(s=>!s.compatible),[]);
    const selected=manager.settings.selected;await manager.configure({youtubeWS:'ws-fake'});
    await assert.rejects(manager.configure({gameFilter:'all'}),/ограничен/);await assert.rejects(manager.configure({ipset:'all'}),/ограничен/);
    await manager.prepareLists();assert.equal((await fs.readFile(path.join(manager.activeRoot(),'lists/ipset-all.txt'),'utf8')).trim(),'203.0.113.113/32');
    for(const strategy of manager.strategies){const parsed=parseStrategy(await fs.readFile(path.join(manager.activeRoot(),strategy.id),'utf8'),manager.activeRoot(),manager.settings);assert.equal(parsed.args.some(arg=>arg.startsWith('--ipset=')),false);assert.equal(parsed.args.some(arg=>/^--filter-l7=.*stun/.test(arg)),false);assert.equal(parsed.args.some(arg=>/^--name=.*game/i.test(arg)),false);}
    const invalid=path.join(root,'invalid.zip');await fs.writeFile(invalid,'not a zip');
    await assert.rejects(manager.installArchive(invalid));assert.equal(manager.settings.installed.version,'2.0.0');assert.equal(manager.settings.selected,selected);
    await assert.rejects(manager.start(),/администратора/);assert.equal(manager.child,null);
    const reloaded=new ZapretManager({root,isAdmin:()=>false});await reloaded.init();assert.equal(reloaded.settings.gameFilter,'disabled');assert.equal(reloaded.strategies.length,manager.strategies.length);
  }finally{assert.equal(path.dirname(root),os.tmpdir());await fs.rm(root,{recursive:true,force:true});}
});

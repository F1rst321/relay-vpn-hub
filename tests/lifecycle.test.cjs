const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
const vm=require('node:vm');
const {EventEmitter}=require('node:events');
const tick=()=>new Promise(resolve=>setImmediate(resolve));

test('three failed Discord checks switch owned Zapret to VPN; disconnect pauses recovery; shutdown cleans both cores',async()=>{
  const directory=await fsp.mkdtemp(path.join(os.tmpdir(),'potok-lifecycle-'));
  const handlers=new Map(),intervals=[],spawned=[];let manager,window;
  class MockApp extends EventEmitter{
    isPackaged=false;requestSingleInstanceLock(){return true;}whenReady(){return Promise.resolve();}
    getPath(){return directory;}setPath(){}getVersion(){return 'test';}quit(){this.quitCount=(this.quitCount||0)+1;}
  }
  const app=new MockApp();
  class MockWindow extends EventEmitter{
    constructor(){super();window=this;this.webContents={mainFrame:{},send(){},setWindowOpenHandler(){},on(){}};}
    isDestroyed(){return false;}loadFile(){}show(){}focus(){}
  }
  class MockZapret{
    constructor(options){manager=this;this.options=options;this.settings={installed:{version:'fixture'},autoUpdate:false};this.status='stopped';this.busy=false;this.testing=false;this.child=null;this.health=true;this.stops=0;}
    async init(){}snapshot(){return {...this.settings,status:this.status};}
    async locked(work){return work();}async start(){this.status='running';this.child={kill(){}};this.options.onChange();}
    async stop(){this.stops++;this.child=null;this.status='stopped';this.options.onChange();}cancelTests(){}
    async discordHealth(){return [{ok:this.health},{ok:this.health}];}
  }
  const mockChildProcess={
    execFileSync(){return 'S-1-16-12288';},
    execFile(_file,_args,_options,callback){callback(null,{stdout:'',stderr:''});},
    spawn(file,args){const child=new EventEmitter();child.exitCode=null;child.pid=100+spawned.length;child.stdout=new EventEmitter();child.stderr=new EventEmitter();child.kill=()=>{child.exitCode=0;setImmediate(()=>child.emit('exit',0));};spawned.push({file,args,child});setImmediate(()=>child.stdout.emit('data',Buffer.from('sing-box started\n')));return child;}
  };
  const electron={app,BrowserWindow:MockWindow,ipcMain:{handle:(name,fn)=>handlers.set(name,fn)},safeStorage:{isEncryptionAvailable:()=>true,encryptString:value=>Buffer.from(value),decryptString:value=>value.toString()},nativeTheme:{},Notification:{isSupported:()=>false}};
  const source=await fsp.readFile(path.join(__dirname,'../electron/main.cjs'),'utf8');
  const context={require:name=>name==='electron'?electron:name==='node:child_process'?mockChildProcess:name==='./site-window.cjs'?{SubscriptionWindow:class{close(){}}}:name==='./zapret.cjs'?{ZapretManager:MockZapret}:name.startsWith('./')?require(path.join(__dirname,'../electron',name.slice(2))):require(name),__dirname:path.join(__dirname,'../electron'),process:{platform:'win32',env:{POTOK_TEST_MODE:'1',POTOK_TEST_DATA_DIR:directory},argv:[],execPath:process.execPath,on(){}},Buffer,console,setTimeout,clearTimeout,setInterval:fn=>{intervals.push(fn);return 1;},clearInterval(){},AbortSignal,URL};
  try{
    const seedProfiles=[1,2,3].map(n=>require('../electron/core.cjs').parseLink('socks5://example.com:'+(1080+n)+'#Test'));
    await fsp.mkdir(path.join(directory,'Potok'));const pendingFile=path.join(directory,'Potok','pending-subscription.encrypted');
    await fsp.writeFile(pendingFile,JSON.stringify({profiles:seedProfiles,subscription:{name:'Test source',url:'https://example.com/sub/private-test',userAgent:'Happ/4.8.17'}}));
    vm.runInNewContext(source,context);await tick();await tick();
    async function call(channel,...args){const result=await handlers.get(channel)({sender:window.webContents,senderFrame:window.webContents.mainFrame},...args);assert.equal(result.ok,true,result.error);return result.value;}
    const seeded=await call('state');assert.equal(seeded.profiles.length,3);assert.equal(seeded.subscriptions[0].profileCount,3);assert.equal(JSON.stringify(seeded).includes('private-test'),false);assert.equal(fs.existsSync(pendingFile),false);
    await call('import','socks5://127.0.0.1:1080#Backup');
    const profile=(await call('state')).profiles[0];
    await call('save-rules',[{path:'C:\\Apps\\Discord.exe',name:'Discord'}],true,{defaultRoute:'direct'});
    await call('connect');
    await call('zapret-start');
    let activeConfig=JSON.parse(await fsp.readFile(path.join(directory,'runtime.json'),'utf8'));
    assert.equal(activeConfig.route.rules.find(r=>r.domain_suffix).outbound,'direct');assert.equal((await call('state')).serviceBypassActive,true);
    await call('zapret-stop');activeConfig=JSON.parse(await fsp.readFile(path.join(directory,'runtime.json'),'utf8'));assert.equal(activeConfig.route.rules.some(r=>r.domain_suffix),false);
    await call('disconnect');const baseSpawns=spawned.length;
    await call('automation-save',{enabled:false,autoStart:false,zapretAutoStart:true,fallbackProfileId:profile.id});
    await call('automation-start');assert.equal(manager.status,'running');assert.equal(spawned.length,baseSpawns);
    assert.equal((await call('state')).automation.zapretAutoStart,true);
    manager.health=false;await intervals[0]();await intervals[0]();await intervals[0]();assert.equal(spawned.length,baseSpawns);manager.health=true;
    await call('automation-save',{enabled:true,autoStart:false,fallbackProfileId:profile.id});
    await call('automation-start');assert.equal(manager.status,'running');
    manager.health=false;await intervals[0]();await intervals[0]();assert.equal(spawned.length,baseSpawns);
    manager.health=true;await intervals[0]();manager.health=false;await intervals[0]();await intervals[0]();assert.equal(spawned.length,baseSpawns);
    await intervals[0]();assert.equal(spawned.length,baseSpawns+1);assert.equal(manager.status,'stopped');
    const switched=await call('state');assert.equal(switched.connection,'connected');assert.equal(switched.fallbackActive,true);assert.equal(switched.automationStatus,'vpn');
    const config=JSON.parse(await fsp.readFile(path.join(directory,'runtime.json'),'utf8'));assert.equal(config.route.rules.find(r=>r.process_name).outbound,'vpn');assert.ok(config.route.rules.find(r=>r.process_name).process_name.includes('Discord.exe'));assert.equal(config.route.rules.find(r=>r.process_path).outbound,'direct');
    await call('disconnect');assert.equal((await call('state')).automationPaused,true);await intervals[0]();assert.equal(spawned.length,baseSpawns+1);
    app.emit('before-quit',{preventDefault(){}});await tick();await tick();assert.ok(app.quitCount>=1);assert.equal(fs.existsSync(path.join(directory,'runtime.json')),false);
  }finally{assert.equal(path.dirname(directory),os.tmpdir());await fsp.rm(directory,{recursive:true,force:true});}
});

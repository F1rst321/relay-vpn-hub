const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const crypto=require('node:crypto');
const https=require('node:https');
const {spawn,execFile}=require('node:child_process');
const {promisify}=require('node:util');
const {pipeline}=require('node:stream/promises');
const yauzl=require('yauzl');
const {restrictToServices}=require('./zapret-scope.cjs');
const exec=promisify(execFile);
const REPO='https://api.github.com/repos/Flowseal/zapret-discord-youtube/releases/latest';
const PAGE='https://github.com/Flowseal/zapret-discord-youtube/releases';
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const TARGETS=[{name:'Discord API',url:'https://discord.com/api/v10/gateway'},{name:'Discord CDN',url:'https://cdn.discordapp.com/'},{name:'YouTube',url:'https://www.youtube.com/generate_204'}];

function safeTarget(base,name) {
  const parts=String(name).replaceAll('\\','/').split('/').filter(Boolean);
  if(!parts.length || parts.some(p=>p==='.' || p==='..' || /[\x00-\x1f:<>"|?*]/.test(p) || /[. ]$/.test(p) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(p)) || /^[\\/]/.test(name))throw new Error('В архиве недопустимый путь.');
  const target=path.resolve(base,...parts);
  if(!target.toLowerCase().startsWith(path.resolve(base).toLowerCase()+path.sep))throw new Error('Путь выходит за папку Zapret.');
  return target;
}
async function extractZip(file,directory) {
  if((await fsp.stat(file)).size>100*1024*1024)throw new Error('Архив больше 100 МБ.');
  const zip=await yauzl.openPromise(file,{lazyEntries:true,validateEntrySizes:true});
  let bytes=0,count=0;
  try {
    for await(const entry of zip.eachEntry()) {
      bytes+=entry.uncompressedSize;
      if(++count>5000 || bytes>400*1024*1024)throw new Error('Архив превышает допустимый размер после распаковки.');
      const type=(entry.externalFileAttributes>>>16)&0xf000;
      if(type && type!==0x8000 && type!==0x4000)throw new Error('Ссылки и специальные файлы в архиве не поддерживаются.');
      if(entry.generalPurposeBitFlag&1)throw new Error('Архив защищён паролем. Нужен обычный ZIP.');
      const target=safeTarget(directory,entry.fileName);
      if(entry.fileName.endsWith('/')){await fsp.mkdir(target,{recursive:true});continue;}
      await fsp.mkdir(path.dirname(target),{recursive:true});
      await pipeline(await zip.openReadStreamPromise(entry),fs.createWriteStream(target,{flags:'wx'}));
    }
  }finally{zip.close();}
}

function splitCommand(text) {
  const args=[];let current='',quoted=false;
  for(const char of text) {
    if(char==='"'){quoted=!quoted;continue;}
    if(/\s/.test(char) && !quoted){if(current){args.push(current);current='';}}else current+=char;
  }
  if(quoted)throw new Error('В стратегии незакрытая кавычка.');
  if(current)args.push(current);
  if(args.some(arg=>!arg.startsWith('--')))throw new Error('Стратегия содержит неподдерживаемые команды. BAT‑скрипт не будет выполнен.');
  return args;
}
function parseStrategy(source,root,options={}) {
  const start=source.match(/^\s*start[^\r\n]*?"%BIN%(winws2?\.exe)"\s+([\s\S]*)$/im);
  if(!start)throw new Error('Не найдена стандартная команда запуска winws/winws2.');
  const game=options.gameFilter || 'disabled';
  const gameTCP=['all','tcp'].includes(game)?'1024-65535':'12',gameUDP=['all','udp'].includes(game)?'1024-65535':'12';
  const ws=options.youtubeWS || 'disabled';
  const wsActions={
    'ws-fake':'--lua-desync=fake:blob=gz:tcp_seq=-10000:tcp_ack=-66000:ip_id=zero:repeats=5 --lua-desync=multidisorder:pos=1,midsld:ip_id=zero',
    'ws-disorder':'--lua-desync=multidisorder:pos=1,midsld-1:ip_id=zero',
    'ws-disorder2':'--lua-desync=multidisorder:pos=1,sld+2,midsld+2,endhost-3:ip_id=zero'
  };
  const wsEnabled=ws!=='disabled' && !!wsActions[ws] && start[1].toLowerCase()==='winws2.exe';
  const variables={BIN:path.join(root,'bin')+path.sep,LISTS:path.join(root,'lists')+path.sep,LUA:path.join(root,'lua')+path.sep,GameFilter:gameTCP,GameFilterTCP:gameTCP,GameFilterUDP:gameUDP,
    YoutubeWSOptions:wsEnabled?'--wf-tcp-empty=1 --ipcache-hostname=1 --lua-init=@"..\\lua\\wssize-compensate.lua" --lua-init=@"..\\lua\\wssize-retry.lua"'+(ws==='ws-fake'?' --blob=gz:0x00000000':''):'',
    YoutubeWSProfile:wsEnabled?'--name=GooglevideoWS --filter-tcp=443 --hostlist-domains=googlevideo.com --payload=all --in-range=-s1 --lua-desync=wssize_first_retry --lua-desync=wssize_compensate --in-range=x --lua-desync=wssize:wsize=1:scale=1 --payload=tls_client_hello '+wsActions[ws]+' --new':''};
  let command=start[2].split(/\r?\n/).filter(line=>!/^\s*(?:::|rem\s)/i.test(line)).join(' ').replace(/\^/g,' ');
  command=command.replace(/%([a-z0-9_]+)%/gi,(_match,name)=>{
    const key=Object.keys(variables).find(key=>key.toLowerCase()===name.toLowerCase());
    if(!key)throw new Error('Неподдерживаемая переменная стратегии: '+name);return variables[key];
  });
  if(command.includes('%'))throw new Error('В стратегии остались неподдерживаемые переменные.');
  const args=restrictToServices(splitCommand(command));
  if(!args.length)throw new Error('Стратегия не содержит параметров.');
  return {executable:path.join(root,'bin',start[1].toLowerCase()),args,cwd:path.join(root,'bin')};
}

function probe(target,signal) {
  return new Promise(resolve=>{
    const started=Date.now();let settled=false;
    const finish=result=>{if(settled)return;settled=true;resolve({name:target.name,...result,ms:Date.now()-started});};
    const request=https.get(target.url,{agent:false,signal,headers:{'User-Agent':'Relay connectivity check'},timeout:6000},response=>{
      const ok=(response.statusCode>=200 && response.statusCode<400) || (target.name==='Discord CDN' && response.statusCode===404);
      response.destroy();finish({ok,status:response.statusCode});
    });
    request.setTimeout(6000,()=>request.destroy(new Error('timeout')));
    request.on('error',error=>finish({ok:false,error:error.name==='AbortError'?'Отменено':error.code || error.message}));
    const deadline=setTimeout(()=>request.destroy(new Error('timeout')),7000);
    request.once('close',()=>clearTimeout(deadline));
  });
}
async function checkTargets(signal,targets=TARGETS){return Promise.all(targets.map(target=>probe(target,signal)));}
function scoreResult(checks) {return {passed:checks.filter(c=>c.ok).length,total:checks.length,ms:Math.round(checks.reduce((n,c)=>n+c.ms,0)/Math.max(checks.length,1))};}

class ZapretManager {
  constructor({root,isAdmin,onChange=()=>{},onLog=()=>{},onUnexpectedExit=()=>{}}) {
    this.root=path.resolve(root);this.isAdmin=isAdmin;this.onChange=onChange;this.onLog=onLog;this.onUnexpectedExit=onUnexpectedExit;
    this.settings={installed:null,selected:null,gameFilter:'disabled',youtubeWS:'ws-disorder',ipset:'disabled',autoUpdate:true};
    this.status='stopped';this.strategies=[];this.results=[];this.latest=null;this.error='';this.progress=null;this.child=null;this.testing=false;this.busy=false;this.abort=null;
  }
  emit(){this.onChange();}
  snapshot(){return {...this.settings,serviceOnly:true,status:this.status,strategies:this.strategies,results:this.results,latest:this.latest,error:this.error,progress:this.progress,testing:this.testing,busy:this.busy,releasePage:PAGE};}
  async init(){await fsp.mkdir(this.root,{recursive:true});try{const data=JSON.parse(await fsp.readFile(path.join(this.root,'settings.json'),'utf8'));Object.assign(this.settings,data);}catch{}this.settings.gameFilter='disabled';this.settings.ipset='disabled';if(this.settings.installed)await this.scan().catch(e=>{this.error=e.message;});}
  async save(){const file=path.join(this.root,'settings.json');await fsp.writeFile(file+'.tmp',JSON.stringify(this.settings));await fsp.rename(file+'.tmp',file);this.emit();}
  activeRoot(){
    const folder=this.settings.installed?.folder;
    if(!folder)throw new Error('Сначала импортируйте ZIP‑архив Zapret или скачайте релиз из GitHub.');
    return safeTarget(this.root,folder);
  }
  async locked(work){if(this.busy)throw new Error('Дождитесь текущей операции Zapret.');this.busy=true;this.error='';this.emit();try{return await work();}catch(e){this.error=e.message;throw e;}finally{this.busy=false;this.emit();}}
  async scan(){
    const root=this.activeRoot();const names=(await fsp.readdir(root)).filter(name=>/^general.*\.bat$/i.test(name)).sort((a,b)=>a.localeCompare(b,'en',{numeric:true}));
    this.strategies=await Promise.all(names.map(async name=>{try{const parsed=parseStrategy(await fsp.readFile(path.join(root,name),'utf8'),root,this.settings);if(!fs.existsSync(parsed.executable))throw new Error('В архиве нет '+path.basename(parsed.executable));return {id:name,name:name.replace(/\.bat$/i,''),compatible:true};}catch(e){return {id:name,name:name.replace(/\.bat$/i,''),compatible:false,error:e.message};}}));
    if(!this.strategies.some(s=>s.compatible))throw new Error('В архиве не найдены поддерживаемые стратегии general*.bat и bin/winws.exe или bin/winws2.exe.');
    if(!this.strategies.some(s=>s.id===this.settings.selected && s.compatible))this.settings.selected=(this.strategies.find(s=>s.id==='general.bat' && s.compatible) || this.strategies.find(s=>s.compatible)).id;
    this.emit();
  }
  async findRoot(directory,depth=0){
    if(depth>3)return null;
    const entries=await fsp.readdir(directory,{withFileTypes:true});
    if(entries.some(e=>e.isFile() && /^general.*\.bat$/i.test(e.name)) && fs.existsSync(path.join(directory,'bin')))return directory;
    for(const entry of entries)if(entry.isDirectory()){const found=await this.findRoot(path.join(directory,entry.name),depth+1);if(found)return found;}return null;
  }
  async installArchive(file,metadata={}){return this.locked(async()=>{
    if(this.testing || this.child)throw new Error('Остановите Zapret перед обновлением.');
    const token='version-'+Date.now()+'-'+crypto.randomBytes(3).toString('hex');
    const staging=path.join(this.root,token);await fsp.mkdir(staging);
    const previous=this.settings.installed,previousSelected=this.settings.selected;
    try{
      await extractZip(file,staging);const found=await this.findRoot(staging);if(!found)throw new Error('В ZIP нет сборки Zapret. Нужен релиз с папками bin, lists и general*.bat.');
      for(const binary of ['winws.exe','winws2.exe'])if(fs.existsSync(path.join(found,'bin',binary))){const fd=await fsp.open(path.join(found,'bin',binary),'r');try{const signature=Buffer.alloc(2);await fd.read(signature,0,2,0);if(signature.toString()!=='MZ')throw new Error('В архиве некорректный '+binary);}finally{await fd.close();}}
      if(previous){
        const oldRoot=safeTarget(this.root,previous.folder);await fsp.mkdir(path.join(found,'lists'),{recursive:true});
        for(const name of ['list-general-user.txt','list-exclude-user.txt','ipset-exclude-user.txt']){
          const source=path.join(oldRoot,'lists',name);if(fs.existsSync(source))await fsp.copyFile(source,path.join(found,'lists',name));
        }
      }
      let detectedVersion;try{detectedVersion=(await fsp.readFile(path.join(found,'service.bat'),'utf8')).match(/set\s+"LOCAL_VERSION=([^"\r\n]+)/i)?.[1];}catch{}
      this.settings.installed={folder:path.relative(this.root,found),version:metadata.version || detectedVersion || path.basename(file,'.zip'),source:metadata.source || 'local',verified:!!metadata.verified,installedAt:new Date().toISOString()};
      await this.scan();await this.prepareLists();this.results=[];await this.save();this.onLog('Zapret импортирован: '+this.settings.installed.version+'.');return this.snapshot();
    }catch(e){this.settings.installed=previous;this.settings.selected=previousSelected;if(previous)await this.scan().catch(()=>{});else this.strategies=[];
      // Staging is a generated child of this manager's root; never an arbitrary imported path.
      if(path.dirname(staging)===this.root)await fsp.rm(staging,{recursive:true,force:true});throw e;
    }
  });}
  async releaseInfo(){
    const response=await fetch(REPO,{headers:{'Accept':'application/vnd.github+json','User-Agent':'Relay-VPN-Hub'},signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new Error(response.status===403?'GitHub временно ограничил запросы. Попробуйте позже или импортируйте ZIP.':'GitHub ответил HTTP '+response.status+'.');
    const release=await response.json();const asset=release.assets?.find(asset=>asset.name.endsWith('.zip') && asset.browser_download_url?.startsWith('https://github.com/Flowseal/zapret-discord-youtube/releases/download/'));
    if(!asset || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest || ''))throw new Error('В релизе GitHub нет ZIP с контрольной суммой SHA‑256. Импортируйте архив вручную.');
    this.latest={version:release.tag_name,url:asset.browser_download_url,digest:asset.digest.slice(7).toLowerCase(),size:asset.size};this.emit();return this.latest;
  }
  async downloadLatest(){
    if(this.busy || this.child || this.testing)throw new Error('Остановите Zapret перед обновлением.');
    this.busy=true;this.error='';this.emit();let file;
    try{
      const release=await this.releaseInfo();if(release.size>100*1024*1024)throw new Error('Релиз больше 100 МБ.');
      const response=await fetch(release.url,{signal:AbortSignal.timeout(90000)});if(!response.ok)throw new Error('Не удалось скачать релиз: HTTP '+response.status);
      const chunks=[];let size=0;for await(const chunk of response.body){size+=chunk.length;if(size>100*1024*1024)throw new Error('Релиз больше 100 МБ.');chunks.push(Buffer.from(chunk));}
      const buffer=Buffer.concat(chunks);if(crypto.createHash('sha256').update(buffer).digest('hex')!==release.digest)throw new Error('Контрольная сумма архива Zapret не совпала. Обновление отменено.');
      file=path.join(this.root,'download-'+crypto.randomUUID()+'.zip');await fsp.writeFile(file,buffer);this.busy=false;
      return await this.installArchive(file,{version:release.version,source:'github',verified:true});
    }catch(e){this.error=e.message;throw e;}finally{this.busy=false;if(file)await fsp.unlink(file).catch(()=>{});this.emit();}
  }
  async configure(input){return this.locked(async()=>{
    if((input.gameFilter!==undefined && input.gameFilter!=='disabled') || (input.ipset!==undefined && input.ipset!=='disabled'))throw new Error('Zapret ограничен YouTube и Discord. Общие Game Filter и IPSet отключены.');
    if((this.child || this.testing) && Object.keys(input).some(key=>key!=='autoUpdate'))throw new Error('Остановите Zapret перед изменением стратегии и правил.');
    if(input.selected!==undefined){if(!this.strategies.some(s=>s.id===input.selected && s.compatible))throw new Error('Стратегия не найдена.');this.settings.selected=input.selected;}
    for(const [key,allowed] of Object.entries({gameFilter:['disabled','all','tcp','udp'],youtubeWS:['disabled','ws-fake','ws-disorder','ws-disorder2'],ipset:['loaded','disabled','all']}))if(input[key]!==undefined){if(!allowed.includes(input[key]))throw new Error('Неизвестный режим '+key);this.settings[key]=input[key];}
    if(input.autoUpdate!==undefined)this.settings.autoUpdate=!!input.autoUpdate;
    if(this.settings.installed)await this.scan();await this.save();return this.snapshot();
  });}
  async prepareLists(){
    const root=this.activeRoot(),lists=path.join(root,'lists');await fsp.mkdir(lists,{recursive:true});
    for(const [name,content] of Object.entries({'ipset-exclude-user.txt':'203.0.113.113/32\n','list-exclude-user.txt':'domain.example.abc\n','list-general-user.txt':'# User domains\n'}))if(!fs.existsSync(path.join(lists,name)))await fsp.writeFile(path.join(lists,name),content);
    const ipset=path.join(lists,'ipset-all.txt'),backup=path.join(lists,'ipset-all.potok-original.txt');
    if(!fs.existsSync(backup) && fs.existsSync(ipset))await fsp.copyFile(ipset,backup);
    if(this.settings.ipset==='all')await fsp.writeFile(ipset,'');
    else if(this.settings.ipset==='disabled')await fsp.writeFile(ipset,'203.0.113.113/32\n');
    else if(fs.existsSync(backup))await fsp.copyFile(backup,ipset);
  }
  async checkConflicts(){
    try{const {stdout}=await exec('tasklist.exe',['/FO','CSV','/NH'],{windowsHide:true,timeout:10000});if(/^"winws2?\.exe"/im.test(stdout))throw new Error('Уже запущен другой winws/winws2. Остановите внешний Zapret перед запуском из хаба.');}catch(e){if(e.message.includes('Уже запущен'))throw e;throw new Error('Не удалось проверить конфликтующие процессы Zapret.');}
  }
  async start(id=this.settings.selected){
    if(!this.isAdmin())throw new Error('Для Zapret нужны права администратора. Перезапустите хаб с повышенными правами.');
    if(this.child)throw new Error('Zapret уже запущен. Сначала остановите его.');
    const strategy=this.strategies.find(s=>s.id===id && s.compatible);if(!strategy)throw new Error('Выберите поддерживаемую стратегию.');
    await this.checkConflicts();await this.prepareLists();
    const root=this.activeRoot(),command=parseStrategy(await fsp.readFile(path.join(root,id),'utf8'),root,this.settings);
    this.status='starting';this.error='';this.emit();
    const child=spawn(command.executable,command.args,{cwd:command.cwd,windowsHide:true,stdio:['ignore','pipe','pipe']});this.child=child;
    let output='';const collect=chunk=>{output=(output+chunk.toString()).slice(-4000);};child.stdout.on('data',collect);child.stderr.on('data',collect);
    child.once('error',error=>{this.error='Не удалось запустить Zapret: '+error.message;});
    child.once('exit',code=>{
      const unexpected=this.child===child && this.status==='running';if(this.child===child){this.child=null;this.status='stopped';}
      if(unexpected){this.error='Zapret завершился с кодом '+code+'. '+output.slice(-800);this.onLog(this.error,'error');if(!this.testing)this.onUnexpectedExit(this.error);}this.emit();
    });
    await sleep(1100);
    if(child.exitCode!==null || !child.pid || this.child!==child){this.status='stopped';this.child=null;this.emit();throw new Error('Zapret не запустился. '+(this.error || output.slice(-1000) || 'Проверьте WinDivert и права администратора.'));}
    this.status='running';this.runningId=id;this.emit();return this.snapshot();
  }
  async stop(){
    const child=this.child;if(!child){this.status='stopped';this.emit();return;}
    if(child.exitCode!==null){this.child=null;this.status='stopped';this.emit();return;}
    this.status='stopping';this.emit();
    await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('Не удалось остановить процесс Zapret.')),6000);child.once('exit',()=>{clearTimeout(timer);resolve();});try{child.kill();}catch(e){clearTimeout(timer);reject(e);}});
    if(this.child===child)this.child=null;this.status='stopped';this.emit();
  }
  async runTests(){return this.locked(async()=>{
    if(!this.isAdmin())throw new Error('Для проверки стратегий нужны права администратора.');
    if(!this.strategies.length)throw new Error('Сначала добавьте сборку Zapret.');
    const restore=this.child?this.runningId:null;this.testing=true;this.abort=new AbortController();this.results=[];
    try{
      await this.stop();await this.checkConflicts();this.progress={current:0,total:this.strategies.filter(s=>s.compatible).length,name:'Без Zapret'};this.emit();
      const baseline=await checkTargets(this.abort.signal);this.results.push({id:'baseline',name:'Без Zapret',checks:baseline,...scoreResult(baseline)});this.emit();
      let index=0;
      for(const strategy of this.strategies.filter(s=>s.compatible)){
        if(this.abort.signal.aborted)break;this.progress={current:++index,total:this.progress.total,name:strategy.name};this.emit();
        try{await this.start(strategy.id);const checks=await checkTargets(this.abort.signal);this.results.push({id:strategy.id,name:strategy.name,checks,...scoreResult(checks)});}
        catch(e){this.results.push({id:strategy.id,name:strategy.name,passed:0,total:TARGETS.length,ms:0,error:e.message,checks:[]});}
        finally{await this.stop();}this.emit();
      }
      const ranked=this.results.filter(r=>r.id!=='baseline' && !r.error).sort((a,b)=>b.passed-a.passed || a.ms-b.ms);
      const best=ranked[0];if(best && best.passed>0)best.recommended=true;
      this.onLog(this.abort.signal.aborted?'Проверка Zapret остановлена.':'Проверка стратегий Zapret завершена.');return this.snapshot();
    }finally{this.testing=false;this.progress=null;this.abort=null;if(restore && !this.closing)await this.start(restore).catch(e=>{this.error='Не удалось восстановить Zapret: '+e.message;});this.emit();}
  });}
  cancelTests(){if(this.abort)this.abort.abort();}
  async discordHealth(){return checkTargets(undefined,TARGETS.slice(0,2));}
}
module.exports={ZapretManager,parseStrategy,splitCommand,safeTarget,extractZip,scoreResult};

const {_electron}=require('playwright');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'relay-planet-ui-'));
  const out=path.join(__dirname,'../.impeccable/review/mars');await fs.mkdir(out,{recursive:true});let application;
  const env={...process.env,POTOK_TEST_MODE:'1',POTOK_TEST_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;
  try{
    application=await _electron.launch({args:[path.join(__dirname,'..')],env});const page=await application.firstWindow();page.setDefaultTimeout(20000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await page.waitForFunction(()=>document.querySelector('#planet-stage')?.dataset.renderer!=='loading');
    const asset=await page.locator('#planet-stage').evaluate(e=>({...e.dataset}));assert.equal(asset.renderer,'webgl',JSON.stringify(asset));
    const original=(await page.evaluate(()=>window.potok.state())).value;assert.equal(original.connection,'disconnected');
    async function visualState(connection){
      // Isolated visual fixture; this never calls the connect IPC or touches TUN.
      await application.evaluate(({BrowserWindow},state)=>BrowserWindow.getAllWindows()[0].webContents.send('update',state),{...original,profiles:[{id:'visual',name:'Макет состояния · без VPN',protocol:'vless',server:'example.com',port:443}],selectedId:'visual',connection,connectedAt:connection==='connected'?Date.now():null});
    }
    async function capture(name){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(out,name+'.png'),fullPage:true});}
    await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1376,1007));
    await visualState('disconnected');await capture('off');
    await page.locator('#planet-stage').screenshot({path:path.join(out,'planet-off.png')});
    await page.evaluate(()=>{
      const stream=document.querySelector('#planet-canvas').captureStream(30),chunks=[];
      const recorder=new MediaRecorder(stream,{mimeType:MediaRecorder.isTypeSupported('video/webm;codecs=vp9')?'video/webm;codecs=vp9':'video/webm',videoBitsPerSecond:1800000});
      recorder.ondataavailable=event=>{if(event.data.size)chunks.push(event.data);};
      window.__marsVideo={recorder,chunks,stream};recorder.start();
    });
    await visualState('connecting');await page.waitForFunction(()=>document.querySelector('#planet-stage').dataset.connection==='connecting');assert.ok(Number(await page.locator('#planet-stage').getAttribute('data-pose'))<.01);
    await visualState('connected');await page.waitForFunction(()=>{const n=Number(document.querySelector('#planet-stage').dataset.pose);return n>.35&&n<.65;});
    const midpoint=await page.evaluate(()=>({pose:document.querySelector('#planet-stage').dataset.pose,image:document.querySelector('#planet-canvas').toDataURL('image/png').split(',')[1]}));
    await fs.writeFile(path.join(out,'planet-mid-turn.png'),Buffer.from(midpoint.image,'base64'));await fs.writeFile(path.join(out,'turn-evidence.json'),JSON.stringify({pose:Number(midpoint.pose),transitionMs:2100,actualVPN:'disconnected',recording:'turn.webm'}));
    await capture('turn');
    await page.waitForFunction(()=>document.querySelector('#planet-stage').dataset.pose==='1.000');await capture('on');await page.locator('#planet-stage').screenshot({path:path.join(out,'planet-on.png')});
    const video=await page.evaluate(()=>new Promise(resolve=>{const {recorder,chunks,stream}=window.__marsVideo;recorder.onstop=async()=>{const bytes=new Uint8Array(await new Blob(chunks,{type:recorder.mimeType}).arrayBuffer());stream.getTracks().forEach(track=>track.stop());delete window.__marsVideo;resolve([...bytes]);};recorder.stop();}));await fs.writeFile(path.join(out,'turn.webm'),Buffer.from(video));
    await page.emulateMedia({reducedMotion:'reduce'});await visualState('disconnected');await page.waitForFunction(()=>document.querySelector('#planet-stage').dataset.pose==='0.000');await visualState('connected');await page.waitForFunction(()=>document.querySelector('#planet-stage').dataset.pose==='1.000');
    await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(976,807));await capture('minimum-on');
    const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,model:document.querySelector('#planet-stage').dataset.renderer}));assert.equal(layout.overflow,false);
    const actual=(await page.evaluate(()=>window.potok.state())).value;assert.equal(actual.connection,'disconnected');assert.equal(actual.profiles.length,0);
    assert.deepEqual(errors,[]);
    // Force context loss to verify the Blender-rendered fallback, preserving state.
    await page.evaluate(()=>document.querySelector('#planet-canvas').getContext('webgl2').getExtension('WEBGL_lose_context').loseContext());
    await page.waitForFunction(()=>document.querySelector('#planet-stage').dataset.renderer==='fallback');await capture('fallback-on');
    console.log('PASS: exported Blender GLB renders with WebGL; sand/off, eased turn/red/on, connecting stays warm, reduced motion updates state instantly, minimum width and context-loss fallback. Actual VPN stayed disconnected.');
  }finally{if(application)await application.close();assert.equal(path.dirname(root),os.tmpdir());await fs.rm(root,{recursive:true,force:true});}
})().catch(error=>{console.error(error);process.exitCode=1;});

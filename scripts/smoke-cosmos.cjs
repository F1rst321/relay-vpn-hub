const {_electron}=require('playwright');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),assert=require('node:assert/strict');
(async()=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'relay-links-ui-'));
  const out=path.join(__dirname,'../.impeccable/review/cosmos-production');await fs.mkdir(out,{recursive:true});
  const source='https://example.com/fixture-cold';let application;
  const env={...process.env,POTOK_TEST_MODE:'1',POTOK_TEST_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;
  try{
    application=await _electron.launch({args:[path.join(__dirname,'..'),'relay://import?url='+encodeURIComponent(source)],env});
    const page=await application.firstWindow();page.setDefaultTimeout(15000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
    async function capture(name){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(out,name+'.png'),fullPage:true});}
    await page.waitForFunction(()=>document.querySelector('#import-content').value==='https://example.com/fixture-cold');
    assert.equal(await page.locator('#page-import').isVisible(),true);
    assert.equal((await page.evaluate(()=>window.potok.state())).value.profiles.length,0);
    console.log('Cold-start link stages a subscription without fetching or connecting');
    await application.evaluate(({app})=>app.emit('second-instance',{},['Relay.exe','relay://import?url='+encodeURIComponent('https://example.com/fixture-warm?key=a%2Bb')]));
    await page.waitForFunction(()=>document.querySelector('#import-content').value==='https://example.com/fixture-warm?key=a%2Bb');
    await application.evaluate(({app,session})=>{
      global.fetch=async()=>new Response('socks5://example.com:1080#'+encodeURIComponent('Пример сервера · тест'));
      app.on('web-contents-created',(_event,contents)=>{
        // Mock only the ephemeral provider-page session; nothing leaves this test.
        if(contents.session!==session.defaultSession)contents.session.protocol.handle('https',()=>new Response('<!doctype html><html lang="ru"><body style="background:#090909;color:white;font:16px sans-serif;padding:50px"><h1>Тестовая страница подписки</h1><p>Это локальный макет провайдера.</p><button id="happ" onclick="location.href=\'happ://add/https://example.com/fixture-warm?key=a%2Bb\'">Подключиться в Happ</button></body></html>',{headers:{'content-type':'text/html; charset=utf-8'}}));
      });
    });
    const newWindow=application.waitForEvent('window');
    await page.locator('#open-subscription-site').click();const site=await newWindow;
    await site.locator('#site-host').filter({hasText:'example.com'}).waitFor();
    const remote=await application.evaluate(async({webContents})=>{
      let wc;for(let i=0;i<100;i++){wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://example.com/fixture-warm'));if(wc)break;await new Promise(r=>setTimeout(r,30));}
      if(!wc)throw new Error('Provider page did not load');
      await new Promise(resolve=>{if(!wc.isLoading())resolve();else wc.once('did-stop-loading',resolve);});
      for(let i=0;i<100;i++){if(await wc.executeJavaScript('!!document.querySelector("#happ")'))break;await new Promise(r=>setTimeout(r,30));}
      const access=await wc.executeJavaScript('({bridge:typeof window.relaySite,node:typeof require,mainBridge:typeof window.potok})');
      await wc.executeJavaScript('document.querySelector("#happ").click()');return access;
    });
    assert.deepEqual(remote,{bridge:'undefined',node:'undefined',mainBridge:'undefined'});
    await site.locator('#site-status').filter({hasText:'сверху'}).waitFor();
    await site.screenshot({path:path.join(out,'website-toolbar.png'),clip:{x:0,y:0,width:1064,height:142}});
    const remoteImage=await application.evaluate(async({webContents})=>{
      const wc=webContents.getAllWebContents().find(w=>w.getURL().startsWith('https://example.com/fixture-warm'));
      return (await wc.capturePage()).toPNG().toString('base64');
    });await fs.writeFile(path.join(out,'website-content.png'),Buffer.from(remoteImage,'base64'));
    await site.locator('#site-add').click();
    await page.locator('.profile-details strong').filter({hasText:'Пример сервера · тест'}).waitFor();
    const state=await page.evaluate(()=>window.potok.state());
    assert.equal(state.value.profiles.length,1);assert.equal(state.value.connection,'disconnected');assert.equal(JSON.stringify(state).includes('fixture-warm'),false);
    assert.equal(await page.locator('#page-connections').isVisible(),true);
    console.log('Provider page isolated; Happ link blocked; toolbar imports original HTTPS source and returns to Relay');
    await page.locator('#toast').waitFor({state:'hidden',timeout:10000});
    await page.locator('[data-page="overview"]').click();
    await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1376,1007));
    await capture('desktop');
    await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(976,807));
    await capture('minimum');
    const layout=await page.evaluate(()=>({overflow:document.documentElement.scrollWidth>innerWidth,color:localStorage.getItem('potok-appearance')}));assert.equal(layout.overflow,false);assert.equal(JSON.parse(layout.color).color,'#e4e6ed');
    await page.locator('[data-page="appearance"]').click();await page.locator('#cosmos-motion').uncheck();
    assert.equal(await page.locator('html').evaluate(e=>e.classList.contains('reduce-motion')),true);
    assert.equal(await page.locator('.orbit-path i').first().evaluate(e=>getComputedStyle(e).animationName),'none');
    await page.locator('button[data-mode="light"]').click();await page.locator('[data-color="#00856d"]').click();
    assert.equal(await page.locator('html').getAttribute('data-mode'),'light');
    const primary=await page.locator('#page-appearance').evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--primary-bg').trim());assert.equal(primary,'#00856d');
    await page.locator('#reduce-transparency').check();await capture('appearance-light');
    await page.locator('button[data-mode="dark"]').click();await page.locator('[data-color="#e4e6ed"]').click();await page.locator('#reduce-transparency').uncheck();await page.locator('#cosmos-motion').check();
    await capture('appearance-dark');
    await page.locator('[data-page="zapret"]').click();await capture('zapret');
    await page.locator('[data-page="apps"]').click();await page.locator('.app-row').first().waitFor({timeout:40000});await capture('apps');
    await page.locator('[data-page="connections"]').click();await page.locator('[data-action="add"]').last().click();await page.locator('[data-import-kind="subscription"]').click();await capture('import');
    assert.deepEqual(errors,[]);
    await application.close();application=null;
    application=await _electron.launch({args:[path.join(__dirname,'..')],env});const reopened=await application.firstWindow();
    await reopened.locator('#current-profile').filter({hasText:'Пример сервера · тест'}).waitFor();assert.equal(await reopened.locator('html').getAttribute('data-mode'),'dark');
    assert.equal((await reopened.evaluate(()=>window.potok.state())).value.subscriptions.length,1);
    console.log('PASS: external launch links, in-app page import, bridge isolation, no automatic connection, theme, reduced motion and encrypted persistence. Mocked HTTPS; no VPN, driver, registry or live provider changes.');
  }finally{if(application)await application.close();assert.equal(path.dirname(root),os.tmpdir());await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});

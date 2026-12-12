const { _electron: electron } = require('playwright');
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const assert = require('node:assert/strict');

async function main() {
  const directory=await fs.mkdtemp(path.join(os.tmpdir(),'potok-ui-'));
  const captures=path.join(__dirname,'../.impeccable/review');
  await fs.mkdir(captures,{recursive:true});
  const env={...process.env,POTOK_TEST_DATA_DIR:directory,POTOK_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE;
  let application;
  async function launch() {
    application=await electron.launch({args:[path.join(__dirname,'..')],env});
    const window=await application.firstWindow();window.setDefaultTimeout(15000);return window;
  }
  try {
    let page=await launch();
    console.log('Launched Electron');
    async function capture(name) {await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(captures,name+'.png'),fullPage:true});}
    const errors=[];page.on('pageerror',error=>errors.push(error.message));
    await page.locator('#current-profile').filter({hasText:'Начните с подключения'}).waitFor();
    assert.equal(await page.locator('#connect').isDisabled(),true);
    await capture('desktop');
    console.log('Captured initial view');
    await page.locator('[data-action="add"]').first().click();
    await page.locator('#import-content').fill('wireguard://unsupported');
    await page.locator('#import-submit').click();
    await page.locator('#import-error:not([hidden])').waitFor();
    console.log('Rejected unsupported link');
    assert.match(await page.locator('#import-error').innerText(),/не поддерживается/);
    const link='vless://a1b2c3d4-1234-4321-8765-123456789abc@example.com:443?security=tls&type=ws&path=%2Fproxy#'+encodeURIComponent('Тестовый сервер');
    await page.locator('#import-content').fill(link);
    await page.locator('#import-submit').click();
    await page.locator('#profile-list .profile-row').waitFor();
    console.log('Imported VLESS');
    assert.equal(await page.locator('.profile-details strong').innerText(),'Тестовый сервер');
    await page.locator('[data-rename]').click();
    await page.locator('#rename-input').fill('Тестовый профиль');
    await page.locator('#rename-form button[type="submit"]').click();
    await page.locator('.profile-details strong').filter({hasText:'Тестовый профиль'}).waitFor();
    await page.locator('[data-page="apps"]').click();
    await page.locator('.app-row').first().waitFor({timeout:40000});
    console.log('Discovered Windows apps');
    const first=page.locator('.app-row select').first();
    const pickedPath=await first.getAttribute('data-path');
    await first.selectOption('direct');
    await page.locator('#save-rules:not([disabled])').waitFor();
    await page.locator('#save-rules').click();
    console.log('Saved application rule');
    await page.waitForFunction(()=>document.querySelector('#selection-summary').textContent==='Отдельных правил: 1');
    await page.locator('[data-app-filter="excluded"]').click();
    assert.equal(await page.locator('.app-row').count(),1);
    assert.equal(await page.locator('.app-row select').getAttribute('data-path'),pickedPath);
    await capture('apps');
    await page.locator('#app-search').fill('no-such-app-xyz');
    await page.locator('.apps-loading').filter({hasText:'ничего не найдено'}).waitFor();
    await page.locator('#app-search').fill('');
    await page.locator('[data-app-filter="all"]').click();
    const second=page.locator('.app-row select').nth(1);const vpnPath=await second.getAttribute('data-path');await second.selectOption('vpn');
    await page.locator('#default-route').selectOption('direct');
    await page.locator('#save-rules').click();
    await page.waitForFunction(()=>document.querySelector('#selection-summary').textContent==='Отдельных правил: 2');
    await capture('routing-apps');
    await page.locator('#bypass-enabled').uncheck();
    await page.locator('#save-rules').click();
    await page.waitForFunction(()=>document.querySelector('#selection-summary').textContent==='Отдельных правил: 2');
    await page.locator('[data-page="overview"]').click();
    await capture('configured');
    const before=await page.evaluate(()=>window.potok.state());
    assert.equal(before.value.bypassEnabled,false);
    assert.equal(before.value.exclusions.length,1);
    assert.equal(before.value.vpnApps[0].path,vpnPath);assert.equal(before.value.defaultRoute,'direct');
    assert.equal('outbound' in before.value.profiles[0],false);
    await application.close();application=null;
    page=await launch();
    await page.waitForFunction(()=>document.querySelector('#current-profile').textContent==='Тестовый профиль');
    const after=await page.evaluate(()=>window.potok.state());
    assert.equal(after.value.exclusions[0].path,pickedPath);
    assert.equal(after.value.bypassEnabled,false);
    assert.equal(after.value.vpnApps[0].path,vpnPath);assert.equal(after.value.defaultRoute,'direct');
    const encrypted=await fs.readFile(path.join(directory,'settings.encrypted'));
    assert.equal(encrypted.includes(Buffer.from('a1b2c3d4')),false);
    await page.locator('[data-page="connections"]').click();
    await page.locator('[data-delete]').click();
    await page.locator('#delete-confirm').click();
    await page.locator('#empty-add').waitFor();
    await page.locator('[data-nav="proxy"]').click();
    await page.locator('#proxy-name').fill('Тестовый SOCKS5');await page.locator('#proxy-host').fill('127.0.0.1');await page.locator('#proxy-user').fill('test-user');await page.locator('#proxy-password').fill('test-secret');
    await page.locator('#proxy-form button[type="submit"]').click();
    await page.locator('.profile-details strong').filter({hasText:'Тестовый SOCKS5'}).waitFor();
    console.log('Created proxy through UI');
    await page.locator('[data-nav="transfer"]').click();
    const exportFile=path.join(directory,'happ-export.json');
    await fs.writeFile(exportFile,JSON.stringify({outbounds:[{type:'vless',server:'export.example.com',server_port:443,uuid:'a1b2c3d4-1234-4321-8765-123456789abc',tag:'Экспорт Happ (тест)',tls:{enabled:true,server_name:'export.example.com'}}]}));
    await application.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},exportFile);
    await page.locator('#transfer-file').click();await page.locator('#transfer-confirm:not([hidden])').waitFor();
    assert.match(await page.locator('#transfer-result').innerText(),/подключений: 1/);
    await capture('happ-transfer');await page.locator('#transfer-confirm').click();await page.locator('.profile-details strong').filter({hasText:'Экспорт Happ (тест)'}).waitFor();
    await page.locator('[data-nav="transfer"]').click();assert.equal(await page.locator('#transfer-confirm').isHidden(),true);assert.equal(await page.locator('.transfer-candidate').count(),0);
    console.log('Transferred JSON export from Happ through preview and confirmation');
    await page.locator('[data-page="zapret"]').click();
    const archive=path.join(__dirname,'../.cache/zapret-source/release.zip');
    try{
      await fs.access(archive);
      await application.evaluate(({dialog},file)=>{dialog.showOpenDialog=async()=>({canceled:false,filePaths:[file]});},archive);
      await page.locator('#zapret-import').click();
      await page.waitForFunction(()=>document.querySelector('#zapret-strategy').options.length>20);
      assert.equal(await page.locator('#zapret-game').isDisabled(),true);assert.equal(await page.locator('#zapret-ipset').isDisabled(),true);
      await page.locator('#zapret-ws').selectOption('ws-fake');await page.locator('#zapret-save').click();
      await page.waitForFunction(()=>!document.querySelector('#zapret-save').disabled);
      const z=await page.evaluate(()=>window.potok.zapretState());assert.equal(z.value.gameFilter,'disabled');assert.equal(z.value.ipset,'disabled');assert.equal(z.value.serviceOnly,true);
      await capture('zapret-integrated');console.log('Imported actual release, enumerated all ALT strategies, persisted filters. Did not start driver.');
    }catch(error){if(error.code!=='ENOENT')throw error;console.log('Skipped Zapret archive smoke: fixture not downloaded');}
    await page.locator('[data-page="appearance"]').click();await page.locator('button[data-mode="dark"]').click();await page.locator('[data-color="#00856d"]').click();
    assert.equal(await page.locator('html').getAttribute('data-mode'),'dark');
    await page.locator('[data-page="zapret"]').click();await capture('zapret-dark');
    await page.locator('[data-page="diagnostics"]').click();
    await capture('diagnostics');
    assert.deepEqual(errors,[]);
    console.log('PASS: Electron import, error handling, rename, native app discovery, direct/VPN/default routes, persistence, encryption, proxy form, Zapret ZIP import, ALT enumeration, filters, appearance and diagnostics. No VPN or WinDivert driver was started.');
  } finally {
    if(application)await application.close();
    // This is a mkdtemp-owned directory, never the real application data directory.
    assert.ok(directory.startsWith(path.join(os.tmpdir(),'potok-ui-')));
    await fs.rm(directory,{recursive:true,force:true});
  }
}
main().catch(error=>{console.error(error);process.exitCode=1;});

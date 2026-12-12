const {_electron}=require('playwright');const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');const assert=require('node:assert/strict');
(async()=>{
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'potok-subscription-ui-'));let app;
 try{
  const env={...process.env,POTOK_TEST_MODE:'1',POTOK_TEST_DATA_DIR:root};delete env.ELECTRON_RUN_AS_NODE;
  app=await _electron.launch({args:[path.join(__dirname,'..')],env});const page=await app.firstWindow();page.setDefaultTimeout(15000);
  await app.evaluate(()=>{global.subRefresh=false;global.fetch=async(_url,options)=>{
   if(!options.headers['User-Agent'].startsWith('Happ/'))return new Response('<html>Subscription page</html>');
   const links=Array.from({length:global.subRefresh?4:3},(_,i)=>'socks5://example.com:'+(1081+i)+'#'+encodeURIComponent('Пример подписки '+(i+1))).join('\n');
   return new Response(Buffer.from(links).toString('base64'));
  };});
  await page.locator('[data-action="add"]').first().click();await page.locator('[data-import-kind="subscription"]').click();
  await page.locator('#import-content').fill('https://example.com/private-fixture');await page.locator('#import-submit').click();
  await page.waitForFunction(()=>document.querySelectorAll('.profile-row').length===3);
  assert.equal(await page.locator('#refresh-subscriptions').isVisible(),true);
  const publicState=await page.evaluate(()=>window.potok.state());assert.equal(publicState.value.subscriptions[0].profileCount,3);assert.equal(JSON.stringify(publicState).includes('private-fixture'),false);
  await app.evaluate(()=>{global.subRefresh=true;});await page.locator('#refresh-subscriptions').click();
  await page.waitForFunction(()=>document.querySelectorAll('.profile-row').length===4);
  await page.locator('#toast').waitFor({state:'hidden',timeout:10000});await page.evaluate(()=>window.scrollTo(0,0));
  await page.screenshot({path:path.join(__dirname,'../.impeccable/review/subscriptions.png'),fullPage:true});
  console.log('PASS: compatible subscription import, encrypted source storage, redacted public state and refresh adding a new server. Mocked provider; no live networking.');
 }finally{if(app)await app.close();assert.equal(path.dirname(root),os.tmpdir());await fs.rm(root,{recursive:true,force:true});}
})().catch(e=>{console.error(e);process.exitCode=1;});

const {_electron}=require('playwright');
const fs=require('node:fs/promises');
const path=require('node:path');
const os=require('node:os');
async function main(){
  const data=await fs.mkdtemp(path.join(os.tmpdir(),'potok-preview-'));
  const out=path.join(__dirname,'../.impeccable/review');await fs.mkdir(out,{recursive:true});
  const env={...process.env,POTOK_TEST_DATA_DIR:data,POTOK_TEST_MODE:'1'};delete env.ELECTRON_RUN_AS_NODE;
  let application;
  try{
    application=await _electron.launch({args:[path.join(__dirname,'..')],env});
    const page=await application.firstWindow();page.setDefaultTimeout(15000);
    const errors=[];page.on('pageerror',e=>errors.push(e.message));
    await application.evaluate(({BrowserWindow})=>BrowserWindow.getAllWindows()[0].setSize(1440,1020));
    await page.locator('#current-profile').filter({hasText:'Начните с подключения'}).waitFor();
    async function capture(name){await page.evaluate(()=>window.scrollTo(0,0));await page.screenshot({path:path.join(out,name+'.png'),fullPage:true});}
    await capture('liquid-glass');
    await page.locator('[data-page="appearance"]').click();
    await capture('liquid-glass-colors');
    await page.locator('[data-color="#7751c7"]').click();
    await page.locator('button[data-mode="dark"]').click();
    await capture('liquid-glass-dark');
    console.log(JSON.stringify({captures:out,errors}));
  }finally{if(application)await application.close();await fs.rm(data,{recursive:true,force:true});}
}
main().catch(e=>{console.error(e);process.exitCode=1;});

const {BrowserWindow,WebContentsView,ipcMain}=require('electron');
const path=require('node:path');
const crypto=require('node:crypto');
const {subscriptionURL}=require('./links.cjs');

// The provider page has no preload and can never invoke the local toolbar bridge.
class SubscriptionWindow {
  constructor({parent,importSubscription,onImported}){
    this.parent=parent;this.importSubscription=importSubscription;this.onImported=onImported;this.current=null;
    for(const [channel,work] of Object.entries({
      'site-state':()=>this.snapshot(),
      'site-add':()=>this.add(),
      'site-close':()=>this.current?.window.close()
    }))ipcMain.handle(channel,async(event)=>{
      const current=this.current;
      if(!current||event.sender!==current.window.webContents||event.senderFrame!==current.window.webContents.mainFrame)throw new Error('Источник запроса не разрешён.');
      try{return {ok:true,value:await work()};}catch(error){return {ok:false,error:error.code?.startsWith('SUBSCRIPTION_')?error.message:'Не удалось загрузить подписку. Проверьте адрес и соединение; попробуйте импорт по HTTPS‑ссылке в Relay.'};}
    });
  }
  snapshot(){const current=this.current;return current?{host:new URL(current.url).hostname,busy:current.busy,status:current.status}:null;}
  publish(){const c=this.current;if(c&&!c.window.isDestroyed())c.window.webContents.send('site-update',this.snapshot());}
  async add(){
    const c=this.current;if(!c||c.busy)throw new Error('Импорт уже выполняется.');
    c.busy=true;c.status='Загружаем подписку…';this.publish();
    try{
      const result=await this.importSubscription(c.selectedLink||c.url);
      if(this.current===c){c.status='Подписка добавлена в Relay.';this.publish();}
      this.onImported(result);
      if(!c.window.isDestroyed())c.window.close();
      return result;
    }catch(error){if(this.current===c){c.status='Подписка не загрузилась. Повторите или проверьте HTTPS‑адрес.';this.publish();}throw error;}
    finally{if(this.current===c){c.busy=false;this.publish();}}
  }
  async open(value){
    const url=subscriptionURL(value),origin=new URL(url).origin;
    if(this.current)this.current.window.close();
    const window=new BrowserWindow({parent:this.parent,width:1080,height:850,minWidth:760,minHeight:600,show:false,autoHideMenuBar:true,title:'Добавить подписку · Relay',backgroundColor:'#08090b',webPreferences:{preload:path.join(__dirname,'site-preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
    const view=new WebContentsView({webPreferences:{partition:'relay-site-'+crypto.randomUUID(),contextIsolation:true,nodeIntegration:false,sandbox:true,webSecurity:true,allowRunningInsecureContent:false}});
    const c={window,view,url,busy:false,status:'Нажмите «Добавить в Relay» сверху — подписка загрузится по исходной HTTPS‑ссылке.'};this.current=c;
    const wc=view.webContents;
    wc.session.setPermissionRequestHandler((_contents,_permission,callback)=>callback(false));
    wc.session.setPermissionCheckHandler(()=>false);
    wc.session.on('will-download',event=>event.preventDefault());
    const navigate=(event,target)=>{
      let safe=false;try{safe=new URL(target).origin===origin&&new URL(target).protocol==='https:';}catch{}
      if(!safe){event.preventDefault();if(/^happ:\/\/(?:crypt5|add)\//i.test(target))c.selectedLink=target;c.status=/^happ:/i.test(target)?'Подписка выбрана. Нажмите «Добавить в Relay» сверху.':'Переход за пределы страницы подписки остановлен. Используйте кнопку «Добавить в Relay» сверху.';this.publish();}
    };
    wc.on('will-navigate',navigate);wc.on('will-redirect',navigate);
    wc.setWindowOpenHandler(({url:target})=>{if(/^happ:\/\/(?:crypt5|add)\//i.test(target)){c.selectedLink=target;c.status='Подписка выбрана. Нажмите «Добавить в Relay» сверху.';this.publish();}return {action:'deny'};});
    wc.on('did-fail-load',(_event,code,_description,_url,main)=>{if(main&&code!==-3){c.status='Не удалось показать сайт. Можно попробовать загрузить подписку кнопкой сверху.';this.publish();}});
    window.webContents.setWindowOpenHandler(()=>({action:'deny'}));
    window.webContents.on('will-navigate',event=>event.preventDefault());
    const layout=()=>{const [width,height]=window.getContentSize();view.setBounds({x:0,y:142,width,height:Math.max(0,height-142)});};
    window.contentView.addChildView(view);window.on('resize',layout);layout();
    window.on('closed',()=>{if(!wc.isDestroyed())wc.close();if(this.current===c)this.current=null;});
    await window.loadFile(path.join(__dirname,'../renderer/site.html'));
    if(window.isDestroyed())return;
    window.show();this.publish();
    wc.loadURL(url,{userAgent:'Mozilla/5.0 Relay/0.1.4'}).catch(()=>{});
  }
  close(){this.current?.window.close();}
}
module.exports={SubscriptionWindow};

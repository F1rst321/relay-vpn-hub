const {SERVICE_DOMAINS,YOUTUBE_DOMAINS}=require('./services.cjs');

function restrictToServices(args){
  const chunks=[[]];for(const arg of args){if(arg==='--new')chunks.push([]);else chunks.at(-1).push(arg);}
  const globals=[],templates=new Map(),profiles=[];
  const isGlobal=arg=>/^--(?:wf-|lua-init=|ipcache-|blob=|debug(?:=|$)|chdir(?:=|$))/.test(arg);
  for(const chunk of chunks){
    const body=[];for(const arg of chunk){if(isGlobal(arg))globals.push(arg);else body.push(arg);}
    const template=body.find(arg=>arg.startsWith('--template='));
    if(template)templates.set(template.slice(11),body.filter(arg=>arg!==template));else if(body.length)profiles.push(body);
  }
  function expand(body,seen=new Set()){
    return body.flatMap(arg=>{
      if(!arg.startsWith('--import='))return [arg];const key=arg.slice(9);
      if(!templates.has(key) || seen.has(key))throw new Error('Неподдерживаемый шаблон стратегии: '+key);
      return expand(templates.get(key),new Set([...seen,key]));
    });
  }
  const scoped=[];
  for(const original of profiles){
    let body=expand(original);
    // Generic IP and game profiles cannot distinguish the two services reliably.
    if(body.some(arg=>/^--ipset(?:-ip)?=/.test(arg)) || body.some(arg=>/^--name=.*game/i.test(arg)))continue;
    const udp=body.find(arg=>arg.startsWith('--filter-udp='));
    const l7=body.find(arg=>arg.startsWith('--filter-l7='));
    const voice=udp && l7?.slice(12).split(',').includes('discord');
    if(voice){
      const ranges=udp.slice(13).split(',').map(part=>part.split('-').map(Number));
      const bounded=ranges.length && ranges.every(([a,b=a])=>Number.isInteger(a)&&Number.isInteger(b)&&a<=b&&((a>=19294&&b<=19344)||(a>=50000&&b<=50100)));
      if(!bounded)continue;
      // Generic STUN is shared by unrelated apps. Keep only Discord's own L7 payload.
      body=body.filter(arg=>!/^--(?:filter-l7|payload|hostlist(?:-domains|-auto)?)=/.test(arg));
      const marker=body.findIndex(arg=>/^--(?:lua-desync|dpi-desync)/.test(arg));
      body.splice(marker<0?body.length:marker,0,'--filter-l7=discord',...(args.some(arg=>arg.startsWith('--lua-init='))?['--payload=discord_ip_discovery']:[]));
    }else{
      const allowed=new Set();let hadHostFilter=false;
      for(const arg of body){
        if(/^--hostlist(?:-auto)?=/.test(arg)){
          hadHostFilter=true;const domains=/list-google\.txt$/i.test(arg)?YOUTUBE_DOMAINS:SERVICE_DOMAINS;domains.forEach(domain=>allowed.add(domain));
        }else if(arg.startsWith('--hostlist-domains=')){
          hadHostFilter=true;for(const raw of arg.slice(19).split(',')){const domain=raw.toLowerCase();if(SERVICE_DOMAINS.some(base=>domain===base || domain.endsWith('.'+base)))allowed.add(domain);}
        }
      }
      if(hadHostFilter && !allowed.size)continue;
      if(!hadHostFilter)SERVICE_DOMAINS.forEach(domain=>allowed.add(domain));
      body=body.filter(arg=>!/^--hostlist(?:-domains|-auto)?=/.test(arg));
      // Append before payload/desync so all TLS and QUIC operations keep a positive service filter.
      const marker=body.findIndex(arg=>/^--(?:payload|lua-desync|dpi-desync)/.test(arg));
      body.splice(marker<0?body.length:marker,0,'--hostlist-domains='+[...allowed].join(','));
    }
    scoped.push(body);
  }
  if(!scoped.length)throw new Error('В стратегии нет профилей для YouTube / Discord после ограничения области.');
  const fixedGlobals=[...new Set(globals)].map(arg=>{
    if(/^--wf-tcp(?:-out|-in)?=/.test(arg))return arg.split('=')[0]+'=80,443,2053,2083,2087,2096,8443';
    if(/^--wf-udp(?:-out|-in)?=/.test(arg))return arg.split('=')[0]+'=443,19294-19344,50000-50100';return arg;
  });
  return [...fixedGlobals,...scoped.flatMap((profile,index)=>index?['--new',...profile]:profile)];
}
module.exports={restrictToServices};

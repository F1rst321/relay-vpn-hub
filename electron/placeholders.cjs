const local=host=>/^(?:127\.|0\.0\.0\.0$|localhost$|\[?::1\]?$|\[?::\]?$)/i.test(String(host||''));
function isPlaceholder(profile){
  const outbound=profile?.outbound||{};
  return ['vless','vmess','trojan','shadowsocks'].includes(outbound.type)&&local(outbound.server)&&outbound.server_port===1;
}
function removePlaceholders(state){
  const removed=new Set(state.profiles.filter(isPlaceholder).map(p=>p.id));if(!removed.size)return 0;
  state.profiles=state.profiles.filter(p=>!removed.has(p.id));
  for(const item of state.subscriptions||[])item.profileIds=(item.profileIds||[]).filter(id=>!removed.has(id));
  if(removed.has(state.selectedId))state.selectedId=state.profiles[0]?.id||null;
  if(removed.has(state.automation?.fallbackProfileId))state.automation.fallbackProfileId=null;
  return removed.size;
}
module.exports={isPlaceholder,removePlaceholders};

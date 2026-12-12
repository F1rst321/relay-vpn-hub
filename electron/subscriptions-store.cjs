const crypto=require('node:crypto');
function rememberSubscription(state,{url,name,userAgent,profileIds}){
  state.subscriptions ||= [];
  let item=state.subscriptions.find(item=>item.url===url);
  if(!item){item={id:crypto.randomUUID(),url,name:name || 'VPN‑подписка'};state.subscriptions.push(item);}
  item.userAgent=userAgent;item.profileIds=[...new Set(profileIds)];item.updatedAt=new Date().toISOString();return item;
}
function mergeSubscriptionProfiles(state,{profiles,errors=[]},metadata){
  const existing=new Map(state.profiles.map(p=>[JSON.stringify(p.outbound),p]));let added=0;const ids=[];
  for(const profile of profiles){const key=JSON.stringify(profile.outbound);let saved=existing.get(key);if(!saved){saved=profile;state.profiles.push(saved);existing.set(key,saved);added++;}ids.push(saved.id);}
  state.selectedId ||= ids[0] || null;
  if(metadata)rememberSubscription(state,{...metadata,profileIds:ids});
  return {added,skipped:profiles.length-added,errors};
}
function publicSubscriptions(items=[]){return items.map(item=>({id:item.id,name:item.name,profileCount:item.profileIds?.length || 0,updatedAt:item.updatedAt,compatibility:item.userAgent?.startsWith('Happ/')?'Happ':'standard'}));}
module.exports={rememberSubscription,mergeSubscriptionProfiles,publicSubscriptions};

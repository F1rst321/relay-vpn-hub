const api=window.relaySite,add=document.querySelector('#site-add'),back=document.querySelector('#site-close');
function render(state){if(!state)return;document.querySelector('#site-host').textContent=state.host;document.querySelector('#site-status').textContent=state.status;add.disabled=state.busy;add.textContent=state.busy?'Добавляем…':'Добавить в Relay';}
api.subscribe(render);api.state().then(result=>{if(result.ok)render(result.value);});
add.addEventListener('click',async()=>{add.disabled=true;const result=await api.add();if(!result.ok){document.querySelector('#site-status').textContent=result.error;add.disabled=false;}});
back.addEventListener('click',()=>api.close());

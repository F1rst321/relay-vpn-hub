import * as THREE from 'three';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';

const stage=document.querySelector('#planet-stage');
if(stage)initializePlanet();
async function initializePlanet(){
  const canvas=stage.querySelector('canvas'),panel=document.querySelector('#connection-panel');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let renderer,scene,camera,model,key,fill,rim,atmosphere;
  let connection=panel.classList.contains('connected')?'connected':'disconnected';
  let pose=connection==='connected'?1:0,transition=null,frame=0,lastPaint=0,lastTick=0,idle=0;
  let visible=true,failed=false,closed=false;
  const offKey=new THREE.Color('#fff1d2'),onKey=new THREE.Color('#ffe3cf');
  const offColor=new THREE.Color('#ffffff'),onColor=new THREE.Color('#ff713d');
  const motion=()=>!reduced.matches&&!document.documentElement.classList.contains('reduce-motion');
  const active=()=>!closed&&!failed&&visible&&!document.hidden;
  function ease(t){return t<.5?4*t*t*t:1-Math.pow(-2*t+2,3)/2;}
  function render(time){
    if(!model||!renderer)return;
    if(transition){const t=motion()?Math.min(1,(time-transition.start)/2100):1;pose=THREE.MathUtils.lerp(transition.from,transition.to,ease(t));if(t===1)transition=null;}
    const dt=lastTick?Math.min((time-lastTick)/1000,.1):0;lastTick=time;
    if(connection==='connected'&&motion())idle+=dt*.012;
    model.rotation.y=-.48+pose*Math.PI*.56+idle;
    model.rotation.z=.10-pose*.07;
    if(connection==='connecting'&&motion())model.rotation.y+=Math.sin(time/1300)*.035;
    model.traverse(object=>{if(object.isMesh){object.material.color.copy(offColor).lerp(onColor,pose);}});
    key.position.set(THREE.MathUtils.lerp(-3.4,3.8,pose),3.4,4.2);
    key.color.copy(offKey).lerp(onKey,pose);key.intensity=THREE.MathUtils.lerp(3.5,4.6,pose);
    fill.intensity=THREE.MathUtils.lerp(.09,.025,pose);rim.intensity=THREE.MathUtils.lerp(.16,.3,pose);
    atmosphere.material.uniforms.blend.value=pose;
    renderer.render(scene,camera);
    stage.dataset.pose=pose.toFixed(3);
  }
  function animate(time){
    frame=0;if(!active())return;
    if(time-lastPaint>32){render(time);lastPaint=time;}
    if(motion()&&(transition||connection==='connected'||connection==='connecting'))frame=requestAnimationFrame(animate);
  }
  function wake(){
    if(!active()||!model)return;
    if(!motion()&&transition){pose=transition.to;transition=null;}
    render(performance.now());
    if(!frame&&motion()&&(transition||connection==='connected'||connection==='connecting'))frame=requestAnimationFrame(animate);
  }
  function update(event){
    const next=event.detail.connection;if(next===connection)return;
    connection=next;stage.dataset.connection=next;
    transition={from:pose,to:next==='connected'?1:0,start:performance.now()};wake();
  }
  function resize(){
    if(!renderer)return;const {width,height}=stage.getBoundingClientRect();if(!width||!height)return;
    renderer.setPixelRatio(Math.min(devicePixelRatio,1.8));renderer.setSize(width,height,false);
    const aspect=width/height;camera.left=-1.28*aspect;camera.right=1.28*aspect;camera.top=1.28;camera.bottom=-1.28;camera.updateProjectionMatrix();wake();
  }
  document.addEventListener('relay-connection',update);
  document.addEventListener('relay-appearance',wake);
  document.addEventListener('visibilitychange',wake);reduced.addEventListener('change',wake);
  const resizeObserver=new ResizeObserver(resize);resizeObserver.observe(stage);
  const intersection=new IntersectionObserver(entries=>{visible=entries[0].isIntersecting;lastTick=0;wake();});intersection.observe(stage);
  canvas.addEventListener('webglcontextlost',event=>{event.preventDefault();failed=true;stage.classList.remove('is-ready');stage.dataset.renderer='fallback';if(frame)cancelAnimationFrame(frame);frame=0;});
  canvas.addEventListener('webglcontextrestored',()=>{failed=false;stage.classList.add('is-ready');stage.dataset.renderer='webgl';wake();});
  try{
    if(!window.potok?.planetModel)throw new Error('Desktop assets unavailable');
    renderer=new THREE.WebGLRenderer({canvas,alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'low-power'});
    renderer.setClearColor(0,0);renderer.outputColorSpace=THREE.SRGBColorSpace;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.15;
    scene=new THREE.Scene();camera=new THREE.OrthographicCamera(-1.6,1.6,1.28,-1.28,.1,20);camera.position.set(0,.08,5);camera.lookAt(0,0,0);
    key=new THREE.DirectionalLight(offKey,3.5);key.position.set(-3.4,3.4,4.2);scene.add(key);
    fill=new THREE.AmbientLight('#c4cfdf',.09);scene.add(fill);
    rim=new THREE.DirectionalLight('#fba16c',.16);rim.position.set(3,1,-2);scene.add(rim);
    const asset=await window.potok.planetModel();if(!asset.ok)throw new Error('Planet asset unavailable');
    const bytes=new Uint8Array(asset.value);
    const result=await new GLTFLoader().parseAsync(bytes.buffer,'');
    if(closed)return;
    model=result.scene;model.name='Relay_Mars';
    model.traverse(object=>{if(object.isMesh){const material=object.material;material.roughness=.94;material.metalness=0;material.normalScale.set(.55,.55);material.map.anisotropy=Math.min(8,renderer.capabilities.getMaxAnisotropy());}});
    scene.add(model);
    atmosphere=new THREE.Mesh(new THREE.SphereGeometry(1.007,64,32),new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,side:THREE.BackSide,
      uniforms:{blend:{value:pose}},
      vertexShader:'varying vec3 n; varying vec3 v; void main(){vec4 p=modelViewMatrix*vec4(position,1.0);n=normalize(normalMatrix*normal);v=-p.xyz;gl_Position=projectionMatrix*p;}',
      fragmentShader:'varying vec3 n; varying vec3 v; uniform float blend; void main(){float edge=pow(1.0-abs(dot(normalize(n),normalize(v))),4.0);float sun=smoothstep(-0.2,0.8,dot(normalize(n),normalize(vec3(0.7,0.65,0.7))));vec3 color=mix(vec3(0.58,0.47,0.29),vec3(1.0,0.23,0.065),blend);gl_FragColor=vec4(color,edge*sun*mix(0.055,0.18,blend));}'
    }));scene.add(atmosphere);
    resize();stage.classList.add('is-ready');stage.dataset.renderer='webgl';stage.dataset.connection=connection;wake();
  }catch(error){
    stage.dataset.error=String(error.message||'3D asset unavailable').slice(0,200);
    failed=true;stage.dataset.renderer='fallback';stage.classList.remove('is-ready');renderer?.dispose();
  }
  addEventListener('beforeunload',()=>{
    closed=true;if(frame)cancelAnimationFrame(frame);resizeObserver.disconnect();intersection.disconnect();reduced.removeEventListener('change',wake);
    const maps=new Set();scene?.traverse(object=>{object.geometry?.dispose();if(object.material){for(const value of Object.values(object.material))if(value?.isTexture)maps.add(value);object.material.dispose();}});
    for(const map of maps){map.source?.data?.close?.();map.dispose();}renderer?.dispose();
  },{once:true});
}

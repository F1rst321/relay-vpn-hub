(function(){
const canvas=document.querySelector('#starfield'),ctx=canvas.getContext('2d');
const reduced=matchMedia('(prefers-reduced-motion: reduce)');
let width=0,height=0,frame=0,lastPaint=0;
// Fixed distribution keeps visual comparisons deterministic.
const stars=Array.from({length:85},(_,i)=>({x:((i*137.508)%997)/997,y:((i*71.37+11)%701)/701,r:i%7===0?1.1:.6,phase:i*1.7}));
function resize(){width=innerWidth;height=innerHeight;const dpr=Math.min(devicePixelRatio,2);canvas.width=width*dpr;canvas.height=height*dpr;ctx.setTransform(dpr,0,0,dpr,0,0);draw(0);}
function draw(time){ctx.clearRect(0,0,width,height);for(const star of stars){ctx.beginPath();ctx.fillStyle=`rgba(235,238,250,${.18+(.5+.5*Math.sin(time/2800+star.phase))*.34})`;ctx.arc(star.x*width,star.y*height,star.r,0,Math.PI*2);ctx.fill();}ctx.strokeStyle='rgba(225,230,245,.06)';ctx.lineWidth=.6;for(let i=0;i<stars.length-1;i+=5){const a=stars[i],b=stars[i+1];if(Math.abs(a.x-b.x)*width<190&&Math.abs(a.y-b.y)*height<160){ctx.beginPath();ctx.moveTo(a.x*width,a.y*height);ctx.lineTo(b.x*width,b.y*height);ctx.stroke();}}}
function paused(){return document.hidden||reduced.matches||document.documentElement.classList.contains('reduce-motion');}
function animate(time){if(paused()){frame=0;return;}if(time-lastPaint>65){draw(time);lastPaint=time;}frame=requestAnimationFrame(animate);}
function resume(){if(!frame&&!paused())frame=requestAnimationFrame(animate);else if(paused())draw(0);}
addEventListener('resize',resize);document.addEventListener('visibilitychange',resume);document.addEventListener('relay-appearance',resume);reduced.addEventListener('change',resume);resize();resume();

})();

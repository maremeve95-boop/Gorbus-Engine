(async function(){
const cv=document.getElementById('game'),g=cv.getContext('2d'),sfx=document.getElementById('sfx');
const level=await Lib.loadJSON('data/level1.json');const txt=await Lib.xhr('data/readme.txt');
const img=new Image();img.src='assets/sprite.png';await new Promise((r,j)=>{img.onload=r;img.onerror=()=>j(new Error('img'))});
const dyn=new Audio('assets/jump.wav');
let p={x:20,y:100,vx:0,vy:0,on:false},keys={},jumps=0;
addEventListener('keydown',e=>{keys[e.code]=true;if(e.code==='Space'&&p.on){p.vy=-6;p.on=false;jumps++;try{sfx.currentTime=0;sfx.play().catch(()=>{});}catch(e){}}});
addEventListener('keyup',e=>keys[e.code]=false);
function frame(){p.vx=(keys.ArrowRight||keys.KeyD?2:0)-(keys.ArrowLeft||keys.KeyA?2:0);p.vy+=.3;p.x=Lib.clamp(p.x+p.vx,0,384);p.y+=p.vy;p.on=false;
for(const pl of level.platforms){if(p.x+16>pl.x&&p.x<pl.x+pl.w&&p.y+16>=pl.y&&p.y+16-p.vy<=pl.y+2&&p.vy>=0){p.y=pl.y-16;p.vy=0;p.on=true;}}
if(p.y>260){p.y=0;}
g.clearRect(0,0,400,240);g.fillStyle='#6a8';level.platforms.forEach(pl=>g.fillRect(pl.x,pl.y,pl.w,8));g.drawImage(img,p.x,p.y);requestAnimationFrame(frame);}
frame();
window.__plat=()=>({x:p.x,y:p.y,on:p.on,jumps,level:level.name,readme:txt.trim(),bg:getComputedStyle(document.body).backgroundImage.slice(0,8),dynSrc:dyn.src.slice(0,5)});
console.log('nivel',level.name);
})().catch(e=>console.error('FALLO',e.message));

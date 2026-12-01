// A silkscreen-style plan of a small assembly board, drawn locally at display resolution.
export function drawBoard(canvas) {
  if(!canvas) return;
  const w=520,h=240,d=Math.min(devicePixelRatio,2);
  canvas.width=w*d; canvas.height=h*d;
  const c=canvas.getContext('2d');
  c.scale(d,d);
  c.translate(258,124); c.transform(.95,-.18,.49,.74,0,0);
  const rect=(x,y,w,h,r,fill,stroke)=>{
    c.beginPath();c.roundRect(x,y,w,h,r);
    if(fill){c.fillStyle=fill;c.fill();} if(stroke){c.strokeStyle=stroke;c.stroke();}
  };
  const path=(pts,color,width=1)=>{
    c.beginPath();pts.forEach(([x,y],i)=>i?c.lineTo(x,y):c.moveTo(x,y));c.strokeStyle=color;c.lineWidth=width;c.stroke();c.lineWidth=1;
  };
  const dot=(x,y,r,col)=>{c.beginPath();c.arc(x,y,r,0,2*Math.PI);c.fillStyle=col;c.fill();};
  for(let z=10;z>0;z-=3)rect(-173,-95+z,346,190,15,'#133d43','#43817b');
  rect(-173,-95,346,190,15,'#1b5659','#83c1ac');
  for(const x of [-157,157])for(const y of [-79,79]){dot(x,y,6,'#b4d0ae');dot(x,y,3.4,'#12343c');}
  for(let i=0;i<11;i++){
    const y=-56+i*10;
    path([[-147,y],[-113+i*2,y],[-88+i*2,y+19],[-55,y+19]],'#75a99a',1.4);
    dot(-147,y,2,'#edcd7d');
  }
  for(let i=0;i<9;i++) {
    path([[35,-37+i*9],[61+i*1.5,-37+i*9],[79+i*1.5,-55+i*9],[127,-55+i*9]],'#83b6a4',1.2);
    dot(126,-55+i*9,2.4,'#c9cba0');
  }
  for(let i=0;i<12;i++){
    for(const y of [-50,39])rect(-46+i*6.4,y,3.6,12,1,'#d6c68f');
    for(const x of [-62,27])rect(x,-35+i*6.2,12,3.5,1,'#d6c68f');
  }
  rect(-52,-40,82,80,4,'#183338','#b1c5ad'); rect(-45,-33,68,66,2,null,'#527572');dot(-37,-25,3,'#b9c8aa');
  c.fillStyle='#b9d6bc';c.font='12px monospace';c.fillText('CY–04',-32,6);
  c.font='9px monospace';c.fillText('U1',-51,-59);c.fillText('J3',109,51);c.fillText('FR–4',-136,76);
  for(let i=0;i<9;i++)rect(65+i*9,63,5.5,29,1,'#d6b973');
  for(let i=0;i<5;i++)for(let j=0;j<2;j++){const x=52+i*17,y=-82+j*10;rect(x,y,11,5,1,'#a9bdab');rect(x+3,y,5,5,0,'#314e4d');}
}

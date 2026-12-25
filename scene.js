/* The landscape is a DOM layer. The foreground is a small software 3D renderer
   with an orthographic camera, face lighting, depth sorting and ice textures.
   No WebGL, third party packages or remote textures are needed. */
(() => {
  'use strict';
  const el = s => document.querySelector(s);
  const canvas = el('#atmosphere');
  const ctx = canvas.getContext('2d',{alpha:true});
  if(!ctx) return;
  const stage = el(".stage");
  const world = el('.terrain');
  const group = el('.assembly');
  const shade = el('.shade');
  const base = el('.base');
  const reflected = el('.base i');
  const pieces = [...document.querySelectorAll('.artifact')];
  const ice = pieces[0].querySelector('img');
  const {sin,cos,PI,min,max,abs,sqrt} = Math;
  const tau = 2*PI;
  const clamp = v => min(1,max(v,0));
  function smooth(v) {v=clamp(v); return v*v*(3-2*v);}
  const mix = (a,b,t) => a+(b-a)*t;
  const slim = matchMedia('(max-aspect-ratio:9/10), (max-width:700px) and (orientation:portrait)');
  let w,h,size,originX,originY,portrait,t=0,p=0,frameId=0,lastTime=0;
  let animate=true,suspended=false,px=0,py=0,mx=0,my=0,focus=0;
  let centerX,centerY;
  let seed=148;
  function random(){seed=(seed*16807)%2147483647;return seed/2147483647}
  const flakes = Array.from({length:360}, () => [random(),random(),random(),random()*tau]);
  const dust = Array.from({length:220}, () => [random()*tau,random(),random(),random()*tau]);
  const blocks=[];
  for(let z=-1;z<2;z++) for(let y=-1;y<2;y++) for(let x=-1;x<2;x++) {
    blocks.push({x,y,z,twist:random()*tau,drift:random()+.5});
  }
  const specks = [
    [-.44,-.38,.072,.9],[-.26,-.56,.031,2.5],[.455,-.5,.049,.65],
    [.6,-.21,.083,3.2],[.51,.13,.024,2],[.38,.42,.054,4.2],
    [-.31,.45,.022,6],[-.52,.22,.062,1.8],[-.57,-.04,.021,5.3]
  ];
  const sphere = Array.from({length:1300},(_,i) => {
    const v = 1 - 2*(i+.5)/1300, r = sqrt(1-v*v);
    return [cos(2.39996323*i)*r, v, sin(2.39996323*i)*r];
  });

  // Rotate right-handed axes, using the local z component for depth.
  function axes(yaw,pitch,roll){
    const a=cos(yaw),b=sin(yaw),c=cos(pitch),d=sin(pitch),e=cos(roll),f=sin(roll);
    return [[a*e-b*d*f,a*f+b*d*e,-b*c],[-c*f,c*e,d],[b*e+a*d*f,b*f-a*d*e,a*c]];
  }
  const transform = (A,x,y,z) => [
    x*A[0][0]+y*A[1][0]+z*A[2][0],
    x*A[0][1]+y*A[1][1]+z*A[2][1],
    x*A[0][2]+y*A[1][2]+z*A[2][2]
  ];

  // Sample opaque interior material from the ice artwork for the small prisms.
  const tex = document.createElement('canvas');
  tex.width=tex.height=128;
  const tc=tex.getContext('2d');
  function material(){
    if(!ice.naturalWidth) return;
    tc.drawImage(ice,346,749,167,135,0,0,128,128);
    const gloss = tc.createLinearGradient(0,0,128,100);
    gloss.addColorStop(0,'#deefffc9');gloss.addColorStop(.28,'#6faed51c');
    gloss.addColorStop(.7,'#1f3e564a');gloss.addColorStop(1,'#bfeaff85');
    tc.fillStyle=gloss;tc.fillRect(0,0,128,128);
    request();
  }
  if(ice.complete) material(); else ice.addEventListener('load',material,{once:true});

  function cube(x,y,side,A,alpha){
    if(side<1 || alpha<.008) return;
    for(let i=0;i<3;i++) {
      const n=A[i], sign=n[2]<0?-1:1, u=A[(i+1)%3],v=A[(i+2)%3];
      if(abs(n[2])<.014) continue;
      const sx=x+side*(n[0]*sign-u[0]-v[0])/2;
      const sy=y+side*(n[1]*sign-u[1]-v[1])/2;
      ctx.save();
      ctx.transform(u[0],u[1],v[0],v[1],sx,sy);
      const light = sign*(.44*n[0]-.8*n[1]+.12*n[2]);
      ctx.globalAlpha=alpha;
      ctx.fillStyle='#0d2439';
      ctx.fillRect(0,0,side,side);
      ctx.drawImage(tex,0,0,side,side);
      ctx.fillStyle = light > 0 ? 'rgba(200,233,255,'+(light*.78)+')' : 'rgba(0,14,33,'+(-light*.8)+')';
      ctx.fillRect(0,0,side,side);
      ctx.strokeStyle='rgba(200,238,255,.85)';
      ctx.lineWidth=max(.9,side*.018);
      ctx.strokeRect(0,0,side,side);
      ctx.restore();
    }
  }
  const glow=document.createElement('canvas');
  glow.width=glow.height=128;
  const gc=glow.getContext('2d');
  const halo=gc.createRadialGradient(64,64,0,64,64,64);
  halo.addColorStop(0,'#f4fcff');halo.addColorStop(.07,'#d3f0ffbd');
  halo.addColorStop(.3,'#89d7ff50');halo.addColorStop(1,'#80d7ff00');
  gc.fillStyle=halo;gc.fillRect(0,0,128,128);
  function shine(x,y,r,a){
    if(a<.01) return;
    ctx.globalAlpha=clamp(a);ctx.drawImage(glow,x-r,y-r,r*2,r*2);ctx.globalAlpha=1;
  }
  function line(a,b,color,width) {
    ctx.beginPath();ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);
    ctx.strokeStyle=color;ctx.lineWidth=width;ctx.stroke();
  }

  // An exploded 3×3×3 assembly between chapters, reassembled at Contact.
  function lattice(alpha,spread,angle) {
    if(alpha<.008) return;
    const orientation=axes(angle,-.38+.09*sin(t*.5)+py*.18,-.18+spread*.55);
    const pile=blocks.map((b,i) => {
      const scale=size*(.176 + spread*.43*b.drift);
      const pos=transform(orientation,b.x*scale,b.y*scale,b.z*scale);
      const orientation2 = spread<.01?orientation:axes(angle+spread*b.twist,-.38+py*.18+spread*b.drift*3,-.18+spread*b.twist);
      return [pos[0],pos[1],pos[2],orientation2,i];
    }).sort((a,b)=>a[2]-b[2]);
    ctx.save();
    for(const [x,y,z,rotation,i] of pile){
      const k=1+z/size*.16;
      const side=size*(.155-.091*spread)*k;
      const a=alpha*clamp(1+z/size*.6);
      cube(x*k,y*k,side,rotation,a);
      if(i%3===0 && z>0) shine(x*k-side*.38,y*k-side*.38,side*.35,a*.75);
    }
    ctx.restore();
  }

  function globe(opacity){
    if(opacity<.01) return;
    const A=axes(t*.13+px*.37,-.23+py*.2,.2);
    const radius=size*.423;
    ctx.save();
    ctx.globalAlpha=opacity;
    const g=ctx.createRadialGradient(-radius*.3,radius*.4,0,0,0,radius);
    g.addColorStop(0,'#041224db');g.addColorStop(.86,'#09233cd6');g.addColorStop(1,'#67afdaaa');
    ctx.fillStyle=g;
    ctx.beginPath();ctx.arc(0,0,radius,0,tau);ctx.fill();
    ctx.strokeStyle='#e6fbff';ctx.lineWidth=1;ctx.stroke();
    const nodes=[];
    ctx.fillStyle='#e2f8ff';
    for(let i=0;i<sphere.length;i++){
      const [x,y,z]=transform(A,...sphere[i]);
      const a=(z+1)*.5;
      const s=.35+a*size*.0028;
      ctx.globalAlpha=opacity*(.15+a*.85);
      ctx.fillRect(x*radius,y*radius,s,s);
      if(i<61){
        const v=1-2*(i+.5)/61, r=sqrt(1-v*v);
        const point=transform(A,cos(2.39996323*i)*r,v,sin(2.39996323*i)*r);
        nodes.push([point[0]*radius,point[1]*radius,point[2]]);
      }
    }
    for(let i=0;i<nodes.length;i++){
      const a=nodes[i];
      for(let j=0;j<i;j++) {
        const b=nodes[j];
        const dist=Math.hypot(a[0]-b[0],a[1]-b[1],radius*(a[2]-b[2]))/radius;
        if(dist>.67)continue;
        ctx.globalAlpha=opacity*(.12+clamp(a[2]+.15)*.77);
        line(a,b,'#b9eaff',.8);
      }
      shine(a[0],a[1],size*.028,opacity*(.5+.5*a[2]));
    }
    ctx.restore();
  }

  // A faceted octahedral crystal and orbiting belt of ice.
  function crystal(alpha){
    if(alpha<.01)return;
    const A=axes(t*.32+px*.55,-.23+py*.12,.18);
    const vertices=[[0,-.49,0],[0,.49,0],[.32,0,0],[0,0,.32],[-.32,0,0],[0,0,-.32]].map(v=>transform(A,...v.map(n=>n*size)));
    const faces=[];
    for(let i=0;i<4;i++)for(let j=0;j<2;j++){
      const a=vertices[j],b=vertices[i+2],c=vertices[(i+1)%4+2];
      faces.push({a,b,c,z:a[2]+b[2]+c[2],j});
    }
    for(const {a,b,c,z,j} of faces.sort((a,b)=>a.z-b.z)){
      ctx.save();ctx.globalAlpha=alpha;
      ctx.beginPath();ctx.moveTo(...a.slice(0,2));ctx.lineTo(...b.slice(0,2));ctx.lineTo(...c.slice(0,2));ctx.closePath();
      ctx.save();ctx.clip();
      ctx.transform((b[0]-a[0])/128,(b[1]-a[1])/128,(c[0]-a[0])/128,(c[1]-a[1])/128,a[0],a[1]);
      ctx.globalAlpha=alpha*.87;ctx.drawImage(tex,0,0);
      ctx.restore();
      const g=ctx.createLinearGradient(a[0],a[1],c[0],c[1]);
      g.addColorStop(0,'#f3feffdf');g.addColorStop(.28,j?'#2045667d':'#c6ebffa1');
      g.addColorStop(.74,z>size*.3?'#051426ad':'#c4edff90');g.addColorStop(1,'#6baad7a3');
      ctx.fillStyle=g;ctx.fill();
      ctx.strokeStyle='#d4f4ff';ctx.lineWidth=1.2;ctx.stroke();
      ctx.restore();
    }
    for(let k=0;k<24;k++){
      const a=t*.25+k*tau/24;
      const point=transform(A,cos(a)*size*.46,0,sin(a)*size*.46);
      if(abs(point[0])<.3*size&&point[2]<0)continue;
      cube(point[0],point[1],size*.031,axes(a,t*.4,.2),alpha);
    }
    vertices.forEach(v=>shine(v[0],v[1],size*.085,alpha*.95));
  }

  function snow(blast){
    const count=portrait?140:min(360,Math.floor(w*h/4200));
    ctx.fillStyle='#e0f3ff';
    for(let i=0;i<count;i++){
      const [a,b,d,k]=flakes[i];
      const z=.3+d*d*1.7;
      const x=((a+t*.007*z + sin(k+t*.36)*.012)%1)*w-px*z*9;
      const y=((b+t*.019*z)%1)*h-py*z*9;
      const length=z*(1+blast*10);
      ctx.globalAlpha=.15+d*.44;
      if(d>.9) shine(x,y,3*d,.4);
      else ctx.fillRect(x,y,z,length);
    }
    ctx.globalAlpha=1;
  }
  function request(){if(!frameId && !document.hidden && !suspended)frameId=requestAnimationFrame(draw)}
  function draw(now){
    frameId=0;
    if(!w || !h)return;
    const dt=min(.06,(now-lastTime)*.001);
    lastTime=now;
    const lag=1-Math.exp(-dt*5);
    if(animate){
      t+=dt;
      px+=(mx-px)*lag;py+=(my-py)*lag;
    } else{px=py=focus=0;}
    const chapter=Math.round(p), local=p-chapter, out=abs(local)*2;
    const flight=smooth(out);
    const side=(1-cos(PI*p))*.5;
    const altY=originY + (animate?sin(t*.91)*min(8,size*.017):0);
    centerX=mix(originX,w-originX,side) + px*size*.026;
    if(!portrait) centerX+=side*(-w*.027) + max(0,1-abs(p-4))*w*.018;
    centerY=altY+py*size*.028;
    const near = Math.hypot((mx+1)*w/2-centerX,(my+1)*h/2-centerY)<size*.54;
    if(animate) focus+=((near&&mx!==0?1:0)-focus)*lag;
    const x=centerX-originX,y=centerY-originY;
    const bgZoom=1+flight*.16+side*.06;
    world.style.transform='translate3d('+(-px*9-side*w*.018)+'px,'+(-py*8)+'px,0) scale('+bgZoom+')';
    shade.style.opacity=side;
    stage.style.setProperty("--contrast",String(max(0,1-abs(p-4))));
    const visible=1-smooth((out-.1)/.75);
    group.style.transform='translate3d(calc(-50% + '+x+'px),calc(-50% + '+y+'px),0)';
    base.style.transform='translate3d(calc(-50% + '+x+'px),-50%,0) scale('+(1-.12*flight)+')';
    base.style.opacity=visible;
    const mirror=chapter<3?pieces[chapter].firstElementChild.getAttribute('src'):'';
    if(reflected.dataset.mirror!==mirror){
      reflected.dataset.mirror=mirror;
      reflected.style.backgroundImage=mirror?'url('+mirror+')':'none';
    }
    pieces.forEach((s,i)=>{
      const opacity=chapter===i?visible:0;
      s.style.opacity=opacity;
      if(opacity>0) {
        const angle=[-12,5,-6][i] + 1.65*sin(.48*t) + local*28+px*2.4;
        const scale=1+flight*.25+focus*.04;
        s.style.transform='rotate('+angle+'deg) scale('+scale+')';
      }
    });
    ctx.clearRect(0,0,w,h);
    ctx.save();
    ctx.translate(centerX,centerY);
    globe(chapter===3?visible:0);
    crystal(chapter===4?visible:0);
    if(chapter===5) lattice(1,flight*.9+.055+focus*.3,t*.24+px*.6+.55+local*3);
    else if(out>.07) lattice((1-visible)*.95,flight*.91,t*.08+.65+p*2);
    if(chapter===1)shine(size*.135,0,size*.17,visible*(.58+sin(t*1.4)*.2));
    if(chapter===0){
      shine(-.075*size,.05*size,.19*size,visible*(.56+focus*.4));
      shine(.085*size,-.23*size,.135*size,visible*(.44+.2*sin(t)));
    }
    for(const [dx,dy,s,k] of specks){
      const dist=1+focus*.106+flight*.85;
      const outward=side>.5?dx<0:dx>0;
      const clearance=portrait||outward?1:.84;
      const q=size*(dx*dist*clearance+.022*sin(t*.46+k))+px*size*s;
      const r=size*(dy*dist+.034*sin(t*.69+2*k))+py*size*s;
      const length=s*size*.86;
      const clearanceFactor=portrait||outward ? 1 : smooth((abs(centerX+q-w*.5)-length*.55)/(w*.045));
      if(clearanceFactor<=0)continue;
      cube(q,r,length,axes(k+t*.24+px*.35,1+k+t*.17,k+t*.13),.91*clearanceFactor);
      shine(q-length*.5,r-length*.45,length*.65,.8*clearanceFactor);
    }
    ctx.fillStyle='#e8faff';
    for(const [a,b,d,phase] of dust){
      const radius=(.33+b*.36+flight*.58)*size;
      const angle=a+.025*t*(1+d);
      const q=cos(angle)*radius+px*9*d;
      const r=sin(angle)*radius*.92+sin(t*.4+phase)*d*15;
      const f=clamp(.35+.55*sin(t+phase)+flight);
      const length=.7+d*1.6;
      ctx.globalAlpha=f;
      ctx.fillRect(q,r,length,length);
      if(d>.89)shine(q,r,5.5,f);
    }
    ctx.restore();
    snow(flight);
    if(animate)request();
  }
  function resize(){
    w=canvas.clientWidth; h=canvas.clientHeight;
    const ratio=min(1.75, window.devicePixelRatio||1,2200/max(w,h));
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    ctx.setTransform(ratio,0,0,ratio,0,0);
    originX=group.offsetLeft;originY=group.offsetTop;size=group.offsetWidth;
    portrait=slim.matches;
    request();
  }
  addEventListener('pointermove', e=>{
    if(e.pointerType==='touch'||!animate||suspended)return;
    mx=(e.clientX/w-.5)*2;my=(e.clientY/h-.5)*2;
  },{passive:true});
  document.documentElement.addEventListener('pointerleave',()=>{mx=my=0;});
  document.addEventListener('visibilitychange',()=>{lastTime=performance.now();if(!document.hidden)request();});
  window.portfolioScene={
    resize, progress(value){p=value;request();},
    motion(enabled){animate=enabled;mx=my=0;request();},
    suspend(state){suspended=state;mx=my=0;if(!state)request();}
  };
  resize();
})();

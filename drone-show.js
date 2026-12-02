(() => {
"use strict";

// The show is rendered entirely on one canvas. Photo pixels are read locally.
const canvas = document.getElementById("show");
const ctx = canvas.getContext("2d", { alpha: false });
const welcome = document.getElementById("welcome");
const nameInput = document.getElementById("welcome-name");
const fileInput = document.getElementById("file-input");
const controls = document.getElementById("controls");
const soundButton = document.getElementById("sound-button");
const TAU = Math.PI * 2;
const clamp = (v,a,b) => Math.max(a,Math.min(b,v));
const lerp = (a,b,t) => a+(b-a)*t;
const smooth = x => { x=clamp(x,0,1); return x*x*(3-2*x); };
const smoother = x => { x=clamp(x,0,1); return x*x*x*(x*(x*6-15)+10); };
const rand = (a,b) => a+Math.random()*(b-a);
let W=innerWidth,H=innerHeight,DPR=1, horizon=H*.965, skyline=null;
let photo=null, portrait=null, drones=[], name="", startTime=performance.now(), pausedAt=0;
let showTime=0, lastFrame=performance.now(), lastPointer=performance.now(), fireworks=[], rockets=[];
let audioCtx=null, master=null, noiseBuffer=null, soundOn=false, initialized=false;
let resizeTimer=0, welcomeMode=true, dropped=false;
const storedName = localStorage.getItem("drone-show-name") || "DILSHAN";
name = storedName.slice(0,24).toUpperCase();
nameInput.value = storedName;
soundOn = localStorage.getItem("drone-show-sound")==="on";

function resize(){
  W=innerWidth; H=innerHeight; DPR=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(W*DPR); canvas.height=Math.round(H*DPR);
  canvas.style.width=W+"px"; canvas.style.height=H+"px";
  ctx.setTransform(DPR,0,0,DPR,0,0);
  horizon=H*.965; buildSkyline();
  if(photo) buildPortrait();
}
window.addEventListener("resize",()=>{clearTimeout(resizeTimer);resizeTimer=setTimeout(resize,100);});

function buildSkyline(){
  skyline=document.createElement("canvas"); skyline.width=Math.ceil(W); skyline.height=Math.ceil(H);
  const s=skyline.getContext("2d");
  const glow=s.createLinearGradient(0,H*.8,0,horizon);
  glow.addColorStop(0,"rgba(70,35,90,0)"); glow.addColorStop(1,"rgba(90,45,80,.45)");
  s.fillStyle=glow;s.fillRect(0,H*.8,W,H*.2);
  const factor=clamp(W/1100,.45,1); let x=0;
  while(x<W){
    const bw=(18+Math.random()*55)*factor;
    const bh=H*(.03+Math.random()*Math.random()*(W>H?.10:.07));
    const y=horizon-bh;
    s.fillStyle="#030306";s.fillRect(x,y,bw,bh);
    if(Math.random()<.12){s.fillRect(x+bw*.55,y-H*.025,2,H*.025);}
    for(let wx=x+4;wx<x+bw-2;wx+=6){
      for(let wy=y+5;wy<horizon-2;wy+=7){
        if(Math.random()<.06){s.fillStyle=`rgba(255,${Math.round(rand(190,240))},120,${rand(.25,.6)})`;s.fillRect(wx,wy,2,2);}
      }
    }
    x+=bw;
  }
  s.fillStyle="#000";s.fillRect(0,horizon,W,H-horizon);
}

function imageFromSource(src){
  return new Promise((resolve,reject)=>{
    const im=new Image(); im.onload=()=>resolve(im); im.onerror=reject; im.src=src;
  });
}
async function setPhoto(src){
  try{
    const im=await imageFromSource(src);
    photo=im; welcome.classList.add("hidden"); welcomeMode=false;
    startTime=performance.now(); fireworks=[]; rockets=[]; buildPortrait();
    controls.classList.add("visible");
  }catch(e){console.warn("Could not load that photo.",e);}
}
function photoCanvas(im, maxWidth=360, crop=null){
  const ratio=Math.min(1,maxWidth/im.width);
  const sw=crop?crop.w:im.width, sh=crop?crop.h:im.height;
  const c=document.createElement("canvas"); c.width=Math.max(1,Math.round(sw*ratio));c.height=Math.max(1,Math.round(sh*ratio));
  const g=c.getContext("2d",{willReadFrequently:true});
  if(crop)g.drawImage(im,crop.x,crop.y,crop.w,crop.h,0,0,c.width,c.height);
  else g.drawImage(im,0,0,c.width,c.height);
  return {canvas:c,ctx:g,w:c.width,h:c.height,data:g.getImageData(0,0,c.width,c.height)};
}
function percentile(a,p){
  if(!a.length)return 0; const b=a.slice().sort((x,y)=>x-y);return b[Math.floor((b.length-1)*p)];
}
function kmeans(samples,k=4,iters=10){
  if(!samples.length)return [];
  const centers=[];
  for(let i=0;i<k;i++)centers.push(samples[Math.floor(i*samples.length/k)].slice());
  for(let it=0;it<iters;it++){
    const sums=Array.from({length:k},()=>[0,0,0,0]),counts=Array(k).fill(0);
    for(const p of samples){let bi=0,bd=1e9;for(let j=0;j<k;j++){const d=(p[0]-centers[j][0])**2+(p[1]-centers[j][1])**2+(p[2]-centers[j][2])**2;if(d<bd){bd=d;bi=j;}}
      sums[bi][0]+=p[0];sums[bi][1]+=p[1];sums[bi][2]+=p[2];counts[bi]++;}
    for(let j=0;j<k;j++)if(counts[j])centers[j]=[sums[j][0]/counts[j],sums[j][1]/counts[j],sums[j][2]/counts[j]];
  }
  const counts=Array(k).fill(0);
  for(const p of samples){let bi=0,bd=1e9;for(let j=0;j<k;j++){const d=(p[0]-centers[j][0])**2+(p[1]-centers[j][1])**2+(p[2]-centers[j][2])**2;if(d<bd){bd=d;bi=j;}}counts[bi]++;}
  return centers.filter((c,i)=>counts[i]>=samples.length*.1);
}
function analyse(im,crop=null,secondPass=false){
  const p=photoCanvas(im,360,crop),{w,h,data}=p,px=data.data;
  const samples=[];
  // Learn background from the top three rows and the upper outer columns.
  for(let y=0;y<Math.min(3,h);y++)for(let x=0;x<w;x++){let i=(y*w+x)*4;samples.push([px[i],px[i+1],px[i+2]]);}
  for(let y=0;y<h*.62;y++)for(const x of [0,1,2,w-3,w-2,w-1])if(x>=0&&x<w){let i=(Math.floor(y)*w+x)*4;samples.push([px[i],px[i+1],px[i+2]]);}
  const clusters=kmeans(samples,4,10);
  const distances=new Float32Array(w*h),bgMask=new Uint8Array(w*h),distSamples=[];
  for(let i=0;i<w*h;i++){
    const q=i*4;let d=1e9;
    for(const c of clusters){const dd=Math.hypot(px[q]-c[0],px[q+1]-c[1],px[q+2]-c[2]);if(dd<d)d=dd;}
    distances[i]=d;distSamples.push(d);
  }
  const spread=percentile(distSamples,.85),tol=clamp(spread*1.6+16,24,72);
  const protect=(x,y,scale=1)=>{const cx=w*.5,cy=h*.42,rx=w*.13*scale,ry=h*.18*scale;return ((x-cx)/rx)**2+((y-cy)/ry)**2<1;};
  const allowed=new Uint8Array(w*h);
  for(let i=0;i<w*h;i++)allowed[i]=(px[i*4+3]>=128&&distances[i]>=tol)?1:0;
  // Flood-fill background from every edge; do not cross the protected head oval.
  const seen=new Uint8Array(w*h),queue=new Int32Array(w*h);let head=0,tail=0;
  const push=(x,y)=>{if(x<0||y<0||x>=w||y>=h)return;const i=y*w+x;if(seen[i]||!px[i*4+3]||distances[i]>=tol||protect(x,y,secondPass?1.2:1))return;seen[i]=1;queue[tail++]=i;};
  for(let x=0;x<w;x++){push(x,0);push(x,h-1);}for(let y=0;y<h;y++){push(0,y);push(w-1,y);}
  while(head<tail){const i=queue[head++],x=i%w,y=(i/w)|0;push(x-1,y);push(x+1,y);push(x,y-1);push(x,y+1);}
  const subject=new Uint8Array(w*h);for(let i=0;i<w*h;i++)subject[i]=seen[i]?0:allowed[i];
  // Keep only the largest connected foreground component.
  const visited=new Uint8Array(w*h);let largest=[];
  for(let i=0;i<w*h;i++)if(subject[i]&&!visited[i]){
    const q=[i],blob=[];visited[i]=1;
    for(let z=0;z<q.length;z++){const n=q[z],x=n%w,y=(n/w)|0;blob.push(n);
      for(const ni of [n-1,n+1,n-w,n+w]){if(ni<0||ni>=w*h||visited[ni]||!subject[ni])continue;
        if((ni===n-1&&x===0)||(ni===n+1&&x===w-1))continue;visited[ni]=1;q.push(ni);}
    }if(blob.length>largest.length)largest=blob;
  }
  const ratio=largest.length/(w*h),fallback=ratio<.05||ratio>.92;
  const mask=new Uint8Array(w*h);
  if(!fallback)for(const i of largest)mask[i]=1;
  else{
    // Soft head-and-shoulders fallback when background separation is unreliable.
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const dx=(x-w*.5)/(w*.37),dy=(y-h*.39)/(h*.53);
      if(dx*dx+dy*dy<1&&y<h*.99)mask[y*w+x]=1;
    }
  }
  // Detect skin using the requested YCbCr test.
  const skin=new Uint8Array(w*h),skinBright=[],allBright=[],upperBright=[];
  let chroma=0;
  for(let i=0;i<w*h;i++)if(mask[i]){
    const q=i*4,r=px[q],g=px[q+1],b=px[q+2],Y=.299*r+.587*g+.114*b,Cb=128-.1687*r-.3313*g+.5*b,Cr=128+.5*r-.4187*g-.0813*b;
    chroma+=Math.max(r,g,b)-Math.min(r,g,b);allBright.push(Y);if(i/w<h*.7)upperBright.push(Y);
    if(Y>30&&Cr>136&&Cr<178&&Cb>80&&Cb<132&&r>b){skin[i]=1;skinBright.push(Y);}
  }
  const meanChroma=allBright.length?chroma/allBright.length:0;
  if(meanChroma<16){const threshold=percentile(upperBright,.62);for(let i=0;i<w*h;i++)if(mask[i]&&i/w<h*.7){const q=i*4;const Y=.299*px[q]+.587*px[q+1]+.114*px[q+2];skin[i]=Y>=threshold?1:0;}}
  else{
    const threshold=.55*percentile(skinBright,.9);
    for(let i=0;i<w*h;i++)if(skin[i]){const q=i*4,Y=.299*px[q]+.587*px[q+1]+.114*px[q+2];if(Y<threshold)skin[i]=0;}
  }
  // Find connected skin blobs and score likely face regions.
  const blobSeen=new Uint8Array(w*h),minBlob=Math.max(30,w*h*.0004);let best=null,bestScore=-1;
  for(let i=0;i<w*h;i++)if(skin[i]&&!blobSeen[i]){
    const q=[i],pts=[];blobSeen[i]=1;let minX=w,maxX=0,minY=h,maxY=0;
    for(let z=0;z<q.length;z++){const n=q[z],x=n%w,y=(n/w)|0;pts.push(n);minX=Math.min(minX,x);maxX=Math.max(maxX,x);minY=Math.min(minY,y);maxY=Math.max(maxY,y);
      for(const ni of [n-1,n+1,n-w,n+w]){if(ni<0||ni>=w*h||blobSeen[ni]||!skin[ni])continue;const nx=ni%w;if(Math.abs(nx-x)>1)continue;blobSeen[ni]=1;q.push(ni);}}
    if(pts.length<minBlob)continue;
    const bw=maxX-minX+1,bh=maxY-minY+1,aspect=bh/bw,fill=pts.length/(bw*bh);
    const shape=(aspect>=.7&&aspect<=3?1:.35)*(fill>.4?1:fill>.25?.6:.3);
    const edge=(minX===0||minY===0||maxX===w-1||maxY===h-1)?.12:1;
    const large=pts.length>w*h*.25?.1:1, cx=(minX+maxX)/2,cy=(minY+maxY)/2;
    const central=1-Math.min(1,Math.abs(cx-w*.5)/(w*.5))*.55;
    const top=1-Math.min(1,Math.abs(minY-h*.3)/(h*.7))*.45;
    const score=Math.sqrt(pts.length)*shape*edge*large*central*top;
    if(score>bestScore){bestScore=score;best={pts,minX,maxX,minY,maxY};}
  }
  let face;
  if(best){
    const rows=[];
    const yEnd=best.minY+Math.max(1,Math.floor((best.maxY-best.minY+1)*.45));
    for(let y=best.minY;y<=yEnd;y++){let lo=w,hi=-1;for(let x=best.minX;x<=best.maxX;x++)if(skin[y*w+x]){lo=Math.min(lo,x);hi=Math.max(hi,x);}if(hi>=lo)rows.push(hi-lo+1);}
    const fw=Math.max(8,percentile(rows,.7)||((best.maxX-best.minX+1)*.65)),fh=fw*1.32;
    const fcX=(best.minX+best.maxX)/2,top=best.minY-fw*.08;
    face={x:fcX-fw*.53,y:top,w:fw*1.06,h:fh*1.06,cx:fcX,cy:top+fh*.53};
  }else{
    face={x:w*.28,y:h*.08,w:w*.44,h:h*.58,cx:w*.5,cy:h*.37};
  }
  // Re-crop a small person once, using the original image.
  if(!secondPass&&(face.h<h*.24||face.w<w*.26)){
    const scaleX=im.width/w,scaleY=im.height/h;
    const fw=face.w*scaleX,fh=face.h*scaleY;
    const cw=Math.min(im.width,fw*3.6),ch=Math.min(im.height,fh*3.3);
    const cx=face.cx*scaleX,cy=face.cy*scaleY;
    const crop2={x:clamp(cx-cw/2,0,im.width-cw),y:clamp(cy-fh*.75,0,im.height-ch),w:cw,h:ch};
    return analyse(im,crop2,true);
  }
  // Exposure normalization inside the detected subject.
  const lums=[];for(let i=0;i<w*h;i++)if(mask[i]){const q=i*4;lums.push(.299*px[q]+.587*px[q+1]+.114*px[q+2]);}
  const lo=percentile(lums,.02),hi=percentile(lums,.985),faceLums=[];
  for(let y=Math.max(0,Math.floor(face.y));y<Math.min(h,face.y+face.h);y++)for(let x=Math.max(0,Math.floor(face.x));x<Math.min(w,face.x+face.w);x++){const i=y*w+x;if(mask[i]){const q=i*4;faceLums.push(.299*px[q]+.587*px[q+1]+.114*px[q+2]);}}
  const face60=percentile(faceLums,.6)||120;
  const normalized=new Uint8ClampedArray(px.length);
  const baseGamma=Math.log(.66)/Math.log(clamp((face60-lo)/Math.max(1,hi-lo),.01,.99));
  for(let i=0;i<w*h;i++){
    const q=i*4,L=.299*px[q]+.587*px[q+1]+.114*px[q+2],stretched=clamp((L-lo)/Math.max(1,hi-lo),0,1),newL=Math.pow(stretched,clamp(baseGamma,.35,2.8))*255;
    const factor=L>1?newL/L:0;normalized[q]=clamp(px[q]*factor,0,255);normalized[q+1]=clamp(px[q+1]*factor,0,255);normalized[q+2]=clamp(px[q+2]*factor,0,255);normalized[q+3]=mask[i]?255:0;
  }
  const centre=[];for(let y=Math.floor(face.y+face.h*.25);y<face.y+face.h*.75;y++)for(let x=Math.floor(face.x+face.w*.25);x<face.x+face.w*.75;x++){if(x>=0&&x<w&&y>=0&&y<h&&mask[y*w+x]){const q=(y*w+x)*4;centre.push([normalized[q],normalized[q+1],normalized[q+2]]);}}
  const avg=[0,1,2].map(c=>centre.length?centre.reduce((s,v)=>s+v[c],0)/centre.length:150);
  const skinMap=new Uint8Array(w*h),faceBrightness=Math.max(.3,face60/255);
  for(let i=0;i<w*h;i++)if(mask[i]){const q=i*4,r=normalized[q],g=normalized[q+1],b=normalized[q+2],L=(.299*r+.587*g+.114*b)/255;
    if(Math.hypot(r-avg[0],g-avg[1],b-avg[2])<62&&L>faceBrightness*.6)skinMap[i]=1;}
  // Round the lower edge into a natural bust contour.
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const dx=(x-face.cx)/(Math.max(1,face.w/2));if(y>h*.985-h*.06*dx*dx)mask[y*w+x]=0;}
  return {canvas:p.canvas,w,h,rgba:normalized,mask,skin:skinMap,face,faceL:faceBrightness,avg};
}

function averagePatch(a,x,y,rad){
  const {w,h,rgba,mask}=a;let r=0,g=0,b=0,n=0,skinN=0,dark=0;
  const x0=Math.max(0,Math.floor(x-rad)),x1=Math.min(w-1,Math.ceil(x+rad)),y0=Math.max(0,Math.floor(y-rad)),y1=Math.min(h-1,Math.ceil(y+rad));
  for(let yy=y0;yy<=y1;yy++)for(let xx=x0;xx<=x1;xx++){const i=yy*w+xx,q=i*4;if(mask[i]){r+=rgba[q];g+=rgba[q+1];b+=rgba[q+2];n++;if(a.skin[i])skinN++;if((.299*rgba[q]+.587*rgba[q+1]+.114*rgba[q+2])/255<a.faceL*.38)dark++;}}
  return {rgb:n?[r/n,g/n,b/n]:[130,130,130],skinRatio:n?skinN/n:0,darkRatio:n?dark/n:0,n};
}
function vivid(rgb,L,isLine){
  let [r,g,b]=rgb;r=r*1.35+30;g=g*1.35+20;b=b*1.35+25;
  const m=(r+g+b)/3;r=Math.max(0,m+(r-m)*1.45);g=Math.max(0,m+(g-m)*1.45);b=Math.max(0,m+(b-m)*1.45);
  const mx=Math.max(r,g,b,1);r=r/mx*255;g=g/mx*255;b=b/mx*255;
  const v=isLine?.62:Math.min(1,.5+.7*Math.pow(L,.9));
  return [Math.round(r*v*(isLine?1:1)),Math.round(g*v*(isLine?1:1)),Math.round(b*v*(isLine?1:1))].map((c,i)=>isLine?Math.round(c*.62+255*.3):c);
}
function buildPortrait(){
  const a=analyse(photo);portrait=a;drones=[];
  const nameH=name?Math.min(H*.06,W*.1):0,gap=name?H*.02:0,room=horizon-H*(W>H?.14:.11);
  const skinArea=a.mask.reduce((s,v,i)=>s+(v&&(a.skin[i]||insideFace(i%a.w,Math.floor(i/a.w),a.face))?1:0),0);
  const scale=Math.min(W*.9/a.w,(room-nameH-gap)/a.h);
  const pw=a.w*scale,ph=a.h*scale;
  let spare=room-ph-gap-nameH,top=W>H?spare-H*.04:spare*.45;top=Math.max(H*.025,top);
  const left=(W-pw)/2, fontH=nameH, blockH=ph+gap+fontH;
  const face=a.face;
  const sp=Math.max(5,Math.sqrt(Math.max(1,skinArea*scale*scale)/(2400*.62*clamp(pw/900,.6,1))));
  const rad=Math.max(1,Math.round(sp/scale*.4));
  const spatial=new Map(),cell=sp*.62;
  const add=(x,y,type,colour,L=1,extra={})=>{
    const gx=Math.floor(x/cell),gy=Math.floor(y/cell);
    for(let yy=gy-2;yy<=gy+2;yy++)for(let xx=gx-2;xx<=gx+2;xx++){const arr=spatial.get(xx+","+yy)||[];for(const d of arr)if(Math.hypot(d.x-x,d.y-y)<(type==="skin"?.62:.92)*sp)return;}
    const d={x,y,type,colour,L,sp,rad,...extra};drones.push(d);const k=gx+","+gy;if(!spatial.has(k))spatial.set(k,[]);spatial.get(k).push(d);
  };
  const colourAt=(x,y)=>{const p=averagePatch(a,x,y,rad),L=(.299*p.rgb[0]+.587*p.rgb[1]+.114*p.rgb[2])/255;return {p,L};};
  // Trace the subject boundary and sample colours slightly inside it.
  const edgePts=[];
  for(let y=1;y<a.h-1;y++)for(let x=1;x<a.w-1;x++){const i=y*a.w+x;if(!a.mask[i])continue;
    if(!a.mask[i-1]||!a.mask[i+1]||!a.mask[i-a.w]||!a.mask[i+a.w])edgePts.push([x,y]);}
  const edgeStep=Math.max(1,sp/scale*.92);
  for(let i=0;i<edgePts.length;i+=Math.max(1,Math.floor(edgeStep))){const [x,y]=edgePts[i];let cx=x-face.cx,cy=y-face.cy,len=Math.hypot(cx,cy)||1;
    const ix=clamp(x-cx/len*rad*2.2,0,a.w-1),iy=clamp(y-cy/len*rad*2.2,0,a.h-1),{p,L}=colourAt(ix,iy);
    add(left+x*scale,top+y*scale,"edge",vivid(p.rgb,L,false),L);}
  // Hex-grid skin and face fill; face is represented by crisp drone points.
  const step=sp/scale*.866,stepX=sp/scale;
  for(let y=0,row=0;y<a.h;y+=step,row++)for(let x=(row%2)*stepX*.5;x<a.w;x+=stepX){
    const i=Math.floor(y)*a.w+Math.floor(x);if(i<0||i>=a.w*a.h||!a.mask[i])continue;
    const inFace=insideFace(x,y,face),p=averagePatch(a,x,y,rad);
    if(!(inFace||p.skinRatio>.5))continue;
    const L=(.299*p.rgb[0]+.587*p.rgb[1]+.114*p.rgb[2])/255;
    if(inFace){
      const local=localBrightness(a,x,y),hsv=hueSat(p.rgb);
      const lips=(hsv.h<15||hsv.h>335)&&hsv.s>.3;
      if((p.darkRatio>.30||L<a.faceL*.6||L<local*.8)&&!lips)continue;
    }
    add(left+x*scale,top+y*scale,"skin",vivid(p.rgb,L,false),L,{photoX:x,photoY:y});
  }
  // A blurred luminance gradient selects hair and clothing contours, never solid fills.
  const lum=new Float32Array(a.w*a.h);
  for(let i=0;i<lum.length;i++){const q=i*4;lum[i]=(.299*a.rgba[q]+.587*a.rgba[q+1]+.114*a.rgba[q+2])/255;}
  const blur=(x,y)=>{let v=0,n=0;for(let yy=-1;yy<=1;yy++)for(let xx=-1;xx<=1;xx++){const X=clamp(x+xx,0,a.w-1),Y=clamp(y+yy,0,a.h-1);v+=lum[Y*a.w+X];n++;}return v/n;};
  const edges=[];
  for(let y=2;y<a.h-2;y+=1)for(let x=2;x<a.w-2;x+=1){const i=y*a.w+x;if(!a.mask[i]||a.skin[i]||insideFace(x,y,face))continue;
    const gx=blur(x+1,y)-blur(x-1,y),gy=blur(x,y+1)-blur(x,y-1),mag=Math.hypot(gx,gy);if(mag>0)edges.push({x,y,mag});}
  edges.sort((a,b)=>b.mag-a.mag);const cutoff=edges[Math.floor(edges.length*.38)]?.mag||0;
  for(const e of edges){if(e.mag<cutoff)break;const {p,L}=colourAt(e.x,e.y);add(left+e.x*scale,top+e.y*scale,"line",vivid(p.rgb,L,true),L,{photoX:e.x,photoY:e.y});}
  // Keep layout information for the globe and subtle breathing animation.
  portrait.layout={left,top,pw,ph,scale,sp,nameH,gap,blockH,faceScreen:{x:left+face.x*scale,y:top+face.y*scale,w:face.w*scale,h:face.h*scale}};
  assignGlobePoints();
  createLaunchSpots();
}
function insideFace(x,y,f){return x>=f.x&&x<=f.x+f.w&&y>=f.y&&y<=f.y+f.h;}
function localBrightness(a,x,y){
  let s=0,n=0;for(let yy=-8;yy<=8;yy++)for(let xx=-8;xx<=8;xx++){const X=clamp(Math.round(x+xx),0,a.w-1),Y=clamp(Math.round(y+yy),0,a.h-1),q=(Y*a.w+X)*4;s+=(.299*a.rgba[q]+.587*a.rgba[q+1]+.114*a.rgba[q+2])/255;n++;}return s/n;
}
function hueSat(rgb){
  const [r,g,b]=rgb.map(v=>v/255),mx=Math.max(r,g,b),mn=Math.min(r,g,b),d=mx-mn;let h=0;
  if(d){if(mx===r)h=60*(((g-b)/d)%6);else if(mx===g)h=60*((b-r)/d+2);else h=60*((r-g)/d+4);}
  return {h:(h+360)%360,s:mx?d/mx:0};
}
function assignGlobePoints(){
  const n=drones.length;if(!n)return;
  const sphere=[];
  for(let i=0;i<n;i++){const y=1-2*(i+.5)/n,r=Math.sqrt(1-y*y),theta=Math.PI*(3-Math.sqrt(5))*i;sphere.push({x:Math.cos(theta)*r,y,z:Math.sin(theta)*r});}
  const targets=drones.map((d,i)=>({i,x:d.x,y:d.y}));
  const bands=Math.max(1,Math.round(Math.sqrt(n)/1.4));
  const byY=targets.slice().sort((a,b)=>a.y-b.y),spY=sphere.slice().sort((a,b)=>a.y-b.y);
  for(let b=0;b<bands;b++){
    const lo=Math.floor(b*n/bands),hi=Math.floor((b+1)*n/bands);
    const aa=byY.slice(lo,hi).sort((a,b)=>a.x-b.x),bb=spY.slice(lo,hi).sort((a,b)=>a.x-b.x);
    for(let j=0;j<aa.length;j++)drones[aa[j].i].globe=bb[j];
  }
  const l=portrait.layout;const cx=W/2,cy=l.top+l.blockH*.47,radius=.4*Math.min(l.pw,l.blockH);
  for(const d of drones){d.globeCenter={x:cx,y:cy,r:radius};}
}
function createLaunchSpots(){
  const sorted=drones.map((d,i)=>({d,i})).sort((a,b)=>a.d.x-b.d.x),n=sorted.length,cols=Math.max(1,Math.ceil(n/10));
  for(let i=0;i<n;i++){const col=i%cols,row=Math.floor(i/cols),d=sorted[i].d;
    d.launch={x:W*.06+(col/Math.max(1,cols-1))*.88*W,y:H*.975+row*H*.0016};
    d.stagger=Math.random()*.22;}
}

const glyphs={
 O:[[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]]],
 A:[[[0,6],[2,0],[4,6]],[[.7,4],[3.3,4]]],B:[[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]],[[3,3],[4,4],[4,5],[3,6],[0,6]]],
 C:[[[4,1],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5]]],D:[[[0,0],[0,6],[2.5,6],[4,4.5],[4,1.5],[2.5,0],[0,0]]],
 E:[[[4,0],[0,0],[0,6],[4,6]],[[0,3],[3,3]]],F:[[[4,0],[0,0],[0,6]],[[0,3],[3,3]]],
 G:[[[4,1],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5],[4,3.5],[2.5,3.5]]],H:[[[0,0],[0,6]],[[4,0],[4,6]],[[0,3],[4,3]]],
 I:[[[1,0],[3,0]],[[2,0],[2,6]],[[1,6],[3,6]]],J:[[[4,0],[4,5],[3,6],[1,6],[0,5]]],
 K:[[[0,0],[0,6]],[[4,0],[0,3.5]],[[1.3,2.6],[4,6]]],L:[[[0,0],[0,6],[4,6]]],
 M:[[[0,6],[0,0],[2,3],[4,0],[4,6]]],N:[[[0,6],[0,0],[4,6],[4,0]]],
 P:[[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]]],Q:[[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]],[[2.5,4.5],[4,6]]],
 R:[[[0,6],[0,0],[3,0],[4,1],[4,2],[3,3],[0,3]],[[2,3],[4,6]]],
 S:[[[4,1],[3,0],[1,0],[0,1],[0,2],[1,3],[3,3],[4,4],[4,5],[3,6],[1,6],[0,5]]],
 T:[[[0,0],[4,0]],[[2,0],[2,6]]],U:[[[0,0],[0,5],[1,6],[3,6],[4,5],[4,0]]],
 V:[[[0,0],[2,6],[4,0]]],W:[[[0,0],[1,6],[2,3],[3,6],[4,0]]],X:[[[0,0],[4,6]],[[4,0],[0,6]]],
 Y:[[[0,0],[2,3],[4,0]],[[2,3],[2,6]]],Z:[[[0,0],[4,0],[0,6],[4,6]]],
 "0":[[[1,0],[3,0],[4,1],[4,5],[3,6],[1,6],[0,5],[0,1],[1,0]]],
 "1":[[[1,1],[2,0],[2,6]],[[1,6],[3,6]]],
 "2":[[[0,1],[1,0],[3,0],[4,1],[4,2],[0,6],[4,6]]],
 "3":[[[0,1],[1,0],[3,0],[4,1],[4,2],[3,3],[1.5,3]],[[3,3],[4,4],[4,5],[3,6],[1,6],[0,5]]],
 "4":[[[3,6],[3,0],[0,4],[4,4]]],"5":[[[4,0],[0,0],[0,3],[3,3],[4,4],[4,5],[3,6],[0,6]]],
 "6":[[[4,.5],[3,0],[1,0],[0,1],[0,5],[1,6],[3,6],[4,5],[4,4],[3,3],[0,3]]],
 "7":[[[0,0],[4,0],[1.5,6]]],
 "8":[[[1,3],[0,2],[0,1],[1,0],[3,0],[4,1],[4,2],[3,3],[1,3],[0,4],[0,5],[1,6],[3,6],[4,5],[4,4],[3,3]]],
 "9":[[[4,3],[1,3],[0,2],[0,1],[1,0],[3,0],[4,1],[4,5],[3,6],[1,6]]],
 "-":[[[1,3],[3,3]]],"!":[[[2,0],[2,4.2]],[[2,6],[2,6]]],".":[[[2,6],[2,6]]],
 "♥":[[[2,6],[0,3],[0,1],[1,0],[2,1],[3,0],[4,1],[4,3],[2,6]]]
};
function nameDots(){
  if(!name||!portrait?.layout?.nameH)return [];
  const text=name.toUpperCase().slice(0,24),unit=portrait.layout.nameH/6;
  const charW=4*unit,gap=1.6*unit,total=text.length?text.length*(charW+gap)-gap:0;
  const fit=Math.min(1,W*.82/Math.max(1,total)),u=unit*fit,spacing=.78*u;
  const width=text.length?text.length*(4*u+1.6*u)-1.6*u:0;
  let x=(W-width)/2,y=portrait.layout.top+portrait.layout.ph+portrait.layout.gap;
  const pts=[];
  for(const ch of text){const paths=glyphs[ch]||[];for(const path of paths){for(let j=1;j<path.length;j++){
    const a=path[j-1],b=path[j],len=Math.hypot(b[0]-a[0],b[1]-a[1])*u,steps=Math.max(1,Math.ceil(len/spacing));
    for(let k=0;k<=steps;k++){const t=k/steps;pts.push({x:x+(a[0]+(b[0]-a[0])*t)*u,y:y+(a[1]+(b[1]-a[1])*t)*u});}
  }}x+=5.6*u;}
  const out=[];for(const p of pts)if(!out.some(q=>Math.hypot(q.x-p.x,q.y-p.y)<.7*spacing))out.push({...p,colour:[255,196,140],type:"name",sp:Math.max(5,spacing),L:1});
  return out;
}

function launchAudio(){
  if(audioCtx)return;
  const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
  audioCtx=new AC();master=audioCtx.createGain();master.gain.value=.7;
  const comp=audioCtx.createDynamicsCompressor();comp.threshold.value=-16;comp.ratio.value=6;
  master.connect(comp);comp.connect(audioCtx.destination);
  const buffer=audioCtx.createBuffer(1,audioCtx.sampleRate*2,audioCtx.sampleRate),data=buffer.getChannelData(0);
  for(let i=0;i<data.length;i++)data[i]=Math.random()*2-1;noiseBuffer=buffer;
}
function panNode(x){const p=audioCtx.createStereoPanner();p.pan.value=clamp(x/W*2-1,-1,1);p.connect(master);return p;}
function noiseBurst(x,delay,duration,low,high,gain){
  if(!audioCtx||!soundOn)return;
  const t=audioCtx.currentTime+delay,src=audioCtx.createBufferSource();src.buffer=noiseBuffer;
  const filter=audioCtx.createBiquadFilter();filter.type="bandpass";filter.frequency.setValueAtTime(high,t);filter.frequency.exponentialRampToValueAtTime(Math.max(50,low),t+duration);filter.Q.value=.7;
  const g=audioCtx.createGain();g.gain.setValueAtTime(gain,t);g.gain.exponentialRampToValueAtTime(.0001,t+duration);
  const pan=panNode(x);src.connect(filter);filter.connect(g);g.connect(pan);src.start(t);src.stop(t+duration+.02);
}
function soundLaunch(x,flight){
  if(!soundOn||!audioCtx)return;const t=audioCtx.currentTime;
  if(Math.random()<.55){const o=audioCtx.createOscillator(),g=audioCtx.createGain(),p=panNode(x);o.type="sine";o.frequency.setValueAtTime(rand(700,1000),t);o.frequency.exponentialRampToValueAtTime(rand(1800,2700),t+flight);g.gain.setValueAtTime(.035,t);g.gain.exponentialRampToValueAtTime(.0001,t+flight);o.connect(g);g.connect(p);o.start(t);o.stop(t+flight);}
  noiseBurst(x,0,flight,2500,5000,.05);
}
function soundBurst(x,delay,willow){
  if(!soundOn||!audioCtx)return;const t=audioCtx.currentTime+delay;
  const o=audioCtx.createOscillator(),g=audioCtx.createGain(),p=panNode(x);o.type="sine";o.frequency.setValueAtTime(95,t);o.frequency.exponentialRampToValueAtTime(38,t+.45);g.gain.setValueAtTime(.16,t);g.gain.exponentialRampToValueAtTime(.0001,t+.45);o.connect(g);g.connect(p);o.start(t);o.stop(t+.5);
  noiseBurst(x,delay,rand(1.2,2),160,1200,.2);noiseBurst(x,delay,.12,1800,7000,.18);
  if(willow||Math.random()<.35){for(let i=0;i<(willow?rand(26,56):rand(26,56));i++)noiseBurst(x,delay+rand(willow?1.4:.8,1.9),rand(.012,.032),3500,9000,rand(.008,.025));}
}
function burst(x,y,at=showTime,makeSound=true){
  const count=Math.round(rand(110,190)),palette=[[0,30],[45,55],[120,160],[190,210],[280,320],[330,350]],sparks=[];
  for(let i=0;i<count;i++){
    const ring=i<count*.3,willow=!ring&&i<count*.48,angle=rand(0,TAU),speed=ring?rand(.2,.32)*Math.min(W,H):rand(.2,.32)*Math.min(W,H);
    const hue=rand(...palette[Math.floor(Math.random()*palette.length)]);
    sparks.push({x,y,vx:Math.cos(angle)*speed,vy:Math.sin(angle)*speed,life:0,max:willow?rand(2.6,3.6):rand(1.3,2.2),drag:willow?1.6:1.1,hue,willow,ring});
  }
  fireworks.push({x,y,sparks,flash:.6,age:0});
  if(makeSound)soundBurst(x,rand(.04,.22),sparks.some(s=>s.willow));
}
function inPortraitBox(x,y,pad=0){
  if(!portrait)return false;const b=portrait.layout;return x>b.left-pad&&x<b.left+b.pw+pad&&y>b.top-pad&&y<b.top+b.ph+b.gap+b.nameH+pad;
}
function spawnRocket(t){
  if(!portrait)return;
  let x,y;for(let i=0;i<30;i++){x=rand(W*.04,W*.96);y=rand(H*.08,horizon);if(!inPortraitBox(x,y,Math.min(W,H)*.1))break;}
  const flight=rand(.9,1.5);rockets.push({x,y0:horizon,y1:y,age:0,flight,burst:false});
  soundLaunch(x,flight);
}
let nextRocket=0;
function updateFireworks(dt,t){
  if(t>nextRocket){spawnRocket(t);nextRocket=t+rand(.9,2.2);}
  if(t>6&&t<20&&Math.random()<dt*1.4){spawnRocket(t);if(Math.random()<.25)spawnRocket(t);}
  for(let i=rockets.length-1;i>=0;i--){const r=rockets[i];r.age+=dt;if(r.age>=r.flight){if(!r.burst){burst(r.x,r.y1);r.burst=true;}rockets.splice(i,1);}}
  for(let i=fireworks.length-1;i>=0;i--){const f=fireworks[i];f.age+=dt;f.flash=Math.max(0,.6-f.age);for(const s of f.sparks){s.life+=dt;s.vx*=Math.exp(-s.drag*dt);s.vy=(s.vy+H*.09*dt)*Math.exp(-s.drag*dt);s.x+=s.vx*dt;s.y+=s.vy*dt;}f.sparks=f.sparks.filter(s=>s.life<s.max);if(!f.sparks.length&&f.age>.7)fireworks.splice(i,1);}
}
function drawFireworks(){
  ctx.save();ctx.globalCompositeOperation="lighter";
  for(const f of fireworks){
    if(f.flash>0){const r=Math.min(W,H)*.32,g=ctx.createRadialGradient(f.x,f.y,0,f.x,f.y,r);g.addColorStop(0,`rgba(255,220,170,${.22*f.flash/.6})`);g.addColorStop(1,"rgba(255,180,120,0)");ctx.fillStyle=g;ctx.fillRect(f.x-r,f.y-r,r*2,r*2);}
    for(const s of f.sparks){const q=clamp(1-s.life/s.max,0,1),crackle=s.life/s.max>.6?.6+.4*Math.sin(40*s.life):1;
      const alpha=Math.pow(q,1.5)*crackle;ctx.strokeStyle=s.willow?`rgba(255,200,120,${alpha})`:`hsla(${s.hue},100%,64%,${alpha})`;ctx.lineWidth=1.8;ctx.beginPath();ctx.moveTo(s.x-s.vx*.07,s.y-s.vy*.07);ctx.lineTo(s.x,s.y);ctx.stroke();}
  }
  for(const r of rockets){const q=smooth(r.age/r.flight),y=lerp(r.y0,r.y1,q);ctx.strokeStyle="rgba(255,220,180,.8)";ctx.lineWidth=2;ctx.beginPath();ctx.moveTo(r.x,y+10);ctx.lineTo(r.x,y);ctx.stroke();}
  ctx.restore();
}
function globePosition(d,t){
  const g=d.globe,rot=TAU*(smoother((t-1.5)/6.5)+smoother((t-19.6)/6.5)),x=g.x*Math.cos(rot)-g.z*Math.sin(rot),z=g.x*Math.sin(rot)+g.z*Math.cos(rot);
  const persp=1/(1.6-z*.5),r=d.globeCenter.r;
  return {x:d.globeCenter.x+x*r*1.25*persp,y:d.globeCenter.y+g.y*r*1.25*persp,brightness:.35+.65*(z+1)/2};
}
function phasePosition(d,t){
  const stagger=d.stagger;
  if(t<1.2){return {...d.launch,alpha:.5*smooth((t-stagger*2.5)/.5),brightness:1};}
  if(t<4){const q=smoother(((t-1.2)/(4-1.2)-stagger)/(1-stagger)),g=globePosition(d,t);return {x:lerp(d.launch.x,g.x,q),y:lerp(d.launch.y,g.y,q),alpha:1,brightness:lerp(.6,g.brightness,q)};}
  if(t<4.8)return {...globePosition(d,t),alpha:1};
  if(t<8.3){const q=smoother(((t-4.8)/3.5-stagger)/(1-stagger)),g=globePosition(d,t);return {x:lerp(g.x,d.x,q),y:lerp(g.y,d.y,q),alpha:1,brightness:lerp(g.brightness,1,q)};}
  // Hold the finished portrait on screen; do not send the drones away.
  return {x:d.x,y:d.y,alpha:1,brightness:1};
}
function aliveOffset(d,t){
  if(t<8.3||t>19.3)return {x:0,y:0,scale:1};
  const l=portrait.layout,face=l.faceScreen,dx=(d.x-face.x-face.w/2)/(face.w/2);
  const breath=1+.007*Math.sin(TAU*t/4.8),lift=-.003*l.ph*Math.sin(TAU*t/4.8);
  if(d.type==="line"&&d.photoY!=null){
    const y=d.photoY/portrait.h,w=clamp((y-.1)/.7,0,1)*smooth(Math.abs(dx)-.65);
    const side=dx<0?-1:1;
    return {x:w*(3.4*Math.sin(1.1*t-d.photoY*.011)+Math.sin(2.3*t+d.photoY*.03))+w*side*1.1*Math.sin(.55*t-d.photoY*.0055),
      y:w*.6*Math.sin(1.1*t-d.photoY*.011+1.3),scale:breath,lift};
  }
  return {x:0,y:0,scale:breath,lift};
}
function drawDot(x,y,rgb,r,alpha=1){
  ctx.globalAlpha=alpha;ctx.fillStyle=`rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;ctx.beginPath();ctx.arc(x,y,r,0,TAU);ctx.fill();
  ctx.fillStyle=`rgb(${Math.round(lerp(rgb[0],255,.7))},${Math.round(lerp(rgb[1],255,.7))},${Math.round(lerp(rgb[2],255,.7))})`;
  ctx.beginPath();ctx.arc(x,y,r*.58,0,TAU);ctx.fill();
}
function drawDrones(t){
  if(!portrait)return;
  const all=drones.concat(nameDots()),l=portrait.layout,face=l.faceScreen;
  // Breathing pivots around the lower centre of the face.
  for(const d of all){
    const p = d.type === "name"
  ? {x:d.x, y:d.y, alpha:(t>=8.3 && t<=19.3)?1:0, brightness:1}
  : phasePosition(d,t);let x=p.x,y=p.y,alpha=p.alpha;
    if(t>=8.3&&t<=19.3&&d.type!=="name"){
      const o=aliveOffset(d,t),pivotX=face.x+face.w/2,pivotY=face.y+face.h;
      x=pivotX+(x-pivotX)*o.scale+o.x;y=pivotY+(y-pivotY)*o.scale+o.y+(o.lift||0);
      if(d.type==="skin"&&d.photoY!=null&&d.photoY/portrait.h>.1&&d.photoY/portrait.h<.5){
        const mod=t%15.5,blinks=[1.2,5.1,5.45,9.6,13.4];let blink=0;
        for(const bt of blinks){const u=clamp(1-Math.abs(mod-bt)/.26,0,1);blink=Math.max(blink,Math.pow(Math.sin(Math.PI*u),.7));}
        if(blink>0&&Math.abs(d.x-(face.x+face.w*.5))<face.w*.5)alpha*=1-blink*.9;
      }
    }
    const r=Math.max(1.4,d.sp*.2),fade=clamp((l.top+l.ph*.985-(d.y-l.top))/(l.ph*.2),0,1);
    if(d.type!=="name")alpha*=.12+.88*smooth(fade);
    drawDot(x,y,d.colour,r,alpha*p.brightness);
  }
  ctx.globalAlpha=1;
}
function drawSky(){
  const g=ctx.createLinearGradient(0,0,0,horizon);g.addColorStop(0,"#010207");g.addColorStop(1,"#0a0b1a");ctx.fillStyle=g;ctx.fillRect(0,0,W,H);
}
function draw(t){
  drawSky();
  // Reveal the complete original portrait during the main face formation.
  // Keep it behind the drone lights so the real face is clearly recognizable.
  if(photo&&portrait&&t>=8.3&&t<=19.3){
    const l=portrait.layout;
    ctx.save();
    ctx.globalAlpha=.88;
    ctx.drawImage(photo,l.left,l.top,l.pw,l.ph);
    ctx.restore();
  }
  drawFireworks();
  drawDrones(t);
  if(skyline)ctx.drawImage(skyline,0,0);
}
function frame(now){
  const dt=Math.min(.05,(now-lastFrame)/1000);lastFrame=now;
  showTime=(now-startTime)/1000;
  updateFireworks(dt,showTime);
  draw(showTime);
  requestAnimationFrame(frame);
}
function replay(){startTime=performance.now();fireworks=[];rockets=[];nextRocket=0;}
function toggleSound(){
  soundOn=!soundOn;localStorage.setItem("drone-show-sound",soundOn?"on":"off");
  if(soundOn){launchAudio();audioCtx?.resume();}
  updateSoundButton();
}
function updateSoundButton(){
  soundButton.title=soundOn?"Sound on (M)":"Sound off (M)";
  soundButton.setAttribute("aria-label",soundOn?"Turn sound off":"Turn sound on");
  const path=soundOn?
    "M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1.02-3.29-2.5-4.03v8.05c1.48-.73 2.5-2.25 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z":
    "M16.5 12c0-1.77-1.02-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3L3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4L9.91 6.09 12 8.18V4z";
  soundButton.querySelector("path").setAttribute("d",path);
}
function choosePhoto(){fileInput.click();}
function handleFile(file){
  if(!file||!file.type.startsWith("image/"))return;
  const reader=new FileReader();reader.onload=()=>{setPhoto(reader.result);};reader.readAsDataURL(file);
}
function setName(value){
  name=(value||"").trim().toUpperCase().slice(0,24);localStorage.setItem("drone-show-name",name);
  nameInput.value=value||"";
  if(photo)buildPortrait();
}
function saveFrame(){
  if(!photo||!portrait)return;
  const oldTime=showTime;
  const saved=fireworks,oldRockets=rockets;
  fireworks=[];rockets=[];
  // Render the requested held portrait with six freshly-created silent bursts.
  const t=14;
  const points=[];
  for(let i=0;i<6;i++){const a=i*TAU/6-Math.PI/2;points.push({x:W/2+Math.cos(a)*Math.min(W,H)*.42,y:portrait.layout.top+portrait.layout.ph*.45+Math.sin(a)*Math.min(W,H)*.38});}
  for(const p of points)burst(p.x,p.y,t,false);
  for(const f of fireworks){f.age=.55;for(const s of f.sparks){s.life=.55;s.x+=s.vx*.55;s.y+=s.vy*.55;}}
  draw(t);
  const safe=(name||"drone-show").toLowerCase().replace(/[^a-z0-9-_]+/g,"-");
  const link=document.createElement("a");link.download=safe+"-drone-show.png";link.href=canvas.toDataURL("image/png");link.click();
  fireworks=saved;rockets=oldRockets;showTime=oldTime;draw(oldTime);
}
function reveal(){if(photo){startTime=performance.now()-4.8*1000;}}
function pointerActivity(){lastPointer=performance.now();controls.classList.remove("sleep");controls.classList.add("visible");}
window.addEventListener("pointermove",pointerActivity,{passive:true});
window.addEventListener("pointerdown",pointerActivity,{passive:true});
setInterval(()=>{if(performance.now()-lastPointer>2800)controls.classList.add("sleep");},500);

document.getElementById("choose-photo").addEventListener("click",choosePhoto);
document.getElementById("photo-button").addEventListener("click",choosePhoto);
document.getElementById("name-button").addEventListener("click",()=>setName(prompt("Name beneath the portrait (up to 24 characters):",name)||""));
document.getElementById("replay-button").addEventListener("click",replay);
document.getElementById("save-button").addEventListener("click",saveFrame);
soundButton.addEventListener("click",toggleSound);
fileInput.addEventListener("change",e=>handleFile(e.target.files[0]));
nameInput.addEventListener("input",()=>{name=nameInput.value.trim().toUpperCase().slice(0,24);localStorage.setItem("drone-show-name",name);});
nameInput.addEventListener("change",()=>{if(photo)buildPortrait();});
canvas.addEventListener("click",()=>{if(photo)reveal();else choosePhoto();});
window.addEventListener("keydown",e=>{
  if(e.target instanceof HTMLInputElement)return;
  const k=e.key.toLowerCase();if(k==="u")choosePhoto();if(k==="n")setName(prompt("Name beneath the portrait:",name)||"");
  if(k==="r")replay();if(k==="s")saveFrame();if(k==="m")toggleSound();
});
window.addEventListener("dragover",e=>{e.preventDefault();});
window.addEventListener("drop",e=>{e.preventDefault();handleFile(e.dataTransfer.files[0]);});
window.addEventListener("click",()=>{if(soundOn&&audioCtx?.state==="suspended")audioCtx.resume();},{once:false});
updateSoundButton();resize();
if(window.PHOTO_SRC){setPhoto(window.PHOTO_SRC);}
else{
  const params=new URLSearchParams(location.search);
  const paramName=params.get("name");if(paramName)setName(paramName);
  const paramPhoto=params.get("photo");if(paramPhoto)setPhoto(paramPhoto);
}
requestAnimationFrame(frame);
})();

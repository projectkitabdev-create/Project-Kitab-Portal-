const [,,W,S]=process.argv;const {createRequire}=require('module');const {chromium}=createRequire(W+'/package.json')('playwright');const fs=require('fs');
const wm='data:image/png;base64,'+fs.readFileSync(W+'/public/brand/wordmark.png').toString('base64');
(async()=>{const b=await chromium.launch();const p=await b.newPage({viewport:{width:1560,height:1130}});
const sun=await p.evaluate(async wm=>{const i=new Image();i.src=wm;await i.decode();
 const s=180,k=8,N=(s+12)*k;const c=document.createElement('canvas');c.width=c.height=N;const x=c.getContext('2d');x.imageSmoothingQuality='high';x.filter='blur(5px)';x.drawImage(i,0,0,s,s,6*k,6*k,s*k,s*k);
 const out={};const src=x.getImageData(0,0,N,N);
 for(const [n,lo] of [['fine',105],['bold',42]]){const d=new ImageData(new Uint8ClampedArray(src.data),N,N);for(let q=0;q<d.data.length;q+=4){const a=Math.max(0,Math.min(255,(d.data[q+3]-lo)*9+128));d.data[q]=d.data[q+1]=d.data[q+2]=0;d.data[q+3]=a}
  const o=document.createElement('canvas');o.width=o.height=N;o.getContext('2d').putImageData(d,0,0);if(n=='bold'){const w=document.createElement('canvas');w.width=w.height=N;const z=w.getContext('2d');for(let t=0;t<24;t++)z.drawImage(o,3.5*Math.cos(t*Math.PI/12),3.5*Math.sin(t*Math.PI/12));out[n]=w.toDataURL()}else out[n]=o.toDataURL()}return out},wm);
// sun: source circle centre is 87.5,93 of 180; radius 39
const S_=(cx,cy,size,col,w='bold',disc='')=>{const k=size/180,id='m'+Math.random().toString(36).slice(2);return `${disc?`<circle cx="${cx}" cy="${cy}" r="${38*k}" fill="${disc}"/>`:''}<mask id="${id}" style="mask-type:alpha"><image href="${sun[w]}" x="${cx-93*k}" y="${cy-98.6*k}" width="${size*192/180}" height="${size*192/180}"/></mask><rect x="${cx-size}" y="${cy-size}" width="${size*2}" height="${size*2}" fill="${col}" mask="url(#${id})"/><circle cx="${cx}" cy="${cy}" r="${38.5*k}" fill="none" stroke="${col}" stroke-width="${3.4*k}"/>`};
const tk=(x,y,w,h,cut,r,n)=>`M${x+r} ${y}H${x+w-r}a${r} ${r} 0 0 1 ${r} ${r}V${cut-n}a${n} ${n} 0 0 0 0 ${2*n}V${y+h-r}a${r} ${r} 0 0 1 ${-r} ${r}H${x+r}a${r} ${r} 0 0 1 ${-r} ${-r}V${cut+n}a${n} ${n} 0 0 0 0 ${-2*n}V${y+r}a${r} ${r} 0 0 1 ${r} ${-r}z`;
const G='#f5b800',T='#0a6b80',I='#0b2234',P='#fffdf6';
const svg=(bg,g,scale)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="100%" height="100%" style="display:block"><rect width="1024" height="1024" fill="${bg}"/><g transform="translate(512 512) scale(${scale}) translate(-512 -512)">${g}</g></svg>`;
const holes=(xs,y,r,c)=>xs.map(x=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/>`).join('');
let n=0;
const A=()=>{const id='a'+n++;const d=tk(202,112,620,800,690,60,50);return `<g transform="rotate(-9 512 512)"><clipPath id="${id}"><path d="${d}"/></clipPath><path d="${d}" transform="translate(0 20)" fill="#043a47"/><g clip-path="url(#${id})"><rect width="1024" height="1024" fill="${P}"/><rect y="690" width="1024" height="400" fill="${G}"/></g><path d="M288 690H736" stroke="${I}" stroke-width="14" stroke-dasharray="28 28" stroke-linecap="round"/>${S_(512,410,535,T,'bold',G)}${holes([382,512,642],804,40,T)}</g>`};
const B=()=>`<rect y="0" width="1024" height="1024" fill="${T}"/><rect y="716" width="1024" height="308" fill="${G}"/>`+`<circle cx="0" cy="716" r="74" fill="${I}"/><circle cx="1024" cy="716" r="74" fill="${I}"/><path d="M128 716H896" stroke="${I}" stroke-width="16" stroke-dasharray="34 30" stroke-linecap="round"/>${S_(512,376,560,'#fff')}`;
const C=()=>{const id='c'+n++;const d=tk(232,122,560,780,690,56,44);return `<g transform="rotate(-9 512 512)"><path d="${d}" transform="translate(0 20)" fill="#06131f"/><path d="${d}" fill="${G}"/><path d="M300 690H724" stroke="${I}" stroke-width="12" stroke-dasharray="26 24" stroke-linecap="round"/>${S_(512,410,510,I,'bold','#fff')}<path d="M400 797H624" stroke="${I}" stroke-width="44" stroke-linecap="round"/></g>`};
const D={A:[T,A,1.0,.8],B:[T,B,1,1],C:[I,C,1,.82]};
const cell=(k,sz,shape)=>`<div style="width:${sz}px;height:${sz}px;overflow:hidden;border-radius:${shape=='c'?'50%':'23%'};flex:none">${svg(D[k][0],D[k][1](),shape=='c'?D[k][3]:D[k][2])}</div>`;

const O=process.argv[4],old='data:image/png;base64,'+fs.readFileSync(W+'/public/brand/icon-512.png').toString('base64');
const im=(sz)=>'<img src="'+old+'" style="width:'+sz+'px;height:'+sz+'px;border-radius:23%">';
const names={A:'1. Paper ticket',B:'2. The icon is the ticket',C:'3. Gold ticket'};
const lab=t=>'<p style="font:600 22px system-ui;margin:0 0 14px;color:#0b2234">'+t+'</p>';
await p.setViewportSize({width:1430,height:1270});
await p.setContent('<body style="margin:0;padding:36px;background:#dfe5e8;box-sizing:border-box">'+Object.keys(D).map(k=>lab(names[k])+'<div style="display:flex;gap:34px;align-items:center;margin-bottom:30px">'+cell(k,330)+cell(k,330,'c')+cell(k,120)+cell(k,60)+cell(k,60,'c')+cell(k,32)+'<div style="margin-left:14px;display:flex;gap:14px">'+cell(k,84)+im(84)+'</div></div>').join('')+'</body>');
await p.screenshot({path:O+'/options.png'});
await p.setViewportSize({width:1024,height:1024});
for(const k of Object.keys(D))for(const [n,s] of [['iphone',D[k][2]],['android',D[k][3]]]){await p.setContent('<body style="margin:0;width:1024px;height:1024px">'+svg(D[k][0],D[k][1](),s)+'</body>');await p.screenshot({path:O+'/'+{A:'1-paper',B:'2-whole',C:'3-gold'}[k]+'-'+n+'.png'})}
await b.close()})();
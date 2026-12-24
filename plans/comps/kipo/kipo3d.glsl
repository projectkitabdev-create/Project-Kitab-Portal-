#version 300 es
// Kipo as solid shapes (distance fields), lit with one soft key light, a sky and one bounce.
// Units: 300 sketch pixels = 1. Origin: the middle of his head. y up, z towards the viewer.
precision highp float; precision highp int;
uniform vec2 uRes; uniform vec4 uView; uniform float uSeed; uniform vec4 uT[13]; uniform int uN;
uniform vec4 uBody;   // jump, squash, sway, turn
uniform vec3 uHead;   // nod, turn, tilt
uniform vec2 uEar;    // flap, droop
uniform vec4 uEye;    // 0 squint, 1 open, 2 asleep; how open; look x, y
uniform vec3 uBrow;   // raise, angle, blush
uniform vec3 uArm[6]; // left shoulder, cuff, hand; right shoulder, cuff, hand
out vec4 O;
float gInner, gTip, gCuff, gSleeve; vec3 gHead; vec3 gHat; vec3 gBody;
float ell(vec3 p, vec3 r){ float a=length(p/r), b=length(p/(r*r)); return a*(a-1.)/max(b,1e-4); }
float smin(float a,float b,float k){ float h=max(k-abs(a-b),0.)/k; return min(a,b)-h*h*k*.25; }
float smax(float a,float b,float k){ return -smin(-a,-b,k); }
mat2 rot(float a){ float c=cos(a),s=sin(a); return mat2(c,s,-s,c); }
float cone(vec3 p, vec3 a, vec3 b, float ra, float rb){ vec3 d=b-a; float h=clamp(dot(p-a,d)/dot(d,d),0.,1.); return length(p-a-d*h)-mix(ra,rb,h); }
float seg(vec2 p, vec2 a, vec2 b){ vec2 d=b-a; return length(p-a-d*clamp(dot(p-a,d)/dot(d,d),0.,1.)); }
void add(inout vec2 r, float d, float id){ if(d<r.x) r=vec2(d,id); }

float headShape(vec3 h){ return smin(ell(h-vec3(0,.02,0),vec3(1.22,1.02,1.03)), ell(h-vec3(0,-.24,.06),vec3(1.2,.78,.98)), .3); }

vec2 map(vec3 p){
  vec2 r=vec2(1e3,0);
  p.y-=uBody.x; p.y=(p.y+3.15)/uBody.y-3.15; p.xz*=sqrt(uBody.y); float up=max(p.y+2.9,0.); p.x-=uBody.z*up*(.5+.12*up); p.xz=rot(uBody.w*smoothstep(0.,1.2,up))*p.xz; gBody=p;
  vec3 nk=vec3(.08,-.95,0), h=p-nk; h.xy=rot(-uHead.z)*h.xy; h.xz=rot(uHead.y)*h.xz; h.yz=rot(-uHead.x)*h.yz; h+=nk; h.xy=rot(-.085)*h.xy; gHead=h;
  // ------- head and trunk
  float head=headShape(h);
  float tr=1e3, best=1e-9, tt=0.;
  for(int i=0;i<12;i++){ vec3 a=uT[i].xyz,d=uT[i+1].xyz-a; float k=clamp(dot(h-a,d)/dot(d,d),0.,1.);
    float q=length(h-a-d*k)-mix(uT[i].w,uT[i+1].w,k); float wt=exp(-14.*clamp(q,-.6,4.)); best+=wt; tt+=wt*(float(i)+k)/12.; tr=smin(tr,q,.05); }
  tt/=best; float fold=pow(.5+.5*cos(tt*6.2832*8.),5.)*smoothstep(.2,.36,tt)*(1.-smoothstep(.84,.93,tt));
  tr+=fold*.034;
  vec3 e=uT[12].xyz, ed=normalize(e-uT[11].xyz);
  tr=smax(tr, dot(h-e,ed)-.06, .1);
  float hole=length(h-e-ed*.13)-uT[12].w*.74; tr=smax(tr,-hole,.05); gTip=hole;
  float skin=smin(head,tr,.16);
  // ------- ears: two lobes with the sketch's notch, dished in front
  vec3 q=vec3(abs(h.x),h.yz); q.z-=-.16+.16*max(q.x-1.1,0.)*max(q.x-1.1,0.);
  q-=vec3(.95,.05,0); q.xz=rot(uEar.x)*q.xz; q.xy=rot(uEar.y)*q.xy; q+=vec3(.95,.05,0);
  vec3 u=q-vec3(1.8,.4,0); u.xy=rot(-.3)*u.xy; vec3 l=q-vec3(1.56,-.2,0); l.xy=rot(-.1)*l.xy;
  float ear=smin(ell(u,vec3(1.,.46,.19)), ell(l,vec3(.84,.47,.18)), .09);
  float inn=smin(ell(u-vec3(0,0,.2),vec3(.82,.3,.17)), ell(l-vec3(0,0,.2),vec3(.67,.31,.17)), .09);
  ear=smax(ear,-inn,.07); gInner=inn;
  skin=smin(skin,ear,.05);
  add(r,skin,1.);
  // ------- closed happy eyes and brows, laid on the face
  if(h.z>0.){ vec2 f=vec2(abs(h.x),h.y);
    if(uEye.x<.5){ float ch=min(seg(f,vec2(.55,.1),vec2(.81,.215)),seg(f,vec2(.55,.1),vec2(.8,-.02)));
      add(r,length(vec2(ch,head*.9))-.058,10.); }
    else if(uEye.x<1.5){ vec2 er=vec2(.1,max(.135*uEye.y,.012)); vec2 ec=f-vec2(.66,.09); float k0=length(ec/er),k1=length(ec/(er*er));
      add(r,length(vec2(max(k0*(k0-1.)/max(k1,1e-3),0.),head*.9))-.045,10.); }
    else { vec2 ec=f-vec2(.67,.17); add(r,length(vec2(length(vec2(length(ec)-.15,max(ec.y+.05,0.))),head*.9))-.04,10.); }
    vec2 bw=rot(uBrow.y)*(f-vec2(.735,.41+uBrow.x)); float br=length(vec2(length(bw+vec2(0,.11))-.13,max(-.02-bw.y,0.)));
    add(r,length(vec2(br,head*.9))-.034,10.); }
  // ------- beanie, tipped back and to one side
  vec3 b=h-vec3(-.04,.7,.02); b.xy=rot(-.1)*b.xy; b.yz=rot(.3)*b.yz; gHat=b;
  float an=atan(b.x,b.z);
  float cr=smax(ell(b,vec3(.98,.86,.92)),-b.y,.05);
  cr-=.016*abs(cos(an*13.))*smoothstep(.0,.5,length(b.xz));
  add(r,cr,3.);
  float e2=length(b.xz/vec2(1.,.93)); vec2 bq=abs(vec2((e2-1.)*.95,b.y-.03))-vec2(.035,.12);
  float bm=length(max(bq,0.))+min(max(bq.x,bq.y),0.)-.085; bm-=.02*abs(cos(an*19.));
  add(r,bm,4.);
  vec3 pm=b-vec3(-.2,1.,0.); float pl=length(pm)-.235;
  if(pl<.1) pl-=.022*(sin(pm.x*46.+pm.y*13.)*sin(pm.y*43.-pm.z*17.)*sin(pm.z*47.+pm.x*11.));
  add(r,pl,5.);
  // ------- T-shirt
  vec3 t=p-vec3(.12,-1.5,0);
  float sh=smin(ell(t-vec3(0,.02,0),vec3(.74,.8,.57)),ell(t-vec3(0,-.5,.02),vec3(.89,.62,.7)),.4);
  // ribbed hem and cuffs, the same knit as the beanie
  sh-=(.012+.011*abs(cos(atan(t.x,t.z)*20.)))*(1.-smoothstep(-2.05,-2.01,p.y));
  sh=smax(sh,-(p.y+2.19),.07);
  vec3 a0=uArm[0],a1=uArm[1],a2=uArm[2],c0=uArm[3],c1=uArm[4],c2=uArm[5];
  vec3 da=normalize(a1-a0),dc=normalize(c1-c0);
  float ca=dot(p-a1,da), cc=dot(p-c1,dc);
  float sa=smax(cone(p,a0,a1+da*.3,.29,.36),ca,.05), sc=smax(cone(p,c0,c1+dc*.3,.29,.36),cc,.05);
  gCuff= p.x<.12 ? ca : cc;
  float ra=atan(p.z-a1.z,dot(p.xy-a1.xy,vec2(-da.y,da.x))), rc=atan(p.z-c1.z,dot(p.xy-c1.xy,vec2(-dc.y,dc.x)));
  sa-=(.016+.014*abs(cos(ra*8.)))*smoothstep(-.17,-.14,ca); sc-=(.016+.014*abs(cos(rc*8.)))*smoothstep(-.17,-.14,cc);
  gSleeve=min(sa,sc)-sh; sh=smin(sh,min(sa,sc),.14);
  add(r,sh,6.);
  // ribbed neckline
  vec3 co=p-vec3(.1,-1.,.04); float cl=length(vec2(length(co.xz/vec2(1.,.86))-.6,co.y*.8))-.085-.012*abs(cos(atan(co.x,co.z)*16.)); add(r,cl,4.);
  float arm=min(smin(cone(p,a0,a1,.2,.225),cone(p,a1,a2,.225,.26),.08),smin(cone(p,c0,c1,.2,.225),cone(p,c1,c2,.225,.26),.08)); add(r,arm,1.);
  for(int i=0;i<3;i++){ float k=float(i)-1.;
    vec3 n1=normalize(vec3(da.xy+k*.55*vec2(-da.y,da.x),.42)), n2=normalize(vec3(dc.xy+k*.55*vec2(-dc.y,dc.x),.42));
    add(r,max(length(p-a2-n1*.235)-.066,abs(arm)-.012),11.);
    add(r,max(length(p-c2-n2*.235)-.066,abs(arm)-.012),11.); }
  // ------- baggy trousers and shoes
  vec3 g=p-vec3(.12,0,0); float gx=abs(g.x);
  float pa=smin(ell(g-vec3(0,-2.25,0),vec3(.8,.36,.61)), ell(vec3(gx,g.yz)-vec3(.46,-2.56,0),vec3(.47,.52,.55)),.1);
  pa=smax(pa,-(p.y+2.92),.07); add(r,pa,7.);
  vec3 s=vec3(gx,g.yz)-vec3(.52,-2.93,.2); s.xz=rot(.16)*s.xz;
  add(r,smax(ell(s,vec3(.44,.29,.6)),-(s.y+.09),.04),8.);
  float so=(length(s.xz/vec2(.45,.61))-1.)*.45; vec2 sq=vec2(max(so,0.),max(abs(s.y+.15)-.03,0.)); add(r,length(sq)-.04,9.);
  r.x*=min(1.,uBody.y)*.94; return r;
}
vec3 normal(vec3 p,float e){ vec3 n=vec3(0); for(int i=0;i<4+min(uN,0);i++){ vec3 k=.5773*(2.*vec3((((i+3)>>1)&1),((i>>1)&1),(i&1))-1.); n+=k*map(p+k*e).x; } return normalize(n); }
uint st; float rnd(){ st=st*747796405u+2891336453u; uint w=((st>>((st>>28u)+4u))^st)*277803737u; return float((w>>22u)^w)/4294967296.; }
float march(vec3 o,vec3 d,float t,float far,int n){ for(int i=0;i<n+min(uN,0);i++){ float h=map(o+d*t).x; if(h<.0012) return t; t+=h*.8; if(t>far) break; } return -1.; }
// The camera's own ray steps back if it overshoots, so it can't jump through the thin ears.
float look(vec3 o,vec3 d,float t,float far){ float h=1.; for(int i=0;i<170+min(uN,0);i++){ h=map(o+d*t).x; if(abs(h)<.0008) return t; t+=clamp(h*.6,-.05,2.); if(t>far) return -1.; } return abs(h)<.03?t:-1.; }
vec3 env(vec3 d){ vec3 c=mix(vec3(.62,.58,.55),vec3(.8,.92,1.),smoothstep(-.6,.7,d.y)); c+=vec3(1.5,1.4,1.25)*smoothstep(.72,.95,dot(d,normalize(vec3(-.55,.75,.5)))); return c; }
vec3 lin(int h){ vec3 c=vec3((h>>16)&255,(h>>8)&255,h&255)/255.; return pow(c,vec3(2.2)); }
vec3 albedo(vec3 p,float id,vec3 n){
  if(id<1.5){ vec3 c=lin(0x78c4d8); vec3 h=gHead;
    if(gInner<.05&&n.z>-.2&&abs(h.x)>.9) c=mix(lin(0xf6a98c),c,smoothstep(-.01,.05,gInner));
    if(gTip<.04) c=mix(lin(0xef9d86),c,smoothstep(0.,.04,gTip));
    if(h.z>0.&&abs(h.x)<1.2){ float k=length((vec2(abs(h.x),h.y)-vec2(.9,-.24))/vec2(.25,.17)); c=mix(c,lin(0xf79a88),uBrow.z*(1.-smoothstep(.45,1.15,k))); }
    return c; }
  if(id<3.5) return lin(0xf3a000); if(id<4.5) return lin(0xf8ac10); if(id<5.5) return lin(0xfff0d2);
  if(id<6.5){ vec3 c=lin(0xfff6e6); if(gCuff>-.155&&gSleeve<0.) c=lin(0xf8ac10); return c; }
  if(id<7.5) return lin(0x14506b); if(id<8.5) return lin(0xf8ac10); if(id<9.5) return lin(0xfff3df); if(id<10.5){ if(uEye.x>.5&&uEye.x<1.5&&uEye.y>.45){ vec2 f=gHead.xy-vec2(sign(gHead.x)*.66,.09); float s=min(length(f-uEye.zw-vec2(-.03,.045))-.036,length(f-uEye.zw-vec2(.035,-.045))-.017); if(s<0.) return vec3(1.7); } return lin(0x0b2234); }
  return lin(0xfff0dc); }
vec3 hemi(vec3 n){ float z=1.-2.*rnd(),a=6.2832*rnd(); return normalize(n*1.001+vec3(sqrt(max(0.,1.-z*z))*vec2(cos(a),sin(a)),z)); }
void main(){
  st=uint(gl_FragCoord.x)*1973u+uint(gl_FragCoord.y)*9277u+uint(uSeed*26699.)|1u; rnd();
  vec4 sum=vec4(0);
  for(int s=0;s<uN;s++){
    vec2 px=(gl_FragCoord.xy+vec2(rnd(),rnd())-.5*uRes)/uRes.y*uView.z+uView.xy;
    vec3 ro=vec3(px*.8,20.), tg=vec3(px,0.); float yaw=uView.w,pit=.07; vec3 pv=vec3(.1,-.7,0);
    ro-=pv;tg-=pv; ro.yz=rot(-pit)*ro.yz; tg.yz=rot(-pit)*tg.yz; ro.xz=rot(yaw)*ro.xz; tg.xz=rot(yaw)*tg.xz; ro+=pv;tg+=pv;
    vec3 rd=normalize(tg-ro);
    float t=look(ro,rd,15.,25.); if(t<0.) continue;
    vec3 p=ro+rd*t; float id=map(p).y; vec3 n=normal(p,.0015); map(p); vec3 al=albedo(p,id,n);
    // knit and cloth: tiny bumps in the surface direction only
    if(id>2.5&&id<4.5){ float a=atan(gHat.x,gHat.z); n=normalize(n+.12*vec3(0,1,0)*sin(gHat.y*62.+3.*abs(sin(a*(id<3.5?13.:19.))))); }
    vec3 v=-rd; vec3 L=normalize(vec3(-.55,.78,.72)+.2*(vec3(rnd(),rnd(),rnd())*2.-1.)); vec3 o=p+n*.006;
    float nl=dot(n,L); float w=id<2.5?.22:.06; float df=max(0.,(nl+w)/(1.+w)); float sd=1.;
    if(df>0.) sd=march(o+n*.01,L,.01,5.,46)<0.?1.:0.;
    vec3 c=al*df*sd*vec3(1.42,1.31,1.16);
    vec3 hd=hemi(n); float ht=march(o,hd,.01,2.6,30); vec3 amb;
    if(ht<0.) amb=env(hd); else { vec3 hp=o+hd*ht; float hi=map(hp).y; amb=albedo(hp,hi,vec3(0,0,1))*.42; }
    c+=al*amb*.52;
    // sheen: soft on skin, glossy on eyes, nearly none on cloth
    float ro2=id<1.5?.34:id<10.5&&id>9.5?.08:id>7.5?.25:.8; float gl=id<1.5?.75:id>7.5?1.:.12;
    vec3 rf=normalize(reflect(rd,n)+ro2*.55*hemi(n)); float fr=.04+.55*pow(1.-max(dot(n,v),0.),5.);
    float oc=march(o,rf,.02,2.,20)<0.?1.:.12; c+=env(rf)*fr*gl*oc;
    c+=vec3(.55,.8,.9)*pow(1.-max(dot(n,v),0.),3.)*max(0.,dot(n,normalize(vec3(.8,.35,-.5))))*.55;   // light from behind
    sum+=vec4(min(c,vec3(6.)),1.);
  }
  O=sum;
}

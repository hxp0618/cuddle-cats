// 写实撸猫：照片底图 + WebGL 毛发位移场（手指推毛/回弹）+ 耳朵尾巴局部形变 + 合成呼噜声
const { Purr } = require('../../utils/purr.js')
const clamp = (v, a, b) => Math.max(a, Math.min(b, v))

// 新照片为 1448×1086，头朝左。坐标原点为照片左上角。
const IMG = { aspect: 1448 / 1086, cx: .545, cy: .52,
  earL: [.194, .425], earR: [.18, .566], tail: [.752, .514], head: [.225, .50] }
const POSES = {
  back: { ...IMG, photo: 'cat.jpg', mask: 'mask.png', hint: '从猫头向下，摸到尾巴' },
  belly: { aspect: 792 / 1200, cx: .5, cy: .47, photo: 'belly.jpg', mask: 'belly-mask.png', hint: '从胸口向下轻抚肚皮' }
}
// 毛色：在照片亮度上重新着色（0 = 原色）
const BELLY_COATS = [
  { name: '原色狸花', swatch: 'linear-gradient(135deg,#7a6a5a 50%,#f2f0ec 50%)' },
  { name: '橘白', swatch: 'linear-gradient(135deg,#d67830 50%,#fff 50%)' },
  { name: '黑猫', swatch: '#1c1816' },
  { name: '蓝猫', swatch: '#6b7078' },
  { name: '奶油', swatch: '#efd3ad' },
  { name: '银渐层', swatch: 'linear-gradient(135deg,#9aa0a6,#f4f4f4)' }
]

const COATS = [
  { name: '原色狸花', swatch: BELLY_COATS[0].swatch },
  { name: '橘虎斑', photo: 'mugi', swatch: '#ce8749' },
  { name: '黑猫', photo: 'kuro', swatch: '#24201f' },
  { name: '纯灰', photo: 'gray', swatch: '#72777e' },
  { name: '奶油', tint: 4, swatch: '#efd3ad' },
  { name: '银渐层', tint: 5, swatch: BELLY_COATS[5].swatch },
  { name: '三花', photo: 'hana', swatch: 'linear-gradient(130deg,#39332e 32%,#dc965e 32%,#dc965e 65%,#fff4df 65%)' },
  { name: '白猫', photo: 'shiro', swatch: '#f3eee5' },
  { name: '银灰虎斑', photo: 'mugi', silver: true, swatch: 'repeating-linear-gradient(60deg,#b8b7b2 0 8rpx,#666563 8rpx 13rpx)' },
  { name: '八字脸', photo: 'hachi', swatch: 'linear-gradient(120deg,#272727 50%,#fff 50%)' },
  { name: '玳瑁', photo: 'sabi', swatch: 'linear-gradient(55deg,#302724,#b87947,#322722)' },
  { name: '棕虎斑', photo: 'kiji', swatch: 'repeating-linear-gradient(60deg,#9b805e 0 8rpx,#473b32 8rpx 13rpx)' },
  { name: '暹罗', photo: 'siam', swatch: 'linear-gradient(50deg,#4b3838,#d8c6aa)' },
  { name: '布偶', photo: 'ragdoll', material: 'long', swatch: 'linear-gradient(50deg,#806e69,#f2ebe5)' },
  { name: '西伯利亚', photo: 'siberian', material: 'long', swatch: 'linear-gradient(130deg,#725d4d,#c9b199)' },
  { name: '挪威森林', photo: 'norwegian', material: 'long', swatch: 'linear-gradient(135deg,#5a4c40,#dfd6c5)' },
  { name: '斯芬克斯', photo: 'sphynx', material: 'skin', swatch: '#bb9286' }
]
const materialName = key => ({ long: '长毛', skin: '无毛' }[key] || '短毛')
const BODY_BOX = [.12,.275,.706,.518]
// 猫种身体贴图截自原图 (96,196,1184,550)，先还原坐标再应用体型。
const breedX = u => BODY_BOX[0]+(u*1517-96)/1184*BODY_BOX[2]
const breedY = v => BODY_BOX[1]+(v*935-196)/550*BODY_BOX[3]
const BREED_SPINE = breedY(.48)
const BREED_EARS = [[breedX(.132),breedY(.331)],[breedX(.123),breedY(.608)]]
const BODY_ROWS = 352 / 912, TAIL_ROWS = 104 / 912
const TABBY_TAIL_LENGTH = .202
// 原站尾巴的放松中线，映射到本页照片方向。z 是沿尾巴的弧长比例。
const TAIL_GUIDES = [[.749,.453],[.805,.470],[.873,.481],[.921,.514],[.952,.576],
  [.955,.646],[.944,.708],[.918,.755],[.879,.786],[.857,.794]].map(([u,v]) =>
  [IMG.tail[0]+.90*(u-.749), IMG.tail[1]+.88*(v-.453)])
// 插入曲线中点，保留照片尾巴的圆弧和尾尖切线。
const REST_TAIL = []
TAIL_GUIDES.forEach((point,i,points) => {
  REST_TAIL.push(point.slice())
  if (i === points.length-1) return
  const prev=points[Math.max(0,i-1)], next=points[i+1], after=points[Math.min(i+2,points.length-1)]
  REST_TAIL.push(point.map((v,k)=>(9*(v+next[k])-prev[k]-after[k])/16))
})
let tailLength = 0
REST_TAIL.forEach((p,i) => {
  if (i) tailLength += Math.hypot(p[0]-REST_TAIL[i-1][0],(p[1]-REST_TAIL[i-1][1])/IMG.aspect)
  p.push(tailLength)
})
REST_TAIL.forEach(p => { p[2] /= tailLength })
const SIZES = [65,72,79,86,93,100,103,106,108,111,114]
const GIRTHS = [80,84,88,92,96,100,108,116,124,132,140]
const SHAPE_KEY = 'cuddle-cats.proportions'
// 沿脊柱的渐变区间。头、尾根及前后爪以外的躯干才改变宽度。
const TORSO = { back: [.31,.435,.635,.751], belly: [.39,.50,.72,.82] }
function ramp(a,b,x) { const t = clamp((x-a)/(b-a),0,1); return t*t*(3-2*t) }
function bodyScale(key, axis, width) {
  const [a,b,c,d] = TORSO[key]
  return 1 + (width/100-1)*ramp(a,b,axis)*(1-ramp(c,d,axis))
}
function breedScale(axis, width, bare) {
  const u=((axis-BODY_BOX[0])/BODY_BOX[2]*1184+96)/1517
  const weight=(.15*ramp(.11,.18,u)+.40*ramp(.212,.300,u)+.45*ramp(.270,.440,u))*(1-ramp(.56,.744,u))
  const nape=bare ? .12*ramp(.153,.212,u)*(1-ramp(.227,.348,u)) : 0
  return 1+(width/100-1)*weight-nape
}
const VS = `attribute vec2 p; varying vec2 s; void main(){ s = vec2(p.x*.5+.5, .5-p.y*.5); gl_Position = vec4(p,0.,1.); }`
const FS = `#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 s;
uniform sampler2D img, msk, dsp;
uniform sampler2D handPhoto;
// 指腹屏幕坐标、手部贴图宽度（px）、手腕角度（rad）。宽度为 0 时隐藏。
uniform vec4 hand;
uniform float handOpacity;
uniform vec2 res, disp;        // 画布尺寸(px)；照片显示尺寸(px，宽已含胖瘦)
uniform float maxD, breath, earA, earB, tailA, coat, night, aspect, belly;
uniform sampler2D floorBounds, breedPhoto;
uniform float hasBreed, material, silver;
uniform vec4 bodyBox;
uniform vec3 joints[${REST_TAIL.length}];
uniform vec4 torso;
uniform vec4 skinContact; // 指腹中心(px)，皮肤牵引量(以猫图宽度为单位)
uniform float girth, zoom;
uniform vec2 pull;
uniform vec2 earL, earR, tail, ctr;
vec2 toUV(vec2 px){
  vec2 offset = px - res * vec2(.5, belly > .5 ? .47 : .50);
  if (belly < .5) offset = vec2(offset.y, -offset.x);
  return ctr + offset / disp;
}
// 只在照片以外重复边缘的木纹，竖屏上下仍然是连续的地板。
vec2 bodyUV(vec2 q){
  if(hasBreed>.5){
    float u=((q.x-bodyBox.x)/bodyBox.z*1184.+96.)/1517.;
    float weight=(.15*smoothstep(.11,.18,u)+.40*smoothstep(.212,.300,u)+.45*smoothstep(.270,.440,u))*(1.-smoothstep(.56,.744,u));
    float nape=material>1.5?.12*smoothstep(.153,.212,u)*(1.-smoothstep(.227,.348,u)):0.;
    q.y=${BREED_SPINE}+(q.y-${BREED_SPINE})/(1.+(girth-1.)*weight-nape);
    return q;
  }
  float axis = belly>.5?q.y:q.x;
  float scale = 1.+(girth-1.)*smoothstep(torso.x,torso.y,axis)*(1.-smoothstep(torso.z,torso.w,axis));
  if(belly>.5) q.x=.51+(q.x-.51)/scale;
  else q.y=.52+(q.y-.52)/scale;
  return q;
}
float woodEdge(float v, float band){
  float gap = max(-v, v-1.);
  if (gap <= 0.) return v;
  float offset = band - abs(mod(gap, band*2.) - band);
  return v < 0. ? offset : 1.-offset;
}
// 按列（地板）或行（地毯）从猫两边的真实纹理补出被遮挡的背景。
vec3 floorAt(vec2 raw){
  vec2 q=vec2(woodEdge(raw.x,.035),woodEdge(raw.y,.12));
  if(belly>.5 && any(notEqual(raw,q))) return vec3(.92,.89,.84);
  // 这张照片上方整排都是空地板，同一列内镜像延续木纹与板缝。
  if(belly<.5) return texture2D(img,vec2(q.x,.02+abs(mod(q.y,.48)-.24))).rgb;
  bool vertical=belly<.5;
  float axis=vertical?q.x:q.y, side=vertical?q.y:q.x;
  vec2 bounds=texture2D(floorBounds,vec2(axis,.5)).rg;
  vec3 original=texture2D(img,q).rgb;
  if(bounds.x>=bounds.y || side<bounds.x || side>bounds.y) return original;
  float lo=max(.001,bounds.x), hi=min(.999,bounds.y);
  float a=abs(mod(side-lo,2.*lo)-lo);
  float b=1.-abs(mod(hi-side,2.*(1.-hi))-(1.-hi));
  vec3 left=texture2D(img,vertical?vec2(axis,a):vec2(a,axis)).rgb;
  vec3 right=texture2D(img,vertical?vec2(axis,b):vec2(b,axis)).rgb;
  return mix(left,right,smoothstep(lo,hi,side));
}
vec2 rot(vec2 uv, vec2 c, float a, float r){
  vec2 d = (uv - c) * vec2(aspect, 1.);
  float w = 1. - smoothstep(0., r, length(d)); float t = -a * w;
  d = mat2(cos(t), sin(t), -sin(t), cos(t)) * d;
  return c + d / vec2(aspect, 1.);
}
float lum(vec3 c){ return dot(c, vec3(.299,.587,.114)); }
vec4 handAt(vec2 px){
  vec2 delta = px - hand.xy;
  float cs = cos(hand.w), sn = sin(hand.w);
  vec2 local = vec2(cs*delta.x + sn*delta.y, -sn*delta.x + cs*delta.y);
  vec2 uv = vec2(.345,.031) + local / (hand.z * vec2(1.,2.));
  // 只循环袖口以下的针织纹理，手掌与手腕始终按照片原比例绘制。
  if (uv.y > .92) uv.y = .92 - (.12 - abs(mod(uv.y-.92,.24)-.12));
  if (uv.x<0. || uv.x>1. || uv.y<0. || uv.y>1.) return vec4(0.);
  return texture2D(handPhoto, uv);
}
vec3 drawHand(vec3 scene, vec2 px){
  if (hand.z <= 0.) return scene;
  vec4 skin = handAt(px);
  float shadow = handAt(px - vec2(2.,4.)).a;
  vec3 color = mix(scene * (1.-.08*shadow), skin.rgb * mix(vec3(1.),vec3(.60,.64,.78),night), skin.a);
  return mix(scene, color, handOpacity);
}
// 尾巴单独合成。先逆算沿尾轴的伸缩，再逆算侧向弯曲。
float tailLine(float u){ return tail.y - .32*(u-tail.x); }
float tailPart(vec2 q){
  return smoothstep(tail.x-.014,tail.x+.018,q.x)*(1.-smoothstep(.056,.078,abs(q.y-tailLine(q.x))));
}
vec2 tailSource(vec2 q){
  float t = (q.x-tail.x)/(${TABBY_TAIL_LENGTH}+pull.x);
  return vec2(tail.x+${TABBY_TAIL_LENGTH}*t,q.y-pull.y*t-tailA*.20*t*t);
}
float inPhoto(vec2 q){return step(0.,min(q.x,q.y))*step(max(q.x,q.y),1.);}
vec4 atlas(vec2 q, bool tailSprite){
  if(inPhoto(q)<.5) return vec4(0.);
  q.y=tailSprite?352./912.+q.y*104./912.:q.y*352./912.;
  vec3 c=texture2D(breedPhoto,q).rgb;
  if(silver>.5){float l=dot(c,vec3(.21,.72,.07)); c=vec3(.03)+vec3(.94,.95,.95)*smoothstep(.10,.87,l);}
  return vec4(c,texture2D(breedPhoto,q+vec2(0.,.5)).r);
}
// 最近一段的切线决定贴图方向。距离使用等比例的照片坐标。
vec4 breedTail(vec2 p){
  if(p.x<tail.x-.045) return vec4(0.);
  p.y/=aspect;
  float best=1.,at=0.,normal=0.;
  for(int i=0;i<${REST_TAIL.length-1};i++){
    vec3 a=joints[i],b=joints[i+1];
    vec2 delta=(b.xy-a.xy)/vec2(1.,aspect);
    vec2 rel=p-a.xy/vec2(1.,aspect);
    float f=clamp(dot(rel,delta)/max(dot(delta,delta),.000001),0.,1.);
    vec2 gap=rel-f*delta;
    if(dot(gap,gap)<best){
      best=dot(gap,gap); vec2 axis=normalize(delta);
      at=mix(a.z,b.z,f)+dot(gap,axis)/${tailLength};
      normal=dot(gap,vec2(-axis.y,axis.x));
    }
  }
  return atlas(vec2((20.+at*635.)/684.,.5+normal/.123),true);
}
vec3 recolor(vec3 c){
  float l = lum(c);
  if (coat < .5) return c;
  if (coat < 1.5) { vec3 o = mix(vec3(.36,.15,.05), vec3(.93,.52,.2), smoothstep(.05,.5,l)); return mix(o, c * vec3(1.,.97,.93), smoothstep(.55,.85,l)); }
  if (coat < 2.5) return vec3(.045,.04,.04) + vec3(.32,.3,.3) * l * l;
  if (coat < 3.5) return mix(mix(vec3(.2,.22,.27), vec3(.6,.63,.69), smoothstep(.05,.6,l)), c * vec3(.96,.97,1.), smoothstep(.7,.9,l));
  if (coat < 4.5) return mix(vec3(.62,.45,.3), vec3(1.,.93,.82), smoothstep(.1,.75,l));
  return mix(vec3(.32,.34,.37), vec3(.97,.97,.98), smoothstep(.0,.7,l));
}
// 毛根固定在照片上。一小束毛共用朝向，越靠近毛尖，梳动和分叉越明显。
vec3 combFur(vec3 color, vec2 uv, vec2 motion, float strength){
  vec2 photo = belly > .5 ? uv * vec2(792.,1200.) : vec2(1.-uv.y,uv.x) * vec2(1086.,1448.);
  float pile = material>.5 ? 1.58 : 1.;
  vec2 grid = photo / (13.*pile);
  vec2 cell = floor(grid), within = fract(grid);
  float ridges = 0., grooves = 0.;
  for (int j=-1; j<=1; j++) for (int i=-1; i<=1; i++){
    vec2 offset = vec2(float(i),float(j));
    vec2 seed = fract((cell+offset) * vec2(.1031,.1137));
    seed = fract((seed + dot(seed, seed.yx+19.19)) * (seed.yx+.37));
    vec2 root = offset + .12 + seed * .76;
    vec2 rest = normalize(vec2((seed.x-.5)*.65, 1.));
    vec2 tip = rest*(.32*pile) + motion * (.72 + .24*seed.y) * strength;
    vec2 axis = tip / max(length(tip),.001);
    vec2 local = within-root;
    float t = dot(local,axis) / max(length(tip),.001);
    if (t<=0. || t>=1.) continue;
    float across = dot(local,vec2(-axis.y,axis.x));
    across -= (seed.y-.5)*.38*t*(1.-t);
    float spread = (.09 + .09*t)/sqrt(pile);
    float strand = clamp(floor(across/spread+.5),-1.,1.)*spread;
    float dist = across-strand;
    float taper = smoothstep(0.,.20,t)*(1.-smoothstep(.60,1.,t));
    ridges = max(ridges, taper*(1.-smoothstep(.015,.078,abs(dist))));
    grooves = max(grooves, taper*(1.-smoothstep(.02,.09,abs(dist-.07))));
  }
  return color + strength*(ridges*(.14+.10*(1.-color)) - grooves*(.09+.13*color));
}
// 指腹前方的两道皮褶。肩颈比头部和尾根更容易随手指移动。
vec3 skinFold(vec2 px, vec2 uv){
  float pull=length(skinContact.zw);
  if(pull<.00018) return vec3(0.);
  vec2 axis=skinContact.zw/pull;
  float width=disp.x*.90;
  vec2 delta=(px-skinContact.xy)/width;
  float along=dot(delta,axis), crosswise=dot(delta,vec2(-axis.y,axis.x))/.06;
  if(abs(crosswise)>2.4 || along<-.135 || along>.14) return vec3(0.);
  float u=(uv.x-bodyBox.x)/bodyBox.z*1184./1517.+96./1517.;
  float neck=(u-.287)/.128, nape=exp(-neck*neck);
  float mobility=(.51+.49*nape)*(.32+.68*smoothstep(.145,.231,u))*(1.-smoothstep(.702,.806,u));
  float amount=min(pull/.032,1.)*mobility*exp(-crosswise*crosswise);
  float center=.038-.014*min(crosswise*crosswise,2.)+.003*crosswise;
  float ridge=(along-center)/.015, second=(along-center-.032)/.017;
  float mainFold=exp(-ridge*ridge), fineFold=exp(-second*second);
  float drag=(along+.014)/(along<-.014?.074:.046);
  float shift=amount*(.018*exp(-drag*drag)-.003*mainFold);
  float light=dot(axis,vec2(.82,-.57));
  return vec3(width*axis*shift,amount*(light*(.23*ridge*mainFold+.093*second*fineFold*nape)-.031*mainFold));
}
void main(){
  vec2 px = s * res;
  vec2 raw = toUV(px);
  vec2 uv0 = bodyUV(raw);
  // 手指推毛位移（屏幕像素）→ 照片 uv
  vec4 field=texture2D(dsp,s);
  vec2 d=(field.rg*255.-128.)/127.*maxD;
  bool inside = all(greaterThanEqual(uv0, vec2(0.))) && all(lessThanEqual(uv0,vec2(1.)));
  // 仰躺遮罩的红通道为轮廓，绿通道为可形变的胸腹，避开脸和前爪。
  vec4 mask = texture2D(msk, clamp(uv0,0.,1.));
  float softness = inside ? (belly > .5 ? mask.g : mask.r) : 0.;
  if(hasBreed>.5) softness=atlas((uv0-bodyBox.xy)/bodyBox.zw,false).a;
  d *= softness;
  vec3 fold=material>1.5 ? skinFold(px,uv0)*softness : vec3(0.);
  vec2 shift=material>1.5 ? fold.xy : d*(material>.5?.57:.46);
  vec2 uv = bodyUV(toUV(px-shift));
  if (belly > .5) {
    uv -= (uv0 - vec2(.52,.65)) * vec2(2.5,1.) * (breath-1.) * softness;
  } else {
    uv = ctr + (uv - ctr) / breath;
    uv = rot(uv, earL, earA, .10); uv = rot(uv, earR, earB, .10);

  }
  float m = texture2D(msk, clamp(uv, 0., 1.)).r;
  if (belly < .5) m *= 1.-tailPart(uv);
  m *= inPhoto(uv);
  vec3 bg = floorAt(ctr+(raw-ctr)*zoom);
  vec3 cat = recolor(texture2D(img, clamp(uv, 0., 1.)).rgb);
  if(hasBreed>.5){vec4 body=atlas((uv-bodyBox.xy)/bodyBox.zw,false); cat=body.rgb; m=body.a;}
  // 两个姿势在屏幕上的顺毛方向均向下。
  float mag = clamp(length(d) / maxD, 0., 1.);
  if(material>1.5){
    cat*=1.+fold.z;
  } else {
    float nap=(field.a*255.-128.)/127.*softness;
    cat*=1.+.12*max(nap,0.)-.16*max(-nap,0.);
    float strength=max(.48*smoothstep(.025,.55,mag),field.b)*softness;
    if(strength>.02 && m>.1){
      vec2 axis=mag>.02 ? normalize(d) : vec2(0.,-1.);
      cat=combFur(cat,uv0,axis,strength);
    }
  }
  if (hasBreed>.5){
    vec4 tailColor=breedTail(raw); bg=mix(bg,tailColor.rgb,tailColor.a);
  } else if (belly < .5) {
    vec2 tq = tailSource(raw);
    float tm = texture2D(msk,clamp(tq,0.,1.)).r*inPhoto(tq)*tailPart(tq);
    vec3 tc = recolor(texture2D(img,clamp(tq,0.,1.)).rgb);
    bg = mix(bg,tc,tm);
  }
  vec3 col = mix(bg, cat, m);
  if (night > .5) {
    col *= vec3(.5, .56, .74);
    float lamp = exp(-length((s - vec2(.92, .08)) * vec2(res.x/res.y, 1.)) * 2.6);
    col += vec3(.32, .19, .08) * lamp * (.4 + lum(col));
    col *= 1. - .45 * smoothstep(.35, .85, length(s - .5));
  } else {
    col *= 1.02 + .06 * sin((s.x - s.y) * 9.);   // 窗外阳光斑驳
  }
  gl_FragColor = vec4(drawHand(col,px), 1.);
}`

Page({
  data: { coats: COATS, materialLabel: '短毛', idx: 0, vib: true, sound: true,
    pose: 'back', night: false, panel: false, size: 100, girth: 100, sizeStep: 5, girthStep: 5, purrText: POSES.back.hint },

  onLoad() {
    const saved = wx.getStorageSync(SHAPE_KEY) || {}
    const sizeStep = SIZES.indexOf(saved.size), girthStep = GIRTHS.indexOf(saved.girth)
    if (sizeStep >= 0 && girthStep >= 0) this.setData({ sizeStep, girthStep, size: saved.size, girth: saved.girth })
  },
  onReady() {
    this.purr = new Purr()
    wx.createSelectorQuery().select('#gl').fields({ node: true, size: true })
      .select('#fx').fields({ node: true, size: true })
      .select('#pet-surface').boundingClientRect().selectViewport().scrollOffset().exec(res => {
        const dpr = wx.getWindowInfo().pixelRatio
        const W = this.W = res[0].width, H = this.H = res[0].height
        this.surfaceRect = res[2]
        this.pageOrigin = { x: res[2].left + res[3].scrollLeft, y: res[2].top + res[3].scrollTop }
        this.dpr = dpr
        const glc = res[0].node; glc.width = W * dpr; glc.height = H * dpr
        const fx = res[1].node; fx.width = W * dpr; fx.height = H * dpr
        this.glc = glc; this.fx = fx.getContext('2d')
        this.initState(); this.initGL(glc)
        const loop = () => { if (this.disposed) return; this.frame(); glc.requestAnimationFrame(loop) }
        loop()
      })
  },
  onShow() { this.purr && this.purr.resume() },
  onHide() { this.handPoint = null; this.onEnd(); this.purr && this.purr.suspend() },
  onUnload() { this.disposed = true; this.purr && this.purr.destroy() },

  initState() {
    const { W, H } = this
    this.GW = 48; this.GH = Math.round(48 * H / W); this.cellPx = W / this.GW
    this.dx = new Float32Array(this.GW * this.GH); this.dy = new Float32Array(this.GW * this.GH)
    this.raised = new Float32Array(this.dx.length); this.nap = new Float32Array(this.dx.length)
    this.skinContact = { x: 0, y: 0, dx: 0, dy: 0, moved: 0, time: Date.now() }
    this.furFrameTime = Date.now()
    this.buf = new Uint8Array(this.GW * this.GH * 4)
    this.maxD = W * 0.05
    this.touch = null; this.hearts = []; this.pet = 0; this.lastVib = 0
    this.ears = [{ a: 0, v: 0 }, { a: 0, v: 0 }]; this.tail = { phase: 0, amp: .04, flick: 0, x: 0, y: 0, angle: 0, grip: null, releaseTime: 0, slipped: false }
    this.joints = new Float32Array([].concat(...REST_TAIL))
    this.handAngle = -.68; this.targetHandAngle = -.68
    this.handPoint = null; this.handOpacity = 0; this.handFrameTime = 0; this.handVisibleUntil = 0
  },

  initGL(c) {
    const gl = this.gl = c.getContext('webgl', { antialias: false, premultipliedAlpha: false })
    const sh = (t, src) => { const s = gl.createShader(t); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s }
    const pr = this.prog = gl.createProgram()
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(pr); gl.useProgram(pr)
    const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b)
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW)
    const loc = gl.getAttribLocation(pr, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0)
    this.U = {}; ['img', 'msk', 'dsp', 'res', 'disp', 'maxD', 'breath', 'earA', 'earB', 'breedPhoto', 'hasBreed', 'material', 'skinContact', 'silver', 'bodyBox', 'joints[0]', 'floorBounds', 'torso', 'girth', 'zoom', 'tailA', 'pull', 'coat', 'night', 'aspect', 'earL', 'earR', 'tail', 'ctr', 'belly', 'hand', 'handPhoto', 'handOpacity']
      .forEach(n => this.U[n] = gl.getUniformLocation(pr, n))
    const tex = (unit) => { const t = gl.createTexture(); gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t)
      ;[[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([k, v]) => gl.texParameteri(gl.TEXTURE_2D, k, v)); return t }
    this.tDsp = tex(2)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.GW, this.GH, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.buf)
    this.loaded = 0
    this.poseTextures = [tex(0), tex(1)]
    const handTexture = tex(3)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    gl.uniform1i(this.U.handPhoto, 3)
    const sprite = c.createImage()
    sprite.onload = () => {
      if (this.disposed) return
      gl.activeTexture(gl.TEXTURE3)
      gl.bindTexture(gl.TEXTURE_2D, handTexture)
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sprite)
      this.handReady = true
    }
    sprite.onerror = () => console.error('抚摸手部素材加载失败')
    sprite.src = '/assets/petting-hand.png'
    gl.uniform1i(this.U.img, 0); gl.uniform1i(this.U.msk, 1); gl.uniform1i(this.U.dsp, 2)
    this.breedTexture = tex(4)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4))
    gl.uniform1i(this.U.breedPhoto,4)
    this.coatTicket = 0
    this.boundsTexture = tex(6)
    gl.uniform1i(this.U.floorBounds, 6)
    this.loadPose(this.data.pose)
  },

  async loadPose(key) {
    if (this.loadingPose || !this.poseTextures) return
    this.loadingPose = true
    this.coatTicket++
    const pose = POSES[key], gl = this.gl
    const image = name => new Promise((resolve, reject) => {
      const im = this.glc.createImage()
      im.onload = () => resolve(im)
      im.onerror = reject
      im.src = '/assets/' + name
    })
    try {
      const images = await Promise.all([image(pose.photo), image(pose.mask)])
      if (this.disposed) return
      images.forEach((im, unit) => {
        gl.activeTexture(gl.TEXTURE0 + unit)
        gl.bindTexture(gl.TEXTURE_2D, this.poseTextures[unit])
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im)
      })
      const { width, height } = images[1], pixels = new Uint8Array(width * height * 4)
      const fb = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.poseTextures[1], 0)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.deleteFramebuffer(fb)
      this.mask = { pixels, width, height }
      this.loadFloorBounds(key)
      this.initState()
      this.breed = null
      this.loaded = 2
      this.setData({ pose: key, coats: key === 'back' ? COATS : BELLY_COATS, idx: 0, materialLabel: '短毛', purrText: pose.hint, panel: false })
    } catch (error) {
      if (!this.disposed) wx.showToast({ title: '照片加载失败，请重试', icon: 'none' })
    } finally {
      this.loadingPose = false
    }
  },

  loadFloorBounds(key) {
    const gl = this.gl, { pixels, width, height } = this.mask
    const vertical = key === 'back', n = vertical ? width : height, span = vertical ? height : width
    const bounds = new Uint8Array(n * 4)
    for (let i = 0; i < n; i++) {
      let lo = span, hi = -1
      for (let j = 0; j < span; j++) {
        const pixel = vertical ? j * width + i : i * width + j
        if (pixels[pixel * 4] > 6) { lo = Math.min(lo,j); hi = j }
      }
      bounds[i*4] = hi < 0 ? 255 : clamp(Math.floor(255*(lo/span-.021)),0,255)
      bounds[i*4+1] = hi < 0 ? 0 : clamp(Math.ceil(255*(hi/span+.026)),0,255)
      bounds[i*4+3] = 255
    }
    gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D,this.boundsTexture)
    gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,n,1,0,gl.RGBA,gl.UNSIGNED_BYTE,bounds)
  },
  // 照片在屏幕上的显示尺寸（体型参数在这里生效）
  layout() {
    const z = this.catZoom()
    if (this.data.pose === 'belly') {
      const dh = Math.min(this.H, this.W / POSES.belly.aspect) * z
      return { dw: dh * POSES.belly.aspect, dh }
    }
    // 原图遮罩沿 u 占 419/512，沿 v 占 180/384。旋转后长轴沿屏幕高度。
    const dw = Math.min(this.H * .88 / (419 / 512), this.W * .90 * IMG.aspect / (180 / 384)) * z
    return { dw, dh: dw / IMG.aspect }
  },
  catZoom() {
    return this.data.size/100*(this.data.coats[this.data.idx].material==='skin' ? .95 : 1)
  },
  torsoWidth() {
    const width=this.data.girth
    if (this.data.coats[this.data.idx].material!=='skin') return width
    return width<=100 ? width*.8 : 80*Math.pow(1.75,(width-100)/40)
  },
  toScreen(u, v) {
    const { dw, dh } = this.layout(), pose = POSES[this.data.pose]
    if (this.breed) v=BREED_SPINE+(v-BREED_SPINE)*breedScale(u,this.torsoWidth(),this.data.coats[this.data.idx].material==='skin')
    else if (this.data.pose === 'back') v = .52 + (v-.52)*bodyScale('back',u,this.torsoWidth())
    else u = .51 + (u-.51)*bodyScale('belly',v,this.torsoWidth())
    const du = (u - pose.cx) * dw, dv = (v - pose.cy) * dh
    return this.data.pose === 'back' ? [this.W / 2 - dv, this.H / 2 + du] : [this.W / 2 + du, this.H * .47 + dv]
  },
  toUV(x, y) {
    const { dw, dh } = this.layout(), pose = POSES[this.data.pose]
    if (this.data.pose === 'back') {
      const u = pose.cx + (y-this.H/2)/dw, v = pose.cy - (x-this.W/2)/dh
      if (this.breed) return [u, BREED_SPINE+(v-BREED_SPINE)/breedScale(u,this.torsoWidth(),this.data.coats[this.data.idx].material==='skin')]
      return [u, .52+(v-.52)/bodyScale('back',u,this.torsoWidth())]
    }
    const v = pose.cy+(y-this.H*.47)/dh, u = pose.cx+(x-this.W/2)/dw
    return [.51+(u-.51)/bodyScale('belly',v,this.torsoWidth()),v]
  },
  onCat(x, y) {
    if (!this.mask) return false
    const [u, v] = this.toUV(x, y)
    if (this.breed) return this.maskAt(u,v,0) || !!this.breedTailHit(u,v)
    if (this.data.pose === 'back') {
      if (this.isTail(...this.tailUV(u, v))) return true
      if (this.isTail(u, v)) return false
    }
    return this.maskAt(u, v, this.data.pose === 'belly' ? 1 : 0)
  },
  maskAt(u, v, channel) {
    if (this.breed) return this.atlasHit((u-BODY_BOX[0])/BODY_BOX[2], (v-BODY_BOX[1])/BODY_BOX[3],false)
    if (u < 0 || u >= 1 || v < 0 || v >= 1) return false
    const { pixels, width, height } = this.mask
    return pixels[(Math.floor(v * height) * width + Math.floor(u * width)) * 4 + channel] >= 128
  },

  // ---------- 手势 ----------
  wristAngle(point, directionX) {
    const wristX = this.W * (.81 - .16 * directionX)
    return clamp(Math.atan2(point.x - wristX, Math.max(this.H - point.y, 24)), -.95, .85)
  },
  pt(e) {
    const touches = e.touches && e.touches.length ? e.touches : e.changedTouches || []
    const t = this.touch ? touches.find(point => point.identifier === this.touch.id) : touches[0]
    if (!t) return null
    if (Number.isFinite(t.clientX) && Number.isFinite(t.clientY)) {
      return { id: t.identifier, x: t.clientX - this.surfaceRect.left, y: t.clientY - this.surfaceRect.top }
    }
    if (Number.isFinite(t.pageX) && Number.isFinite(t.pageY)) {
      return { id: t.identifier, x: t.pageX - this.pageOrigin.x, y: t.pageY - this.pageOrigin.y }
    }
    if (Number.isFinite(t.x) && Number.isFinite(t.y)) return { id: t.identifier, x: t.x, y: t.y }
    return null
  },
  onStart(e) {
    if (this.touch || !this.mask || this.loadingPose || this.data.panel) return
    const point = this.pt(e)
    if (!point) return
    this.tail.slipped = false
    this.touch = point
    this.handAngle = this.targetHandAngle = this.wristAngle(point, 0)
    this.handPoint = point; this.handOpacity = 1; this.handFrameTime = Date.now()
    this.handVisibleUntil = this.handFrameTime + 180
    this.grabTail(this.touch)
    this.react(this.touch.x, this.touch.y, 1)
    this.purr && this.purr.resume()
  },
  onMove(e) {
    if (!this.touch) return
    const p = this.pt(e)
    if (!p) return
    const dx = p.x - this.touch.x, dy = p.y - this.touch.y
    const distance = Math.hypot(dx, dy)
    if (distance >= 1) this.targetHandAngle = this.wristAngle(p, dx / distance)
    if (!this.dragTail(p) && (!this.tail.slipped || this.toUV(p.x,p.y)[0]<IMG.tail[0])) {
      this.brush(this.touch.x, this.touch.y, p.x, p.y)
      this.grabTail(p)
    }
    this.touch = p
    this.handPoint = p
  },
  onEnd(e) {
    if (e && this.touch && (e.touches || []).some(t => t.identifier === this.touch.id)) return
    this.touch = null; this.releaseTail()
  },
  releaseTail() {
    if (!this.tail || !this.tail.grip) return
    const tail=this.tail, immediate=Math.random()<.10
    tail.grip=null
    tail.releaseTime=Date.now()+(immediate?0:1050+Math.random()*550)
    tail.curlDuration=immediate?1300:1440+880*Math.random()
    tail.released={x:tail.x,y:tail.y,angle:tail.angle}
    if (this.breed) {
      tail.released.angles=REST_TAIL.slice(1).map((_,i)=>{
        const k=3*i,j=this.joints
        return Math.atan2((j[k+4]-j[k+1])/IMG.aspect,j[k+3]-j[k])
      })
    }
  },

  restTail(now, sway) {
    const tail=this.tail, from=tail.released
    const phase=from ? clamp((now-tail.releaseTime)/tail.curlDuration,0,1) : 1
    const settled=ramp(0,1,phase)
    tail.angle=from ? from.angle*(1-settled)+sway*settled : sway
    tail.x=from ? from.x*(1-settled) : 0
    tail.y=from ? from.y*(1-settled) : 0
    if (this.breed) {
      // 尾尖先开始卷回，尾根稍后跟上。插值关节角以保持每段弧长。
      for (let i=1;i<REST_TAIL.length;i++) {
        const [u,v,t]=REST_TAIL[i], [pu,pv,prev]=REST_TAIL[i-1]
        const shift=sway*.20*(t*t-prev*prev)
        const rest=Math.atan2((v-pv+shift)/IMG.aspect,u-pu)
        const start=from ? from.angles[i-1] : rest
        const diff=Math.atan2(Math.sin(rest-start),Math.cos(rest-start))
        const progress=ramp(0,.78,phase-.22*(1-prev))
        const angle=start+diff*progress, length=(t-prev)*tailLength, k=3*i
        this.joints[k]=this.joints[k-3]+Math.cos(angle)*length
        this.joints[k+1]=this.joints[k-2]+Math.sin(angle)*length*IMG.aspect
      }
    }
    if (phase===1) tail.released=null
  },

  tailUV(u, v) {
    const t = (u - IMG.tail[0]) / (TABBY_TAIL_LENGTH + this.tail.x)
    return [IMG.tail[0] + TABBY_TAIL_LENGTH * t, v - this.tail.y * t - this.tail.angle * .20 * t * t]
  },
  isTail(u, v) {
    return this.data.pose === 'back' && u >= IMG.tail[0] &&
      Math.abs(v - IMG.tail[1] + .32 * (u - IMG.tail[0])) < .065 && this.maskAt(u, v, 0)
  },
  grabTail(point) {
    if (this.data.pose !== 'back') return
    const [u, v] = this.toUV(point.x, point.y)
    if (this.tail.slipped) {
      if (u>=IMG.tail[0]) return
      this.tail.slipped=false
    }
    if (this.breed) {
      const at = this.breedTailHit(u,v)
      if (at && u>IMG.tail[0]+.015) {
        this.tail.grip = { at, farthest: u, farthestAt: at, initial: this.joints.slice() }
      }
      return
    }
    const [a, b] = this.tailUV(u, v)
    if (this.isTail(a, b)) {
      this.tail.grip = { a, offset: b - IMG.tail[1] + .32*(a-IMG.tail[0]), t: Math.max(.12,(a-IMG.tail[0])/TABBY_TAIL_LENGTH) }
    }
  },
  dragTail(point) {
    const tail = this.tail, grip = tail.grip
    if (!grip) return false
    const [u, v] = this.toUV(point.x, point.y)
    if (u < IMG.tail[0]) { this.releaseTail(); return false }
    if (this.breed) {
      const distance = Math.hypot(u - IMG.tail[0], (v - IMG.tail[1]) / IMG.aspect)
      const slide = grip.farthestAt + Math.min(0, u - grip.farthest) / tailLength
      grip.at = clamp(Math.max(distance / tailLength, slide), .01, 1)
      if (u >= grip.farthest) { grip.farthest = u; grip.farthestAt = grip.at }
      this.bendTail(grip, u, v)
      if (distance > tailLength + .028) { this.releaseTail(); tail.slipped = true }
      return true
    }
    // 直尾只留少量轴向伸缩；再向外拖时，抓点会滑过毛纹直至尾尖。
    tail.x = clamp((u-grip.a)/grip.t,-.025,.025)
    const length = TABBY_TAIL_LENGTH+tail.x
    const at = clamp((u-IMG.tail[0])/length,.09,1)
    const center = IMG.tail[1]-.32*TABBY_TAIL_LENGTH*at
    tail.y = clamp((v-center-grip.offset)/at-tail.angle*.20*at,-.37,.37)
    if (u > IMG.tail[0]+length+.018) { this.releaseTail(); tail.slipped = true }
    return true
  },

  bendTail(grip, u, v) {
    // 在等比例坐标里求解从尾根到指腹的关节。抓点可以位于一段中间。
    const joints = this.joints, rest = grip.initial, metric = IMG.aspect
    const last = REST_TAIL.findIndex(point => point[2] >= grip.at)
    const chain = [[IMG.tail[0], IMG.tail[1] / metric]]
    const lengths = [0]
    for (let i = 1; i <= last; i++) {
      const end = Math.min(grip.at, REST_TAIL[i][2])
      lengths.push((end - REST_TAIL[i - 1][2]) * tailLength)
      chain.push([rest[3*i], rest[3*i+1] / metric])
    }
    const root = chain[0].slice(), target = [u, v / metric]
    const distance = Math.hypot(target[0]-root[0], target[1]-root[1])
    const align = (point, anchor, length) => {
      const dx = point[0]-anchor[0], dy = point[1]-anchor[1]
      const norm = Math.hypot(dx, dy)
      point[0] = anchor[0] + length * (norm > 1e-8 ? dx/norm : 1)
      point[1] = anchor[1] + length * (norm > 1e-8 ? dy/norm : 0)
    }
    if (distance >= grip.at * tailLength - .0001) {
      for (let i = 1; i <= last; i++) {
        chain[i] = target.slice()
        align(chain[i], chain[i-1], lengths[i])
      }
    } else {
      for (let pass = 0; pass < 14; pass++) {
        chain[last] = target.slice()
        for (let i = last-1; i >= 0; i--) align(chain[i], chain[i+1], lengths[i+1])
        chain[0] = root.slice()
        for (let i = 1; i <= last; i++) align(chain[i], chain[i-1], lengths[i])
        if (Math.hypot(chain[last][0]-target[0], chain[last][1]-target[1]) < .0004) break
      }
    }
    // 补全抓点所在关节，并让未抓住的一截随前一段转动，保留尾尖的卷度。
    const k = 3*last
    const angle = Math.atan2(chain[last][1]-chain[last-1][1], chain[last][0]-chain[last-1][0])
    const turn = angle - Math.atan2((rest[k+1]-rest[k-2])/metric, rest[k]-rest[k-3])
    const remaining = (REST_TAIL[last][2]-grip.at)*tailLength
    chain[last][0] += remaining*Math.cos(angle)
    chain[last][1] += remaining*Math.sin(angle)
    for (let i = 1; i <= last; i++) {
      joints[3*i] = chain[i][0]; joints[3*i+1] = chain[i][1]*metric
    }
    for (let i = k+3; i < joints.length; i += 3) {
      const dx = rest[i]-rest[i-3], dy = (rest[i+1]-rest[i-2])/metric
      joints[i] = joints[i-3] + dx*Math.cos(turn) - dy*Math.sin(turn)
      joints[i+1] = joints[i-2] + (dx*Math.sin(turn) + dy*Math.cos(turn))*metric
    }
  },

  react(x, y, f) {
    if (this.data.pose === 'belly' || !this.onCat(x, y)) return
    const [u, v] = this.toUV(x, y)
    const near = (uv, r) => Math.hypot(u - uv[0], (v - uv[1]) / IMG.aspect) < r
    if (near(this.breed ? BREED_EARS[0] : IMG.earL, .052)) this.ears[0].v += (Math.random() < .5 ? -1 : 1) * 0.35 * f
    if (near(this.breed ? BREED_EARS[1] : IMG.earR, .052)) this.ears[1].v += (Math.random() < .5 ? -1 : 1) * 0.35 * f
    if (near(IMG.head, .055)) { this.ears[0].v += 0.15 * f; this.ears[1].v -= 0.15 * f }
    if (u >= IMG.tail[0] && Math.abs(v - IMG.tail[1]) < .12) this.tail.flick = Math.min(1, this.tail.flick + 0.4 * f)
  },

  brush(x0, y0, x1, y1) {
    const dx = x1 - x0, dy = y1 - y0, dist = Math.hypot(dx, dy); if (dist < 0.5) return
    const { GW, GH, cellPx, maxD } = this, R = this.W * 0.105, ux = dx / dist, uy = dy / dist
    const steps = Math.ceil(dist / (R * 0.4))
    const material = this.data.coats[this.data.idx].material
    let furDistance = 0
    for (let s = 1; s <= steps; s++) {
      const cx = x0 + dx * s / steps, cy = y0 + dy * s / steps
      if (!this.onCat(cx, cy)) continue
      furDistance += dist / steps
      if (material === 'skin') continue
      // 两张照片都头朝上，背部两侧的毛稍微偏向外侧。
      const [u,v] = this.toUV(cx,cy)
      const grainX = clamp(3.5*(this.data.pose==='back' ? .52-v : u-.51),-1,1)
      const grainLength = Math.hypot(grainX,.83)
      const along = (ux*grainX+uy*.83)/grainLength
      const cross = (ux*.83-uy*grainX)/grainLength
      const lift = clamp(-1.36*along+(material==='long'?.47:.18)*Math.abs(cross),0,1)
      const i0 = Math.max(0, ((cx - R) / cellPx) | 0), i1 = Math.min(GW - 1, ((cx + R) / cellPx) | 0)
      const j0 = Math.max(0, ((cy - R) / cellPx) | 0), j1 = Math.min(GH - 1, ((cy + R) / cellPx) | 0)
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const px = (i + .5) * cellPx, py = (j + .5) * cellPx, d = Math.hypot(px - cx, py - cy); if (d > R) continue
        const f = (1 - d / R) ** 2 * (dist / steps) * 0.60, k = j * GW + i
        this.dx[k] += ux * f; this.dy[k] += uy * f
        const deposit = 1-Math.exp(-f/(R*.18))
        this.raised[k] += (lift-this.raised[k])*deposit
        this.nap[k] += (along-this.nap[k])*deposit
        const m = Math.hypot(this.dx[k], this.dy[k]); if (m > maxD) { this.dx[k] *= maxD / m; this.dy[k] *= maxD / m }
      }
    }
    if (Math.random() < 0.15) this.react(x1, y1, 0.5)
    if (!furDistance) return
    if (material === 'skin' && this.onCat(x1,y1)) this.pushSkin(x1,y1,dx,dy)
    this.pet = Math.min(100, this.pet + furDistance * (0.04 + 0.04 * Math.max(0, uy)))
    const now = Date.now()
    if (this.data.vib && this.pet > 20 && now - this.lastVib > 220) { this.lastVib = now; wx.vibrateShort({ type: 'light' }) }
    if (this.onCat(x1, y1) && Math.random() < 0.04 * (this.pet / 40)) this.hearts.push({ x: x1, y: y1 - 30, vy: -1 - Math.random(), life: 1 })
  },

  // ---------- 控制 ----------
  togglePose() { return this.loadPose(this.data.pose === 'back' ? 'belly' : 'back') },
  smooth() {
    this.dx.fill(0); this.dy.fill(0); this.raised.fill(0); this.nap.fill(0)
    this.skinContact.dx=0; this.skinContact.dy=0
  },
  relaxSkin(now) {
    const c=this.skinContact
    const decay=Math.exp(-Math.max(0,now-c.time)/(this.touch && !this.tail.grip ? 115 : 95))
    c.dx*=decay; c.dy*=decay; c.time=now
  },
  pushSkin(x,y,dx,dy) {
    const c=this.skinContact, now=Date.now()
    this.relaxSkin(now)
    const dt=clamp((now-c.moved)/1000,1/240,.075), width=this.layout().dw*.90
    const gain=.115*(1-Math.exp(-dt/.115))*.9
    c.dx+=gain*clamp(dx/(width*dt),-.8,.8)
    c.dy+=gain*clamp(dy/(width*dt),-.8,.8)
    const scale=Math.min(1,.032/(Math.hypot(c.dx,c.dy)||1))
    c.dx*=scale; c.dy*=scale; c.x=x; c.y=y; c.moved=now
  },
  toggleVib() { this.setData({ vib: !this.data.vib }) },
  toggleSound() { const s = !this.data.sound; this.setData({ sound: s }); if (this.purr) { this.purr.enabled = s; this.purr.resume() } },
  toggleNight() { const n = !this.data.night; this.setData({ night: n }); wx.setNavigationBarColor({ frontColor: n ? '#ffffff' : '#000000', backgroundColor: n ? '#1d1c26' : '#FBF3EA' }) },
  openPanel() { this.handPoint = null; this.onEnd(); this.setData({ panel: true }) },
  closePanel() { this.setData({ panel: false }) },
  onSize(e) { this.setShape('size', SIZES, e) },
  onGirth(e) { this.setShape('girth', GIRTHS, e) },
  setShape(key, levels, e) {
    const step = Number(e.detail.value)
    if (!Number.isInteger(step) || levels[step] === undefined) return
    this.setData({ [key]: levels[step], [key+'Step']: step })
    if (e.type === 'change') wx.setStorageSync(SHAPE_KEY, { size: this.data.size, girth: this.data.girth })
  },
  atlasHit(x,y,tailSprite) {
    if (x<0 || x>=1 || y<0 || y>=1) return false
    const {alpha,width,height}=this.breed
    const row=Math.floor((tailSprite ? BODY_ROWS+y*TAIL_ROWS : y*BODY_ROWS)*height)
    return alpha[row*width+Math.floor(x*width)]>=100
  },
  breedTailHit(u,v) {
    if (u<IMG.tail[0]-.045) return 0
    let best=Infinity, along=0, across=0
    for (let i=0;i<REST_TAIL.length-1;i++) {
      const k=i*3,j=this.joints,dx=j[k+3]-j[k],dy=(j[k+4]-j[k+1])/IMG.aspect
      const x=u-j[k], y=(v-j[k+1])/IMG.aspect, length=Math.max(.0001,Math.hypot(dx,dy))
      const f=clamp((x*dx+y*dy)/(length*length),0,1), gx=x-f*dx, gy=y-f*dy
      const dist=gx*gx+gy*gy
      if(dist>=best) continue
      best=dist; along=j[k+2]+f*(j[k+5]-j[k+2])+(gx*dx+gy*dy)/(length*tailLength)
      across=(gy*dx-gx*dy)/length
    }
    return this.atlasHit((20+along*635)/684,.5+across/.123,true) ? clamp(along,.001,1) : 0
  },
  async pick(e) {
    const idx=Number(e.currentTarget.dataset.i), coat=this.data.coats[idx]
    if (!coat || this.loadingPose) return
    const ticket=++this.coatTicket
    try {
      let breed=null
      if (coat.photo) {
        const im=await new Promise((resolve,reject)=>{
          const image=this.glc.createImage(); image.onload=()=>resolve(image); image.onerror=reject
          image.src='/assets/coats/'+coat.photo+'.jpg'
        })
        if(ticket!==this.coatTicket || this.disposed) return
        const gl=this.gl, width=im.width, height=im.height
        gl.activeTexture(gl.TEXTURE4); gl.bindTexture(gl.TEXTURE_2D,this.breedTexture)
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,im)
        const fb=gl.createFramebuffer(), pixels=new Uint8Array(width*height*2)
        gl.bindFramebuffer(gl.FRAMEBUFFER,fb)
        gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,this.breedTexture,0)
        gl.readPixels(0,height/2,width,height/2,gl.RGBA,gl.UNSIGNED_BYTE,pixels)
        gl.bindFramebuffer(gl.FRAMEBUFFER,null); gl.deleteFramebuffer(fb)
        const alpha=new Uint8Array(width*height/2)
        for(let i=0;i<alpha.length;i++) alpha[i]=pixels[i*4]
        breed={width,height,alpha}
      }
      this.breed=breed; this.initState()
      this.setData({idx,materialLabel:materialName(coat.material)})
    } catch(error) {
      if(ticket===this.coatTicket && !this.disposed) wx.showToast({title:'猫咪素材加载失败，请重试',icon:'none'})
    }
  },

  // ---------- 每帧 ----------
  frame() {
    if (!this.gl) return
    const now = Date.now(), lv = (this.pet *= 0.993)
    this.purr && (this.purr.set(clamp((lv - 6) / 45, 0, 1)), this.purr.tick())
    const pose = POSES[this.data.pose]
    const purr = lv > 60 ? '呼噜呼噜呼噜~ ❤' : lv > 25 ? '呼噜呼噜~' : lv > 5 ? '喵~' : pose.hint
    if (purr !== this.data.purrText) this.setData({ purrText: purr })
    // 毛发回弹
    const elapsed = Math.max(0, now - (this.furFrameTime || now))
    this.furFrameTime = now
    const coat=this.data.coats[this.data.idx], long=coat.material==='long', skin=coat.material==='skin'
    const back=Math.exp(-elapsed/(long?590:430)), settling=Math.exp(-elapsed/(long?1950:920))
    const fade=Math.exp(-elapsed/840), {dx,dy,raised,nap,buf,maxD}=this
    for (let k = 0; k < dx.length; k++) {
      dx[k] *= back; dy[k] *= back
      raised[k]*=settling; nap[k]*=fade
      buf[k * 4] = Math.round(128 + dx[k] / maxD * 127); buf[k * 4 + 1] = Math.round(128 + dy[k] / maxD * 127)
      buf[k*4+2]=Math.round(255*raised[k]); buf[k*4+3]=Math.round(128+127*nap[k])
    }
    // 耳朵、尾巴
    const comfy = clamp(lv / 60, 0, 1), earRest = comfy * 0.12
    this.ears.forEach((e, i) => {
      if (Math.random() < 0.002) e.v += (Math.random() - .5) * 0.5
      const rest = i ? -earRest : earRest
      e.v += (rest - e.a) * 0.25; e.v *= 0.78; e.a += e.v
    })
    this.tail.amp += ((0.04 + comfy * 0.1) - this.tail.amp) * 0.02
    this.tail.phase += 0.03 - comfy * 0.012; this.tail.flick *= 0.96
    const tailA = this.tail.amp * Math.sin(this.tail.phase) + this.tail.flick * 0.18 * Math.sin(now / 70)
    if (!this.tail.grip) this.restTail(now,tailA)
    const breath = 1 + Math.sin(now / 750) * 0.006 + (lv > 25 ? Math.sin(now / 38) * 0.0012 * comfy : 0)

    const gl = this.gl, U = this.U, L = this.layout()
    gl.viewport(0, 0, this.glc.width, this.glc.height)
    gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, this.tDsp)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, this.GW, this.GH, 0, gl.RGBA, gl.UNSIGNED_BYTE, buf)
    gl.uniform2f(U.res, this.W, this.H); gl.uniform2f(U.disp, L.dw, L.dh)
    gl.uniform1f(U.maxD, maxD); gl.uniform1f(U.breath, breath)
    gl.uniform1f(U.earA, this.ears[0].a); gl.uniform1f(U.earB, this.ears[1].a); gl.uniform1f(U.tailA, this.tail.angle)
    gl.uniform4fv(U.torso,TORSO[this.data.pose]); gl.uniform1f(U.girth,this.torsoWidth()/100); gl.uniform1f(U.zoom,this.catZoom())
    gl.uniform2f(U.pull, this.tail.x, this.tail.y)
    gl.uniform1f(U.hasBreed,this.breed?1:0); gl.uniform1f(U.silver,coat.silver?1:0)
    gl.uniform4fv(U.bodyBox,BODY_BOX); gl.uniform3fv(U['joints[0]'],this.joints)
    gl.uniform1f(U.material,skin?2:(long?1:0))
    if (skin) this.relaxSkin(now)
    const contact=this.skinContact
    gl.uniform4f(U.skinContact,contact.x,contact.y,contact.dx,contact.dy)
    gl.uniform1f(U.coat,this.data.pose==='belly'?this.data.idx:(coat.tint||0)); gl.uniform1f(U.night, this.data.night ? 1 : 0); gl.uniform1f(U.aspect, pose.aspect)
    gl.uniform1f(U.belly, this.data.pose === 'belly' ? 1 : 0)
    const dt = clamp(now - this.handFrameTime, 0, 50)
    this.handFrameTime = now
    this.handAngle += (this.targetHandAngle - this.handAngle) * (1 - Math.exp(-dt / 85))
    if (!this.touch && now >= this.handVisibleUntil) this.handOpacity = Math.max(0, this.handOpacity - dt / 150)
    gl.uniform1f(U.handOpacity, this.handOpacity)
    if (this.handPoint && this.handReady && this.handOpacity > 0) {
      const lift = 1 - this.handOpacity
      gl.uniform4f(U.hand, this.handPoint.x + 7 * lift, this.handPoint.y + 11 * lift,
        Math.min(this.W * .245, 118), this.handAngle)
    } else {
      gl.uniform4f(U.hand, 0, 0, 0, 0)
    }
    gl.uniform2fv(U.earL, this.breed ? BREED_EARS[0] : IMG.earL); gl.uniform2fv(U.earR, this.breed ? BREED_EARS[1] : IMG.earR); gl.uniform2fv(U.tail, IMG.tail); gl.uniform2f(U.ctr, pose.cx, pose.cy)
    if (this.loaded >= 2) gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4)

    // 爱心覆盖层
    const c = this.fx; c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0); c.clearRect(0, 0, this.W, this.H)
    c.font = '20px sans-serif'; c.textAlign = 'center'; c.fillStyle = '#e0607a'
    this.hearts = this.hearts.filter(h => (h.y += h.vy, h.life -= 0.012, h.life > 0))
    this.hearts.forEach(h => { c.globalAlpha = h.life; c.fillText('❤', h.x, h.y) }); c.globalAlpha = 1
  }
})

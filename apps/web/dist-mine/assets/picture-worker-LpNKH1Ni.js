(function(){var e=class e{#e;static async create(t,n){let r=await WebAssembly.instantiate(t,{});return new e(r.exports,n)}constructor(e,n){this.#e=e;let{width:r,height:i,dpi:a}=n;t(`width`,r,0xffffffff),t(`height`,i,0xffffffff),t(`dpi`,a,0xffffffff),n.format===`png`?this.#t(e.start_png(r,i,a)):(t(`quality`,n.quality,0xffffffff),t(`background`,n.background,0xffffff),this.#t(e.start_jpeg(r,i,a,n.quality,n.background)))}writeStrip(e){let t=this.#e.strip_buffer(e.length)>>>0;if(t===0)throw Error(`no memory for a strip of ${e.length} bytes`);return new Uint8Array(this.#e.memory.buffer).set(e,t),this.#t(this.#e.write_strip())}finish(){return this.#t(this.#e.finish())}get memoryBytes(){return this.#e.memory.buffer.byteLength}#t(e){let t=this.#e.output_ptr()>>>0,n=new Uint8Array(this.#e.memory.buffer,t,this.#e.output_len()).slice();if(e)throw Error(new TextDecoder().decode(n));return n}};function t(e,t,n){if(!Number.isInteger(t)||t<0||t>n)throw RangeError(`${e} is ${t}; it must be a whole number from 0 to ${n}`)}var n=`/assets/quilto_imaging-Cy81yK4C.wasm`;function r(e,t,n){return Math.min(n,Math.max(t,e))}function i({shadow:e,frame:t}={}){return{...e&&e.strength>0?{shadow:e}:{},...t&&t.width>0?{frame:t}:{}}}let a={softness:.25,distance:.08,border:.05,print:.08,paper:.05},o=[1,1,1,1],s=[.985,.975,.95,1];function c(e,t,n,r){return n>0?Math.min(n,Math.max(0,Math.min(e,t))*r):0}function l(e,t,n,r){let i=Math.max(0,Math.min(n,e/2,t/2))||0,o=r?c(e,t,r.width,a[r.kind]):0,s=r?.kind===`paper`?o*3.5:o,l=e-o*2,u=t-o-s;return{x:o,y:o,width:l,height:u,cornerRadius:Math.max(0,Math.min(i-o,l/2,u/2))}}function u(e,t,n){return{deviation:c(e,t,n.softness,a.softness)/2,distance:c(e,t,n.distance,a.distance)}}function d(e){switch(e.kind){case`border`:return{color:e.color,isPaper:!1};case`print`:return{color:o,isPaper:!0};case`paper`:return{color:s,isPaper:!0}}}function f(e,t){let n=Math.floor(e.length/4),r=new Uint32Array(n),i=new Float64Array(n),a=new Float64Array(n),o=new Float64Array(n),s=new Float64Array(n),c=new Float64Array(n),l=new Float64Array(n),u=new Float64Array(n),d=new Float64Array(n),f=e=>o[e]>0&&s[e]>0&&Number.isFinite(i[e]+a[e]+u[e]+d[e]),p=0,m=1/0,h=1/0,g=-1/0,_=-1/0;for(let r=0;r<n;r++){let n=e[r*4+2],v=e[r*4+3];i[r]=e[r*4]+n/2,a[r]=e[r*4+1]+v/2,o[r]=n/2,s[r]=v/2;let y=(t?.[r]||0)*Math.PI/180;c[r]=Math.cos(y),l[r]=Math.sin(y),u[r]=Math.abs(c[r])*o[r]+Math.abs(l[r])*s[r],d[r]=Math.abs(l[r])*o[r]+Math.abs(c[r])*s[r],f(r)&&(p+=u[r]+d[r],m=Math.min(m,i[r]),h=Math.min(h,a[r]),g=Math.max(g,i[r]),_=Math.max(_,a[r]))}function v(e,t){let n=i[t]-i[e],r=a[t]-a[e],f=.01*Math.min(o[e],s[e],o[t],s[t]);if(Math.abs(n)>=u[e]+u[t]-f||Math.abs(r)>=d[e]+d[t]-f)return!1;let p=Math.abs(c[e]*c[t]+l[e]*l[t]),m=Math.abs(l[e]*c[t]-c[e]*l[t]),h=(e,t)=>Math.abs(n*c[e]+r*l[e])>=o[e]+p*o[t]+m*s[t]-f||Math.abs(r*c[e]-n*l[e])>=s[e]+m*o[t]+p*s[t]-f;return!h(e,t)&&!h(t,e)}let y=Math.max(1,Math.floor(Math.min(Math.sqrt(n),(g-m+_-h)/p*n/2)||1)),b=(e,t,n)=>n>t?Math.max(0,Math.min(y-1,Math.floor((e-t)/(n-t)*y))):0,x=Array.from({length:y*y},()=>[]),S=new Int32Array(n).fill(-1);for(let e=0;e<n;e++){if(!f(e))continue;let t=b(i[e]-u[e],m,g),n=b(i[e]+u[e],m,g),o=b(a[e]-d[e],h,_),s=b(a[e]+d[e],h,_),c=0;for(let i=o;i<=s;i++)for(let a=t;a<=n;a++){let t=x[i*y+a];for(let n=t.length-1;n>=0;n--){let i=t[n];r[i]<c||S[i]===e||(S[i]=e,v(e,i)&&(c=r[i]+1))}t.push(e)}r[e]=c}return r}function p(e,t,n){let r=g(e),i=g(t),a=g(n),o=Math.cbrt(.4122214708*r+.5363325363*i+.0514459929*a),s=Math.cbrt(.2119034982*r+.6806995451*i+.1073969566*a),c=Math.cbrt(.0883024619*r+.2817188376*i+.6299787005*a);return[.2104542553*o+.793617785*s-.0040720468*c,1.9779984951*o-2.428592205*s+.4505937099*c,.0259040371*o+.7827717662*s-.808675766*c]}function m([e,t,n]){let[r,i,a]=h(e,t,n);return[_(r),_(i),_(a)]}function h(e,t,n){let r=(e+.3963377774*t+.2158037573*n)**3,i=(e-.1055613458*t-.0638541728*n)**3,a=(e-.0894841775*t-1.291485548*n)**3;return[4.0767416621*r-3.3077115913*i+.2309699292*a,-1.2684380046*r+2.6097574011*i-.3413193965*a,-.0041960863*r-.7034186147*i+1.707614701*a]}function g(e){return e<=.04045?e/12.92:((e+.055)/1.055)**2.4}function _(e){return e<=0?0:e>=1?1:e<=.0031308?e*12.92:1.055*e**(1/2.4)-.055}function v(e,t=256){let n=new Float32Array(t*4),r=0;for(let i=0;i<t;i++){let a=(i+.5)/t;for(;r<e.length&&e[r].position<=a;)r++;let o=e[r-1]??e[r],s=e[r]??o;if(!o||!s)break;let c=s.position-o.position,[l,u,d,f]=c>0&&r>0?y(o.color,s.color,(a-o.position)/c):o.color;n.set([l*f,u*f,d*f,f],i*4)}return n}function y(e,t,n){let r=e[3]+(t[3]-e[3])*n;if(r<=0)return[0,0,0,0];let i=n*t[3]/r,[a,o,s]=p(e[0],e[1],e[2]),[c,l,u]=p(t[0],t[1],t[2]),d=Math.hypot(o,s),f=Math.hypot(l,u),h=Math.atan2(s,o),g=Math.atan2(u,l),_=g-h-Math.PI*2*Math.round((g-h)/(Math.PI*2)),v=(e,t)=>e+(t-e)*i,y=v(a,c),b=h+_*i,x=v(d,f),S=Math.min(.5,Math.max(0,(Math.min(d,f)-.02)*12.5)),[C,w,T]=m([y,v(o,l)*(1-S)+x*Math.cos(b)*S,v(s,u)*(1-S)+x*Math.sin(b)*S]);return[C,w,T,r]}function b(e,t){let{width:n,height:r}=t;if(e.kind===`radial-gradient`){let t={x:e.x*n,y:e.y*r};return{kind:`circle`,center:t,radius:Math.hypot(Math.max(t.x,n-t.x),Math.max(t.y,r-t.y))*e.radius}}let i=e.angle*Math.PI/180,a=Math.sin(i),o=-Math.cos(i),s=(Math.abs(a)*n+Math.abs(o)*r)/2;return{kind:`line`,start:{x:n/2-a*s,y:r/2-o*s},end:{x:n/2+a*s,y:r/2+o*s}}}function x(e){let t=new Float32Array(e.length*8);return e.forEach(({x:e,y:n,color:r},i)=>{let[a,o,s]=p(r[0],r[1],r[2]);t.set([e,n,0,r[3],a,o,s,Math.hypot(o,s)],i*8)}),t}function S(e,t,n){let r=0,i=0,a=0,o=0,s=0,c=0;for(let l=0;l<e.length;l+=8){let u=(e[l]-t)**2+(e[l+1]-n)**2,d=Math.exp(-3*u),f=d*e[l+3];r+=d,i+=f,a+=f*e[l+4],o+=f*e[l+5],s+=f*e[l+6],c+=f*e[l+7]}if(i<=0)return[0,0,0,0];let l=(2-(c>0?Math.hypot(o,s)/c:1))/i,[u,d,f]=m([a/i,o*l,s*l]);return[u,d,f,i/r]}let C=[T(`linen`,`Linen`,`Neutral`,160,`#f8f3e9`,`#e4d9c6`),T(`paper`,`Paper`,`Neutral`,180,`#fdfdfb`,`#ecebe7`),T(`fog`,`Fog`,`Neutral`,180,`#f0f3f6`,`#cfd8e0`),T(`oat`,`Oat`,`Neutral`,145,`#eadcc6`,`#c9b291`),T(`sage`,`Sage`,`Neutral`,155,`#e6ebdf`,`#b9c6ae`),T(`rosy-clay`,`Rosy clay`,`Neutral`,150,`#f1dad4`,`#cd9f96`),T(`stone`,`Stone`,`Neutral`,170,`#d6d3cd`,`#a09b93`),E(`slate`,`Slate`,`Neutral`,.5,.25,`#84909c`,`#444e5a`),T(`charcoal`,`Charcoal`,`Neutral`,170,`#474543`,`#201f1e`),T(`blush`,`Blush`,`Soft`,150,`#fdebe8`,`#f3bfc4`),T(`cantaloupe`,`Cantaloupe`,`Soft`,160,`#ffdaa6`,`#ffc083`),E(`butter`,`Butter`,`Soft`,.1,0,`#fffbe6`,`#f8dc86`),T(`pistachio`,`Pistachio`,`Soft`,150,`#f1f7da`,`#c2dc98`),T(`mint`,`Mint`,`Soft`,160,`#ecf8dc`,`#9edbd0`),T(`morning-sky`,`Morning sky`,`Soft`,180,`#a5cdf2`,`#e4ecf1`,`#fcefdf`),T(`lilac`,`Lilac`,`Soft`,145,`#e2e8fc`,`#d2b5ec`),T(`sorbet`,`Sorbet`,`Soft`,120,`#ffd8b8`,`#f5b9dc`),T(`honey`,`Honey`,`Warm`,150,`#f9d777`,`#e0912f`),T(`apricot`,`Apricot`,`Warm`,140,`#ffcf98`,`#f58c66`),T(`coral`,`Coral`,`Warm`,155,`#ffb58c`,`#e4507a`),T(`terracotta`,`Terracotta`,`Warm`,160,`#dd9470`,`#a14a30`),T(`cinnamon`,`Cinnamon`,`Warm`,150,`#c08c60`,`#6b3f26`),T(`rosewood`,`Rosewood`,`Warm`,150,`#d08a7c`,`#5c2342`),T(`glacier`,`Glacier`,`Cool`,170,`#d2f0f3`,`#6db2d4`),T(`lagoon`,`Lagoon`,`Cool`,150,`#86e3cf`,`#1d8bb0`),T(`harbor`,`Harbor`,`Cool`,165,`#6f9fb2`,`#224a60`),T(`denim`,`Denim`,`Cool`,155,`#93b8de`,`#3a4a8c`),T(`iris`,`Iris`,`Cool`,145,`#b3adf4`,`#5c4dc2`),T(`moss`,`Moss`,`Cool`,155,`#b4c078`,`#556730`),T(`pine`,`Pine`,`Cool`,160,`#86b382`,`#14484a`),T(`midnight`,`Midnight`,`Dark`,170,`#2c3a70`,`#0b0f26`),T(`deep-sea`,`Deep sea`,`Dark`,170,`#10566a`,`#041a26`),T(`night-forest`,`Night forest`,`Dark`,160,`#23493b`,`#08170f`),T(`plum`,`Plum`,`Dark`,150,`#6c2b5a`,`#150b28`),T(`espresso`,`Espresso`,`Dark`,160,`#543b2f`,`#1a100b`),E(`ember`,`Ember`,`Dark`,.5,1,`#a63a22`,`#220a10`),T(`tangerine`,`Tangerine`,`Vivid`,135,`#ffa53a`,`#ff3f74`),T(`limeade`,`Limeade`,`Vivid`,140,`#e6ee4a`,`#20b574`),T(`electric`,`Electric`,`Vivid`,135,`#2f8bff`,`#7a2be6`),T(`sundown`,`Sundown`,`Vivid`,180,`#4a36a8`,`#a5469c`,`#ea667a`,`#ffb765`)],w=[D(`cashmere`,`Cashmere`,`Neutral`,[[0,0,`#f7f0e4`],[1,.1,`#e9d9c6`],[.9,1,`#d8c4b0`],[.1,.9,`#eee6db`]]),D(`overcast`,`Overcast`,`Neutral`,[[.2,-.1,`#eef1f3`],[1.1,.3,`#b9c5d0`],[.6,1.1,`#e2e2e0`],[-.1,.8,`#a5b3c0`]]),D(`petals`,`Petals`,`Soft`,[[0,.2,`#ffe0d6`],[.8,-.1,`#f7bdd0`],[1.1,.8,`#dcc3f5`],[.3,1.1,`#fff3de`]]),D(`sea-glass`,`Sea glass`,`Soft`,[[-.1,.1,`#d4f3de`],[.7,-.1,`#a5dedb`],[1.1,.9,`#bcd6f5`],[.2,1.1,`#f4f9df`]]),D(`first-light`,`First light`,`Soft`,[[.2,-.1,`#bcd5f6`],[1.1,.2,`#dccdf6`],[.8,1.1,`#ffc9b4`],[-.1,.9,`#ffeabf`]]),D(`orchard`,`Orchard`,`Warm`,[[.1,-.1,`#ffdc8f`],[1.1,.2,`#f99c5e`],[.8,1.1,`#d24f54`],[-.1,.8,`#f6b068`]]),D(`desert`,`Desert`,`Warm`,[[.3,-.1,`#f0d0a8`],[1.1,.3,`#d08a68`],[.7,1.1,`#87413f`],[-.1,.7,`#cd7657`]]),D(`reef`,`Reef`,`Cool`,[[-.1,.1,`#a6ecd8`],[.8,-.1,`#45b5d6`],[1.1,.9,`#3a69b0`],[.2,1.1,`#5bb5a4`]]),D(`wisteria`,`Wisteria`,`Cool`,[[.1,-.1,`#cfc4f7`],[1.1,.2,`#86a2ee`],[.8,1.1,`#5254bd`],[-.1,.8,`#a878d6`]]),D(`aurora`,`Aurora`,`Dark`,[[-.1,0,`#081428`],[.75,-.1,`#158070`],[1.1,.9,`#080e20`],[.2,1.1,`#4c3585`],[.45,.5,`#0f3a52`]]),D(`velvet`,`Velvet`,`Dark`,[[.2,-.1,`#7a2355`],[1.1,.2,`#2f1350`],[.8,1.1,`#0d0716`],[-.1,.9,`#451428`]]),D(`carnival`,`Carnival`,`Vivid`,[[0,-.1,`#ffbb2e`],[1.1,.1,`#ff4488`],[.9,1.1,`#6a35ea`],[-.1,.9,`#ff6446`]])];function T(e,t,n,r,...i){return{id:e,name:t,group:n,background:{kind:`linear-gradient`,angle:r,stops:O(i),grain:0}}}function E(e,t,n,r,i,...a){return{id:e,name:t,group:n,background:{kind:`radial-gradient`,x:r,y:i,radius:1,stops:O(a),grain:0}}}function D(e,t,n,r){return{id:e,name:t,group:n,background:{kind:`mesh`,points:r.map(([e,t,n])=>({x:e,y:t,color:k(n)})),grain:0}}}function O(e){return e.map((t,n)=>({position:n/(e.length-1),color:k(t)}))}function k(e){let t=t=>parseInt(e.slice(t,t+2),16)/255;return[t(1),t(3),t(5),1]}let A={picnic:N(`checks`,48,1,0,`#edb9ad`,`#fbf3e9`),deckchair:N(`lines`,62,.5,90,`#b5d0d3`,`#f5f1e7`),dots:N(`dots`,30,.3,45,`#d8b99a`,`#f6ede1`),harlequin:N(`checks`,56,1,45,`#e7b04a`,`#2f5a60`),shell:N(`lines`,36,.5,90,`#f0cfc2`,`#fbeee8`)};N(`lines`,95,.03,90,`#5b3d29`,`#8d6547`,.45),M(`#ffffff`),M(`#22252b`,.2),P(`#ffffff`),j(`blush`),M(`#000000`),M(`#e9e4da`,.25),M(`#ffd447`),j(`aurora`),M(`#000000`),j(`sea-glass`),M(`#6b2433`,.2),P(`#d6b271`),P(`#ffffff`),M(`#1b1b1c`,.2),A.picnic,A.deckchair,j(`carnival`);function j(e,t=0){let{background:n}=[...C,...w].find(t=>t.id===e);return t===0?n:{...n,grain:t}}function M(e,t=0){return{kind:`solid`,color:P(e),grain:t}}function N(e,t,n,r,i,a,o=0){return{kind:`pattern`,shape:e,spacing:t,size:n,angle:r,shapeColor:P(i),color:P(a),grain:o}}function P(e){let t=t=>parseInt(e.slice(t,t+2),16)/255;return[t(1),t(3),t(5),1]}let F={min:1,max:8};function I(e){let t=e?.zoom??1;return t>F.min?Math.min(t,F.max):F.min}function L(e,t,n,r,i){let a=I(i),o=Math.min(e,t*n/r)/a,s=Math.min(t,e*r/n)/a;return[R(e,o,.5,i?.x),R(t,s,.3333333333333333,i?.y),o,s]}function R(e,t,n,i){return i==null||Number.isNaN(i)?(e-t)*n:r(i*e-t/2,0,e-t)}new Intl.Segmenter(`und`,{granularity:`grapheme`}),new Intl.Segmenter(`und`,{granularity:`word`});let z=1024,ee=Array.from({length:8},(e,t)=>(z>>t)**2*4).reduce((e,t)=>e+t,0),te=ee/64;function ne(e){let t=e.reduce((e,t)=>e+t,0);return Math.max(4,Math.ceil(t/4))}function re(e,t){return Array.from({length:t*64},(t,n)=>({chunk:e,layer:Math.floor(n/64),x:n%8*128,y:Math.floor(n/8)%8*128})).reverse()}function ie(e,t,n,r){let i=0;for(let a=0;a<128;a++){let o=Math.min(a,n-1)*t;for(let n=0;n<128;n++,i+=4){let a=(o+Math.min(n,t-1))*4,s=e[a+3];r[i]=(e[a]*s+127)/255,r[i+1]=(e[a+1]*s+127)/255,r[i+2]=(e[a+2]*s+127)/255,r[i+3]=s}}let a=0;for(let e=128;e>1;e/=2){let t=e*4;for(let n=0;n<e;n+=2,a+=t)for(let n=0;n<e;n+=2,a+=4)for(let e=0;e<4;e++,a++,i++)r[i]=r[a]+r[a+4]+r[a+t]+r[a+t+4]+2>>2}}function B(e){if(!e||!Number.isFinite(e))return[1,0];let t=e/90,n=Math.cos(t*Math.PI/2),r=Math.sin(t*Math.PI/2);return Number.isInteger(t)?[Math.round(n),Math.round(r)]:[n,r]}let V={solid:0,line:1,circle:2,mesh:3,dots:4,lines:5,checks:6,picture:7,blurred:8},H=`#version 300 es
precision highp float;
precision highp int;
`,U=`
vec3 linearFromSrgb(vec3 color) {
  return mix(color / 12.92, pow((color + 0.055) / 1.055, vec3(2.4)), vec3(greaterThan(color, vec3(0.04045))));
}
vec3 srgbFromLinear(vec3 color) {
  return mix(color * 12.92, 1.055 * pow(max(color, 0.0), vec3(1.0 / 2.4)) - 0.055, vec3(greaterThan(color, vec3(0.0031308))));
}
vec4 linearLight(vec4 drawn) {
  return drawn.a > 0.0 ? vec4(linearFromSrgb(drawn.rgb / drawn.a) * drawn.a, drawn.a) : vec4(0);
}
`,W=`
uniform sampler2D picture;
uniform vec4 pictureArea; // x, y, width and height of one copy, in canvas pixels
uniform bool isTiled;
uniform vec4 color;

vec4 over(vec4 top, vec4 bottom) {
  return top + bottom * (1.0 - top.a);
}
`,ae=`${H}
uniform float elementHeightPx;
uniform vec3 viewPx;
uniform vec2 canvasSize;
uniform int kind;
uniform float grain;
uniform float checkerPx; // side of one check, 0 for no checkerboard
uniform sampler2D colors; // the gradient's ramp or the mesh
uniform sampler2D blurredPicture;
uniform vec4 blurredArea; // scale and start of a canvas pixel in it
uniform vec4 gradientLine; // start and end; for a circle its center and radius
uniform vec4 shapeColor;
uniform vec2 patternTurn; // cosine and sine
uniform float spacing;
uniform float shapeSize;
out vec4 result;
${W}
/** The picture over its color. pxPerCanvasPixel is the scale it is drawn at. */
vec4 pictureAt(vec2 point, float pxPerCanvasPixel) {
  vec2 inArea = point - pictureArea.xy;
  vec2 texelsPerPx = vec2(textureSize(picture, 0)) / (pictureArea.zw * pxPerCanvasPixel);
  vec4 texel = textureLod(picture, inArea / pictureArea.zw, max(0.0, log2(max(texelsPerPx.x, texelsPerPx.y))));
  if (!isTiled) {
    vec2 covered = clamp(min(inArea, pictureArea.zw - inArea) * pxPerCanvasPixel + 0.5, 0.0, 1.0);
    texel *= covered.x * covered.y;
  }
  return over(texel, color);
}

// Hash by Mark Jarzynski and Marc Olano, "Hash Functions for GPU Rendering" (pcg3d). Integers, so it never drifts.
uvec3 hash(uvec3 v) {
  v = v * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> 16u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}

/** Gaussian with mean 0 and deviation 1, one value per cell of 2^level canvas pixels. */
float speck(vec2 point, float level) {
  vec2 random = vec2(hash(uvec3(uvec2(point * exp2(-level)), uint(level))).xy) / 4294967296.0;
  return sqrt(-2.0 * log(max(random.x, 1e-9))) * cos(6.283185307 * random.y);
}

/** Specks stay with the canvas. Shrunk, larger cells stand for many specks, so they never flicker while panning. */
float grainAt(vec2 point) {
  float shrink = min(1.0, viewPx.x);
  float level = max(0.0, -log2(shrink) - 0.15);
  float next = smoothstep(0.0, 0.25, fract(level));
  float value = speck(point, floor(level));
  if (next > 0.0) value = mix(value, speck(point, floor(level) + 1.0), next) / length(vec2(next, 1.0 - next));
  return value * shrink * 0.1 * grain;
}

/** Total length of the pieces of width shapeSize, centered on every period-th number, from minus infinity up to x. */
float lengthUpTo(float x, float period) {
  float periods = x / period + 0.5;
  float whole = floor(periods);
  return whole * shapeSize + clamp((periods - whole - 0.5) * period + shapeSize * 0.5, 0.0, shapeSize);
}

/** The share of a pixel around x that those pieces cover. Exact, so pieces that touch show no seam. */
float shareCovered(float x, float period, float pixel) {
  return (lengthUpTo(x + pixel * 0.5, period) - lengthUpTo(x - pixel * 0.5, period)) / pixel;
}

float patternCoverage(vec2 point) {
  vec2 fromCenter = (point - canvasSize * 0.5) * mat2(patternTurn.x, patternTurn.y, -patternTurn.y, patternTurn.x) / spacing;
  float pixel = 1.0 / (spacing * viewPx.x);
  vec2 inPair = fromCenter - floor(fromCenter * 0.5) * 2.0; // two tiles, to keep the parity and the precision
  if (kind == ${V.lines}) return shareCovered(inPair.y, 1.0, pixel);
  if (kind == ${V.checks}) {
    vec2 even = vec2(shareCovered(inPair.x, 2.0, pixel), shareCovered(inPair.y, 2.0, pixel));
    vec2 odd = vec2(shareCovered(inPair.x - 1.0, 2.0, pixel), shareCovered(inPair.y - 1.0, 2.0, pixel));
    return even.x * even.y + odd.x * odd.y;
  }
  vec2 inTile = abs(fromCenter - floor(fromCenter + 0.5));
  float radius = shapeSize * 0.5;
  // Dots never overlap, so the ones a pixel touches add up.
  float covered = 0.0;
  for (int i = 0; i < 4; i++) {
    covered += clamp((radius - length(inTile - vec2(i & 1, i >> 1))) / pixel + 0.5, 0.0, 1.0);
  }
  // Dots too small to tell apart become their average.
  return mix(min(covered, 1.0), 0.785398163 * shapeSize * shapeSize, smoothstep(0.35, 0.7, pixel));
}

vec4 backgroundAt(vec2 point) {
  switch (kind) {
    case ${V.line}: {
      vec2 along = gradientLine.zw - gradientLine.xy;
      return texture(colors, vec2(dot(point - gradientLine.xy, along) / dot(along, along), 0.5));
    }
    case ${V.circle}: return texture(colors, vec2(distance(point, gradientLine.xy) / gradientLine.z, 0.5));
    case ${V.mesh}: {
      // The first and last texel are exactly on the edges of the canvas.
      vec2 texels = vec2(textureSize(colors, 0));
      return texture(colors, (point / canvasSize * (texels - 1.0) + 0.5) / texels);
    }
    case ${V.dots}:
    case ${V.lines}:
    case ${V.checks}: return over(shapeColor * patternCoverage(point), color);
    case ${V.picture}: return pictureAt(point, viewPx.x);
    case ${V.blurred}: return texture(blurredPicture, point * blurredArea.xy + blurredArea.zw);
  }
  return color;
}

void main() {
  // From the canvas's top left corner. Everything below depends only on this, so tiles of an export fit together.
  vec2 at = vec2(gl_FragCoord.x, elementHeightPx - gl_FragCoord.y) - viewPx.yz;
  vec2 endPx = canvasSize * viewPx.x;
  // The canvas's last pixel shows what is just inside it.
  vec2 point = min(max(at, 0.5), max(endPx - 0.5, 0.0)) / viewPx.x;

  vec4 drawn = backgroundAt(point);
  if (grain > 0.0 && drawn.a > 0.0) drawn.rgb = clamp(drawn.rgb / drawn.a + grainAt(point), 0.0, 1.0) * drawn.a;
  if (checkerPx > 0.0) {
    ivec2 check = ivec2(floor(at / checkerPx));
    drawn = over(drawn, vec4(vec3(((check.x + check.y) & 1) == 0 ? 1.0 : 0.88), 1));
  }
  // Under half a step of an 8-bit color: it hides the steps in quiet gradients and leaves plain colors alone.
  drawn += (float(hash(uvec3(uvec2(max(at, 0.0)), 97u)).x) / 4294967296.0 - 0.5) * 0.99 / 255.0;
  result = vec4(min(drawn.rgb, drawn.a), drawn.a);
}`,G=`${H}
uniform vec2 canvasSize;
uniform vec2 canvasPx; // the canvas's size in the target
uniform float borderPx;
uniform int pictureLevel; // the smaller version of the picture to read
out vec4 result;
${U}
${W}
void main() {
  // Top row first, so that it samples like a picture.
  vec2 at = clamp(gl_FragCoord.xy - borderPx, vec2(0.5), canvasPx - 0.5);
  vec2 canvasPixelsPerPx = canvasSize / canvasPx;
  ivec2 size = textureSize(picture, pictureLevel);
  vec2 texelsPerCanvasPixel = vec2(size) / pictureArea.zw;
  vec2 inArea = at * canvasPixelsPerPx - pictureArea.xy;
  // Each texel by its share of the pixel, or of a texel's width when enlarging, which mixes the nearest four evenly.
  // The GPU's filters average sRGB, which darkens thin bright lines.
  vec2 reach = max(canvasPixelsPerPx * texelsPerCanvasPixel, 1.0) * 0.5;
  vec2 start = inArea * texelsPerCanvasPixel - reach;
  vec2 end = start + reach * 2.0;
  vec2 covered = vec2(1);
  if (!isTiled) {
    start = max(start, 0.0);
    end = min(end, vec2(size));
    vec2 aside = canvasPixelsPerPx * 0.5;
    covered = clamp((min(inArea + aside, pictureArea.zw) - max(inArea - aside, 0.0)) / canvasPixelsPerPx, 0.0, 1.0);
  }
  ivec2 first = ivec2(floor(start));
  ivec2 last = ivec2(ceil(end)) - 1;
  result = vec4(0);
  for (int y = first.y; y <= last.y; y++) {
    for (int x = first.x; x <= last.x; x++) {
      ivec2 texel = ivec2(x, y);
      vec2 share = (min(end, vec2(texel + 1)) - max(start, vec2(texel))) / (end - start);
      if (isTiled) texel -= ivec2(floor(vec2(texel) / vec2(size))) * size;
      result += linearLight(over(texelFetch(picture, clamp(texel, ivec2(0), size - 1), pictureLevel), color)) * share.x * share.y;
    }
  }
  result = mix(linearLight(color), result, covered.x * covered.y);
}`,oe=`${H}
uniform sampler2D picture;
uniform int pictureLevel;
out vec4 result;
void main() {
  if (texelFetch(picture, ivec2(gl_FragCoord.xy), pictureLevel).a >= 1.0) discard;
  result = vec4(1);
}`,K=`
uniform vec4 colorBehind; // clear when the color is already in the picture
${U}
vec4 srgbFromLinearLight(vec4 linear) {
  linear += linearLight(colorBehind) * (1.0 - linear.a);
  return linear.a > 0.0 ? vec4(srgbFromLinear(linear.rgb / linear.a) * linear.a, linear.a) : vec4(0);
}
`,se=`${H}
uniform sampler2D source;
uniform vec4 toSource; // scale and start of a target pixel in the source, 0 to 1
uniform float mipLevel;
uniform vec2 direction; // one texel
uniform float middleWeight;
uniform int pairCount;
uniform vec2 pairs[3]; // distance in texels and weight
uniform bool isLast;
out vec4 result;
${K}
void main() {
  vec2 at = gl_FragCoord.xy * toSource.xy + toSource.zw;
  result = textureLod(source, at, mipLevel) * middleWeight;
  for (int i = 0; i < pairCount; i++) {
    vec2 aside = direction * pairs[i].x;
    result += (textureLod(source, at + aside, mipLevel) + textureLod(source, at - aside, mipLevel)) * pairs[i].y;
  }
  if (isLast) result = srgbFromLinearLight(result);
}`,ce=`${H}
uniform sampler2D source;
uniform vec4 toSource; // in texels
out vec4 result;
${K}
void main() {
  // Cubic B-spline: 16 texels in 4 filtered reads. It blurs by a third of a squared texel, the same everywhere.
  vec2 at = gl_FragCoord.xy * toSource.xy + toSource.zw - 0.5;
  vec2 f = fract(at);
  vec2 texel = floor(at) + 0.5;
  vec2 g = 1.0 - f;
  vec2 w0 = g * g * g / 6.0;
  vec2 w1 = 2.0 / 3.0 - f * f * (2.0 - f) * 0.5;
  vec2 w3 = f * f * f / 6.0;
  vec2 low = w0 + w1;
  vec2 size = vec2(textureSize(source, 0));
  vec2 lowAt = (texel - 1.0 + w1 / low) / size;
  vec2 highAt = (texel + 1.0 + w3 / (1.0 - low)) / size;
  result = srgbFromLinearLight(mix(
    mix(texture(source, highAt), texture(source, vec2(lowAt.x, highAt.y)), low.x),
    mix(texture(source, vec2(highAt.x, lowAt.y)), texture(source, lowAt), low.x), low.y));
}`;function q(e,t,n){let r=e.createProgram();for(let[i,a]of[[e.VERTEX_SHADER,t],[e.FRAGMENT_SHADER,n]]){let t=e.createShader(i);e.shaderSource(t,a),e.compileShader(t),e.attachShader(r,t),e.deleteShader(t)}return e.linkProgram(r),{program:r,check(){if(e.getProgramParameter(r,e.LINK_STATUS)||e.isContextLost())return;let t=(e.getAttachedShaders(r)??[]).map(t=>e.getShaderInfoLog(t));throw Error(`Shaders failed to build: ${[e.getProgramInfoLog(r),...t].join(`
`)}`)}}}function le(e,t,n){let{program:r,check:i}=q(e,t,n);return i(),r}function J(e,t){let{program:n,check:r}=q(e,`#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3 : -1, gl_VertexID == 2 ? 3 : -1, 0, 1);
}`,t),i=/* @__PURE__ */ new Map,a=!1;return{program:n,use(){a||r(),a=!0,e.useProgram(n)},uniform(t){return i.has(t)||i.set(t,e.getUniformLocation(n,t)),i.get(t)}}}function Y(e,t,n){let r=e.createTexture();return e.activeTexture(e.TEXTURE0+t),e.bindTexture(e.TEXTURE_2D,r),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_MIN_FILTER,n),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_S,e.CLAMP_TO_EDGE),e.texParameteri(e.TEXTURE_2D,e.TEXTURE_WRAP_T,e.CLAMP_TO_EDGE),r}function X([e,t,n,r]){return[e*r,t*r,n*r,r]}let ue=[0,0,0,0];function de(e,{pictureUnit:t,blurredUnit:n,sourceUnit:r,linearUnit:i},a){let o,s,c,l=!1,u;function d(){return{compose:J(e,G),blur:J(e,se),enlarge:J(e,ce),seeThrough:J(e,oe)}}function f(){u&&e.deleteTexture(u.texture),u=void 0}function p(){s&&e.deleteTexture(s.texture),s=void 0}function m(t,n,r,{width:i,height:a},o,s=1){let c=Y(e,n,o);return e.texStorage2D(e.TEXTURE_2D,s,r,i,a),e.framebufferTexture2D(e.FRAMEBUFFER,e.COLOR_ATTACHMENT0,e.TEXTURE_2D,c,0),e.viewport(0,0,i,a),t.use(),e.drawArrays(e.TRIANGLES,0,3),c}function h({width:n,height:i}){let{seeThrough:a}=o,s=Math.min(2,Math.floor(Math.log2(Math.max(n,i)))),l={width:Math.max(1,n>>s),height:Math.max(1,i>>s)};a.use(),e.uniform1i(a.uniform(`picture`),t),e.uniform1i(a.uniform(`pictureLevel`),s),c=e.createQuery(),e.beginQuery(e.ANY_SAMPLES_PASSED,c),e.deleteTexture(m(a,r,e.RGBA8,l,e.NEAREST)),e.endQuery(e.ANY_SAMPLES_PASSED)}function g(){return c&&e.getQueryParameter(c,e.QUERY_RESULT_AVAILABLE)&&(l=!e.getQueryParameter(c,e.QUERY_RESULT),e.deleteQuery(c),c=void 0),l}function _(n,r,c,l){let u=n.kind===`image`?n.fit:`cover`,d=JSON.stringify([u,r.width,r.height]),f=String(n.color);if(s?.key===d&&s.side>=c&&(s.color??f)===f)return s;p();let h=g(),_=et(r,c),{compose:v}=o,y=e=>Math.ceil((e+128)/64)*64,b={width:y(_.width),height:y(_.height)};v.use(),e.uniform1i(v.uniform(`picture`),t),e.uniform2f(v.uniform(`canvasSize`),r.width,r.height),e.uniform2f(v.uniform(`canvasPx`),_.width,_.height),e.uniform1f(v.uniform(`borderPx`),64);let x=a(v,h?{...n,color:ue}:n,r),S=r.width/_.width/x,C=Math.max(0,Math.ceil(Math.log2(S/6)));e.uniform1i(v.uniform(`pictureLevel`),C);let w=m(v,i,l,b,e.LINEAR_MIPMAP_NEAREST,7);e.generateMipmap(e.TEXTURE_2D);let T=S>1.01?(1+(2**C/S)**2)/12:0;return s={texture:w,key:d,color:h?void 0:f,side:c,inside:_,size:b,border:64,variance:T,bytes:Math.round(b.width*b.height*(l===e.RGBA16F?8:4)*4/3)}}function v(){c&&e.deleteQuery(c),c=void 0,l=!1,p(),f()}return{start(){o??=d()},update:function(t,a,c){let l=t.kind===`image`?t.fit:`cover`,p=JSON.stringify([l,t.blur,a.width,a.height]),v=String(t.color);if(u?.key===p&&(u.color===v||l!==`contain`&&g()))return;f();let{blur:y,enlarge:b}=o??=d();for(let e of Object.values(o))e.use();let x=e.getExtension(`EXT_color_buffer_float`)??e.getExtension(`EXT_color_buffer_half_float`),S=x?e.RGBA16F:e.SRGB8_ALPHA8,C=x?e.RGBA16F:e.RGBA8,w=t.blur*.1*Math.min(a.width,a.height),T=e.createFramebuffer();e.bindFramebuffer(e.FRAMEBUFFER,T),e.disable(e.SCISSOR_TEST),e.disable(e.BLEND),s||h(c);let E=Math.max(a.width,a.height),D=Math.min(1408,E),O=w*D/E,k=O<2.1?0:Math.max(1,Math.floor(Math.log2(O/1.2))),A=_(t,a,k>0?D/2:D,S),j=Math.min(6,Math.round(k-Math.log2(D/A.side))),M=X(A.color===void 0?t.color:ue),N=2**j,P={width:A.inside.width/N,height:A.inside.height/N},F={width:Math.ceil(P.width)+4,height:Math.ceil(P.height)+4},I=Math.max(P.width,P.height),L=et(a,Math.min(1024,Math.max(256,I*2)),2),R=Math.max(L.width,L.height)>I*1.3,z=a.width/P.width,ee=a.height/P.height,te=(A.variance+(N**2-1)/12)/N**2+(R?1/3:z>1?1/6:0);function ne(t,n,r){let i=t===`x`;y.use();let[a,o]=i?[N/A.size.width,N/A.size.height]:[1/F.width,1/F.height],s=i?A.border/N-2:0;e.uniform1i(y.uniform(`source`),n),e.uniform4f(y.uniform(`toSource`),a,o,s*a,s*o),e.uniform1f(y.uniform(`mipLevel`),i?j:0),e.uniform2f(y.uniform(`direction`),i?a:0,i?0:o);let{middleWeight:c,pairs:l}=tt((w/(i?z:ee))**2-te);e.uniform1f(y.uniform(`middleWeight`),c),e.uniform1i(y.uniform(`pairCount`),l.length),l.length>0&&e.uniform2fv(y.uniform(`pairs`),l.flat());let u=!i&&!R;return e.uniform4fv(y.uniform(`colorBehind`),M),e.uniform1i(y.uniform(`isLast`),+!!u),m(y,r,u?C:S,F,e.LINEAR)}let re=ne(`x`,i,r),ie=ne(`y`,r,n);e.deleteTexture(re);let B=F,V=[1/z/B.width,1/ee/B.height,2/B.width,2/B.height];if(R){let t=ie;e.activeTexture(e.TEXTURE0+r),e.bindTexture(e.TEXTURE_2D,t),B=L;let i=a.width/(B.width-1),o=a.height/(B.height-1),s=i/z,c=o/ee;b.use(),e.uniform1i(b.uniform(`source`),r),e.uniform4fv(b.uniform(`colorBehind`),M),e.uniform4f(b.uniform(`toSource`),s,c,2-s/2,2-c/2),ie=m(b,n,C,B,e.LINEAR),e.deleteTexture(t),V=[1/i/B.width,1/o/B.height,.5/B.width,.5/B.height]}e.bindFramebuffer(e.FRAMEBUFFER,null),e.deleteFramebuffer(T),u={texture:ie,key:p,color:v,area:V,bytes:B.width*B.height*(x?8:4)}},release:v,get blurred(){return u},get textureBytes(){return(s?.bytes??0)+(u?.bytes??0)},dispose(){v();for(let{program:t}of Object.values(o??{}))e.deleteProgram(t)}}}function et({width:e,height:t},n,r=1){let i=Math.min(1,n/Math.max(e,t));return{width:Math.max(r,Math.round(e*i)),height:Math.max(r,Math.round(t*i))}}function tt(e){if(e<=0)return{middleWeight:1,pairs:[]};let t=t=>Math.exp(-t*t/(2*e)),n=Array.from({length:e<1.1?1:e<3?2:3},(e,n)=>{let[r,i]=[t(n*2+1),t(n*2+2)];return[n*2+1+i/(r+i),r+i]}),r=n.reduce((e,[t,n],r)=>{let i=t-r*2-1;return e+2*n*((1-i)*(r*2+1)**2+i*(r*2+2)**2)},0),i=n.map(([t,n])=>[t,n*e/r]);return{middleWeight:1-2*i.reduce((e,[,t])=>e+t,0),pairs:i}}function nt(e,t){let[n,r,i,a,o]=[0,1,2,3,4].map(e=>t+e),s=e.createVertexArray(),c=J(e,ae);c.use(),e.uniform1i(c.uniform(`colors`),n),e.uniform1i(c.uniform(`picture`),r),e.uniform1i(c.uniform(`blurredPicture`),i);let l,u,d,f=de(e,{pictureUnit:r,blurredUnit:i,sourceUnit:a,linearUnit:o},g);function p(t){let r=t.kind===`mesh`?t.points:t.stops;if(r===u)return;l&&e.deleteTexture(l),l=Y(e,n,e.LINEAR);let[i,a,o]=t.kind===`mesh`?[at(t.points),65,65]:[v(t.stops),256,1];e.texImage2D(e.TEXTURE_2D,0,e.RGBA16F,a,o,0,e.RGBA,e.FLOAT,i),u=r}function m(e){return d?.kind===e.kind&&d.id===rt(e)}function h(){d&&e.deleteTexture(d.texture),d=void 0,f.release()}function g({uniform:t},n,i){let a=n.kind===`photo`?`cover`:n.fit,{width:o,height:s}=d,c=a===`tile`?Math.min(1,Math.min(i.width,i.height)/2/Math.max(o,s)):(a===`cover`?Math.max:Math.min)(i.width/o,i.height/s),[l,u]=[o*c,s*c],f=a===`tile`;e.uniform4f(t(`pictureArea`),f?0:(i.width-l)/2,f?0:(i.height-u)/2,l,u),e.uniform1i(t(`isTiled`),+!!f),e.uniform4fv(t(`color`),X(n.color)),e.activeTexture(e.TEXTURE0+r);for(let t of[e.TEXTURE_WRAP_S,e.TEXTURE_WRAP_T])e.texParameteri(e.TEXTURE_2D,t,f?e.REPEAT:e.CLAMP_TO_EDGE);return l/d.texels.width}return{get textureBytes(){return(d?.bytes??0)+f.textureBytes},setPicture(t){if(h(),!t)return;let{bitmap:n,kind:i,id:a,width:o,height:s}=t,c=Number(e.getParameter(e.MAX_TEXTURE_SIZE));if(Math.max(n.width,n.height)>c)throw Error(`The background picture is ${n.width} x ${n.height}, larger than the GPU's limit of ${c}`);let l=Y(e,r,e.LINEAR_MIPMAP_LINEAR);e.texImage2D(e.TEXTURE_2D,0,e.RGBA8,e.RGBA,e.UNSIGNED_BYTE,n),e.generateMipmap(e.TEXTURE_2D),d={kind:i,id:a,width:o,height:s,texture:l,texels:{width:n.width,height:n.height},bytes:Math.round(n.width*n.height*4*4/3)}},releasePictureOf(e,t){d?.kind===e&&d.id===t&&h()},startBlur:f.start,prepare(t,n){(t.kind===`image`||t.kind===`photo`)&&t.blur>0&&m(t)&&n.width>0&&n.height>0?(e.bindVertexArray(s),f.update(t,n,d.texels)):f.release()},draw(t,n,{scale:r,offsetX:i,offsetY:a},o,l){let{uniform:u}=c;c.use(),e.bindVertexArray(s),e.uniform1f(u(`elementHeightPx`),o),e.uniform3f(u(`viewPx`),r,i,a),e.uniform2f(u(`canvasSize`),n.width,n.height),e.uniform1f(u(`checkerPx`),l),e.uniform1f(u(`grain`),t.kind===`transparent`?0:t.grain);let d=V.solid;switch(t.kind){case`transparent`:e.uniform4f(u(`color`),0,0,0,0);break;case`solid`:e.uniform4fv(u(`color`),X(t.color));break;case`mesh`:d=V.mesh,p(t);break;case`linear-gradient`:case`radial-gradient`:{p(t);let r=b(t,n);r.kind===`line`?(d=V.line,e.uniform4f(u(`gradientLine`),r.start.x,r.start.y,r.end.x,r.end.y)):(d=V.circle,e.uniform4f(u(`gradientLine`),r.center.x,r.center.y,r.radius,0));break}case`pattern`:d=V[t.shape],e.uniform4fv(u(`color`),X(t.color)),e.uniform4fv(u(`shapeColor`),X(t.shapeColor)),e.uniform2fv(u(`patternTurn`),B(t.angle)),e.uniform1f(u(`spacing`),t.spacing),e.uniform1f(u(`shapeSize`),t.size);break;case`image`:case`photo`:m(t)?f.blurred?(d=V.blurred,e.uniform4f(u(`blurredArea`),...f.blurred.area)):(d=V.picture,g(c,t,n)):e.uniform4fv(u(`color`),X(t.color))}e.uniform1i(u(`kind`),d),e.disable(e.BLEND),e.drawArrays(e.TRIANGLES,0,3)},fade(t){e.useProgram(c.program),e.bindVertexArray(s),e.uniform1i(c.uniform(`kind`),V.solid),e.uniform1f(c.uniform(`grain`),0),e.uniform1f(c.uniform(`checkerPx`),0),e.enable(e.BLEND),e.blendColor(0,0,0,t),e.blendFunc(e.ZERO,e.CONSTANT_ALPHA),e.drawArrays(e.TRIANGLES,0,3)},dispose(){h(),l&&e.deleteTexture(l),e.deleteVertexArray(s),e.deleteProgram(c.program),f.dispose()}}}function rt(e){return e.kind===`image`?e.imageId:e.kind===`photo`?e.photoId:void 0}function it(e){switch(e.kind){case`transparent`:return!1;case`linear-gradient`:case`radial-gradient`:return e.stops.every(({color:e})=>e[3]>=1);case`mesh`:return e.points.every(({color:e})=>e[3]>=1);default:return e.color[3]>=1}}function at(e){let t=x(e),n=/* @__PURE__ */ new Float32Array(16900);for(let e=0;e<4225;e++)n.set(X(S(t,e%65/64,Math.floor(e/65)/64)),e*4);return n}let ot=1.2,st=1.1;function ct(e,t,n,r,i,a,o,s,c){let l=/* @__PURE__ */ new Map,u=r.scale*i,d=Math.max(0,-r.offsetX/r.scale),f=Math.max(0,-r.offsetY/r.scale),p=Math.min(e.canvas.width,(a.width/i-r.offsetX)/r.scale),m=Math.min(e.canvas.height,(a.height/i-r.offsetY)/r.scale),h=Math.min(t.length,Math.floor(n.length/4));for(let e=0;e<h;e++){let r=n[e*4],i=n[e*4+1],a=n[e*4+2],h=n[e*4+3];if(!(a>0&&h>0))continue;let g=o(t[e]);if(!g)continue;let _=Math.max(g.width,g.height),v=Math.max(a/g.width,h/g.height)*I(c?.[e])*u;if(_<=128||!(_*v>128*st))continue;let[y,b,x,S]=L(g.width,g.height,a,h,c?.[e]),[C,w]=B(s?.[e]).map(Math.abs),T=(a*C+h*w)/2,E=(a*w+h*C)/2,D=r+a/2,O=i+h/2,k=Math.max(0,Math.min(p,D+T)-Math.max(d,D-T)),A=Math.max(0,Math.min(m,O+E)-Math.max(f,O-E)),j=a*h*(k*A)/(T*E*4),M=l.get(t[e]),N=Math.min(y,M?.shownX??1/0),P=Math.min(b,M?.shownY??1/0);l.set(t[e],{photo:g,scale:Math.max(v,M?.scale??0),shownX:N,shownY:P,shownWidth:Math.max(y+x,M?M.shownX+M.shownWidth:0)-N,shownHeight:Math.max(b+S,M?M.shownY+M.shownHeight:0)-P,visibleArea:j+(M?.visibleArea??0)})}return l}function lt(e,t){let n=[...e].filter(([,{visibleArea:e}])=>e>0).map(([e,{photo:n,scale:r,shownWidth:i,shownHeight:a,visibleArea:o}])=>{let s=Math.max(i,a),c=s*Math.min(1,r),l=s*128/Math.max(n.width,n.height),u=e=>e>64&&e/2>l*st?e/2:0,d=e=>Math.log2(Math.max(1,c/Math.max(e,l))),f=e=>{let t=u(e);return o*(d(t)-d(e))/(e*e-t*t)},p=Math.min(t,Math.max(64,2**Math.ceil(Math.log2(c))));return{photoId:e,side:p,loss:f(p),smaller:u,lossPerPixel:f}}),r=n.reduce((e,{side:t})=>e+t*t,0);for(;r>t*t;){let e=1/0;for(let{side:t,loss:r}of n)t>0&&(e=Math.min(e,r));for(let t of n){if(t.side===0||t.loss>e*1.01)continue;let n=t.smaller(t.side);r-=t.side*t.side-n*n,t.side=n,t.loss=t.lossPerPixel(n)}}return new Map(n.filter(({side:e})=>e>0).map(({photoId:e,side:t})=>[e,t]))}function ut(e,t,n,r){let{photo:i,scale:a,shownX:o,shownY:s,shownWidth:c,shownHeight:l}=n,u=Math.min(1,a*ot,r/Math.max(c,l)),d=(e,t,n)=>{let i=e-Math.min(e,n*ot,r/u),a=e>n?t/(e-n):0,o=Math.floor(i*a+1e-6);return[o,e-Math.floor(i*(1-a)+1e-6)-o]},[f,p]=d(i.width,o,c),[m,h]=d(i.height,s,l),g=e=>Math.min(r,Math.ceil(e*u/16)*16);return{request:e,photoId:t,x:f,y:m,width:p,height:h,copyWidth:g(p),copyHeight:g(h)}}function dt({copyWidth:e,copyHeight:t}){return Math.max(64,2**Math.ceil(Math.log2(Math.max(e,t))))}function en(e,t,n){let{scale:r,shownX:i,shownY:a,shownWidth:o,shownHeight:s}=t,c=(e,t,n,r)=>e<=n+.5&&e+t>=n+r-.5&&t>=r-.5,l=Math.min(1,r,n/Math.max(o,s));return c(e.x,e.width,i,o)&&c(e.y,e.height,a,s)&&Math.min(e.copyWidth/e.width,e.copyHeight/e.height)>=l*.95}function tn(e,t,n,r){let i=t/64,a=e/64,o=Array(i*i);for(let e of n){let t=e.x/64;for(let n=0;n<e.side/64;n++){let r=(e.y/64+n)*i+t;o.fill(e,r,r+e.side/64)}}let s,c=1/0;for(let e=0;e<i;e+=a)for(let t=0;t<i;t+=a){let n=/* @__PURE__ */ new Set;for(let r=e;r<e+a;r++)for(let e=t;e<t+a;e++){let t=o[r*i+e];t&&n.add(t)}let l=[...n].reduce((e,t)=>e+r(t),0);if(l<c&&(c=l,s={x:t*64,y:e*64,inTheWay:[...n]},l===0&&n.size===0))return s}return s}let nn={plain:4,styled:10};function Z(e){return`#version 300 es
${e?`#define STYLED`:``}
layout(location = 0) in vec4 cell;
layout(location = 1) in vec4 crop;
layout(location = 2) in vec2 chunkAndLayer;
layout(location = 3) in vec4 sharperPart;
layout(location = 4) in vec4 sharperPixels;
layout(location = 5) in vec2 turn; // cosine and sine, clockwise
uniform vec2 elementPx;
uniform vec3 viewPx;
uniform vec2 canvasSize;
uniform float cornerRadius;
uniform bool softEdges;
uniform bool showsOutside;
#ifdef STYLED
layout(location = 6) in vec4 photoPart; // x, y, width and height in the tile, in canvas pixels
layout(location = 7) in vec3 styling; // the shadow's deviation and distance, and the photo's corner radius
flat out vec4 photoAreaPx; // center from the tile's center, and half its size
flat out float photoRadiusPx;
uniform float shadowReach; // in deviations
flat out vec2 shadowPx; // deviation and distance; a deviation below 0 draws the photo
#endif
out vec2 fromCenterPx;
out vec2 atlasPoint;
out vec2 sharperPoint;
flat out vec4 sharperArea;
flat out vec4 sharperFade;
flat out float sharperMipLevel;
flat out vec2 halfSizePx;
flat out float radiusPx;
flat out vec2 slotOrigin;
flat out float mipLevel;
flat out int chunk;
flat out float layer;
flat out vec2 canvasStartPx;
flat out vec2 canvasEndPx;
flat out vec2 tileTurn;
flat out int hasSoftEdges;

void main() {
  int vertex = min(gl_VertexID, 3);
  vec2 corner = vec2(vertex & 1, vertex >> 1);
  vec2 sizePx = cell.zw * viewPx.x;
  // The sides of these tiles run along the pixel rows and columns.
  bool isStraight = turn.x * turn.y == 0.0;
  bool isSoft = softEdges || !isStraight;
  // Room for the half pixel of antialiasing outside the edge. Slanted tiles also need room for the last pixel of the
  // canvas, which shows what is just inside it.
  float marginPx = !isStraight ? 2.0 : isSoft ? 0.5 : 0.0;
  vec2 cellStartPx = cell.xy * viewPx.x + viewPx.yz;
  // What may show past the canvas's edge has no edge to keep to.
  vec2 startPx = showsOutside ? vec2(-1e6) : viewPx.yz;
  vec2 endPx = showsOutside ? vec2(1e6) : canvasSize * viewPx.x + viewPx.yz;
  vec2 centerPx = cellStartPx + sizePx * 0.5;
  vec2 marginsPx = (corner * 2.0 - 1.0) * marginPx;
  bool isTurned = turn != vec2(1, 0);
  vec2 screenPx = isTurned
    ? centerPx + mat2(turn.x, turn.y, -turn.y, turn.x) * ((corner - 0.5) * sizePx + marginsPx)
    : (cell.xy + corner * cell.zw) * viewPx.x + viewPx.yz + marginsPx;
  if (isStraight) {
    // Photos at the side of the canvas reach over all of its last pixel, also when the canvas covers only part of it.
    screenPx = min(screenPx, screenPx * 2.0 - startPx - 1.0);
    screenPx = max(screenPx, screenPx * 2.0 - endPx + 1.0);
  }
  vec2 cellPoint = isTurned
    ? (screenPx - centerPx) * mat2(turn.x, turn.y, -turn.y, turn.x) / max(sizePx, 1e-6) + 0.5
    : (screenPx - cellStartPx) / max(sizePx, 1e-6);
  gl_Position = min(cell.z, cell.w) > 0.0
    ? vec4((screenPx / elementPx * 2.0 - 1.0) * vec2(1, -1), 0, 1)
    : vec4(2, 2, 2, 1);

  // Lengths from the center are along the screen. Only the crop and the corners are worked out along the tile.
  fromCenterPx = isTurned ? screenPx - centerPx : (cellPoint - 0.5) * sizePx;
  tileTurn = turn;
  hasSoftEdges = isSoft ? 1 : 0;
  halfSizePx = sizePx * 0.5;
  canvasStartPx = startPx - cellStartPx - halfSizePx;
  canvasEndPx = endPx - cellStartPx - halfSizePx;
  radiusPx = min(cornerRadius * viewPx.x, min(halfSizePx.x, halfSizePx.y));
#ifdef STYLED
  // From here on the cell is the part of the tile that the photo fills.
  photoAreaPx = vec4((photoPart.xy + photoPart.zw * 0.5 - cell.zw * 0.5) * viewPx.x, photoPart.zw * viewPx.x * 0.5);
  photoRadiusPx = styling.z * viewPx.x;
  cellPoint = (cellPoint * cell.zw - photoPart.xy) / max(photoPart.zw, 1e-6);
  sizePx = photoPart.zw * viewPx.x;
  shadowPx = styling.xy * viewPx.x;
#endif
  atlasPoint = crop.xy + cellPoint * crop.zw;
  slotOrigin = floor((crop.xy + crop.zw * 0.5) / 128.0) * 128.0;
  float thumbnailMipLevel = log2(crop.z / sizePx.x);
  mipLevel = clamp(thumbnailMipLevel, 0.0, 7.0);
  // The sharper copy covers sharperPart of the cell (x, y, width, height; the cell is 0 to 1).
  // Width 0 turns it off: also when the thumbnail itself has enough pixels.
  sharperArea = thumbnailMipLevel < 0.0 ? sharperPixels : vec4(0);
  if (sharperArea.z > 0.0) {
    // The spare pixels are not blurred away: this little shrinking needs no mipmap.
    vec2 perPx = sharperPixels.zw / (sharperPart.zw * sizePx);
    sharperPoint = (cellPoint - sharperPart.xy) / sharperPart.zw * sharperPixels.zw;
    // Where the cell shows more than the copy holds, the copy fades into the thumbnail. The fade is twice as wide as what
    // is missing, up to a quarter of the copy, so it comes in gradually while a photo is dragged.
    // Each side on its own (left, top, right, bottom), because a moved photo can run past the copy on one side only.
    vec4 missing = vec4(sharperPart.xy, 1.0 - sharperPart.xy - sharperPart.zw) / sharperPart.zwzw;
    sharperFade = min(vec4(0.25), 2.0 * missing) * sharperPixels.zwzw * vec4(greaterThan(missing, vec4(0.001)));
    sharperMipLevel = clamp(log2(max(perPx.x, perPx.y) / ${ot}), 0.0, 4.0);
  } else {
    sharperPoint = vec2(0);
    sharperFade = vec4(0);
    sharperMipLevel = 0.0;
  }
  chunk = int(chunkAndLayer.x);
  layer = chunkAndLayer.y;

#ifdef STYLED
  if (shadowPx.x < 0.0 || min(cell.z, cell.w) <= 0.0) return;
  // A pixel averages over its square, which blurs by this little. It smooths sharp shadows and thin ones far away.
  shadowPx.x = length(vec2(shadowPx.x, 0.29));
  // A ring from the shadow's last trace to inside the photo's edge. Both follow the turned tile.
  vec2 down = shadowPx.y * vec2(turn.y, turn.x);
  float reachPx = shadowPx.x * shadowReach + 1.0;
  int aroundIndex = (gl_VertexID >> 1) & 3;
  vec2 around = vec2(aroundIndex == 1 || aroundIndex == 2, aroundIndex >= 2) * 2.0 - 1.0;
  vec2 outer = around * (halfSizePx + reachPx) + max(around * down, 0.0) * around;
  vec2 inner = around * max(halfSizePx - radiusPx * 0.2929 - 2.0, 0.0);
  fromCenterPx = mat2(turn.x, turn.y, -turn.y, turn.x) * ((gl_VertexID & 1) == 0 ? outer : inner);
  gl_Position = vec4(((centerPx + fromCenterPx) / elementPx * 2.0 - 1.0) * vec2(1, -1), 0, 1);
#endif
}`}function rn(e){return`#version 300 es
${e?`#define STYLED`:``}
precision highp float;
precision highp sampler2DArray;
uniform sampler2DArray chunks[15];
uniform sampler2D sharperCopies;
in vec2 fromCenterPx;
in vec2 atlasPoint;
in vec2 sharperPoint;
flat in vec4 sharperArea;
flat in vec4 sharperFade;
flat in float sharperMipLevel;
flat in vec2 halfSizePx;
flat in float radiusPx;
flat in vec2 slotOrigin;
flat in float mipLevel;
flat in int chunk;
flat in float layer;
flat in vec2 canvasStartPx;
flat in vec2 canvasEndPx;
flat in vec2 tileTurn;
flat in int hasSoftEdges;
#ifdef STYLED
flat in vec4 photoAreaPx;
flat in float photoRadiusPx;
flat in vec2 shadowPx;
uniform float shadowStrength;
uniform bool hasFrame;
uniform vec4 frameColor; // premultiplied
uniform bool isPaper; // it also lies under the photo
uniform bool leavesOutPhotos;
#endif
out vec4 color;

vec4 thumbnailColor() {
  // Stay half a texel inside the slot at the coarser mipmap, so filtering never reaches a neighbour.
  float inset = 0.5 * exp2(ceil(mipLevel));
  vec2 inSlot = clamp(atlasPoint, slotOrigin + inset, slotOrigin + 128.0 - inset);
  vec3 point = vec3(inSlot / ${z}.0, layer);
  switch (chunk) {
${Array.from({length:15},(e,t)=>`    case ${t}: return textureLod(chunks[${t}], point, mipLevel);`).join(`
`)}
  }
  return vec4(0.14, 0.14, 0.15, 0.28); // placeholder: premultiplied see-through grey
}

vec4 photoColor() {
  if (sharperArea.z == 0.0) return thumbnailColor();
  vec4 toEdge = vec4(sharperPoint, sharperArea.zw - sharperPoint);
  // Without a fade this is 1, also just outside the copy: that is the smoothed edge of the cell.
  vec4 strength = mix(vec4(1), clamp(toEdge / max(sharperFade, 1e-6), 0.0, 1.0), vec4(greaterThan(sharperFade, vec4(0))));
  float copyStrength = min(strength.x, strength.z) * min(strength.y, strength.w);
  if (copyStrength == 0.0) return thumbnailColor();
  // As in the thumbnail: stay half a texel inside.
  float edge = 0.5 * exp2(ceil(sharperMipLevel));
  vec2 inCopy = sharperArea.xy + clamp(sharperPoint, vec2(edge), sharperArea.zw - edge);
  vec4 copyColor = textureLod(sharperCopies, inCopy / vec2(textureSize(sharperCopies, 0)), sharperMipLevel);
  return copyStrength == 1.0 ? copyColor : mix(thumbnailColor(), copyColor, copyStrength);
}

#ifdef STYLED
/** How far outside a rounded rectangle around 0 a point is. Negative inside. */
float outsideOf(vec2 point, vec2 halfSize, float radius) {
  vec2 past = abs(point) - halfSize + radius;
  return length(max(past, 0.0)) + min(max(past.x, past.y), 0.0) - radius;
}

/** The part of a Gaussian of deviation 1 around 0 that lies before x, to within 0.0003 (Abramowitz and Stegun, 7.1.27). */
float before(float x) {
  float a = abs(x) * 0.70710678;
  float d = 1.0 + a * (0.278393 + a * (0.230389 + a * (0.000972 + a * 0.078108)));
  d *= d;
  return x < 0.0 ? 0.5 / (d * d) : 1.0 - 0.5 / (d * d);
}

float between(float x, float halfLength, float deviation) {
  return before((x + halfLength) / deviation) - before((x - halfLength) / deviation);
}

/**
 * A rounded rectangle blurred by a Gaussian, at a point from its center. The rows between the corners have one width, so
 * their part has a formula. The rows through the corners are added up at 5 places near the point (Gauss-Legendre).
 * Corners that are small for the blur need no sum: what they cut off a sharp rectangle is a spot too small to see its shape.
 */
float shadowAt(vec2 point, vec2 halfSize, float radius, float deviation) {
  if (radius < deviation * 1.2) {
    // The spot's area, its middle from the corner and its own deviation, for a radius of 1: 1 - pi / 4 and its moments.
    vec2 corner = halfSize - radius * 0.2234;
    float spread = 1.0 / (deviation * deviation + 0.0352 * radius * radius);
    vec2 near = exp(-0.5 * spread * (point - corner) * (point - corner)) + exp(-0.5 * spread * (point + corner) * (point + corner));
    return between(point.x, halfSize.x, deviation) * between(point.y, halfSize.y, deviation)
      - 0.2146 * radius * radius * spread * 0.15915494 * near.x * near.y;
  }
  float straight = halfSize.y - radius;
  float shade = between(point.x, halfSize.x, deviation) * between(point.y, straight, deviation);
  for (int side = -1; side <= 1; side += 2) {
    float y = point.y * float(side);
    float from = max(straight, y - deviation * 3.5);
    float to = min(halfSize.y, y + deviation * 3.5);
    if (from >= to) continue;
    float middle = (from + to) * 0.5, reach = (to - from) * 0.5;
    for (int i = -2; i <= 2; i++) {
      float place = i == 0 ? 0.0 : abs(i) == 1 ? 0.53846931 : 0.90617985;
      float weight = i == 0 ? 0.56888889 : abs(i) == 1 ? 0.47862867 : 0.23692689;
      float row = middle + reach * place * float(sign(i));
      float halfWidth = halfSize.x - radius + sqrt(max(0.0, radius * radius - (row - straight) * (row - straight)));
      float fromPoint = (row - y) / deviation;
      shade += weight * reach / deviation * 0.39894228 * exp(-0.5 * fromPoint * fromPoint) * between(point.x, halfWidth, deviation);
    }
  }
  return shade;
}

/** The photo in its frame. The edge of the frame is outsidePx away. */
vec4 framedColor(vec2 tilePointPx, float outsidePx) {
  float outsidePhotoPx = outsideOf(tilePointPx - photoAreaPx.xy, photoAreaPx.zw, photoRadiusPx);
  float inPhoto = clamp(0.5 - outsidePhotoPx, 0.0, 1.0);
  vec4 frame = frameColor;
  if (isPaper) {
    // A thin, slightly darker rim, so white paper can be told from a white background.
    float rimPx = (halfSizePx.x - photoAreaPx.z) * 0.06;
    float inRim = clamp(outsidePx + rimPx + 0.5, 0.0, 1.0) - clamp(outsidePx + 0.5, 0.0, 1.0);
    frame.rgb *= 1.0 - 0.16 * inRim;
  }
  // The photo drawn on top later has the same smooth edge. A pixel more of the border keeps a line from showing there.
  if (leavesOutPhotos) return isPaper ? frame : frame * clamp(1.5 + outsidePhotoPx, 0.0, 1.0);
  if (inPhoto == 0.0) return frame;
  vec4 photo = photoColor();
  return photo * inPhoto + frame * (1.0 - inPhoto * (isPaper ? photo.a : 1.0));
}
#endif

void main() {
  // The canvas's last pixel shows what is just inside it.
  vec2 pointPx = min(max(fromCenterPx, canvasStartPx + 0.5), canvasEndPx - 0.5);
  vec2 tilePointPx = pointPx * mat2(tileTurn.x, tileTurn.y, -tileTurn.y, tileTurn.x);
  vec2 pastCornerCenter = abs(tilePointPx) - halfSizePx + radiusPx;
  float outsidePx = length(max(pastCornerCenter, 0.0)) + min(max(pastCornerCenter.x, pastCornerCenter.y), 0.0) - radiusPx;
  bool inCorner = radiusPx > 0.0 && min(pastCornerCenter.x, pastCornerCenter.y) > 0.0;
  float coverage = hasSoftEdges == 1 || inCorner ? clamp(0.5 - outsidePx, 0.0, 1.0) : 1.0;
#ifdef STYLED
  if (shadowPx.x >= 0.0) {
    // The ring also covers what lies outside a photo with a sharp edge.
    if (hasSoftEdges == 0 && !inCorner && outsidePx >= 0.0) coverage = 0.0;
    // Whole under the smoothed edge: the photo covers its share of that pixel, and less would leave a light line.
    if (coverage == 1.0) discard;
    vec2 shadowPointPx = (pointPx - vec2(0, shadowPx.y)) * mat2(tileTurn.x, tileTurn.y, -tileTurn.y, tileTurn.x);
    color = vec4(0, 0, 0, shadowStrength * shadowAt(shadowPointPx, halfSizePx, radiusPx, shadowPx.x));
    return;
  }
  if (hasFrame) {
    color = framedColor(tilePointPx, outsidePx) * coverage;
    return;
  }
#endif
  color = photoColor() * coverage;
}`}function Q(e,t){let n=e.getContext(`webgl2`,{antialias:!1,depth:!1,stencil:!1,powerPreference:`high-performance`});if(!n)throw Error(`WebGL2 is unavailable`);let r=new OffscreenCanvas(128,128).getContext(`2d`,{willReadFrequently:!0}),a=new Uint8Array(te),o=/* @__PURE__ */ new Map,s=[],c=[],p=15,m,h={kind:`transparent`},g,_=0,v=[],y=/* @__PURE__ */ new Float32Array,b,x,S,C={},w=y,T,E=0,D=0,O,k={scale:1,offsetX:0,offsetY:0},A=1,j=!1,M=!1,N=0,P=0,F=!1,I=un(n,!1),R,V=nt(n,16),H=[],U=0,W=/* @__PURE__ */ new Map,ae=/* @__PURE__ */ new Map,G=/* @__PURE__ */ new Map,oe=0,K,se=!0;function ce(e){g?.photoId===e&&(g=void 0),V.releasePictureOf(`photo`,e)}function q(){W.clear(),G.clear(),ae=/* @__PURE__ */ new Map,K&&=(n.deleteTexture(K.texture),n.deleteFramebuffer(K.from),n.deleteFramebuffer(K.to),void 0)}function le(){let e=n.createTexture();if(n.activeTexture(n.TEXTURE0+15),n.bindTexture(n.TEXTURE_2D,e),n.texParameteri(n.TEXTURE_2D,n.TEXTURE_MIN_FILTER,n.LINEAR_MIPMAP_LINEAR),n.texStorage2D(n.TEXTURE_2D,5,n.RGBA8,U,U),n.getError()===n.OUT_OF_MEMORY)n.deleteTexture(e),se=!1;else return{texture:e,from:n.createFramebuffer(),to:n.createFramebuffer()}}function J({texture:e,from:t,to:r},i,a,o,s,c){for(let[i,s,c]of[[n.READ_FRAMEBUFFER,t,a],[n.DRAW_FRAMEBUFFER,r,o]])n.bindFramebuffer(i,s),n.framebufferTexture2D(i,n.COLOR_ATTACHMENT0,n.TEXTURE_2D,e,c);let l=i.x>>a,u=i.y>>a,d=i.x>>o,f=i.y>>o,p=Math.max(0,o-a);n.blitFramebuffer(l,u,l+s,u+c,d,f,d+(s>>p),f+(c>>p),n.COLOR_BUFFER_BIT,n.LINEAR)}function Y(e,t,r,i){n.disable(n.SCISSOR_TEST);for(let n=1;n<5;n++)J(e,t,n-1,n,r>>n-1,i>>n-1);n.bindFramebuffer(n.FRAMEBUFFER,null)}function ue(e,t,r){let{copy:i}=t,a=Math.log2(t.side/r),o=i.copyWidth>>a,s=i.copyHeight>>a;if(a>=5||o<<a!==i.copyWidth||s<<a!==i.copyHeight)return!1;n.disable(n.SCISSOR_TEST),J(K,t,a,0,o,s);let c={...t,copy:{...i,copyWidth:o,copyHeight:s},side:r};return Y(K,c,o,s),W.set(e,c),!0}function de(e,t){let r=n.createTexture();H[e]=r,n.activeTexture(n.TEXTURE0+e),n.bindTexture(n.TEXTURE_2D_ARRAY,r),n.texParameteri(n.TEXTURE_2D_ARRAY,n.TEXTURE_MIN_FILTER,n.LINEAR_MIPMAP_LINEAR),n.texStorage3D(n.TEXTURE_2D_ARRAY,8,n.RGBA8,z,z,t)}function et(){if(s.length===0&&c.length<p){let e=c.length,t=ne(c);if(de(e,t),n.getError()===n.OUT_OF_MEMORY){n.deleteTexture(H.pop()),p=e;return}c.push(t),s.push(...re(e,t))}return s.pop()}function tt({slot:e,width:t,height:r,pixels:i}){ie(i,t,r,a),n.activeTexture(n.TEXTURE0+e.chunk);let o=0;for(let t=0;t<8;t++){let r=128>>t;n.texSubImage3D(n.TEXTURE_2D_ARRAY,t,e.x>>t,e.y>>t,e.layer,r,r,1,n.RGBA,n.UNSIGNED_BYTE,a,o),o+=r*r*4}}function at(e,t,n,r,i,a){let s=v[n];e.set(B(b?.[n]),t+14);let c=o.get(s);if(!c){e[t+4]=-1;return}let{slot:l,width:u,height:d}=c,f=c.photoSize??c,[p,m,h,g]=L(f.width,f.height,r,i,a),_=u/f.width,y=d/f.height;e.set([l.x+p*_,l.y+m*y,h*_,g*y,l.chunk,l.layer],t);let x=W.get(s);if(!x)return;let{copy:S}=x;e.set([(S.x-p)/h,(S.y-m)/g,S.width/h,S.height/g,x.x,x.y,S.copyWidth,S.copyHeight],t+6)}function ot(){let e=new Float32Array(v.length*16);return v.forEach((t,n)=>at(e,n*16,n,w[n*4+2],w[n*4+3],x?.[n])),e}function st(){if(!S)return w;let e=Float32Array.from(w);return e.set(S.placement,S.index*4),e}function Z(e,t){n.bindBuffer(n.ARRAY_BUFFER,e),n.bufferData(n.ARRAY_BUFFER,t,n.DYNAMIC_DRAW)}function rn(e,t){let{shadow:n,frame:r}=C,i=n||T!==void 0?f(y.subarray(0,e*4),b):new Uint32Array(e),a=[];i.forEach((e,t)=>{t!==Q()&&(a[e]??=[]).push(t)});let o=T===void 0||r!==void 0,s=(e=[])=>[...n?e.map(e=>({photo:e,part:`shadow`})):[],...o?e.map(e=>({photo:e,part:`tile`})):[]],c=T===void 0?a.flatMap(s):s(a[T]);return E=c.length,Q()===void 0?c:[...c,{photo:Q(),part:`whole`},...t?s([Q()]):[]]}function Q(){return T===void 0?S?.index:void 0}function dn({placementBuffer:e,cropBuffer:t,stylingBuffer:n},r){let{shadow:i,frame:a}=C,o=new Float32Array(r.length*4),s=new Float32Array(r.length*16),c=new Float32Array(r.length*7),d=ot();r.forEach(({photo:e,part:t},r)=>{let f=t===`whole`?S.placement:y.subarray(e*4,e*4+4),[p,h]=[f[2],f[3]];if(o.set(f,r*4),t===`whole`?at(s,r*16,e,p,h,void 0):s.set(d.subarray(e*16,(e+1)*16),r*16),!n)return;let g=l(p,h,m.cornerRadius,t===`whole`?void 0:a),{deviation:_,distance:v}=t===`shadow`?u(p,h,i):{deviation:-1,distance:0};c.set([g.x,g.y,g.width,g.height,_,v,g.cornerRadius],r*7)}),Z(e,o),Z(t,s),n&&Z(n,c),D=r.length}function er(){if(F)return;let r=performance.now();if(N=0,m&&V.prepare(h,m.canvas),n.viewport(0,0,e.width,e.height),n.disable(n.SCISSOR_TEST),n.clearColor(0,0,0,0),n.clear(n.COLOR_BUFFER_BIT),m){let r=k.scale*A,i=k.offsetX*A,a=k.offsetY*A,o=i+m.canvas.width*r,s=a+m.canvas.height*r,c=t.showsCheckerboard&&!it(h)?Math.round(8*A):0;n.enable(n.SCISSOR_TEST);let l=Math.floor(i),u=Math.ceil(s),d=()=>n.scissor(l,e.height-u,Math.ceil(o)-l,u-Math.floor(a));if(d(),!T){if(h.kind===`solid`&&h.grain<=0&&c===0){let[e,t,r,i]=h.color;n.clearColor(e*i,t*i,r*i,i),n.clear(n.COLOR_BUFFER_BIT)}else V.draw(h,m.canvas,{scale:r,offsetX:i,offsetY:a},e.height,c),N++}let f=Math.min(v.length,y.length/4),p=f>0?tr(m,f,{scale:r,offsetX:i,offsetY:a}):void 0;p&&nr(p,0,E);for(let{at:t,covered:r}of ln(i,o))n.scissor(t,0,1,e.height),V.fade(r),N++;for(let{at:t,covered:r}of ln(a,s))n.scissor(0,e.height-t-1,e.width,1),V.fade(r),N++;if(p&&Q()!==void 0){let{program:e,uniforms:t}=p;n.useProgram(e),n.uniform1i(t.showsOutside,1),n.uniform1i(t.hasFrame,0),n.disable(n.SCISSOR_TEST),nr(p,E,1),n.uniform1i(t.showsOutside,0),n.uniform1i(t.hasFrame,+!!C.frame),n.enable(n.SCISSOR_TEST),d(),nr(p,E+1,D-E-1)}}P=performance.now()-r}function tr({canvas:t,cornerRadius:r,gap:i},a,{scale:o,offsetX:s,offsetY:c}){let{shadow:l,frame:u}=C,f=l!==void 0||u!==void 0;if(!f&&T!==void 0)return;let p=f?R??=un(n,!0):I,{program:m,uniforms:h,placementBuffer:g,cropBuffer:_}=p;if(f||S){if((j||M||T!==O)&&dn(p,rn(a,f)),O=T,D===0)return}else j&&Z(g,y),M&&Z(_,ot()),E=D=a;if(j=M=!1,n.useProgram(m),n.uniform2f(h.elementPx,e.width,e.height),n.uniform3f(h.viewPx,o,s,c),n.uniform2f(h.canvasSize,t.width,t.height),n.uniform1f(h.cornerRadius,r),n.uniform1i(h.softEdges,+(i>0)),f){let e=l?.strength??0;if(n.uniform1f(h.shadowStrength,e),n.uniform1f(h.shadowReach,Math.sqrt(2*Math.log(Math.max(1,e*255/2)))+.1),n.uniform1i(h.hasFrame,+!!u),n.uniform1i(h.leavesOutPhotos,T===void 0?0:1),u){let{color:e,isPaper:t}=d(u);n.uniform4fv(h.frameColor,X(e)),n.uniform1i(h.isPaper,+!!t)}}return p}function nr({vertexArray:e,startAt:t,stylingBuffer:r},i,a){a!==0&&(n.bindVertexArray(e),t(i),n.enable(n.BLEND),n.blendFunc(n.ONE,n.ONE_MINUS_SRC_ALPHA),n.drawArraysInstanced(n.TRIANGLE_STRIP,0,r?nn.styled:nn.plain,a),N++)}function $(e){e.preventDefault()}function rr(){I=un(n,!1),R=void 0,V=nt(n,16),H=[],c.forEach((e,t)=>de(t,e)),o.forEach(tt),K=void 0,q(),j=M=!0,t.onRestored()}e.addEventListener(`webglcontextlost`,$),e.addEventListener(`webglcontextrestored`,rr);let ir=n.getExtension(`WEBGL_debug_renderer_info`)?.UNMASKED_RENDERER_WEBGL??n.RENDERER,ar=String(n.getParameter(ir));return{setThumbnail(e,t,n){if(F)return;let i=Math.min(1,128/Math.max(t.width,t.height)),a=Math.max(1,Math.round(t.width*i)),s=Math.max(1,Math.round(t.height*i));r.clearRect(0,0,128,128),r.drawImage(t,0,0,a,s);let c=r.getImageData(0,0,a,s).data;o.has(e)&&ce(e);let l=o.get(e)?.slot??et();if(!l)return;let u={slot:l,width:a,height:s,pixels:c,photoSize:n};o.set(e,u),W.delete(e),G.delete(e),tt(u),M=!0},removeThumbnail(e){ce(e);let t=o.get(e);t&&(o.delete(e),W.delete(e),G.delete(e),s.push(t.slot),M=!0)},setCollage(e,t,n,r,a,o){F||(m=e,h=an(e.background),v=t,y=n,b=r,x=a,S=o,C=i(e.photoStyle),w=sn(n,e.cornerRadius,C.frame),j=M=!0)},setBackground(e){h=an(e)},requestBackgroundPicture(){let e=++_;return!F&&rt(h)!==void 0&&V.startBlur(),g={request:e,photoId:h.kind===`photo`?h.photoId:void 0},e},setBackgroundPicture(e){return e||(g=void 0),F||n.isContextLost()||e&&(e.request!==g?.request||e.kind!==h.kind||e.id!==rt(h))?!1:(V.setPicture(e),!0)},setView(e){k=e},updateSharperCopies(){if(F||n.isContextLost())return[];U||=Math.min(4096,Number(n.getParameter(n.MAX_TEXTURE_SIZE)));let t=m&&se?ct(m,v,st(),k,A,e,e=>o.get(e)?.photoSize,b,S?x?.map((e,t)=>t===S.index?void 0:e):x):/* @__PURE__ */ new Map,r=lt(t,U),i=[...r.values()].reduce((e,t)=>e-t*t,U**2);for(let[e,n]of W){let a=r.get(e);if(a===void 0)t.get(e)?.visibleArea!==0&&W.delete(e);else if(n.side>a){let t=n.side**2-a**2;t<=i?(r.set(e,n.side),i-=t):ue(e,n,a)||W.delete(e)}}if(M=!0,W.size===0&&r.size===0?q():K??=le(),!K)return[];ae=r;let a=new Map(G);G.clear();for(let[e,n]of r){let r=t.get(e),i=W.get(e);if(i&&en(i.copy,r,n))continue;let o=a.get(e),s=o&&dt(o)<=n&&en(o,r,n);G.set(e,s?o:ut(++oe,e,r,n))}return[...G.values()].sort((e,t)=>t.copyWidth*t.copyHeight-e.copyWidth*e.copyHeight)},setSharperCopy(e,t){let{photoId:r,copyWidth:i,copyHeight:a}=e;if(F||n.isContextLost())return;if(t.width!==i||t.height!==a)throw Error(`The sharper copy is ${t.width} x ${t.height}, expected ${i} x ${a}`);if(!K||G.get(r)?.request!==e.request)return;G.delete(r);let o=dt(e),s=tn(o,U,W.values(),({copy:e,side:t})=>e.photoId===r||!ae.has(e.photoId)?1:t<o?t**2:1/0);if(!s)return;for(let{copy:e}of s.inTheWay)W.delete(e.photoId);let c={x:s.x,y:s.y,side:o};n.activeTexture(n.TEXTURE0+15),n.texSubImage2D(n.TEXTURE_2D,0,c.x,c.y,n.RGBA,n.UNSIGNED_BYTE,t),Y(K,c,i,a),W.set(r,{copy:e,...c}),M=!0},resize(t,n,r){if(F)return;A=r;let i=Math.max(1,Math.round(t*A)),a=Math.max(1,Math.round(n*A));e.width!==i&&(e.width=i),e.height!==a&&(e.height=a)},draw:er,drawUnderPhotos(e){T=e,er(),T=void 0},async readDrawing(t,r){if(F||n.isContextLost()||t>e.width||r>e.height)return;let i=n.createBuffer();n.bindBuffer(n.PIXEL_PACK_BUFFER,i),n.bufferData(n.PIXEL_PACK_BUFFER,t*r*4,n.STREAM_READ),n.readPixels(0,e.height-r,t,r,n.RGBA,n.UNSIGNED_BYTE,0),n.bindBuffer(n.PIXEL_PACK_BUFFER,null);let a=n.fenceSync(n.SYNC_GPU_COMMANDS_COMPLETE,0);for(n.flush();n.isSync(a)&&n.clientWaitSync(a,0,0)===n.TIMEOUT_EXPIRED;)await new Promise(e=>setTimeout(e,4));if(!n.isSync(a))return;let o=new Uint8Array(t*r*4);return n.bindBuffer(n.PIXEL_PACK_BUFFER,i),n.getBufferSubData(n.PIXEL_PACK_BUFFER,0,o),n.bindBuffer(n.PIXEL_PACK_BUFFER,null),n.deleteBuffer(i),n.deleteSync(a),on(o,t,r)},get stats(){return{drawCalls:N,thumbnailCount:o.size,sharperCopyCount:W.size,textureBytes:c.reduce((e,t)=>e+t*ee,0)+V.textureBytes+(K?cn(U):0),drawMs:P,gpuName:ar}},dispose(){if(!F){F=!0,e.removeEventListener(`webglcontextlost`,$),e.removeEventListener(`webglcontextrestored`,rr),H.forEach(e=>n.deleteTexture(e)),q(),V.dispose();for(let{placementBuffer:e,cropBuffer:t,stylingBuffer:r,vertexArray:i,program:a}of[I,R].filter(e=>e!==void 0)){for(let i of[e,t,r])i&&n.deleteBuffer(i);n.deleteVertexArray(i),n.deleteProgram(a)}o.clear(),s.length=c.length=H.length=0,m=void 0,v=[],y=w=/* @__PURE__ */ new Float32Array,C={},b=void 0,x=void 0,S=void 0}}}}function an(e){return`kind`in e?e:{kind:`solid`,color:e,grain:0}}function on(e,t,n){let r=new ImageData(t,n);for(let i=0;i<n;i++)r.data.set(e.subarray((n-1-i)*t*4,(n-i)*t*4),i*t*4);for(let e=0;e<r.data.length;e+=4){let t=r.data[e+3];if(t!==0&&t!==255)for(let n=e;n<e+3;n++)r.data[n]=r.data[n]*255/t}return r}function sn(e,t,n){if(!n)return e;let r=Float32Array.from(e);for(let e=0;e+3<r.length;e+=4){let{x:i,y:a,width:o,height:s}=l(r[e+2],r[e+3],t,n);r.set([r[e]+i,r[e+1]+a,o,s],e)}return r}function cn(e){let t=0;for(let n=0;n<5;n++)t+=(e>>n)**2*4;return t}function ln(e,t){let n=Math.floor(e),r=Math.ceil(t)-1;return(r<=n?[{at:n,covered:Math.max(0,t-e)}]:[{at:n,covered:n+1-e},{at:r,covered:t-r}]).filter(({covered:e})=>e<.999)}function un(e,t){let n=le(e,Z(t),rn(t)),r={elementPx:e.getUniformLocation(n,`elementPx`),viewPx:e.getUniformLocation(n,`viewPx`),canvasSize:e.getUniformLocation(n,`canvasSize`),cornerRadius:e.getUniformLocation(n,`cornerRadius`),softEdges:e.getUniformLocation(n,`softEdges`),showsOutside:e.getUniformLocation(n,`showsOutside`),shadowStrength:e.getUniformLocation(n,`shadowStrength`),shadowReach:e.getUniformLocation(n,`shadowReach`),hasFrame:e.getUniformLocation(n,`hasFrame`),frameColor:e.getUniformLocation(n,`frameColor`),isPaper:e.getUniformLocation(n,`isPaper`),leavesOutPhotos:e.getUniformLocation(n,`leavesOutPhotos`)};e.useProgram(n),e.uniform1iv(e.getUniformLocation(n,`chunks`),Array.from({length:15},(e,t)=>t)),e.uniform1i(e.getUniformLocation(n,`sharperCopies`),15);let i=e.createVertexArray();e.bindVertexArray(i);let a=[],o=0,s=(t,n,r,i,s)=>{e.enableVertexAttribArray(n),e.vertexAttribDivisor(n,1),a.push(()=>{e.bindBuffer(e.ARRAY_BUFFER,t),e.vertexAttribPointer(n,r,e.FLOAT,!1,i*4,(o*i+s)*4)})},c=e.createBuffer();s(c,0,4,4,0);let l=e.createBuffer(),u;return s(l,1,4,16,0),s(l,2,2,16,4),s(l,3,4,16,6),s(l,4,4,16,10),s(l,5,2,16,14),t&&(u=e.createBuffer(),s(u,6,4,7,0),s(u,7,3,7,4)),a.forEach(e=>e()),{program:n,uniforms:r,vertexArray:i,placementBuffer:c,cropBuffer:l,stylingBuffer:u,startAt:function(e){e!==o&&(o=e,a.forEach(e=>e()))}}}let dn=2048;function er({canvas:e},t){return Math.max(t.width/e.width,t.height/e.height)*(1+1e-6)}async function tr({collage:e,photos:t,placements:n,angles:r,backgroundPhoto:a},o,s){let c=`kind`in e.background?e.background:{kind:`solid`,color:e.background,grain:0},{shadow:l,frame:d}=i(e.photoStyle),p=l!==void 0||d!==void 0;if((c.kind===`transparent`||c.kind===`solid`&&c.grain<=0)&&!p){let[e,n,r,i]=c.kind===`solid`?c.color:[0,0,0,0];return{levels:new Uint32Array(t.length),draw(t){let{width:a,height:o}=t.canvas;t.clearRect(0,0,a,o),t.fillStyle=`rgb(${e*255} ${n*255} ${r*255} / ${i})`,t.fillRect(0,0,a,o)},async checkDrawn(){},dispose(){}}}let m=new OffscreenCanvas(Math.min(dn,o.width),Math.min(dn,o.height)),h=Q(m,{onRestored(){}}),g=m.getContext(`webgl2`),_=!1;m.addEventListener(`webglcontextlost`,()=>{_=!0});let v=()=>{h.dispose(),g.getExtension(`WEBGL_lose_context`)?.loseContext()};try{if(h.resize(m.width,m.height,1),h.setCollage({...e,background:c},t.map((e,t)=>`${t}`),n,r),a&&(c.kind===`photo`||c.kind===`image`)){let{width:e,height:t}=a,n=c.blur>0?2048:Number(g.getParameter(g.MAX_TEXTURE_SIZE)),r=nr(await s(a),Math.min(n/Math.max(e,t),Math.sqrt(16e6/(e*t)))),i=c.kind===`photo`?c.photoId:c.imageId;if(h.setBackgroundPicture({request:h.requestBackgroundPicture(),kind:c.kind,id:i,bitmap:r,width:e,height:t}),r.close(),g.getError()!==g.NO_ERROR)throw RangeError(`No graphics memory for the background's picture`)}}catch(e){throw v(),e}let y=er(e,o),b=p?f(n,r):new Uint32Array(t.length),x=[];return b.forEach((e,t)=>{let[i,a,o,s]=n.subarray(t*4,t*4+4),{deviation:c,distance:d}=l?u(o,s,l):{deviation:0,distance:0},[f,p]=B(r?.[t]).map(Math.abs),m=c*4+d+2/y,h=(o*f+s*p)/2+m,g=(o*p+s*f)/2+m,_=i+o/2,v=a+s/2;(x[e]??=[]).push({left:(_-h)*y,right:(_+h)*y,top:(v-g)*y,bottom:(v+g)*y})}),{levels:b,draw(e,t,n){let{width:r,height:i}=e.canvas;n===0&&e.clearRect(0,0,r,i);for(let a=0;a<i;a+=m.height)for(let i=0;i<r;i+=m.width)(n===0||x[n].some(e=>e.right>i&&e.left<i+m.width&&e.bottom>t+a&&e.top<t+a+m.height))&&(h.setView({scale:y,offsetX:-i,offsetY:-(t+a)}),h.drawUnderPhotos(n),e.drawImage(m,i,a))},async checkDrawn(){if(await new Promise(e=>setTimeout(e)),_||g.isContextLost())throw Error(`The graphics card stopped while the picture was drawn`)},dispose:v}}function nr(e,t){if(t>=1)return e;let n=new OffscreenCanvas(Math.max(1,Math.floor(e.width*t)),Math.max(1,Math.floor(e.height*t))),r=n.getContext(`2d`);if(!r)throw RangeError(`No memory for the background's picture`);return r.imageSmoothingQuality=`high`,r.drawImage(e,0,0,n.width,n.height),e.close(),n.transferToImageBitmap()}var $=class extends Error{names;constructor(e){super(`${e.length} photos can't be read`),this.names=e}};async function rr(e,t,n,r,i=16e6){await cr(e.backgroundPhoto?[...e.photos,e.backgroundPhoto]:e.photos);let a=Math.min(t.height,Math.max(64,Math.floor(i/t.width))),o=e.photos.map((n,r)=>ir(e,r,t)),s=Array.from({length:Math.ceil(t.height/a)},(e,n)=>{let r=n*a,i=Math.min(t.height,r+a);return{top:r,bottom:i,indexes:o.flatMap((e,t)=>e&&e.top<i&&e.bottom>r?[t]:[])}}),c=Math.ceil(t.height/64)+s.reduce((e,{indexes:t})=>e+t.length*4,0),l=0,u=e=>r(Math.min(1,(l+=e)/c)),d=new OffscreenCanvas(t.width,a).getContext(`2d`,{willReadFrequently:!0});if(!d)throw RangeError(`No memory for the canvas`);let f=await tr(e,t,async e=>{let t=await sr(e);if(!t)throw new $([e.file.name]);return t}),{levels:p}=f,m=p.reduce((e,t)=>Math.max(e,t),0);try{for(let{top:r,bottom:i,indexes:a}of s){f.draw(d,r,0);let s=0,c=e=>{for(;s<e;)f.draw(d,r,++s)};a.sort((e,t)=>p[e]-p[t]||e-t),await or(a.map(t=>e.photos[t]),(t,n)=>{c(p[a[n]]),d.setTransform(1,0,0,1,0,-r),ar(d,t,o[a[n]],e.crops[a[n]],r,i),d.resetTransform(),u(4)}),c(m);for(let e=r;e<i;e+=64)n(d.getImageData(0,e-r,t.width,Math.min(64,i-e)).data),u(1);await f.checkDrawn()}}finally{f.dispose()}}function ir({collage:e,placements:t,angles:n},r,a){let{shadow:o,frame:s}=i(e.photoStyle),c=o||s?er(e,a):a.width/e.canvas.width,u=o||s?c:a.height/e.canvas.height,d=B(n?.[r]),[f,p]=[Math.abs(d[0]),Math.abs(d[1])],m=f===0||p===0,h=t[r*4+2]*c,g=t[r*4+3]*u,_=t[r*4]*c+h/2,v=t[r*4+1]*u+g/2;if(!(h>0&&g>0))return;let y=e.cornerRadius;if(s){let e=l(t[r*4+2],t[r*4+3],y,s),n=(e.x+e.width/2)*c-h/2,i=(e.y+e.height/2)*u-g/2;_+=n*d[0]-i*d[1],v+=n*d[1]+i*d[0],[h,g,y]=[e.width*c,e.height*u,e.cornerRadius]}if(e.gap<=0&&m&&!s){let[e,t]=[h*f+g*p,h*p+g*f],[n,r]=[Math.round(_-e/2),Math.round(v-t/2)],[i,a]=[Math.round(_+e/2+.01),Math.round(v+t/2+.01)];if([_,v]=[(n+i)/2,(r+a)/2],[h,g]=f===1?[i-n,a-r]:[a-r,i-n],!(h>0&&g>0))return}let b=(h*f+g*p)/2+1,x=(h*p+g*f)/2+1;return{x:_-h/2,y:v-g/2,width:h,height:g,turn:d,radius:Math.max(0,Math.min(y*c,h/2,g/2)),left:_-b,right:_+b,top:v-x,bottom:v+x}}function ar(e,t,n,r,i,a){let o=L(t.width,t.height,n.width,n.height,r),{x:s,y:c,width:l,height:u,radius:d,turn:[f,p]}=n;if(d===0&&f===1&&[s,c,l,u].every(Number.isInteger)){e.imageSmoothingQuality=`high`,e.drawImage(t,...o,s,c,l,u);return}let m=Math.max(0,Math.floor(n.left)),h=Math.min(e.canvas.width,Math.ceil(n.right)),g=Math.max(i-8,Math.floor(n.top)),_=Math.min(a+8,Math.ceil(n.bottom));if(m>=h||g>=_)return;let v=new OffscreenCanvas(h-m,_-g),y=v.getContext(`2d`,{willReadFrequently:!0});if(!y)throw RangeError(`No memory for a photo`);y.imageSmoothingQuality=`high`,y.translate(s+l/2-m,c+u/2-g),y.transform(f,p,-p,f,0,0);let b=l/2+1,x=u/2+1;y.drawImage(t,...o,-b,-x,b*2,x*2),y.save(),y.beginPath();let S=f===0||p===0?0:1;y.rect(-l/2+S,-u/2+S,l-S*2,u-S*2),y.clip(),y.globalCompositeOperation=`copy`,y.drawImage(t,...o,-l/2,-u/2,l,u),y.restore(),y.globalCompositeOperation=`destination-in`,y.beginPath(),y.roundRect(-l/2,-u/2,l,u,d),y.fill(),e.drawImage(v,m,g),v.width=v.height=0}async function or(e,t){let n=[],r=0,i=0,a=[];for(let o=0;o<e.length;o++){for(;i<e.length&&a.length===0;){let t=e[i],a=t.width*t.height;if(n.length>0&&(n.length>=4||r+a>5e7))break;n.push({decoded:sr(t),pixels:a}),r+=a,i++}let s=n.shift();if(!s)break;let c=await s.decoded;r-=s.pixels,c?a.length===0&&t(c,o):a.push(e[o].file.name),c?.close()}if(a.length>0)throw new $(a)}async function sr({file:e,width:t,height:n}){let r=await createImageBitmap(e).catch(()=>void 0);if(!r||r.width===t&&r.height===n)return r;r.close()}async function cr(e){let t=[];for(let n=0;n<e.length;n+=32){let r=e.slice(n,n+32);(await Promise.allSettled(r.map(({file:e})=>e.slice(0,1).arrayBuffer()))).forEach(({status:e},n)=>e===`rejected`&&t.push(r[n].file.name))}if(t.length>0)throw new $(t)}async function lr(e){return await dr(e)??ei()}async function ur(){try{return await navigator.storage.getDirectory()}catch{}}async function dr(e){let t=await ur();if(!t)return;let n,r;try{n=await t.getFileHandle(e,{create:!0}),r=await n.createSyncAccessHandle()}catch{return}return{write(e){if(r.write(e)<e.length)throw new DOMException(`The disk is full`,`QuotaExceededError`)},async finish(){r.flush(),r.close()},async discard(){r.close(),await t.removeEntry(e).catch(()=>{})}}}function ei(){let e=[];return{write:t=>void e.push(t),finish:async t=>new Blob(e,{type:t}),async discard(){e=[]}}}function ti({canvas:e},t){return{width:Math.max(1,Math.round(e.width*t)),height:Math.max(1,Math.round(e.height*t))}}let ni=e=>postMessage(e);addEventListener(`message`,async({data:e})=>{try{ni({file:await ri(e)})}catch(e){console.warn(`The picture was not saved:`,e),ni({problem:ii(e)})}},{once:!0});async function ri({picture:t,format:r,scale:i,dpi:a,unfinishedName:o}){let s=ti(t.collage,i),c=await WebAssembly.compile(await(await fetch(n)).arrayBuffer()),l=await e.create(c,r===`png`?{...s,dpi:a,format:r}:{...s,dpi:a,format:r,quality:92,background:0xffffff}),u=await lr(o);try{return await rr(t,s,e=>u.write(l.writeStrip(e)),e=>ni({progress:e})),u.write(l.finish()),await u.finish(`image/${r}`)}catch(e){throw await u.discard(),e}}function ii(e){return e instanceof $?{kind:`unreadable photos`,names:e.names}:e instanceof DOMException&&e.name===`QuotaExceededError`?{kind:`no room`}:{kind:`unknown`}}})();
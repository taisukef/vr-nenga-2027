import * as THREE from "./lib/three.module.js";
import { U, shader, mesh, mirror, makeRandom, ADD } from "./common.js";
import { GLYPHS } from "./glyphs.js";

// 花火。粒の位置はすべて頂点シェーダーが経過時間から計算する。
// CPUは1発につきuniformを4つ書くだけで、バッファ更新もメモリ確保もしない。
const SHELLS = 24, SPARKS = 150, TRAILS = 6;
export const PEONY = 0, RING = 1, WILLOW = 2, HEART = 3, YEAR = 4;
const LIFE = [2.6, 2.6, 4.4, 3.2, 3.8];

const inside = (cs, x, y) => {
  let r = false;
  for (const c of cs) {
    for (let i = 0, j = c.length - 2; i < c.length; j = i, i += 2) {
      if (c[i + 1] > y != c[j + 1] > y && x < ((c[j] - c[i]) * (y - c[i + 1])) / (c[j + 1] - c[i + 1]) + c[i]) r = !r;
    }
  }
  return r;
};

// 「2027」の形に点を並べる
const yearPoints = (n) => {
  const res = [];
  let ox = 0;
  const all = [..."2027"].map((ch) => { const g = GLYPHS[ch], o = ox; ox += g.w; return { g, o }; });
  for (let step = 120; res.length < n; step *= 0.96) {
    res.length = 0;
    for (const { g, o } of all) {
      for (let y = 20; y < 800; y += step) for (let x = 20; x < g.w; x += step) if (inside(g.c, x, y)) res.push([(o + x - ox / 2) / 1500, (y - 380) / 1500]);
    }
  }
  return res;
};

export class Fireworks {
  constructor(scene, onBurst) {
    this.onBurst = onBurst;
    this.next = 0;
    this.shells = [];
    const arr = () => Array.from({ length: SHELLS }, () => new THREE.Vector4());
    this.A = arr(); // 開花位置, 開花からの秒数
    this.B = arr(); // 発射位置, 上昇時間
    this.C = arr(); // 色1, 種類
    this.D = arr(); // 色2, 大きさ(0なら空き)
    for (let i = 0; i < SHELLS; i++) this.shells.push({ on: false, age: 0, life: 0, burst: false });

    const rnd = makeRandom(7), yp = yearPoints(SPARKS);
    const N = SHELLS * SPARKS * TRAILS;
    const pos = new Float32Array(N * 3), info = new Float32Array(N * 4), txt = new Float32Array(N * 2);
    let k = 0;
    // 尾の順に並べておき、drawRangeを縮めるだけで軽量化できるようにする
    for (let t = 0; t < TRAILS; t++) for (let s = 0; s < SHELLS; s++) for (let i = 0; i < SPARKS; i++, k++) {
      const y = 1 - (2 * (i + 0.5)) / SPARKS, r = Math.sqrt(1 - y * y), a = i * 2.399963;
      pos.set([r * Math.cos(a), y, r * Math.sin(a)], k * 3);
      info.set([s, t, ((i * 0.618034) % 1), i / SPARKS], k * 4);
      const p = yp[Math.floor((i * yp.length) / SPARKS)];
      txt.set(p, k * 2);
    }
    const geo = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute("position", aPos); g.setAttribute("aInfo", aInfo); g.setAttribute("aTxt", aTxt);
      return g;
    };
    const aPos = new THREE.BufferAttribute(pos, 3), aInfo = new THREE.BufferAttribute(info, 4), aTxt = new THREE.BufferAttribute(txt, 2);

    const mat = (gain, depthTest) => shader(`
uniform vec4 uA[${SHELLS}]; uniform vec4 uB[${SHELLS}]; uniform vec4 uC[${SHELLS}]; uniform vec4 uD[${SHELLS}];
uniform float uPx; uniform float uGain;
attribute vec4 aInfo; attribute vec2 aTxt;
varying vec3 vC;
void main(){
  int s = int(aInfo.x + .5);
  vec4 A = uA[s], B = uB[s], C = uC[s], D = uD[s];
  float trail = aInfo.y, rnd = aInfo.z, idx = aInfo.w, age = A.w;
  gl_Position = vec4(2.,2.,2.,1.); gl_PointSize = 0.; vC = vec3(0.);
  if (D.w <= 0.) return;
  vec3 p; float size;
  if (age < 0.) {
    // 上昇中:一部の粒だけを使って尾を引く
    if (idx > .22) return;
    float lag = (idx*4.5 + trail) / ${TRAILS}.;
    float q = 1. + age/B.w - lag*.16;
    if (q <= 0.) return;
    float e = 1. - (1.-q)*(1.-q);
    p = mix(B.xyz, A.xyz, e) + position*lag*.35;
    p.y -= lag*lag*.8;
    vC = mix(vec3(1.,.95,.8), vec3(1.,.5,.15), lag) * (1.-lag)*(1.-lag) * .9;
    size = .30;
  } else {
    int ty = int(C.w + .5);
    float life = ty==2 ? 4.4 : ty==4 ? 3.8 : ty==3 ? 3.2 : 2.6;
    float a = age - trail * (ty==2 ? .13 : ty==4 ? .018 : .05) * min(1., .4+age);
    if (age > life || a < 0.) return;
    vec3 d = position; float sp = .86 + .14*rnd, k = 2.3, g = 1.1;
    vec3 f = normalize(vec3(A.x, 0., A.z - .001));
    vec3 rt = vec3(-f.z, 0., f.x);
    if (ty == 1) {
      float an = idx*6.28318;
      if (rnd > .3) d = (rt*cos(an) + (vec3(0.,1.,0.)*.55 + f*.8)*sin(an)) * 1.1; else d *= .45;
      sp = 1.;
    } else if (ty == 2) { k = 1.25; g = 2.6; sp = .75 + .4*rnd; }
    else if (ty == 3) {
      float an = idx*6.28318, si = sin(an);
      d = rt*(si*si*si) + vec3(0.,1.,0.)*(.8125*cos(an) - .3125*cos(2.*an) - .125*cos(3.*an) - .0625*cos(4.*an));
      sp = .93 + .07*rnd; g = .5; k = 3.;
    } else if (ty == 4) { d = (rt*aTxt.x + vec3(0.,aTxt.y,0.))*1.55; sp = 1.; g = .3; k = 4.; }
    else if (rnd > .72) sp *= .5; // 芯入り
    p = A.xyz + d * (1. - exp(-k*a)) * sp * D.w;
    p.y -= g * a*a * .5;
    float q = age/life, tr = 1. - trail/${TRAILS}.;
    float fade = (1.-q)*sqrt(1.-q) * tr;
    // 消え際のきらめき
    fade *= mix(1., step(.45, fract(rnd*37. + age*9. + idx*13.))*1.6, smoothstep(.45,.75,q));
    vec3 col = mix(C.rgb, D.rgb, (ty==0||ty==1) ? step(.72, rnd)*.8 + smoothstep(.3,.6,q)*.2 : smoothstep(.2,.8,q));
    vC = mix(col, vec3(1.,.97,.9), exp(-a*7.)*.9) * fade * 1.5;
    size = (ty==4 ? .62 : .52) * (.5 + .5*tr) * (D.w/14.);
    if (idx == 0. && trail == 0.) { // 開いた瞬間の閃光
      p = A.xyz; size = D.w*1.5; vC = (C.rgb*.6+.4) * exp(-a*9.);
    }
  }
  vC *= uGain;
  gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(p, 1.);
  gl_PointSize = clamp(size * uPx * projectionMatrix[1][1] / gl_Position.w, 2., 220.);
}`, `
varying vec3 vC;
void main(){
  vec2 q = gl_PointCoord*2.-1.; float f = max(1. - dot(q,q), 0.);
  gl_FragColor = vec4(vC * (f*f), 1.);
}`, { transparent: true, ...ADD, depthWrite: false, depthTest },
    { uA: { value: this.A }, uB: { value: this.B }, uC: { value: this.C }, uD: { value: this.D }, uGain: { value: gain } });

    this.main = mesh(geo(), mat(1, true), 20, THREE.Points);
    // 鏡像は水面の直後(不透明リスト内)に加算で描き、桟橋などは後から上書きする
    const mm = mat(0.42, false);
    mm.transparent = false;
    this.mirror = mirror(mesh(geo(), mm, 2, THREE.Points));
    scene.add(this.main, this.mirror);
    this.setQuality(0);
  }
  setQuality(level) {
    const L = SHELLS * SPARKS;
    this.main.geometry.setDrawRange(0, L * [TRAILS, 4, 3, 2][level]);
    this.mirror.geometry.setDrawRange(0, L * [2, 1, 1, 1][level]);
    this.mirror.visible = level < 3;
  }
  clear() {
    for (let i = 0; i < SHELLS; i++) { this.shells[i].on = false; this.D[i].w = 0; }
  }
  fire(sx, sy, sz, x, y, z, type, c1, c2, size, rise) {
    const i = this.next;
    this.next = (i + 1) % SHELLS;
    const s = this.shells[i];
    s.on = true; s.burst = false; s.age = -rise; s.life = LIFE[type];
    this.A[i].set(x, y, z, -rise);
    this.B[i].set(sx, sy, sz, Math.max(rise, 0.001));
    this.C[i].set(c1[0], c1[1], c1[2], type);
    this.D[i].set(c2[0], c2[1], c2[2], size);
  }
  update(dt) {
    const fl = U.uFlash.value, k = Math.exp(-dt * 3.2);
    fl.multiplyScalar(k);
    let any = false;
    for (let i = 0; i < SHELLS; i++) {
      const s = this.shells[i];
      if (!s.on) continue;
      any = true;
      s.age += dt;
      this.A[i].w = s.age;
      if (!s.burst && s.age >= 0) {
        s.burst = true;
        const a = this.A[i], c = this.C[i], g = 0.34 * Math.min(1.3, this.D[i].w / 14);
        fl.x = Math.min(1.1, fl.x + c.x * g); fl.y = Math.min(1.1, fl.y + c.y * g); fl.z = Math.min(1.1, fl.z + c.z * g);
        const d = U.uFlashDir.value, l = 1 / Math.hypot(a.x, a.y, a.z);
        d.set(d.x * 0.4 + a.x * l * 0.6, d.y * 0.4 + a.y * l * 0.6, d.z * 0.4 + a.z * l * 0.6).normalize();
        this.onBurst(a.x, a.y, a.z, this.D[i].w);
      }
      if (s.age > s.life) { s.on = false; this.D[i].w = 0; }
    }
    this.main.visible = any;
  }
}

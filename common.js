import * as THREE from "./lib/three.module.js";

// 水面の高さ(桟橋の床が y=0)
export const WATER_Y = -0.5;

// 全シェーダーで共有するuniform(1か所更新すれば全体に効く)
export const U = {
  uTime: { value: 0 }, // 通算時間
  uT: { value: 0 }, // 演出の時刻
  uDawn: { value: 0 }, // 0:夜 1:朝
  uSun: { value: new THREE.Vector3(0, 0, -1) },
  uFlash: { value: new THREE.Vector3() }, // 花火の照り返し色
  uFlashDir: { value: new THREE.Vector3(0, 0.5, -0.8) },
  uClip: { value: new THREE.Vector2(0, 0) }, // 鳥居越しに見るときの切り取り(向き:0なら無効, 面のz)
  uPx: { value: 500 }, // 描画先の縦解像度/2(点の大きさ計算用)
};

export const GLSL_SKY = `
uniform float uDawn; uniform vec3 uSun; uniform vec3 uFlash; uniform vec3 uFlashDir;
vec3 skyColor(vec3 d){
  float h = sqrt(max(d.y, 0.0));
  float az = 0.5 - 0.5 * d.z;
  vec3 night = mix(vec3(.105,.095,.27), vec3(.008,.012,.055), min(h*1.35,1.));
  vec3 hor = mix(vec3(.80,.52,.60), vec3(1.,.66,.34), az*az);
  vec3 day = mix(hor, vec3(.17,.33,.68), min(h*1.25,1.));
  vec3 c = mix(night, day, uDawn);
  float s = max(dot(d, uSun), 0.0);
  float s4 = s*s; s4 *= s4; float s32 = s4*s4; s32 *= s32;
  c += vec3(1.,.45,.16) * (s4*s4*.16 + s32*s32*.45) * uDawn;
  float f = max(dot(d, uFlashDir), 0.0); f *= f; f *= f;
  return c + uFlash * f * .16;
}`;

// 頂点単位の簡易ライティング(提灯の暖色+花火の照り返し+朝日)
export const GLSL_LIT = `
uniform float uDawn; uniform vec3 uSun; uniform vec3 uFlash; uniform vec3 uFlashDir;
vec3 litColor(vec3 col, vec3 n, vec3 w, float e){
  vec3 l = mix(vec3(.17,.18,.34), vec3(.62,.54,.60), uDawn) * (.75 + .25*n.y);
  vec3 q = w - vec3(0.,2.2,-1.5);
  l += vec3(1.,.70,.46) * (.95 / (1. + .055*dot(q,q))) * (1. - .6*uDawn);
  l += uFlash * (.3 + .5*max(dot(n,uFlashDir),0.));
  l += vec3(1.,.66,.36) * (max(dot(n,uSun),0.)*.8 + .1) * uDawn;
  return mix(col*l, col, e);
}`;

// 鳥居越しに見るとき、鳥居の面より手前にある物を切り取る。
// 近クリップ面を鳥居の面に合わせて傾けるので、追加の描画や画素ごとの判定は要らない。
const CLIP = `
uniform vec2 uClip;
void main(){
  main0();
  if (uClip.x != 0.) {
    float w = gl_Position.w;
    vec3 v = vec3((gl_Position.xy + vec2(projectionMatrix[2][0], projectionMatrix[2][1])*w) / vec2(projectionMatrix[0][0], projectionMatrix[1][1]), -w);
    float z = dot(viewMatrix[2].xyz, v - viewMatrix[3].xyz); // ワールド座標のz
    gl_Position.z = -w + .5*uClip.x*(uClip.y - z);
  }
}`;
const clipped = (vs) => {
  const s = vs.replace(/void main\(\)\s*\{/, "void main0(){");
  if (s == vs) throw new Error("main()が見つかりません");
  return s + CLIP;
};

export const shader = (vertexShader, fragmentShader, opt = {}, uniforms = {}) =>
  new THREE.ShaderMaterial({ vertexShader: clipped(vertexShader), fragmentShader, uniforms: { ...U, ...uniforms }, toneMapped: false, ...opt });

// 光の加算。不透明度は変えないので、パススルーの上でも黒い縁が出ない
export const ADD = {
  blending: THREE.CustomBlending, blendEquation: THREE.AddEquation,
  blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
};

// 決まった乱数(毎回同じ景色にする)
export const makeRandom = (seed) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

// 複数の形を頂点カラー付きの1メッシュにまとめて、ドローコールを減らす
export class Builder {
  constructor() {
    this.p = []; this.n = []; this.c = []; this.e = []; this.i = [];
  }
  add(geo, color, { pos = [0, 0, 0], rot = [0, 0, 0], scale = 1, e = 0, part = 0 } = {}) {
    const s = typeof scale == "number" ? [scale, scale, scale] : scale;
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(...pos),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot)),
      new THREE.Vector3(...s),
    );
    geo.applyMatrix4(m);
    const c = new THREE.Color().setStyle(color, THREE.LinearSRGBColorSpace);
    const base = this.p.length / 3, n = geo.attributes.position.count;
    for (const v of geo.attributes.position.array) this.p.push(v);
    for (const v of geo.attributes.normal.array) this.n.push(v);
    for (let i = 0; i < n; i++) {
      this.c.push(c.r, c.g, c.b);
      this.e.push(e, part);
    }
    if (geo.index) for (const v of geo.index.array) this.i.push(base + v);
    else for (let i = 0; i < n; i++) this.i.push(base + i);
    geo.dispose();
    return this;
  }
  build(geo = new THREE.BufferGeometry()) {
    geo.setAttribute("position", new THREE.Float32BufferAttribute(this.p, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(this.n, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(this.c, 3));
    geo.setAttribute("aE", new THREE.Float32BufferAttribute(this.e, 2));
    geo.setIndex(this.i);
    return geo;
  }
}

export const instanced = (builder, count, attrs) => {
  const g = builder.build(new THREE.InstancedBufferGeometry());
  g.instanceCount = count;
  for (const k in attrs) g.setAttribute(k, new THREE.InstancedBufferAttribute(new Float32Array(attrs[k]), attrs[k].length / count));
  return g;
};

export const mesh = (geo, mat, order, Type = THREE.Mesh) => {
  const m = new Type(geo, mat);
  m.renderOrder = order;
  m.frustumCulled = false; // 位置は頂点シェーダーで決まるため
  return m;
};

// 水面に映る鏡像(同じ形状を上下反転して描くだけなので安い)
export const mirror = (m) => {
  m.scale.y = -1;
  m.position.y = WATER_Y * 2;
  return m;
};

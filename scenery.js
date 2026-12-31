import * as THREE from "./lib/three.module.js";
import { WATER_Y, GLSL_SKY, GLSL_LIT, shader, mesh, mirror, makeRandom, Builder, instanced, ADD } from "./common.js";
import { GLYPHS } from "./glyphs.js";

const rnd = makeRandom(2027);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const ball = (r, w = 10, h = 7) => new THREE.SphereGeometry(r, w, h);
const cyl = (a, b, h, n = 12, open = false) => new THREE.CylinderGeometry(a, b, h, n, 1, open);
const FRAG_COLOR = `varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.); }`;

// ---- 空・星・水面 ----
const makeSky = () => mesh(new THREE.SphereGeometry(2500, 24, 16), shader(`
varying vec3 vD;
void main(){ vD = position; gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*position, 1.); gl_Position.z = gl_Position.w*.99999; }`, `
${GLSL_SKY}
varying vec3 vD;
void main(){
  vec3 d = normalize(vD);
  vec3 c = skyColor(d);
  float s = dot(d, uSun);
  c = mix(c, vec3(1.,.93,.72), smoothstep(.99955,.99972,s)*uDawn);
  // 暗いグラデーションの縞を消すディザ
  c += (fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))) - .5)/200.;
  gl_FragColor = vec4(c,1.);
}`, { side: THREE.BackSide, depthWrite: false }), 10);

const makeStars = () => {
  const n = 1100, p = [], a = [];
  for (let i = 0; i < n; i++) {
    const y = Math.pow(rnd(), 0.8) * 0.98 + 0.02, t = rnd() * Math.PI * 2, r = Math.sqrt(1 - y * y);
    p.push(r * Math.cos(t) * 2000, y * 2000, r * Math.sin(t) * 2000);
    a.push(Math.pow(rnd(), 5), rnd());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aS", new THREE.Float32BufferAttribute(a, 2));
  return mesh(g, shader(`
attribute vec2 aS; uniform float uTime, uDawn, uPx; varying vec3 vC;
void main(){
  vC = mix(vec3(.65,.78,1.), vec3(1.,.88,.7), aS.y) * (.3 + aS.x*.9) * (.75+.25*sin(uTime*(1.+3.*aS.y)+aS.y*90.)) * (1.-uDawn);
  gl_Position = projectionMatrix * vec4(mat3(viewMatrix)*position,1.); gl_Position.z = gl_Position.w*.9999;
  gl_PointSize = (2. + aS.x*3.) * max(1., uPx/800.);
}`, `varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; gl_FragColor=vec4(vC*max(1.-dot(q,q),0.),1.); }`,
  { transparent: true, ...ADD, depthWrite: false }), 11, THREE.Points);
};

const waveTexture = () => {
  const n = 256, w = [], d = new Uint8Array(n * n * 4);
  for (let i = 0; i < 26; i++) {
    const a = rnd() * Math.PI * 2, k = 2 + rnd() * 11;
    const x = Math.round(Math.cos(a) * k), y = Math.round(Math.sin(a) * k);
    w.push([x, y, rnd() * 6.283, 1 / Math.max(1, Math.hypot(x, y))]);
  }
  for (let y = 0, k = 0; y < n; y++) for (let x = 0; x < n; x++, k += 4) {
    let gx = 0, gy = 0;
    for (const [a, b, p, s] of w) {
      const c = Math.cos(((a * x + b * y) / n) * Math.PI * 2 + p) * s;
      gx += a * c; gy += b * c;
    }
    d[k] = Math.max(0, Math.min(255, 128 + gx * 13)); d[k + 1] = Math.max(0, Math.min(255, 128 + gy * 13)); d[k + 3] = 255;
  }
  const t = new THREE.DataTexture(d, n, n);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true; t.anisotropy = 2; t.needsUpdate = true;
  return t;
};

const makeWater = () => {
  const m = mesh(new THREE.CircleGeometry(2400, 48).rotateX(-Math.PI / 2), shader(`
varying vec3 vW; void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`, `
${GLSL_SKY}
uniform float uTime; uniform sampler2D uWave; varying vec3 vW;
void main(){
  vec3 q = vW - cameraPosition; float dist = length(q); vec3 d = q/dist;
  vec2 n = texture2D(uWave, vW.xz*.045 + uTime*vec2(.008,.012)).xy + texture2D(uWave, vW.xz*.13 - uTime*vec2(.017,.006)).xy - 1.004;
  n *= .24 / (1. + dist*.006);
  vec3 r = reflect(d, normalize(vec3(n.x, 1., n.y))); r.y = abs(r.y);
  float fr = 1. - max(-d.y,0.); fr *= fr; fr *= fr;
  vec3 c = skyColor(r) * (.42 + .5*fr) + mix(vec3(.0,.012,.03), vec3(.02,.08,.12), uDawn);
  float s = max(dot(r,uSun),0.); s *= s; s *= s; s *= s; s *= s; s *= s; s *= s;
  c += vec3(1.,.72,.38)*s*uDawn*.9;
  c = mix(c, skyColor(vec3(d.x,0.,d.z)), smoothstep(150.,1500.,dist)*.85);
  gl_FragColor = vec4(c,1.);
}`, {}, { uWave: { value: waveTexture() } }), 0);
  m.position.y = WATER_Y;
  return m;
};

// ---- 富士山と山並み ----
const makeFuji = () => {
  const H = 122, seg = 120, rings = 22, p = [], idx = [];
  const noise = (a, s) => Math.sin(a * 5 + s) * 0.5 + Math.sin(a * 11 + s * 2.3) * 0.3 + Math.sin(a * 23 + s * 5.1) * 0.2;
  for (let j = 0; j <= rings; j++) for (let i = 0; i <= seg; i++) {
    const v = j / rings, a = (i / seg) * Math.PI * 2, crater = 30;
    const r = crater + (1 - v) ** 1.9 * 480 + (1 - v) * 45;
    const w = 1 + noise(a, 1) * 0.05 * (1 - v);
    p.push(Math.cos(a) * r * w, v * H + (v > 0.95 ? noise(a, 3) * 4 : 0) + noise(a * 2, v * 9) * 3 * (1 - v), Math.sin(a) * r * w);
  }
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = j * (seg + 1) + i, b = a + seg + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx); g.computeVertexNormals();
  const mat = (ref) => shader(`
varying vec3 vN, vP; uniform float uTime;
void main(){
  vP = position; vN = normal; vec4 w = modelMatrix*vec4(position,1.);
  ${ref ? "w.x += sin(w.y*.35 + uTime*1.6)*2.2*(1. - smoothstep(-40.,0.,w.y));" : ""}
  gl_Position = projectionMatrix*viewMatrix*w;
}`, `
${GLSL_SKY}
varying vec3 vN, vP;
void main(){
  vec3 n = normalize(vN); float a = atan(vP.z, vP.x), h = vP.y/${H}.;
  // 雪の縁をぎざぎざに
  float edge = .56 + .07*sin(a*19.) + .05*sin(a*41.+2.) + .03*sin(a*83.);
  float snow = smoothstep(edge-.02, edge+.03, h);
  float side = .5 + .5*dot(n, normalize(vec3(-.75,.45,.5)));
  vec3 night = mix(vec3(.045,.055,.15), vec3(.42,.48,.74), snow) * (.45+.75*side);
  vec3 dawn = mix(vec3(.42,.17,.20), vec3(1.,.74,.70), snow) * (.62+.5*side);
  vec3 c = mix(night, dawn, uDawn) + uFlash*(.05+.16*snow);
  vec3 hz = skyColor(vec3(0.,0.,-1.));
  c = mix(hz, c, smoothstep(-.05,.22,h)*.94);
  gl_FragColor = vec4(c${ref ? "*.62" : ""},1.);
}`, ref ? { depthTest: false, depthWrite: false } : {});
  const m = mesh(g, mat(false), 6), r = mirror(mesh(g, mat(true), 1));
  m.position.set(0, WATER_Y, -1180); r.position.z = -1180;
  return [m, r];
};

const makeRidge = () => {
  const p = [], idx = [], n = 240;
  for (let i = 0; i <= n; i++) {
    const a = (i / n) * Math.PI * 2;
    // 正面(富士山側)は低くする
    const front = Math.max(0, Math.cos(a)) ** 3;
    const h = (34 + 16 * Math.sin(a * 7 + 1) + 11 * Math.sin(a * 17) + 6 * Math.sin(a * 41)) * (1 - front * 0.82);
    p.push(Math.sin(a) * 1000, WATER_Y, -Math.cos(a) * 1000, Math.sin(a) * 1000, Math.max(2, h), -Math.cos(a) * 1000);
    if (i < n) idx.push(i * 2, i * 2 + 2, i * 2 + 1, i * 2 + 1, i * 2 + 2, i * 2 + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setIndex(idx);
  return mesh(g, shader(`varying vec3 vP; void main(){ vP=position; gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.); }`, `
${GLSL_SKY}
varying vec3 vP; void main(){ vec3 d=normalize(vec3(vP.x,0.,vP.z)); vec3 c=mix(vec3(.03,.035,.10),vec3(.34,.22,.34),uDawn);
gl_FragColor=vec4(mix(skyColor(d),c,smoothstep(-2.,30.,vP.y)*.55+.35),1.); }`, { side: THREE.DoubleSide }), 5);
};

// ---- 桟橋・鳥居・門松・鏡餅・だるま(1メッシュ) ----
const RED = "#d8331f", GOLD = "#f2b632", WOOD = "#9a6a42";
export const DOCK = { x: 2.3, z0: 2.6, z1: -7.4 };
export const STAND = { x: 0.52, y: 0.78, z: -0.7 }; // おみくじの台(yは天板の高さ)。鳥居をくぐって右手前の、手が届く所

const addKadomatsu = (b, x, z) => {
  b.add(cyl(0.27, 0.25, 0.5, 14), "#c9a25c", { pos: [x, 0.25, z] });
  for (const y of [0.12, 0.38]) b.add(new THREE.TorusGeometry(0.272, 0.022, 5, 16), "#7a5a2c", { pos: [x, y, z], rot: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 16; i++) { // 松
    const a = (i / 16) * 6.283;
    b.add(new THREE.ConeGeometry(0.09, 0.42, 5), i % 2 ? "#2f7a3e" : "#1f5c30", { pos: [x + Math.cos(a) * 0.21, 0.58, z + Math.sin(a) * 0.21], rot: [Math.sin(a) * 0.55, 0, -Math.cos(a) * 0.55] });
  }
  [[-0.1, 1.15, 0.05], [0.1, 1.0, 0.05], [0, 1.4, -0.07]].forEach(([dx, h, dz]) => {
    const g = cyl(0.075, 0.075, h, 14), p = g.attributes.position; // 竹:先を斜めに切る
    for (let i = 0; i < p.count; i++) if (p.getY(i) > 0) p.setY(i, p.getY(i) - p.getZ(i) * 2.0);
    b.add(g, "#7fb555", { pos: [x + dx, 0.45 + h / 2, z + dz] });
    const c = cyl(0.058, 0.058, 0.004, 14), q = c.attributes.position;
    for (let i = 0; i < q.count; i++) q.setY(i, q.getY(i) - q.getZ(i) * 2.0);
    b.add(c, "#f3eab8", { pos: [x + dx, 0.455 + h, z + dz] });
    for (let k = 1; k < 4; k++) b.add(cyl(0.079, 0.079, 0.014, 14), "#4f8038", { pos: [x + dx, 0.45 + (h * k) / 4, z + dz] });
  });
  for (let i = 0; i < 6; i++) b.add(ball(0.04, 7, 5), i % 2 ? RED : "#fff3f0", { pos: [x - 0.2 + i * 0.08, 0.66 + (i % 3) * 0.07, z + 0.25] });
};

const makeStage = () => {
  const b = new Builder();
  // 桟橋
  const { x: X, z0, z1 } = DOCK;
  for (let z = z0, i = 0; z > z1; z -= 0.4, i++) b.add(box(X * 2, 0.07, 0.38), ["#a87549", "#97683f", "#b07e52"][i % 3], { pos: [0, -0.035, z] });
  for (const s of [-1, 1]) {
    b.add(box(0.16, 0.2, z0 - z1 + 0.3), "#7a2a1c", { pos: [s * X, -0.1, (z0 + z1) / 2 + 0.2] });
    for (let i = 0; i < 5; i++) {
      const z = 1.7 - i * 2.1;
      b.add(cyl(0.065, 0.065, 3.4), RED, { pos: [s * (X + 0.1), 1.1, z] });
      b.add(cyl(0.08, 0.02, 0.1), GOLD, { pos: [s * (X + 0.1), 2.85, z] });
      b.add(box(0.5, 0.05, 0.05), RED, { pos: [s * (X - 0.08), 2.66, z] });
    }
    // 欄干
    b.add(box(0.07, 0.07, 8.4), RED, { pos: [s * (X + 0.1), 0.85, -2.5] });
    b.add(box(0.05, 0.05, 8.4), RED, { pos: [s * (X + 0.1), 0.45, -2.5] });
  }
  // 大鳥居(水上)
  const tz = -34;
  for (const s of [-1, 1]) {
    b.add(cyl(0.48, 0.62, 9, 18), "#e2401f", { pos: [s * 5.6, 4, tz], rot: [0, 0, s * 0.035], e: 0.42 });
    b.add(cyl(0.74, 0.78, 0.9, 18), "#2a2430", { pos: [s * 5.76, -0.1, tz] });
    for (const q of [-1, 1]) {
      b.add(cyl(0.24, 0.28, 4.2, 10), "#e2401f", { pos: [s * 5.7, 1.6, tz + q * 1.7], e: 0.42 });
      b.add(box(0.2, 0.3, 1.9), "#e2401f", { pos: [s * 5.65, 2.7, tz + q * 0.9], e: 0.42 });
    }
  }
  b.add(box(13, 0.55, 0.5), "#e2401f", { pos: [0, 6.7, tz], e: 0.42 });
  const curve = (w, h, d, up) => {
    const g = new THREE.BoxGeometry(w, h, d, 16, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + (p.getX(i) / w * 2) ** 4 * up);
    return g;
  };
  b.add(curve(15.6, 0.55, 0.8, 0.5), "#e2401f", { pos: [0, 8.35, tz], e: 0.42 });
  b.add(curve(16.6, 0.42, 1.2, 0.6), "#2a2430", { pos: [0, 8.8, tz] });

  // おみくじの台
  const { x: ox, y: oy, z: oz } = STAND;
  b.add(box(0.46, 0.03, 0.32), "#b9824f", { pos: [ox, oy - 0.015, oz] });
  b.add(box(0.3, 0.012, 0.325), RED, { pos: [ox, oy - 0.005, oz] });
  b.add(box(0.3, 0.16, 0.006), RED, { pos: [ox, oy - 0.08, oz + 0.162] });
  b.add(box(0.3, 0.012, 0.008), GOLD, { pos: [ox, oy - 0.155, oz + 0.163] });
  for (const s of [-1, 1]) for (const q of [-1, 1]) b.add(box(0.035, oy - 0.03, 0.035), "#8a5a34", { pos: [ox + s * 0.2, (oy - 0.03) / 2, oz + q * 0.13] });
  b.add(box(0.4, 0.03, 0.025), "#8a5a34", { pos: [ox, 0.2, oz] });

  addKadomatsu(b, -1.65, -3.5);
  addKadomatsu(b, 1.65, -3.5);
  // 三方と鏡餅
  b.add(box(0.42, 0.42, 0.42), "#e9c890", { pos: [0, 0.21, -2.9] });
  b.add(box(0.78, 0.09, 0.78), "#f2d6a2", { pos: [0, 0.46, -2.9] });
  b.add(box(0.72, 0.012, 0.72), "#fffaf2", { pos: [0, 0.512, -2.9] });
  for (const [a, y] of [[0, 0], [1, 0.001]]) b.add(box(0.5, 0.008, 0.5), a ? "#fff" : RED, { pos: [0, 0.523 + y * 8, -2.9], rot: [0, Math.PI / 4 + a * 0.12, 0] });
  b.add(ball(0.29, 22, 12), "#fffaf0", { pos: [0, 0.65, -2.9], scale: [1, 0.5, 1] });
  b.add(ball(0.21, 20, 12), "#fffaf0", { pos: [0, 0.85, -2.9], scale: [1, 0.55, 1] });
  b.add(ball(0.095, 14, 10), "#ff9420", { pos: [0, 1.03, -2.9], scale: [1, 0.88, 1], e: 0.25 });
  b.add(cyl(0.008, 0.01, 0.05, 5), "#4b7a2a", { pos: [0, 1.12, -2.9] });
  b.add(ball(0.05, 6, 5), "#3f9a3a", { pos: [0.05, 1.13, -2.9], scale: [1, 0.15, 0.5], rot: [0, 0, 0.3] });
  // だるま
  for (const s of [-1, 1]) {
    const x = s * 0.88, z = -3.05;
    b.add(ball(0.25, 18, 14), "#e02a1c", { pos: [x, 0.25, z], scale: [1, 1.05, 0.95] });
    b.add(ball(0.17, 16, 10), "#fff1dc", { pos: [x, 0.31, z + 0.115], scale: [1, 0.8, 0.8] });
    for (const q of [-1, 1]) {
      b.add(ball(0.045, 10, 8), "#fff", { pos: [x + q * 0.07, 0.33, z + 0.225], scale: [1, 1, 0.6] });
      b.add(ball(0.022, 8, 6), "#111", { pos: [x + q * 0.07, 0.33, z + 0.25], scale: [1, 1, 0.5] });
      b.add(ball(0.03, 8, 5), "#111", { pos: [x + q * 0.075, 0.395, z + 0.215], scale: [2, 0.55, 0.8], rot: [0, 0, q * 0.35] });
      b.add(new THREE.TorusGeometry(0.06, 0.012, 5, 10, 4), GOLD, { pos: [x + q * 0.12, 0.13, z + 0.205], e: 0.3 });
    }
    b.add(ball(0.02, 6, 5), "#c8321f", { pos: [x, 0.265, z + 0.25], scale: [1.6, 0.6, 0.6] });
  }
  return mesh(b.build(), shader(`
${GLSL_LIT}
attribute vec3 color; attribute vec2 aE; varying vec3 vC;
void main(){ vC = litColor(color, normal, position, aE.x); gl_Position = projectionMatrix*viewMatrix*vec4(position,1.); }`, FRAG_COLOR), 3);
};

// ---- 提灯(謹賀新年) ----
const lanternTexture = () => {
  const c = document.createElement("canvas");
  c.width = 1024; c.height = 256;
  const g = c.getContext("2d");
  g.fillStyle = "#e8301a"; g.fillRect(0, 0, 1024, 256);
  [..."謹賀新年福"].forEach((ch, i) => {
    g.save();
    g.translate(i * 200 + 100, 128); g.scale(0.15, -0.15); g.translate(-500, -380);
    const p = new Path2D();
    for (const o of GLYPHS[ch].c) { p.moveTo(o[0], o[1]); for (let k = 2; k < o.length; k += 2) p.lineTo(o[k], o[k + 1]); p.closePath(); }
    g.fillStyle = "#fff0c8"; g.fill(p);
    g.restore();
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
};

const makeChochin = () => {
  const pts = [];
  for (let i = 0; i <= 10; i++) { const v = i / 10; pts.push(new THREE.Vector2(0.115 + 0.115 * Math.sin(v * Math.PI) ** 0.7, v * 0.56 - 0.28)); }
  const src = new THREE.LatheGeometry(pts, 20), g = new THREE.InstancedBufferGeometry();
  g.index = src.index; g.attributes = src.attributes;
  const pos = [], cell = [];
  for (const s of [-1, 1]) for (let i = 0; i < 5; i++) {
    pos.push(s * (DOCK.x - 0.26), 2.3, 1.7 - i * 2.1);
    cell.push(i == 0 ? 4 : s < 0 ? i - 1 : 4 - i);
  }
  g.instanceCount = 10;
  g.setAttribute("iP", new THREE.InstancedBufferAttribute(new Float32Array(pos), 3));
  g.setAttribute("iC", new THREE.InstancedBufferAttribute(new Float32Array(cell), 1));
  return mesh(g, shader(`
attribute vec3 iP; attribute float iC; uniform float uTime; varying vec3 vN, vW, vL; varying vec2 vU;
void main(){
  float a = sin(uTime*1.1 + iP.z*1.7 + iP.x)*.07, c = cos(a), s = sin(a);
  vec3 p = position; p.y -= .3; p = vec3(p.x*c - p.y*s, p.x*s + p.y*c, p.z); p.y += .3;
  // 文字を見る人の方へ向ける
  vec2 f = normalize(vec2(-iP.x, .6-iP.z)); vec3 q = vec3(p.x*f.y + p.z*f.x, p.y, -p.x*f.x + p.z*f.y);
  vL = position; vN = normal; vW = q + iP; vU = vec2(iC*200.+100., 0.);
  gl_Position = projectionMatrix*viewMatrix*vec4(vW,1.);
}`, `
uniform sampler2D uMap; uniform float uTime, uDawn; varying vec3 vN, vW, vL; varying vec2 vU;
void main(){
  // 正面から投影するように文字を貼る(裏側は赤無地)
  vec2 uv = vec2((vU.x + clamp(vL.x/.21,-1.,1.)*92.)/1024., .5 + clamp(vL.y/.21,-1.,1.)*.42);
  vec3 t = texture2D(uMap, uv).rgb;
  t = mix(vec3(.91,.19,.10), t, step(0., vL.z));
  float rib = .82 + .18*abs(sin(vL.y*62.));
  float core = .62 + .55*(1. - abs(vL.y)/.28);
  vec3 c = t * rib * core * (1.12 + .05*sin(uTime*7.+vW.z*3.)) + vec3(.28,.10,.02)*core;
  c = mix(c, vec3(.09,.05,.05), smoothstep(.245,.25,abs(vL.y)));
  gl_FragColor = vec4(c*(1.-.12*uDawn),1.);
}`, { side: THREE.DoubleSide }, { uMap: { value: lanternTexture() } }), 4);
};

// ---- 灯籠:水面を漂い、年明けとともに空へ昇る ----
const makeToro = () => {
  const n = 170, b = new Builder(), a = [], q = [];
  b.add(new THREE.CylinderGeometry(0.30, 0.22, 0.62, 4, 1), "#ffb347", { pos: [0, 0.33, 0], rot: [0, Math.PI / 4, 0], e: 1 });
  b.add(box(0.46, 0.05, 0.46), "#5a3018", { pos: [0, 0.02, 0], e: 1 });
  while (a.length < n * 4) {
    const t = rnd() * 6.283, r = 7 + Math.pow(rnd(), 1.6) * 110, x = Math.sin(t) * r, z = -Math.cos(t) * r;
    if (Math.abs(x) < 4 && z > -11) continue;
    a.push(x, z, rnd(), rnd() < 0.55 ? 0.35 + rnd() * 0.75 : 0); // 最後は上昇速度
  }
  const g = instanced(b, n, { iA: a });
  const mat = (ref) => shader(`
attribute vec3 color; attribute vec4 iA; uniform float uTime, uT, uDawn; varying vec3 vC;
void main(){
  float up = max(uT - 13. - iA.z*22., 0.);
  float h = iA.w * up * min(up*.25, 1.);
  float fl = .85 + .15*sin(uTime*5. + iA.z*60.);
  float a = iA.z*6.28 + uTime*.12*(iA.z-.5), c = cos(a), s = sin(a);
  float k = (1. - smoothstep(100.,112.,uT)*step(.001,iA.w)) * smoothstep(0.,1.,uT + step(iA.w,.001));
  vec3 p = position * (1.15 + iA.z*.4) * k;
  p = vec3(p.x*c - p.z*s, p.y, p.x*s + p.z*c);
  p += vec3(iA.x + sin(uTime*.07+iA.z*30.)*1.6 + h*.12*sin(iA.z*9.), ${WATER_Y.toFixed(1)} + h + sin(uTime*.9+iA.z*20.)*.03, iA.y + cos(uTime*.06+iA.z*50.)*1.6);
  float glow = 1.3 - position.y*.95;
  vC = (color * glow + vec3(.35,.16,.02)*glow) * fl * (1.-.2*uDawn)${ref ? "*.42" : ""};
  gl_Position = projectionMatrix*viewMatrix*modelMatrix*vec4(p,1.);
}`, FRAG_COLOR, ref ? { ...ADD, depthTest: false, depthWrite: false } : {});
  return [mesh(g, mat(false), 4), mirror(mesh(g, mat(true), 2))];
};

// ---- 干支の未(ひつじ):雲に乗って周りを駆け回る ----
const makeSheep = () => {
  const b = new Builder(), W = "#fffaf0", o = (x) => ({ part: 1, ...x });
  b.add(ball(0.42, 12, 8), W, o({ pos: [0, 0.75, 0], scale: [1.25, 0.95, 1] }));
  for (let i = 0; i < 22; i++) {
    const y = 1 - (2 * (i + 0.5)) / 22, r = Math.sqrt(1 - y * y), a = i * 2.4;
    b.add(ball(0.17, 7, 5), i % 3 ? W : "#fff", o({ pos: [Math.cos(a) * r * 0.47, 0.76 + y * 0.35, Math.sin(a) * r * 0.37] }));
  }
  b.add(ball(0.19, 12, 9), "#ffdcc0", o({ pos: [0.68, 0.97, 0], scale: [1.1, 1, 0.9] }));
  for (const [x, y, z] of [[0.58, 1.15, 0], [0.63, 1.12, 0.1], [0.63, 1.12, -0.1]]) b.add(ball(0.11, 7, 5), W, o({ pos: [x, y, z] }));
  for (const s of [-1, 1]) {
    b.add(ball(0.032, 7, 6), "#1a1010", o({ pos: [0.84, 1.01, s * 0.085] }));
    b.add(ball(0.035, 6, 5), "#ff9a9a", o({ pos: [0.82, 0.93, s * 0.125], scale: [0.6, 0.7, 1] }));
    b.add(new THREE.TorusGeometry(0.1, 0.04, 6, 12, 5), GOLD, o({ pos: [0.6, 1.05, s * 0.21], rot: [0, s * 0.3, 0.6], e: 0.25 }));
    b.add(ball(0.08, 7, 5), "#ffdcc0", o({ pos: [0.6, 0.93, s * 0.25], scale: [0.6, 0.5, 1.3] }));
    for (const x of [-0.27, 0.27]) b.add(cyl(0.05, 0.045, 0.34, 7), "#ffdcc0", o({ pos: [x, 0.3, s * 0.2] }));
  }
  b.add(ball(0.05, 7, 5), "#ff8f8f", o({ pos: [0.885, 0.955, 0], scale: [0.5, 0.6, 1] }));
  b.add(new THREE.TorusGeometry(0.17, 0.035, 6, 14), RED, o({ pos: [0.52, 0.84, 0], rot: [0, Math.PI / 2, 0.0] })); // 赤い首輪と鈴
  b.add(ball(0.06, 8, 6), GOLD, o({ pos: [0.66, 0.74, 0], e: 0.4 }));
  for (const [x, z, r] of [[0, 0, 0.42], [0.45, 0.08, 0.3], [-0.45, -0.05, 0.32], [0.18, 0.3, 0.27], [-0.15, -0.3, 0.28], [-0.78, 0.05, 0.18], [0.75, -0.02, 0.17]])
    b.add(ball(r, 9, 6), "#dfe6ff", { pos: [x, -0.05, z], scale: [1, 0.5, 1], e: 0.15 });
  const a = [], n = 9;
  for (let i = 0; i < n; i++) a.push((i / n) * 6.283 + rnd() * 0.25, 6.6 + (i % 3) * 1.5, 0.3 + (i % 3) * 0.75, rnd());
  return mesh(instanced(b, n, { iA: a }), shader(`
${GLSL_LIT}
attribute vec3 color; attribute vec2 aE; attribute vec4 iA; uniform float uTime, uT; varying vec3 vC;
void main(){
  float gold = step(6.05, iA.x + iA.w*.0) ;
  float an = iA.x - uTime*.07, c = cos(an), s = sin(an);
  float hop = abs(sin(uTime*2.6 + iA.w*6.28));
  vec3 p = position;
  float sq = (1.-hop)*(1.-hop)*aE.y; // 着地でむぎゅっと
  p.y *= 1. - .14*sq; p.xz *= 1. + .07*sq;
  p.y += hop*.42*aE.y;
  p *= smoothstep(12.5 + iA.w*3., 14. + iA.w*3., uT) * (1. - smoothstep(110.,113.,uT)) * .95;
  // 円周の接線方向(+x)を進行方向へ
  vec2 t = vec2(c, s); // 進行方向は反時計回り
  vec3 q = vec3(-(p.x*t.x) - p.z*t.y, p.y, -(p.x*t.y) + p.z*t.x);
  vec3 nn = vec3(-(normal.x*t.x) - normal.z*t.y, normal.y, -(normal.x*t.y) + normal.z*t.x);
  vec3 w = q + vec3(s*iA.y, iA.z + sin(uTime*.6+iA.w*9.)*.18, -c*iA.y);
  vC = litColor(color, nn, w, aE.x);
  vec3 v = normalize(cameraPosition - w); float rim = 1. - max(dot(nn,v),0.);
  vC += vC*rim*rim*.5;
  gl_Position = projectionMatrix*viewMatrix*vec4(w,1.);
}`, FRAG_COLOR), 4);
};

// ---- 折り鶴 ----
const makeCranes = () => {
  const p = [], c = [];
  const tri = (a, b, d, s) => { p.push(...a, ...b, ...d); for (let i = 0; i < 3; i++) c.push(s); };
  const F = [0.28, 0, 0], B = [-0.28, 0, 0], T = [0, 0.13, 0], D = [0, -0.14, 0];
  for (const s of [-1, 1]) {
    const w = [-0.08, 0.06, s * 0.85], k = [0, 0, s * 0.09];
    tri(F, k, T, 1); tri(B, T, k, 0.85); tri(F, D, k, 0.7); tri(B, k, D, 0.62);
    tri([0.17, 0.05, s * 0.04], [-0.2, 0.05, s * 0.04], w, s > 0 ? 1.1 : 0.92);
  }
  tri([0.2, 0.03, 0], [0.26, -0.05, 0], [0.62, 0.42, 0], 0.95);
  tri([0.62, 0.42, 0], [0.55, 0.36, 0], [0.76, 0.30, 0], 1.1);
  tri([-0.2, 0.03, 0], [-0.26, -0.05, 0], [-0.72, 0.36, 0], 0.85);
  const g = new THREE.InstancedBufferGeometry(), n = 16, a = [], col = [];
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aS", new THREE.Float32BufferAttribute(c, 1));
  const pal = [[0.95, 0.2, 0.16], [1, 0.97, 0.92], [1, 0.76, 0.25], [1, 0.62, 0.72], [0.35, 0.55, 0.95]];
  for (let i = 0; i < n; i++) {
    a.push((i / n) * 6.283 + rnd() * 0.3, 5 + rnd() * 8, 2.6 + rnd() * 3.2, rnd());
    col.push(...pal[i % 5]);
  }
  g.instanceCount = n;
  g.setAttribute("iA", new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
  g.setAttribute("iC", new THREE.InstancedBufferAttribute(new Float32Array(col), 3));
  return mesh(g, shader(`
attribute float aS; attribute vec4 iA; attribute vec3 iC; uniform float uTime, uT, uDawn; uniform vec3 uFlash; varying vec3 vC;
void main(){
  float an = iA.x + uTime*(.12 + .05*iA.w), c = cos(an), s = sin(an);
  vec3 p = position*.75; float f = sin(uTime*(5.+iA.w*2.) + iA.w*20.);
  p.y += abs(p.z)*f*.75 - f*.05;
  p *= smoothstep(16. + iA.w*8., 19. + iA.w*8., uT) * (1. - smoothstep(109.,112.,uT));
  vec3 q = vec3(p.x*c - p.z*s, p.y, p.x*s + p.z*c);
  q += vec3(s*iA.y, iA.z + sin(uTime*.5 + iA.w*12.)*.8, -c*iA.y);
  vC = iC * aS * (mix(vec3(.62,.55,.66), vec3(1.,.9,.84), uDawn) + uFlash*.5) * (.9 + .1*f);
  gl_Position = projectionMatrix*viewMatrix*vec4(q,1.);
}`, FRAG_COLOR, { side: THREE.DoubleSide }), 4);
};

// ---- 金箔と花びら ----
const makePetals = () => {
  const n = 460, g = new THREE.InstancedBufferGeometry(), a = [], c = [];
  g.setAttribute("position", new THREE.Float32BufferAttribute([0, -1, 0, 0.62, 0.1, 0, 0, 1, 0, -0.62, 0.1, 0], 3));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  const pal = [[1, 0.78, 0.25, 1], [1, 0.70, 0.80, 0], [1, 0.86, 0.45, 1], [1, 0.55, 0.68, 0], [0.98, 0.25, 0.18, 0.4], [1, 0.97, 0.94, 0.5]];
  for (let i = 0; i < n; i++) { a.push(rnd(), rnd(), rnd(), rnd()); c.push(...pal[Math.floor(rnd() * 6)]); }
  g.instanceCount = n;
  g.setAttribute("iA", new THREE.InstancedBufferAttribute(new Float32Array(a), 4));
  g.setAttribute("iC", new THREE.InstancedBufferAttribute(new Float32Array(c), 4));
  return mesh(g, shader(`
attribute vec4 iA, iC; uniform float uTime, uT, uDawn; uniform vec3 uFlash; varying vec3 vC;
void main(){
  float a = uTime*(1.2+iA.w*2.) + iA.x*40., b = uTime*(.8+iA.z*1.7) + iA.y*40.;
  float ca = cos(a), sa = sin(a), cb = cos(b), sb = sin(b);
  vec3 p = position * (.028 + .02*iA.w), n = vec3(0.,0.,1.);
  p = vec3(p.x*ca, p.y, p.x*sa); n = vec3(-sa, 0., ca);
  p = vec3(p.x, p.y*cb - p.z*sb, p.y*sb + p.z*cb); n = vec3(n.x, -n.z*sb, n.z*cb);
  vec3 o = vec3((iA.x-.5)*15., 7.5*fract(iA.y - uTime*(.045+.03*iA.w)) - .45, (iA.z-.5)*15.);
  o.xz += .45*vec2(sin(uTime*.7+iA.w*30.), cos(uTime*.6+iA.w*50.));
  float d = distance(o, cameraPosition);
  // 目の前に来たら小さくして視界をふさがない
  p *= smoothstep(.35, 1.1, d) * smoothstep(10.2+iA.w*2., 11.5+iA.w*2., uT) * (1.-smoothstep(112.,115.,uT));
  float gl = abs(n.y*.5 + n.z*.8); gl *= gl; gl *= gl;
  vC = iC.rgb * (mix(vec3(.55,.48,.52), vec3(.92,.85,.82), uDawn) + uFlash*.5) + vec3(1.,.9,.6)*gl*iC.w*.9;
  gl_Position = projectionMatrix*viewMatrix*vec4(o+p,1.);
}`, FRAG_COLOR, { side: THREE.DoubleSide }), 4);
};

export const makeScenery = (scene) => {
  const [toro, toroRef] = makeToro();
  const o = { petals: makePetals(), stars: makeStars(), toroRef, cranes: makeCranes() };
  scene.add(makeWater(), ...makeFuji(), makeRidge(), makeStage(), makeChochin(), toro, toroRef, makeSheep(), o.cranes, o.petals, makeSky(), o.stars);
  return o;
};

// ---- 手持ち花火(コントローラー/手に付く) ----
export const makeSparkler = () => {
  const b = new Builder();
  b.add(cyl(0.004, 0.006, 0.3, 6), "#d8331f", { pos: [0, 0, -0.1], rot: [-Math.PI / 2, 0, 0], e: 0.8 });
  b.add(cyl(0.008, 0.008, 0.05, 6), GOLD, { pos: [0, 0, -0.27], rot: [-Math.PI / 2, 0, 0], e: 0.9 });
  const stick = mesh(b.build(), shader(`attribute vec3 color; varying vec3 vC; void main(){ vC=color; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }`, FRAG_COLOR), 4);
  const n = 130, p = [], a = [];
  for (let i = 0; i < n; i++) {
    const y = 1 - (2 * (i + 0.5)) / n, r = Math.sqrt(1 - y * y), t = i * 2.4;
    p.push(r * Math.cos(t), y, r * Math.sin(t)); a.push(rnd(), rnd());
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aS", new THREE.Float32BufferAttribute(a, 2));
  const sparks = mesh(g, shader(`
attribute vec2 aS; uniform float uTime, uPx; varying vec3 vC;
void main(){
  float k = uTime*(2.2+aS.y*1.8) + aS.x*7., q = fract(k), j = floor(k);
  vec3 d = normalize(position + .7*sin(vec3(j*1.7,j*2.3,j*3.1) + aS.x*20.));
  vec3 w = (modelMatrix*vec4(0.,0.,-.3,1.)).xyz + d*(.24*(1.-(1.-q)*(1.-q))*(.4+.6*aS.y));
  w.y -= q*q*.07;
  vC = mix(vec3(1.,.95,.75), vec3(1.,.45,.1), q) * (1.-q) * 1.3;
  gl_Position = projectionMatrix*viewMatrix*vec4(w,1.);
  gl_PointSize = clamp((.011 - .006*q)*uPx*projectionMatrix[1][1]/gl_Position.w, 1.5, 26.);
}`, `varying vec3 vC; void main(){ vec2 q=gl_PointCoord*2.-1.; float f=max(1.-dot(q,q),0.); gl_FragColor=vec4(vC*f*f,1.); }`,
  { transparent: true, ...ADD, depthWrite: false }), 22, THREE.Points);
  const o = new THREE.Group();
  o.add(stick, sparks);
  return o;
};

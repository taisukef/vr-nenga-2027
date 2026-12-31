import * as THREE from "./lib/three.module.js";
import { GLSL_SKY, shader, mesh, mirror, makeRandom, ADD } from "./common.js";
import { GLYPHS } from "./glyphs.js";

// 立体文字「HAPPY NEW YEAR」「2027」とカウントダウンの数字。全部で1メッシュ。
export const T_COUNT = 3, T_ZERO = 10, T_HNY = 11.6, T_OUT = 113;
const R = 16.5; // 文字を並べる円弧の半径[m]

const toShapes = (g) => {
  const cs = g.c.map((c) => { const v = []; for (let i = 0; i < c.length; i += 2) v.push(new THREE.Vector2(c[i] / 1000, c[i + 1] / 1000)); return v; });
  const areas = cs.map((v) => THREE.ShapeUtils.area(v));
  const main = areas.reduce((a, b) => (Math.abs(b) > Math.abs(a) ? b : a));
  const shape = new THREE.Shape(cs[areas.indexOf(main)]);
  cs.forEach((v, i) => { if (areas[i] * main < 0) shape.holes.push(new THREE.Path(v)); });
  return shape;
};

const GLSL_PLACE = `
uniform float uT; uniform float uTime;
attribute vec4 aC; // 円弧上の角度, 高さ, 通し番号, 種類(0:HNY 1:2027 2:数字)
float elastic(float x){ return x <= 0. ? 0. : 1. - exp(-5.5*x)*cos(9.*x); }
float birth(){ return aC.w > .5 ? ${T_ZERO.toFixed(2)} + aC.z*.16 : ${T_HNY.toFixed(2)} + aC.z*.13; }
vec3 place(vec3 p, out vec2 rot){
  float s, spin = 0., y = aC.y;
  if (aC.w > 1.5) {
    float a = uT - (${T_ZERO.toFixed(2)} - aC.z);
    s = (a < 0. || a > 1.) ? 0. : mix(1.7, 1., 1.-exp(-a*9.)) * (1. - smoothstep(.86, 1., a));
  } else {
    float a = uT - birth();
    s = elastic(a) * (1. - smoothstep(${T_OUT.toFixed(1)}, ${(T_OUT + 1.6).toFixed(1)}, uT - aC.z*.06));
    spin = exp(-a*2.6)*6.28318;
    // 8秒ごとに文字が順にジャンプ
    float w = fract((uTime - aC.z*.09 - aC.w*.8)/8.)*8.;
    float j = w < .7 ? sin(w*4.488) : 0.;
    y += sin(uTime*1.1 + aC.z*.7)*.07 + j*(aC.w > .5 ? .5 : .45);
  }
  float an = aC.x + spin; rot = vec2(cos(an), sin(an));
  p *= s;
  p = vec3(p.x*rot.x - p.z*rot.y, p.y, p.x*rot.y + p.z*rot.x);
  return p + vec3(sin(aC.x)*${R.toFixed(1)}, y, -cos(aC.x)*${R.toFixed(1)});
}`;

export const makeLetters = (scene) => {
  const P = [], N = [], C = [], F = [];
  const bp = [], bc = [], br = [];
  const rnd = makeRandom(27);
  const cache = {};
  const glyph = (ch, h, depth) => cache[ch + h] ??= new THREE.ExtrudeGeometry(toShapes(GLYPHS[ch]), {
    depth: depth / h, bevelEnabled: true, bevelThickness: 0.045, bevelSize: 0.022, bevelOffset: -0.012, bevelSegments: 2, curveSegments: 1,
  });
  const put = (ch, h, depth, ang, y, id, kind) => {
    const g = glyph(ch, h, depth), w = GLYPHS[ch].w / 1000, cy = 0.37;
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i += 3) {
      P.push((p[i] - w / 2) * h, (p[i + 1] - cy) * h, p[i + 2] * h - depth / 2);
      N.push(n[i], n[i + 1], n[i + 2]);
      C.push(ang, y + cy * h, id, kind);
      F.push(p[i + 1] / 0.75);
    }
    if (kind > 1) return;
    // 輪郭に電飾を並べる
    const step = kind ? 0.034 : 0.062;
    for (const c of GLYPHS[ch].c) {
      let rest = 0, len = 0;
      for (let i = 0; i < c.length; i += 2) {
        const x0 = c[i] / 1000, y0 = c[i + 1] / 1000, x1 = c[(i + 2) % c.length] / 1000, y1 = c[(i + 3) % c.length] / 1000;
        const l = Math.hypot(x1 - x0, y1 - y0);
        for (; rest < l; rest += step) {
          const t = rest / l;
          bp.push((x0 + (x1 - x0) * t - w / 2) * h, (y0 + (y1 - y0) * t - cy) * h, depth / 2 + 0.06 * h);
          bc.push(ang, y + cy * h, id, kind);
          br.push(rnd(), rnd(), rnd(), len++);
        }
        rest -= l;
      }
    }
  };
  const line = (text, h, depth, y, kind, space = 0.34) => {
    const ws = [...text].map((c) => (c == " " ? space : GLYPHS[c].w / 1000 + 0.02) * h);
    let x = -ws.reduce((a, b) => a + b) / 2, id = 0;
    [...text].forEach((c, i) => {
      if (c != " ") put(c, h, depth, (x + ws[i] / 2) / R, y, id++, kind);
      x += ws[i];
    });
  };
  line("HAPPY NEW YEAR", 1.66, 0.42, 5.35, 0);
  line("2027", 4.7, 1.1, 7.45, 1);
  for (let d = 1; d <= T_COUNT; d++) put(String(d), 6.2, 1.2, 0, 4.6, d, 2);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(P, 3));
  geo.setAttribute("normal", new THREE.Float32BufferAttribute(N, 3));
  geo.setAttribute("aC", new THREE.Float32BufferAttribute(C, 4));
  geo.setAttribute("aF", new THREE.Float32BufferAttribute(F, 1));

  const mat = (gain) => shader(`
${GLSL_PLACE}
attribute float aF;
varying vec3 vN, vW; varying vec3 vF;
void main(){
  vec2 r; vec3 p = place(position, r);
  vN = vec3(normal.x*r.x - normal.z*r.y, normal.y, normal.x*r.y + normal.z*r.x);
  vec4 w = modelMatrix * vec4(p, 1.);
  vW = w.xyz; vN = (modelMatrix * vec4(vN, 0.)).xyz;
  vF = vec3(aF, abs(normal.z), aC.w);
  gl_Position = projectionMatrix * viewMatrix * w;
}`, `
${GLSL_SKY}
uniform float uTime; uniform float uGain;
varying vec3 vN, vW; varying vec3 vF;
void main(){
  vec3 n = normalize(vN), v = normalize(cameraPosition - vW), r = reflect(-v, n);
  float face = smoothstep(.93, .99, vF.y), red = step(vF.z, .5);
  // 金の映り込み
  float e = r.y*.5 + .5 + .06*sin(r.x*9. + uTime*.8);
  vec3 gold = mix(vec3(.30,.09,.02), vec3(1.,.62,.14), smoothstep(.12,.6,e));
  gold = mix(gold, vec3(1.,.95,.72), smoothstep(.62,.95,e));
  // 正面:2027は金、HAPPY NEW YEARは白金。側面は朱
  vec3 front = mix(vec3(1.,.42,.06), vec3(1.,.90,.42), clamp(vF.x,0.,1.));
  front = mix(front, mix(vec3(1.,.80,.62), vec3(1.,.99,.94), clamp(vF.x*1.4,0.,1.)), red);
  float side = 1. - smoothstep(.0, .35, vF.y);
  vec3 c = mix(gold, front, face);
  c = mix(c, vec3(.78,.06,.05)*(.45 + .75*e), side);
  // 光の走り
  float g = fract((vW.x + vW.y*.6)*.022 - uTime*.16);
  c += vec3(1.,.95,.8) * (1. - smoothstep(0.,.06,abs(g-.5))) * (.55 - .25*side);
  float fr = 1. - max(dot(n,v),0.);
  c += uFlash * (.22 + .8*fr*fr);
  c *= mix(1., .96, uDawn);
  gl_FragColor = vec4(c*uGain, 1.);
}`, {}, { uGain: { value: gain } });

  const main = mesh(geo, mat(1), 5);
  const mm = mat(0.3);
  Object.assign(mm, ADD);
  mm.depthTest = mm.depthWrite = false;
  const ref = mirror(mesh(geo, mm, 2));

  const bg = new THREE.BufferGeometry();
  bg.setAttribute("position", new THREE.Float32BufferAttribute(bp, 3));
  bg.setAttribute("aC", new THREE.Float32BufferAttribute(bc, 4));
  bg.setAttribute("aR", new THREE.Float32BufferAttribute(br, 4));
  // 電飾:0時までは蛍のように周囲を舞い、文字に集まってくる
  const bulbs = mesh(bg, shader(`
${GLSL_PLACE}
uniform float uPx; uniform float uDawn; attribute vec4 aR; varying vec3 vC;
void main(){
  vec2 r; float b = birth();
  vec3 home = place(position, r);
  float gone = 1. - smoothstep(${T_OUT.toFixed(1)}, ${(T_OUT + 1).toFixed(1)}, uT);
  float a = aR.x*6.28318 + uTime*(.10 + .12*aR.y), rad = 3.5 + 11.*aR.z;
  vec3 fly = vec3(sin(a)*rad, .2 + 5.5*aR.y + sin(uTime*.9 + aR.z*40.)*.5, -cos(a)*rad);
  vec3 seat = position + vec3(sin(aC.x)*${R.toFixed(1)}, aC.y, -cos(aC.x)*${R.toFixed(1)});
  float k = smoothstep(b - 2.4 + aR.y*.9, b - .25 + aR.y*.2, uT);
  vec3 swirl = vec3(cos(k*9.+a), sin(k*9.+a), 0.)*(1.-k)*k*5.;
  vec3 p = uT < b + .02 ? mix(fly, seat, k) + swirl : home;
  float chase = .5 + .5*sin(aR.w*.55 - uTime*7.);
  chase *= chase; chase *= chase;
  float lit = uT < b ? .55 + .45*sin(uTime*3. + aR.x*50.) : .35 + 1.1*chase;
  vec3 col = uT < b ? vec3(1.,.72,.28) : (aC.w > .5 ? mix(vec3(1.,.25,.12), vec3(1.,.95,.7), chase) : mix(vec3(1.,.55,.1), vec3(1.,.92,.6), chase));
  vC = col * lit * gone * smoothstep(0.,1.,uT) * (1. - .35*uDawn);
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
  float size = uT < b ? .075 : (aC.w > .5 ? .20 : .13)*(.7+.5*chase);
  gl_PointSize = clamp(size * uPx * projectionMatrix[1][1] / gl_Position.w, 2., 32.);
}`, `
varying vec3 vC;
void main(){ vec2 q = gl_PointCoord*2.-1.; float f = max(1.-dot(q,q),0.); gl_FragColor = vec4(vC*f*f*1.3,1.); }`,
  { transparent: true, ...ADD, depthWrite: false }), 21, THREE.Points);
  scene.add(main, ref, bulbs);
  for (const k in cache) cache[k].dispose();
  return { main, ref, bulbs };
};

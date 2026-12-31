import * as THREE from "./lib/three.module.js";
import { U, GLSL_LIT, shader, mesh, Builder } from "./common.js";

// 現実と異世界をつなぐ鳥居(高さ1.5m)。どちらの世界でも同じ座標に立ち、開口部の奥に反対側の世界が見える。
export const PORTAL_Z = 0.6; // 桟橋の上での位置
export const START_Z = PORTAL_Z + 1.5; // 始めるときの立ち位置(鳥居の1.5m手前)
const H = 1.5, HALF = 0.8 * 2 / 3, OPEN_H = 1.36; // 高さ、柱の中心までの幅、開口部の高さ
// くぐったとみなす範囲。顔(両目の中間)が、柱と柱の間の、貫(下の横木)より下を通ったときだけ
const FACE_X = HALF - 0.054 - 0.07, FACE_Y = 1.22; // 柱の太さと、目から顔の横までの幅を引く
const HEAD = H + 0.1; // 頭がこの高さより下なら、開口部を近くで見る形に切り替える(見た目だけ)
const DEAD = 0.05; // 頭の揺れで行き来しないための遊び[m]
const BAND = 0.25; // 鳥居の面にこれだけ近づいたら、面の代わりに奥行きのある箱を使う[m]

// 開口部の形。近づくと面が視点に近すぎて欠けるため、箱の内側に切り替えて通り抜ける間も途切れさせない
const openings = (material, order) => {
  const flat = mesh(new THREE.PlaneGeometry(HALF * 2, OPEN_H), material, order);
  const box = new THREE.BoxGeometry(HALF * 2, OPEN_H, 0.35).translate(0, 0, -0.175);
  box.setIndex([...box.index.array].filter((_, i) => Math.floor(i / 6) != 4)); // 手前(+z)の面は開けておく
  box.clearGroups();
  const inner = material.clone();
  inner.side = THREE.BackSide;
  const deep = mesh(box, inner, order);
  flat.position.y = deep.position.y = OPEN_H / 2;
  const g = new THREE.Group();
  g.add(flat, deep);
  return { g, set(side, near) { flat.visible = !near; deep.visible = near; g.scale.z = side; } };
};

export const makePortal = () => {
  const RED = "#e2331a", BLACK = "#241c22", b = new Builder();
  const cyl = (a, c, h) => new THREE.CylinderGeometry(a, c, h, 24);
  const beam = (w, h, d, up) => { // 両端が反り上がる笠木
    const g = new THREE.BoxGeometry(w, h, d, 20, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.abs((p.getX(i) / w) * 2) ** 3 * up);
    g.computeVertexNormals();
    return g;
  };
  for (const s of [-1, 1]) {
    b.add(cyl(0.045, 0.054, 1.36), RED, { pos: [s * HALF, 0.68, 0] });
    b.add(cyl(0.071, 0.075, 0.12), BLACK, { pos: [s * HALF, 0.06, 0] });
  }
  b.add(new THREE.BoxGeometry(1.33, 0.06, 0.05), RED, { pos: [0, 1.255, 0] }); // 貫
  b.add(beam(1.5, 0.06, 0.1, 0.04), RED, { pos: [0, 1.37, 0] }); // 島木
  b.add(beam(1.64, 0.06, 0.15, 0.04), BLACK, { pos: [0, H - 0.07, 0] }); // 笠木
  b.add(new THREE.BoxGeometry(0.11, 0.135, 0.115), BLACK, { pos: [0, 1.355, 0] }); // 額
  b.add(new THREE.BoxGeometry(0.08, 0.105, 0.125), "#f2b632", { pos: [0, 1.355, 0], e: 0.4 });

  const uIn = { value: 0 }, uClip = { value: new THREE.Vector2(0, 0) }; // 鳥居自身は切り取らない
  const torii = mesh(b.build(), shader(`
${GLSL_LIT}
uniform float uIn; attribute vec3 color; attribute vec2 aE; varying vec3 vC;
void main(){
  vec4 w = modelMatrix*vec4(position,1.);
  // 現実側では室内光を想定した素直な明るさ
  vec3 real = color * (.62 + .24*normal.y + .22*abs(normal.z));
  vC = mix(real, litColor(color, normal, w.xyz, max(aE.x,.25)), uIn);
  gl_Position = projectionMatrix*viewMatrix*w;
}`, "varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.); }", {}, { uIn, uClip }), -3);

  // 柱の根元の影。床に立っている感じを出す
  const shadow = mesh(new THREE.PlaneGeometry(1.7, 0.6).rotateX(-Math.PI / 2), shader(`
varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`, `
varying vec2 vP; void main(){ vec2 q = vec2(abs(vP.x)-${HALF.toFixed(3)}, vP.y); float a = max(1.-length(q)/.23,0.); gl_FragColor = vec4(0.,0.,0.,a*a*.6); }`,
  { transparent: true, depthWrite: false }, { uClip }), 12);
  shadow.position.y = 0.006;

  // 異世界側:開口部を色も不透明度も0で上書きし、背後のパススルー(現実)を見せる。
  // 手前にある物は深度で正しく重なり、奥の異世界の物は深度書き込みで隠れる。
  const quad = { vertexShader: "void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }", fragmentShader: "void main(){ gl_FragColor = vec4(0.); }" };
  const hole = openings(new THREE.ShaderMaterial({
    ...quad, side: THREE.DoubleSide, blending: THREE.NoBlending,
    transparent: true, // 空や地形をすべて描いた後、光の粒の前に描く
  }), 13);
  // 現実側:開口部のうち柱や貫に隠れない所に印(ステンシル=1)を付ける。異世界はそこにだけ描かれる。
  const mask = openings(new THREE.ShaderMaterial({
    ...quad, side: THREE.DoubleSide, colorWrite: false, depthWrite: false,
    stencilWrite: true, stencilRef: 1, stencilFunc: THREE.AlwaysStencilFunc, stencilZPass: THREE.ReplaceStencilOp,
  }), -2);

  const group = new THREE.Group();
  group.position.z = PORTAL_Z;
  group.add(torii, shadow, hole.g, mask.g);

  let side = 0, through = true; // through:面を横切る間、ずっと開口部の中にいたか
  const inFace = (x, y) => Math.abs(x) < FACE_X && y < FACE_Y;
  const prev = new THREE.Vector3();
  return {
    group,
    setInside(v) {
      uIn.value = v ? 1 : 0;
      hole.g.visible = v; mask.g.visible = !v;
      // 異世界側では水面の映り込み(深度を見ずに描く)より後、現実側では印付けより前に描く
      torii.renderOrder = v ? 3 : -3;
      const m = shadow.material; // 影は、鳥居の奥に見える異世界には重ねない
      m.stencilWrite = !v; m.stencilFunc = THREE.NotEqualStencilFunc; m.stencilRef = 1;
    },
    resetSide() { side = 0; },
    // 毎フレーム、描画の前に呼ぶ
    update(head, active, inside) {
      const s = side || (head.z >= PORTAL_Z ? 1 : -1), d = (head.z - PORTAL_Z) * s;
      const near = d < BAND && Math.abs(head.x) < HALF && head.y < HEAD;
      hole.set(s, near); mask.set(s, near);
      // 面のすぐそばでは、切り取る面を頭の少し先に保つ(奥行きの順が逆転しないように)
      if (active && !inside) U.uClip.value.set(s, PORTAL_Z - s * Math.max(0, 0.08 - d));
      else U.uClip.value.set(0, 0);
    },
    // 頭の位置から、鳥居をくぐった瞬間だけtrueを返す(脇や上を通っても切り替わらない)
    crossed(p) {
      const jump = side != 0 && p.distanceTo(prev) > 0.5; // 位置補正による瞬間移動
      const d = p.z - PORTAL_Z, d0 = prev.z - PORTAL_Z;
      if (d * d0 < 0) { // 面を横切った瞬間の位置でも確かめる
        const k = d0 / (d0 - d);
        if (!inFace(prev.x + (p.x - prev.x) * k, prev.y + (p.y - prev.y) * k)) through = false;
      }
      prev.copy(p);
      const now = d > DEAD ? 1 : d < -DEAD ? -1 : 0;
      if (!inFace(p.x, p.y)) through = false;
      if (now == 0) return false;
      const changed = side != 0 && now != side && !jump;
      const ok = changed && through;
      side = now; through = true;
      return ok;
    },
  };
};

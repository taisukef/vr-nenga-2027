import * as THREE from "./lib/three.module.js";
import { GLSL_LIT, shader, mesh, Builder } from "./common.js";

// 現実と異世界をつなぐ鳥居(高さ1.2m)。どちらの世界でも同じ座標に立つ。
export const PORTAL_Z = 0.6; // 桟橋の上での位置
export const START_Z = PORTAL_Z + 1.5; // 始めるときの立ち位置(鳥居の1.5m手前)
const H = 1.2, HALF = 0.5; // 高さと、柱の中心までの幅
const DEAD = 0.05; // 頭の揺れで行き来しないための遊び[m]

export const makePortal = () => {
  const RED = "#e2331a", BLACK = "#241c22", b = new Builder();
  const cyl = (a, c, h) => new THREE.CylinderGeometry(a, c, h, 20);
  const beam = (w, h, d, up) => { // 両端が反り上がる笠木
    const g = new THREE.BoxGeometry(w, h, d, 20, 1, 1), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + Math.abs((p.getX(i) / w) * 2) ** 3 * up);
    g.computeVertexNormals();
    return g;
  };
  for (const s of [-1, 1]) {
    b.add(cyl(0.04, 0.048, 1.06), RED, { pos: [s * HALF, 0.53, 0] });
    b.add(cyl(0.062, 0.066, 0.1), BLACK, { pos: [s * HALF, 0.05, 0] });
    b.add(new THREE.BoxGeometry(0.05, 0.09, 0.04), RED, { pos: [s * (HALF + 0.09), 0.89, 0] });
  }
  b.add(new THREE.BoxGeometry(1.24, 0.065, 0.045), RED, { pos: [0, 0.89, 0] }); // 貫
  b.add(beam(1.42, 0.055, 0.085, 0.035), RED, { pos: [0, 1.075, 0] }); // 島木
  b.add(beam(1.54, 0.055, 0.13, 0.04), BLACK, { pos: [0, H - 0.0675, 0] }); // 笠木
  b.add(new THREE.BoxGeometry(0.11, 0.13, 0.05), BLACK, { pos: [0, 0.985, 0] }); // 額
  b.add(new THREE.BoxGeometry(0.08, 0.1, 0.06), "#f2b632", { pos: [0, 0.985, 0], e: 0.4 });

  const uIn = { value: 0 };
  const torii = mesh(b.build(), shader(`
${GLSL_LIT}
uniform float uIn; attribute vec3 color; attribute vec2 aE; varying vec3 vC;
void main(){
  vec4 w = modelMatrix*vec4(position,1.);
  // 現実側では室内光を想定した素直な明るさ
  vec3 real = color * (.62 + .24*normal.y + .22*abs(normal.z));
  vC = mix(real, litColor(color, normal, w.xyz, max(aE.x,.25)), uIn);
  gl_Position = projectionMatrix*viewMatrix*w;
}`, "varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.); }", {}, { uIn }), 3);

  // 柱の根元の影。床に立っている感じを出す
  const shadow = mesh(new THREE.PlaneGeometry(1.6, 0.6).rotateX(-Math.PI / 2), shader(`
varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`, `
varying vec2 vP; void main(){ vec2 q = vec2(abs(vP.x)-${HALF.toFixed(1)}, vP.y); float a = max(1.-length(q)/.2,0.); gl_FragColor = vec4(0.,0.,0.,a*a*.6); }`,
  { transparent: true, depthWrite: false }), 12);
  shadow.position.y = 0.006;

  // 開口部:色も不透明度も0で上書きし、背後のパススルー(現実)を見せる。
  // 手前にある物は深度で正しく重なり、奥の異世界の物は深度書き込みで隠れる。
  const hole = mesh(new THREE.PlaneGeometry(HALF * 2, 1.05), new THREE.ShaderMaterial({
    vertexShader: "void main(){ gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }",
    fragmentShader: "void main(){ gl_FragColor = vec4(0.); }",
    side: THREE.DoubleSide, blending: THREE.NoBlending,
    transparent: true, // 空や地形をすべて描いた後、光の粒の前に描く
  }), 13);
  hole.position.y = 0.525;

  const group = new THREE.Group();
  group.position.z = PORTAL_Z;
  group.add(torii, shadow, hole);

  let side = 0;
  const prev = new THREE.Vector3();
  return {
    group,
    setInside(v) { uIn.value = v ? 1 : 0; hole.visible = v; },
    resetSide() { side = 0; },
    // 頭の位置から、鳥居をくぐった瞬間だけtrueを返す(脇や上を通っても切り替わらない)
    crossed(p) {
      const jump = side != 0 && p.distanceTo(prev) > 0.5; // 位置補正による瞬間移動
      prev.copy(p);
      const d = p.z - PORTAL_Z, now = d > DEAD ? 1 : d < -DEAD ? -1 : 0;
      if (now == 0) return false;
      const changed = side != 0 && now != side && !jump;
      side = now;
      return changed && Math.abs(p.x) < HALF - 0.03 && p.y < H;
    },
  };
};

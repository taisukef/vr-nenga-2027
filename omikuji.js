import * as THREE from "./lib/three.module.js";
import { GLSL_LIT, shader, mesh, Builder } from "./common.js";
import { GLYPHS } from "./glyphs.js";
import { STAND } from "./scenery.js";

// 八角柱のおみくじ。持ってひっくり返すと棒が出て、結果の紙が開く。
const LUCKS = [ // 名前, 出やすさ, 紙の色
  { name: "大吉", rate: 30, ink: "#d3200f", edge: "#e0a21c", back: "#fff3cf" },
  { name: "中吉", rate: 25, ink: "#d3200f", edge: "#d3200f", back: "#fffaf0" },
  { name: "小吉", rate: 20, ink: "#2a2024", edge: "#d3200f", back: "#fffaf0" },
  { name: "吉", rate: 25, ink: "#2a2024", edge: "#3a6b4a", back: "#fffaf0" },
];
const R = 0.055, H = 0.24; // 八角柱の半径と高さ[m]
const HOME = new THREE.Vector3(STAND.x - 0.09, STAND.y + H / 2, STAND.z + 0.02);
const FLIP = -0.5; // 上面がこれより下を向いたら、ひっくり返したとみなす(真下が-1)
const PAPER_W = 0.175, PAPER_H = 0.4;
const SHOW = 8; // 手を離したあと紙が残る秒数

// ---- 文字と紙の絵(1枚のテクスチャ) ----
const TW = 2048, TH = 1024, PW = 448;
const makeTexture = () => {
  const c = document.createElement("canvas");
  c.width = TW; c.height = TH;
  const g = c.getContext("2d");
  const char = (ch, x, y, size, color) => { // x, yは字の中心
    if (ch == "っ") { x += size * 0.1; y -= size * 0.12; } // 縦書きの小さい字は右上に寄せる
    const p = new Path2D();
    for (const o of GLYPHS[ch].c) { p.moveTo(o[0], o[1]); for (let k = 2; k < o.length; k += 2) p.lineTo(o[k], o[k + 1]); p.closePath(); }
    g.save();
    g.translate(x, y); g.scale(size / 1000, -size / 1000); g.translate(-GLYPHS[ch].w / 2, -370);
    g.fillStyle = color; g.fill(p);
    g.restore();
  };
  const down = (s, x, y, size, step, color) => [...s].forEach((ch, i) => char(ch, x, y + i * step, size, color));
  LUCKS.forEach(({ name, ink, edge, back }, i) => {
    const x = i * PW, cx = x + PW / 2;
    g.fillStyle = back; g.fillRect(x, 0, PW, TH);
    g.strokeStyle = edge; g.lineWidth = 16; g.strokeRect(x + 24, 24, PW - 48, TH - 48);
    g.lineWidth = 4; g.strokeRect(x + 42, 42, PW - 84, TH - 84);
    [..."おみくじ"].forEach((ch, k) => char(ch, cx + (k - 1.5) * 76, 112, 72, edge));
    g.fillStyle = edge; g.fillRect(x + 60, 170, PW - 120, 5); g.fillRect(x + 60, 876, PW - 120, 5);
    if (i == 0) { // 大吉は初日の出を背負う
      g.save();
      g.beginPath(); g.rect(x + 46, 178, PW - 92, 696); g.clip();
      g.translate(cx, 524); g.fillStyle = "#ffd76a";
      for (let k = 0; k < 16; k++) { g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, 520, (k / 8) * Math.PI, ((k + 0.5) / 8) * Math.PI); g.fill(); }
      g.restore();
    }
    if (name.length == 2) down(name, cx, 354, 310, 336, ink); else char(name, cx, 524, 350, ink);
    [..."2027"].forEach((ch, k) => char(ch, cx + (k - 1.5) * 56, 930, 56, edge));
  });
  down("おみくじ", 1856, 64, 112, 128, "#fff0c8"); // 箱の文字(背景は透明)
  g.fillStyle = "#fffaf0"; g.fillRect(1792, 544, 256, 480); // 立て札
  g.strokeStyle = "#d3200f"; g.lineWidth = 8; g.strokeRect(1804, 556, 232, 456);
  down("もって", 1993, 650, 68, 70, "#d3200f");
  down("ひっくり", 1915, 720, 68, 70, "#2a2024");
  down("かえす", 1840, 790, 68, 70, "#2a2024");
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
};
const LABEL = [1792, 0, 128, 512], SIGN = [1792, 544, 256, 480], PAPER = [0, 0, PW, TH], BLANK = [1984, 100, 0, 0]; // [x, y, 幅, 高さ]

// 絵を貼れるようにしたBuilder。絵のない部品は透明な所を指す
class Pictured extends Builder {
  constructor() { super(); this.uv = []; }
  put(geo, color, opt, [x, y, w, h] = BLANK) {
    const u = geo.attributes.uv.array;
    for (let i = 0; i < u.length; i += 2) this.uv.push((x + u[i] * w) / TW, 1 - (y + (1 - u[i + 1]) * h) / TH);
    return this.add(geo, color, opt);
  }
  build() { return super.build().setAttribute("aU", new THREE.Float32BufferAttribute(this.uv, 2)); }
}

// ---- 手の形(手で操作するとき、湖では自分の手が見えないので描く) ----
const TIP = [4, 9, 14]; // 親指・人差し指・中指の先
const BONES = [[0, 1], [1, 2], [2, 3], [3, 4], ...[5, 10, 15, 20].flatMap((k) => [[0, k], [k, k + 1], [k + 1, k + 2], [k + 2, k + 3], [k + 3, k + 4]])];
const RADII = [19, 16, 13, 11, 8.5, 15, 11, 9, 8, 7, 15, 11, 9, 8, 7, 14, 10, 8.5, 7.5, 6.5, 13, 9, 7.5, 6.5, 6].map((v) => v / 1000);
const makeHand = () => {
  const ball = new THREE.SphereGeometry(1, 8, 6), n = ball.attributes.position.count, p = [], b = [], idx = [];
  BONES.forEach(([from, to], k) => {
    p.push(...ball.attributes.position.array);
    for (let i = 0; i < n; i++) b.push(from, to);
    for (const v of ball.index.array) idx.push(v + k * n);
  });
  ball.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
  g.setAttribute("aB", new THREE.Float32BufferAttribute(b, 2));
  g.setIndex(idx);
  const joints = RADII.map((r) => new THREE.Vector4(0, 0, 0, r));
  const m = mesh(g, shader(`
uniform vec4 uJ[25]; uniform float uDawn; attribute vec2 aB; varying vec3 vC;
void main(){
  vec4 a = uJ[int(aB.x)], b = uJ[int(aB.y)];
  vec3 y = b.xyz - a.xyz; float l = length(y); y = l > .0001 ? y/l : vec3(0.,1.,0.);
  vec3 x = normalize(cross(y, abs(y.y) < .9 ? vec3(0.,1.,0.) : vec3(1.,0.,0.))), z = cross(x, y);
  vec3 n = x*position.x + y*position.y + z*position.z;
  vec4 e = position.y > .01 ? b : a;
  vec3 w = e.xyz + n*e.w;
  float rim = 1. - max(dot(n, normalize(cameraPosition - w)), 0.);
  vC = mix(vec3(.72,.55,.50), vec3(.95,.78,.70), uDawn)*(.8 + .3*n.y) + vec3(1.,.72,.4)*rim*rim*.5;
  gl_Position = projectionMatrix*viewMatrix*vec4(w,1.);
}`, "varying vec3 vC; void main(){ gl_FragColor = vec4(vC,1.); }", {}, { uJ: { value: joints } }), 3);
  return { m, joints, src: null, spaces: null, poses: new Float32Array(16 * 25), ok: false };
};

export const makeOmikuji = (world, scene, sound, onLuck) => {
  const map = { value: makeTexture() };
  const mat = (uniforms) => shader(`
${GLSL_LIT}
attribute vec3 color; attribute vec2 aE, aU; uniform float uGlow; uniform vec2 uShift; varying vec3 vC, vL; varying vec2 vU;
void main(){
  vec4 w = modelMatrix*vec4(position,1.);
  vec3 l = litColor(vec3(1.), normalize((modelMatrix*vec4(normal,0.)).xyz), w.xyz, aE.x) + uGlow*vec3(1.,.8,.45);
  vC = color*l; vL = min(l, vec3(1.08)); vU = aU + uShift;
  gl_Position = projectionMatrix*viewMatrix*w;
}`, `
uniform sampler2D uMap; varying vec3 vC, vL; varying vec2 vU;
void main(){ vec4 t = texture2D(uMap, vU); gl_FragColor = vec4(mix(vC, t.rgb*vL, t.a), 1.); }`,
  {}, { uMap: map, uGlow: { value: 0 }, uShift: { value: new THREE.Vector2() }, ...uniforms });

  // 八角柱
  const b = new Pictured(), prism = (r, h, y, color, opt) => {
    const g = new THREE.CylinderGeometry(r, r, h, 8, 1, false, Math.PI / 8).toNonIndexed();
    g.computeVertexNormals(); // 角を立てる
    b.put(g, color, { pos: [0, y, 0], ...opt });
  };
  prism(R, H - 0.02, 0, "#d8331f");
  for (const s of [-1, 1]) prism(R + 0.003, 0.018, s * (H / 2 - 0.009), "#f2b632", { e: 0.2 });
  b.put(new THREE.CylinderGeometry(0.011, 0.011, 0.002, 12), "#1a1012", { pos: [0, H / 2 + 0.0005, 0], e: 1 }); // 棒の出る穴
  const flat = R * Math.cos(Math.PI / 8) + 0.0006;
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    b.put(new THREE.PlaneGeometry(0.04, 0.16), "#d8331f", { pos: [Math.sin(a) * flat, 0, Math.cos(a) * flat], rot: [0, a, 0] }, LABEL);
  }
  const boxMat = mat(), box = mesh(b.build(), boxMat, 3);

  // 棒
  const s = new Pictured();
  s.put(new THREE.BoxGeometry(0.009, 0.17, 0.004), "#ecd49a", { e: 0.3 });
  s.put(new THREE.BoxGeometry(0.0094, 0.03, 0.0044), "#d8331f", { pos: [0, 0.0705, 0], e: 0.3 });
  const stick = mesh(s.build(), mat(), 3);
  box.add(stick);

  // 立て札(動かない)
  const f = new Pictured(), signAt = { pos: [STAND.x + 0.1, STAND.y + 0.115, STAND.z - 0.04], rot: [0, -0.5, 0] };
  f.put(new THREE.BoxGeometry(0.13, 0.23, 0.008), "#9a6a42", signAt);
  f.put(new THREE.PlaneGeometry(0.115, 0.2156).translate(0, 0, 0.005), "#fffaf0", signAt, SIGN);
  const sign = mesh(f.build(), mat(), 3);

  // 結果の紙
  const q = new Pictured();
  q.put(new THREE.PlaneGeometry(PAPER_W, PAPER_H), "#fff", { e: 0.75 }, PAPER);
  q.put(new THREE.PlaneGeometry(PAPER_W, PAPER_H).rotateY(Math.PI), "#fff3df", { e: 0.5 });
  const paperMat = mat(), paper = mesh(q.build(), paperMat, 3);

  world.add(box, sign, paper);
  const views = [makeHand(), makeHand()];
  for (const v of views) scene.add(v.m);

  let holder = null; // 持っている手
  let lost = 0, span = 0, loose = 0; // 手を見失っている時間、はさんで持ったときの指の開き(0:つまんで持っている)
  let auto = -1; // 画面で見るとき、自動で振る動きの経過時間
  let ready = true, down = 0, out = 0; // ready:次を引ける
  let luck = null, shown = -1, rest = 0, opened = false;
  let clack = 0, used = false, side = 1;
  const offP = new THREE.Vector3(), offQ = new THREE.Quaternion(), homeQ = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -0.45);
  const p = new THREE.Vector3(), t = new THREE.Vector3(), t2 = new THREE.Vector3(), up = new THREE.Vector3(), prev = new THREE.Vector3(), prevUp = new THREE.Vector3(), vel = new THREE.Vector3(), vel0 = new THREE.Vector3();
  const quat = new THREE.Quaternion(), eye = new THREE.Vector3(), fwd = new THREE.Vector3(), right = new THREE.Vector3(), from = new THREE.Vector3();
  const pulse = (h, v, ms) => { h?.src?.gamepad?.hapticActuators?.[0]?.pulse(v, ms); };
  const grip = (h) => (h.grip.visible ? h.grip : h.c);
  const viewOf = (h, hands) => views[hands.indexOf(h)];

  // 箱の表面からの距離[m](中なら0)。vは壊してよい
  const gap = (v) => {
    v.sub(box.position).applyQuaternion(quat.copy(box.quaternion).invert());
    return Math.hypot(Math.max(0, Math.hypot(v.x, v.z) - R), Math.max(0, Math.abs(v.y) - H / 2));
  };
  const reach = (h) => {
    let d = gap(t.copy(grip(h).position));
    if (h.view?.ok) for (const k of TIP) d = Math.min(d, gap(t.copy(h.view.joints[k])) + 0.05); // 指先は手の中心より箱に近い
    return d;
  };
  const near = (h) => auto < 0 && reach(h) < 0.13;
  const hold = (h) => {
    if (holder || auto >= 0) return false;
    const g = grip(h);
    quat.copy(g.quaternion).invert();
    offP.copy(box.position).sub(g.position).applyQuaternion(quat);
    offQ.copy(quat).multiply(box.quaternion);
    holder = h; lost = 0; used = true;
    span = loose = 0;
    pulse(h, 0.6, 50);
    h.show();
    return true;
  };
  const drop = () => { const h = holder; holder = null; h?.show(); };
  const opening = (v) => Math.min(t.copy(v.joints[4]).distanceTo(v.joints[9]), t.copy(v.joints[4]).distanceTo(v.joints[14]));
  // 親指と他の指で箱をはさんでいるか(指先どうしが付かないので、つまむ操作にはならない)
  const clamped = (v) => {
    const a = gap(t.copy(v.joints[4])) < 0.025;
    if (!a) return false;
    const ax = t.x, az = t.z;
    for (const k of [9, 14]) if (t2.copy(v.joints[4]).distanceTo(v.joints[k]) > 0.07 && gap(t.copy(v.joints[k])) < 0.025 && t.x * ax + t.z * az < 0) return true;
    return false;
  };

  // つまむのをやめたあとも、箱をはさんでいれば持ち続ける。いちばん握った状態から指を1.5cm開いたら離す
  const gripping = (v, dt) => {
    const w = opening(v);
    if (span == 0) { if (!clamped(v)) return false; span = w; }
    span = Math.min(span, w);
    loose = w > span + 0.015 ? loose + dt : 0;
    return loose < 0.1; // 指先の検出の一瞬のぶれでは離さない
  };

  const readHand = (v, h, frame, space, inside) => {
    const hand = h.src?.hand;
    if (v.src != h.src) { v.src = h.src; v.spaces = hand ? [...hand.values()] : null; }
    v.ok = !!(v.spaces && inside && frame?.fillPoses && frame.fillPoses(v.spaces, space, v.poses));
    v.m.visible = v.ok;
    if (v.ok) for (let i = 0; i < 25; i++) { const j = v.joints[i]; j.x = v.poses[i * 16 + 12]; j.y = v.poses[i * 16 + 13]; j.z = v.poses[i * 16 + 14]; }
  };

  const roll = () => {
    let r = Math.random() * LUCKS.reduce((a, l) => a + l.rate, 0);
    return LUCKS.findIndex((l) => (r -= l.rate) < 0);
  };
  const reset = () => {
    drop();
    auto = -1; ready = true; down = out = 0; luck = null; shown = -1; opened = false;
    box.position.copy(HOME); box.quaternion.copy(homeQ); prev.copy(HOME); prevUp.set(0, 1, 0);
    stick.visible = paper.visible = false;
    for (const v of views) v.m.visible = v.ok = false;
  };
  const ease = (x) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };

  const o = {
    box, near, reset, roll,
    get luck() { return luck == null ? null : LUCKS[luck].name; },
    get holding() { return holder; },
    get shown() { return shown; },
    // トリガー・グリップ・つまむ操作。箱の近くならtrueを返し、花火は打たない
    press(h) { return near(h) ? (hold(h), true) : false; },
    warm() { stick.visible = paper.visible = true; for (const v of views) v.m.visible = true; },
    // 画面で見るとき:視線(原点o、向きd)の先に箱があれば自動で引く
    tap(o, d) {
      if (auto >= 0) return true;
      const k = t.copy(HOME).sub(o).dot(d);
      if (k < 0 || t.copy(d).multiplyScalar(k).add(o).distanceTo(HOME) > 0.16) return false;
      auto = 0; used = true; from.copy(box.position);
      return true;
    },
    update(dt, now, head, dir, hands, frame, space, inside) {
      hands.forEach((h, i) => { h.view = views[i]; readHand(views[i], h, frame, space, inside); });
      if (!inside) return;
      eye.copy(head); fwd.copy(dir); right.set(-fwd.z, 0, fwd.x).normalize();

      // 持つ・離す
      if (holder) {
        const h = holder, v = h.view, seen = h.src && grip(h).visible;
        const blind = !seen || (h.src.hand && !v.ok && !h.press);
        lost = blind ? lost + dt : 0; // ひっくり返すと手が隠れやすいので、少しの間は待つ
        if (lost > 0.8 || (!blind && !h.press && !(v.ok && gripping(v, dt)))) { h.let = true; h.apart = 0; drop(); }
      }
      let close = false;
      for (const h of hands) {
        if (h.let) { h.apart = h.view.ok && clamped(h.view) ? 0 : h.apart + dt; if (h.apart > 0.2) h.let = false; } // 離した直後に、同じ手へ吸い付かないように
        if (!h.src || holder || auto >= 0) { h.close = false; continue; }
        if (!h.let && h.view.ok && clamped(h.view)) { hold(h); h.hold = false; continue; }
        const c = near(h);
        if (c && !h.close) pulse(h, 0.25, 25);
        h.close = c; close ||= c;
      }

      // 箱の位置
      if (holder) {
        if (lost == 0) {
          const g = grip(holder);
          box.position.copy(offP).applyQuaternion(g.quaternion).add(g.position);
          box.quaternion.copy(g.quaternion).multiply(offQ);
        }
      } else if (auto >= 0) {
        auto += dt;
        const k = ease(auto / 0.6) * (1 - ease((auto - 3.2) / 0.6)), a = Math.PI * ease((auto - 0.6) / 0.5) * (1 - ease((auto - 2.6) / 0.5));
        p.copy(eye).addScaledVector(fwd, 0.75).addScaledVector(right, -0.24);
        box.position.lerpVectors(HOME, p, k);
        box.quaternion.copy(homeQ).premultiply(quat.setFromAxisAngle(t2.set(fwd.x, 0, fwd.z).normalize(), a));
        if (auto > 3.8) auto = -1;
      } else {
        const k = 1 - Math.exp(-dt * 9);
        box.position.lerp(HOME, k); box.quaternion.slerp(homeQ, k);
      }

      // 振ると中の棒が鳴る
      up.set(0, 1, 0).applyQuaternion(box.quaternion);
      clack -= dt;
      if (dt > 0) {
        vel.copy(box.position).sub(prev).divideScalar(dt);
        const turn = up.distanceTo(prevUp) / dt;
        if (clack < 0 && (holder || auto >= 0) && (turn > 2.5 || (vel.dot(vel0) < 0 && vel.lengthSq() > 0.08))) {
          sound.play("rattle", 0.55, 0.85 + Math.random() * 0.35);
          pulse(holder, 0.35, 30);
          clack = 0.13;
        }
        if (vel.lengthSq() > 0.01) vel0.copy(vel);
      }
      prev.copy(box.position); prevUp.copy(up);

      // ひっくり返したら1本引く。起こすとまた引ける
      if (up.y > 0.3) { ready = true; down = 0; }
      if (ready && (holder || auto >= 0) && up.y < FLIP) {
        if ((down += dt) > 0.18) {
          ready = false; luck = roll(); shown = 0; opened = false; rest = 0;
          paperMat.uniforms.uShift.value.x = (luck * PW) / TW;
          sound.play("rattle", 0.9, 1.5);
          pulse(holder, 0.7, 60);
        }
      }
      out += ((ready ? 0 : 1) - out) * (1 - Math.exp(-dt * 12));
      stick.visible = out > 0.02;
      stick.position.y = H / 2 - 0.09 + 0.13 * out;

      // 棒が出たあと、紙が開く
      if (shown >= 0) {
        shown += dt;
        if (!holder && auto < 0) rest += dt;
        if (shown > 0.45 && !opened) {
          opened = true;
          // 箱のある方角の、目の高さあたりに置く。以後は動かさない
          t.copy(box.position).sub(eye);
          if (auto >= 0) t.copy(fwd).multiplyScalar(0.6);
          else {
            const y = Math.max(-0.12, Math.min(0.15, t.y + 0.34));
            t.y = 0;
            if (t.length() < 0.15) t.set(fwd.x, 0, fwd.z);
            t.setLength(0.62); t.y = y;
          }
          paper.position.copy(eye).add(t);
          paper.lookAt(eye);
          onLuck(luck, holder);
        }
        const k = opened ? 1 - (1 - Math.min(1, (shown - 0.45) / 0.45)) ** 3 : 0, end = 1 - ease((rest - SHOW) / 0.4);
        paper.scale.set(Math.max(0.001, end * (0.35 + 0.65 * k)), Math.max(0.001, k * end), 1);
        paper.visible = opened && end > 0.01;
        if (end <= 0) shown = -1;
      } else paper.visible = false;

      // 手が届くと光る。まだ誰も引いていなければ、ゆっくり明滅して誘う
      boxMat.uniforms.uGlow.value = holder ? 0 : close ? 0.45 : used ? 0 : 0.16 + 0.16 * Math.sin(now * 3);
    },
  };
  reset();
  return o;
};

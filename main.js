import * as THREE from "./lib/three.module.js";
import { U, WATER_Y } from "./common.js";
import { Fireworks, PEONY, RING, WILLOW, HEART, YEAR } from "./fireworks.js";
import { makeLetters, T_COUNT, T_ZERO, T_HNY } from "./letters.js";
import { makeScenery, makeSparkler } from "./scenery.js";
import { makePortal, START_Z } from "./portal.js";
import { makeOmikuji } from "./omikuji.js";
import { FloorFinder } from "./floor.js";
import { Sound } from "./sound.js";

const LOOP = 120; // 1周の秒数
const FPS = 72; // Quest 3Sの描画目標。1フレーム13.9msの余裕を確保する
const params = new URLSearchParams(location.search);
const debug = params.has("debug");
const $ = (id) => document.getElementById(id);

const renderer = new THREE.WebGLRenderer({ antialias: true, stencil: true, powerPreference: "high-performance" });
renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // 色はシェーダーで直接決めるので変換しない
renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
renderer.setSize(innerWidth, innerHeight);
renderer.sortObjects = true;
renderer.info.autoReset = false;
renderer.xr.enabled = true;
renderer.xr.setReferenceSpaceType("local-floor");
renderer.xr.setFramebufferScaleFactor(1.0);
renderer.xr.setFoveation(1);
document.body.prepend(renderer.domElement);

const scene = new THREE.Scene();
const world = new THREE.Group(); // 異世界(お正月の湖)のすべて
scene.add(world);
const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.05, 3500);
camera.rotation.order = "YXZ";
camera.position.set(0, 1.6, 0);
let yaw = 0, pitch = 0.16;

const sound = new Sound();
const fw = new Fireworks(world, (x, y, z, size) => {
  if (playing) sound.playAt(Math.random() < 0.5 ? "boom" : "boom2", x, y, z, 0.5 + size / 28, 0.85 + Math.random() * 0.35);
});
const scenery = makeScenery(world);
const letters = makeLetters(world);
// おみくじの結果に合わせて祝う(0:大吉 1:中吉 2:小吉 3:吉)
const omikuji = makeOmikuji(world, scene, sound, (luck, h) => {
  sound.play("suzu", 0.6);
  h?.src?.gamepad?.hapticActuators?.[0]?.pulse(1, luck ? 120 : 400);
  if (luck == 0) {
    sound.play("taiko", 1); sound.play("taiko", 0.9, 1.15, 0.18); sound.play("bell", 0.6, 1.5, 0.3);
    for (let i = 0; i < 6; i++) launch((i - 2.5) * 0.3, 60, 32 + (i % 2) * 8, i % 2 ? PEONY : WILLOW, i % 2 ? COL.red : COL.gold, COL.gold, 16, 1.1 + i * 0.06);
  } else for (let i = 0; i < [0, 3, 1, 2][luck]; i++) launch(rand(-0.6, 0.6), 60, rand(30, 40), PEONY, pick(COLS), COL.gold, 13, 1.1 + i * 0.2);
});

const portal = makePortal();
scene.add(portal.group);

// 暗転用の全画面幕(暗転中だけ描く)
const fade = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
  uniforms: { uA: { value: 0 } }, transparent: true, depthTest: false, depthWrite: false,
  vertexShader: "void main(){ gl_Position = vec4(position.xy,0.,1.); }",
  fragmentShader: "uniform float uA; void main(){ gl_FragColor = vec4(0.,0.,0.,uA); }",
}));
fade.frustumCulled = false; fade.renderOrder = 99;
scene.add(fade);
let black = 1;

// 準備中の描画を消して、現実だけを見せる幕
const erase = new THREE.Mesh(fade.geometry, new THREE.ShaderMaterial({
  transparent: true, blending: THREE.NoBlending, depthTest: false, depthWrite: false,
  vertexShader: "void main(){ gl_Position = vec4(position.xy,0.,1.); }",
  fragmentShader: "void main(){ gl_FragColor = vec4(0.); }",
}));
erase.frustumCulled = false; erase.renderOrder = 100;
scene.add(erase);

// ---- 花火の番組表 ----
const COL = { gold: [1, 0.72, 0.25], red: [1, 0.2, 0.16], pink: [1, 0.36, 0.66], blue: [0.28, 0.5, 1], green: [0.3, 1, 0.45], purple: [0.72, 0.32, 1], cyan: [0.25, 0.9, 1], white: [1, 0.95, 0.85], orange: [1, 0.48, 0.12] };
const COLS = Object.values(COL);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const rand = (a, b) => a + Math.random() * (b - a);

// 方位(正面0、ラジアン)・距離・高さで打ち上げる
const launch = (az, dist, h, type, c1, c2, size, rise = 1.5) => {
  const x = Math.sin(az) * dist, z = -Math.cos(az) * dist;
  fw.fire(x * 0.96 + rand(-2, 2), WATER_Y, z * 0.96, x, h, z, type, c1, c2, size, rise);
  if (playing && Math.random() < 0.4) sound.playAt("whistle", x, 8, z, 0.25, rand(0.8, 1.2));
};
const launchRandom = () => {
  const behind = Math.random() < 0.22;
  const az = behind ? rand(1.2, 5.1) : rand(-0.95, 0.95), r = Math.random();
  const type = r < 0.52 ? PEONY : r < 0.7 ? RING : r < 0.88 ? WILLOW : HEART;
  const c1 = type == WILLOW ? COL.gold : type == HEART ? COL.pink : pick(COLS);
  launch(az, rand(48, 78), rand(26, 46), type, c1, type == WILLOW ? COL.orange : pick(COLS), rand(11, 18), rand(1.2, 1.9));
};

const cues = [];
const cue = (t, f) => cues.push({ t, f });
const T_START = 2; // 開始時刻。カウントダウンまで5秒
const T_HOLD = T_START + 1; // ARで最初にくぐるまで待つ時刻
cue(T_HOLD + 0.2, () => sound.play("bell", 0.9));
for (let d = T_COUNT; d >= 1; d--) cue(T_ZERO - d, () => { sound.play("taiko", 1, 1); sound.play("bell", 0.3, 2); });
for (let i = 0; i < 6; i++) cue(T_ZERO - 1.5 + i * 0.06, () => { // 0時ちょうどに開くよう先に打ち上げ
  const a = (i - 2.5) * 0.33;
  launch(a, 62, 34 + (i % 2) * 8, i % 2 ? PEONY : WILLOW, i % 2 ? COL.red : COL.gold, i % 2 ? COL.gold : COL.orange, 18, 1.5 - i * 0.06);
});
cue(T_ZERO, () => { sound.play("bell", 0.9, 1.5); sound.play("boom", 1); sound.music(true); });
for (let i = 0; i < 4; i++) cue(T_ZERO + i * 0.16, () => sound.play("taiko", 0.9, 1 + i * 0.08));
for (let i = 0; i < 12; i += 2) cue(T_HNY - 0.5 + i * 0.13, () => launch((i - 5.5) * 0.11, 46, 22 + Math.random() * 5, RING, COLS[i % 9], COL.white, 9, 0.6));
for (let t = 14.5; t < 50; t += 0.85) cue(t, launchRandom);
for (const t of [20, 34, 47]) cue(t, () => launch(rand(-0.2, 0.2), 60, 44, YEAR, COL.white, COL.gold, 17));
for (const t of [27, 41]) for (let i = 0; i < 7; i++) cue(t + i * 0.09, () => launch((i - 3) * 0.27, 66, 30 + Math.abs(i - 3) * 4, WILLOW, COL.gold, COL.orange, 17, 1.5));
for (let t = 52; t < 74; t += 2.4) cue(t, launchRandom);
// 初日の出の瞬間
cue(74, () => sound.play("bell", 0.7));
for (let i = 0; i < 8; i++) cue(74 + i * 0.12, () => launch((i - 3.5) * 0.25, 60, 34 + (i % 2) * 8, i % 2 ? PEONY : RING, i % 2 ? COL.red : COL.white, COL.gold, 14));
for (let t = 79; t < 104; t += 2.1) cue(t, launchRandom);
for (let i = 0; i < 12; i++) cue(104 + i * 0.25, launchRandom);
cue(109, () => sound.music(false, 4));
cues.sort((a, b) => a.t - b.t);

// ---- 時間の進行 ----
let playing = false; // 音あり本編(falseは待ち受け画面)
let T = 13, cueAt = 0, now = 0, sunEl = 0;
const smooth = THREE.MathUtils.smoothstep;
const seek = (t) => { T = t; cueAt = 0; while (cueAt < cues.length && cues[cueAt].t < t) cueAt++; };
const restart = () => { fw.clear(); seek(T_START); black = 1; sound.music(false, 0.3); };

const step = (dt) => {
  now += dt;
  if (!ar || entered || T < T_HOLD) T += dt; // 最初にくぐるまで、カウントダウンは始めない
  while (cueAt < cues.length && cues[cueAt].t <= T) cues[cueAt++].f();
  if (T >= LOOP) seek(playing ? T - LOOP : 11);
  const dawn = smooth(T, 52, 80) * (1 - smooth(T, 110, 119));
  // 太陽は富士山頂から顔を出す
  sunEl = 0.02 + 0.095 * smooth(T, 56, 96);
  U.uTime.value = now; U.uT.value = T; U.uDawn.value = dawn;
  U.uSun.value.set(0, Math.sin(sunEl), -Math.cos(sunEl));
  scenery.stars.visible = dawn < 0.99;
  letters.main.visible = letters.ref.visible = T > T_ZERO - T_COUNT && T < 115.5;
  letters.bulbs.visible = T < 114.5;
  scenery.petals.visible = quality < 3 && T > 10 && T < 115.5;
  fw.update(dt);
  autoFire(dt);
};
const updateFade = (dt) => {
  black = Math.max(0, black - dt / 1.6);
  fade.visible = black > 0;
  fade.material.uniforms.uA.value = black;
};

// ---- 現実と異世界の行き来 ----
let ar = false; // ARで鳥居を使っているか
let inside = true; // 異世界側にいるか
let warm = 0; // AR開始直後、見えない状態で全部描いて準備する残りフレーム数
let entered = false; // 一度でもくぐったか
const worldMats = new Set();
world.traverse((o) => { if (o.material) worldMats.add(o.material); });
const setInside = (v) => {
  inside = v;
  // 現実側では、鳥居の開口部(ステンシル=1)にだけ異世界を描く
  for (const m of worldMats) { m.stencilWrite = !v; m.stencilFunc = THREE.EqualStencilFunc; m.stencilRef = 1; }
  portal.setInside(v);
  for (const h of hands) { h.hold = h.pinch = h.press = false; h.show(); }
  omikuji.reset(); // 箱は湖の物なので、持ったままくぐっても台に戻る
};
const pass = () => {
  setInside(!inside);
  if (inside) { entered = true; sound.enter(); sound.play("bell", 0.35, 2.5); } else sound.leave();
  for (const h of hands) h.src?.gamepad?.hapticActuators?.[0]?.pulse(0.8, 150);
};

// ---- 花火を打つ(トリガー/つまむ/クリック) ----
const v0 = new THREE.Vector3(), v1 = new THREE.Vector3(), q0 = new THREE.Quaternion();
const shootFrom = (o, d, special) => {
  const L = 40;
  const x = o.x + d.x * L, y = Math.max(7, o.y + d.y * L), z = o.z + d.z * L;
  const r = Math.random();
  const type = special ? (r < 0.5 ? HEART : YEAR) : r < 0.55 ? PEONY : r < 0.78 ? RING : WILLOW;
  fw.fire(o.x + d.x * 0.35, o.y + d.y * 0.35, o.z + d.z * 0.35, x, y, z, type, type == WILLOW ? COL.gold : type == HEART ? COL.pink : pick(COLS), pick(COLS), special ? 12 : 9.5, 0.75);
  sound.playAt("whistle", x * 0.2, y * 0.2, z * 0.2, 0.3, 1.4);
};
const hands = [0, 1].map((i) => {
  const c = renderer.xr.getController(i), h = { c, grip: renderer.xr.getControllerGrip(i), src: null, press: false, view: null, close: false, let: false, apart: 0, hold: false, pinch: false, grab: null, from: 0, moving: false, wait: 0, stick: 0 };
  const s = makeSparkler();
  s.visible = false;
  c.add(s); scene.add(c);
  const shoot = (special) => {
    if (!inside || warm > 0) return; // 現実側では打てない
    c.getWorldPosition(v0); c.getWorldQuaternion(q0);
    shootFrom(v0, v1.set(0, 0, -1).applyQuaternion(q0), special);
    h.src?.gamepad?.hapticActuators?.[0]?.pulse(special ? 0.9 : 0.6, special ? 120 : 60);
  };
  h.shoot = shoot;
  h.show = () => { s.visible = inside && h.src?.targetRayMode == "tracked-pointer" && omikuji.holding != h; };
  c.addEventListener("connected", (e) => { h.src = e.data; h.show(); });
  c.addEventListener("disconnected", () => { h.src = null; h.hold = h.pinch = h.press = false; h.show(); });
  c.addEventListener("selectstart", () => {
    h.press = "select";
    if (inside && warm == 0 && (omikuji.holding == h || omikuji.press(h))) return; // 箱を持つときは花火を打たない
    h.hold = inside; h.wait = 0.32; h.pinch = !inside; h.grab = null; shoot(false);
  });
  c.addEventListener("selectend", () => { h.hold = h.pinch = false; if (h.press == "select") h.press = false; });
  c.addEventListener("squeezestart", () => {
    if (inside && warm == 0 && omikuji.holding == h) return;
    h.press = "squeeze";
    if (!(inside && warm == 0 && omikuji.press(h))) shoot(true);
  });
  c.addEventListener("squeezeend", () => { if (h.press == "squeeze") h.press = false; });
  return h;
});
// ---- 床の高さ合わせ(現実側にいるときだけ) ----
const floor = new FloorFinder();
let floorY = 0; // Questの床設定からの補正量
const shiftFloor = (dy) => {
  floorY += dy;
  portal.resetSide();
  renderer.xr.setReferenceSpace(renderer.xr.getReferenceSpace().getOffsetReferenceSpace(new XRRigidTransform({ x: 0, y: dy, z: 0 })));
};
const adjusting = () => ar && !inside && warm == 0 && !recenter;
// つまんだまま(トリガーを引いたまま)手を上下させると、鳥居も同じだけ上下する
let headTop = 0; // 立ったときの頭の高さ(Questの床設定を基準にした値)
const dragFloor = (h) => {
  const o = h.grip.visible ? h.grip : h.c;
  const y = o.matrix.elements[13] + floorY; // 床を動かしても変わらない高さ
  if (h.grab == null) { h.grab = y; h.from = floorY; h.moving = false; return; }
  const d = y - h.grab;
  if (!h.moving) {
    if (Math.abs(d) < 0.03) return; // つまんだだけでは動かさない
    h.moving = true; h.grab += Math.sign(d) * 0.03;
    floor.stop();
    return;
  }
  const dy = h.from + d - floorY;
  if (Math.abs(dy) > 0.002) shiftFloor(dy);
};
const fitFloor = (dt, xrFrame) => {
  if (!adjusting()) return;
  headTop = Math.max(headTop, head.y + floorY);
  const y = floor.update(xrFrame, renderer.xr.getReferenceSpace(), headTop - floorY);
  if (y != null) { shiftFloor(y); return; }
  for (const h of hands) if (h.pinch) { dragFloor(h); return; }
  // スティック上下で1cmずつ
  for (const h of hands) {
    const v = h.src?.gamepad?.axes[3] ?? 0;
    if (Math.abs(v) < 0.6) { h.stick = 0; continue; }
    if ((h.stick -= dt) > 0) continue;
    h.stick = 0.06;
    floor.stop();
    shiftFloor(v < 0 ? 0.01 : -0.01);
    return;
  }
};
// 押しっぱなしで連射
const autoFire = (dt) => {
  for (const h of hands) if (h.hold && (h.wait -= dt) <= 0) { h.wait = 0.32; h.shoot(false); }
};

// ---- 処理落ち監視:遅れが出たら見た目に響きにくい順に軽くする ----
let quality = 0;
const setQuality = (q) => {
  quality = q;
  fw.setQuality(q);
  scenery.petals.geometry.instanceCount = [460, 300, 180, 0][q];
  scenery.toroRef.visible = q < 2;
};
const stat = { frames: 0, miss: 0, winN: 0, winMiss: 0, start: 0, worst: 0, calls: 0, tris: 0, points: 0, cpu: 0 };
const watch = (ms, dtMs) => {
  if (ms - stat.start < 2500) return; // 開始直後は数えない
  const hz = renderer.xr.getSession()?.frameRate || FPS;
  const miss = dtMs > 1500 / hz;
  stat.frames++; stat.winN++;
  if (miss) { stat.miss++; stat.winMiss++; }
  stat.worst = Math.max(stat.worst, dtMs);
  if (stat.winN >= 72) {
    if (stat.winMiss >= 3 && quality < 3) setQuality(quality + 1);
    stat.winN = stat.winMiss = 0;
  }
};

// 頭の中心(両目の中間)
const head = new THREE.Vector3();
const updateHead = () => {
  const cs = renderer.xr.getCamera().cameras;
  if (!cs.length) return;
  head.set(0, 0, 0);
  for (let i = 0; i < cs.length; i++) head.add(v0.setFromMatrixPosition(cs[i].matrixWorld));
  head.divideScalar(cs.length);
};

// ---- 描画ループ(この中ではメモリを確保しない) ----
let drawn = 0; // XRで描き終えたフレーム数
let last = 0, recenter = false, first = false;
const fwd = new THREE.Vector3(), up = new THREE.Vector3();
const frame = (ms, xrFrame) => {
  try { draw(ms, xrFrame); } catch (e) {
    console.error(e);
    if (renderer.xr.isPresenting) abort(renderer.xr.getSession(), "エラーで終了しました: " + e.message);
  }
};
const draw = (ms, xrFrame) => {
  const dtMs = last ? ms - last : 0;
  last = ms;
  const xr = renderer.xr.isPresenting;
  if (xr && recenter && xrFrame) alignToViewer(xrFrame);
  if (xr) {
    const v = renderer.xr.getCamera().cameras[0]?.viewport;
    if (v) U.uPx.value = v.w / 2;
    watch(ms, dtMs);
  } else {
    U.uPx.value = renderer.domElement.height / 2;
    camera.position.set(0, 1.6, 0);
    camera.rotation.set(pitch, yaw + (playing ? 0 : Math.sin(now * 0.13) * 0.12), 0);
  }
  const c0 = debug ? performance.now() : 0;
  const dt = Math.min(dtMs / 1000, 0.1);
  if (warm == 0) step(dt);
  updateFade(dt);
  if (xr && xrFrame) fitFloor(dt, xrFrame);
  if (warm == 0 && (playing || !xr)) {
    if (xr) { camera.getWorldDirection(fwd); omikuji.update(dt, now, head, fwd, hands, xrFrame, renderer.xr.getReferenceSpace(), inside); }
    else omikuji.update(dt, now, camera.position, camera.getWorldDirection(fwd), hands, null, null, true);
  }
  prepare(xr);
  portal.update(head, ar && warm == 0, inside);
  renderer.info.reset();
  renderer.render(scene, camera);
  if (xr && ++drawn == 30) requestRate();
  if (xr && warm == 0) {
    updateHead();
    if (ar && portal.crossed(head)) pass();
  }
  if (debug) {
    const r = renderer.info.render;
    stat.cpu = Math.max(stat.cpu * 0.999, performance.now() - c0);
    if (r.triangles > stat.tris) { stat.calls = r.calls; stat.tris = r.triangles; }
    stat.points = Math.max(stat.points, r.points);
  }
  if (playing) {
    camera.getWorldDirection(fwd);
    camera.getWorldPosition(v0);
    up.set(0, 1, 0);
    sound.listener(v0, fwd, up);
  }
};

// AR開始直後の数フレームは、全部を描いてから消す(くぐった瞬間の引っかかり防止)
const prepare = (xr) => {
  erase.visible = ar && warm > 0;
  if (!erase.visible) { portal.group.visible = ar; return; }
  portal.group.visible = true;
  omikuji.warm();
  fw.main.visible = letters.main.visible = letters.ref.visible = letters.bulbs.visible = scenery.stars.visible = scenery.petals.visible = true;
  if (!xr || recenter) return; // 立ち位置が決まるまで待つ
  if (--warm == 0) { setInside(false); portal.resetSide(); }
};

// 開始時に向いている方向を正面にする。ARの現実側では鳥居の手前、それ以外は桟橋の中心に立つ
const alignToViewer = (f) => {
  const space = renderer.xr.getReferenceSpace(), pose = f.getViewerPose(space);
  if (!pose) return;
  recenter = false;
  portal.resetSide();
  const { position: p, orientation: o } = pose.transform;
  const a = Math.atan2(2 * (o.w * o.y + o.x * o.z), 1 - 2 * (o.y * o.y + o.x * o.x)) / 2;
  const back = ar && (warm > 0 || !inside) ? START_Z : 0;
  const start = first && ar;
  if (first) { first = false; restart(); if (ar) black = 0; }
  renderer.xr.setReferenceSpace(space.getOffsetReferenceSpace(new XRRigidTransform({ x: p.x - Math.sin(a * 2) * back, y: 0, z: p.z - Math.cos(a * 2) * back }, { x: 0, y: Math.sin(a), z: 0, w: Math.cos(a) })));
  if (start) floor.start(renderer.xr.getSession(), renderer.xr.getReferenceSpace());
};

// ---- 入口 ----
const msg = (s) => { $("msg").textContent = s; };
const begin = () => { sound.start(); playing = true; restart(); document.body.classList.add("play"); };
const finish = () => { playing = false; ar = false; warm = 0; floor.stop(); setInside(true); sound.enter(); sound.music(false, 0.3); fw.clear(); seek(13); document.body.classList.remove("play"); };

// 72Hzを頼む。Questでは描画開始前に呼ぶと完了通知が返らず固まるので、描画が始まってから呼び、結果も待たない
const requestRate = () => {
  const s = renderer.xr.getSession();
  if (!s?.supportedFrameRates?.includes(FPS) || s.frameRate == FPS) return;
  try { s.updateTargetFrameRate(FPS)?.catch(() => {}); } catch (e) { console.warn(e); }
};
const abort = (s, text) => { msg(text); s?.end().catch(() => {}); };
let mode = "immersive-ar"; // ARが使えない機器ではVRで直接始める
const enterXR = async () => {
  $("vr").disabled = true;
  sound.start();
  try {
    const s = await navigator.xr.requestSession(mode, { requiredFeatures: ["local-floor"], optionalFeatures: ["hand-tracking", "layers", "hit-test"] });
    let alive = true;
    s.addEventListener("end", () => {
      alive = false;
      $("vr").disabled = false;
      finish();
      last = 0;
      resize();
      if (debug) $("stats").textContent = JSON.stringify({ ...stat, quality, floorY, headTop, hits: floor.hits, hitY: floor.last }, null, 1);
    });
    s.addEventListener("visibilitychange", () => {
      if (s.visibilityState == "hidden") sound.suspend(); else sound.resume();
    });
    Object.assign(stat, { frames: 0, miss: 0, winN: 0, winMiss: 0, worst: 0, calls: 0, tris: 0, points: 0, cpu: 0, start: performance.now() });
    setQuality(0);
    begin();
    ar = mode == "immersive-ar"; warm = ar ? 8 : 0; entered = false;
    recenter = first = true; floorY = headTop = 0;
    last = 0;
    drawn = 0;
    // 描画が始まらないときは、真っ暗のまま放置せず元の画面に戻す
    setTimeout(() => { if (alive && drawn == 0) abort(s, "映像を表示できませんでした。ページを再読み込みしてお試しください。"); }, 8000);
    await renderer.xr.setSession(s);
    // Metaボタン長押しで正面を直したら、鳥居も置き直す
    renderer.xr.getReferenceSpace().addEventListener("reset", () => { recenter = true; });
  } catch (e) {
    console.error(e);
    $("vr").disabled = false;
    if (playing) finish();
    msg("開始できませんでした。もう一度お試しください。");
  }
};
$("vr").onclick = enterXR;
$("screen").onclick = begin;
$("back").onclick = finish;

if (!navigator.xr) {
  $("vr").disabled = true;
  msg(isSecureContext ? "このブラウザはARに対応していません。Quest 3Sのブラウザで開くと、鳥居をくぐって楽しめます。" : "ARにはHTTPSでの接続が必要です。");
} else {
  (async () => {
    let ok = await navigator.xr.isSessionSupported("immersive-ar").catch(() => false);
    if (!ok) {
      ok = await navigator.xr.isSessionSupported("immersive-vr").catch(() => false);
      if (ok) { mode = "immersive-vr"; $("vr").textContent = "VRで見る"; }
    }
    $("vr").disabled = !ok;
    if (!ok) msg("ゴーグルが見つかりません。Quest 3Sのブラウザで開くと、鳥居をくぐって楽しめます。");
  })();
}

const resize = () => {
  if (renderer.xr.isPresenting) return;
  camera.fov = innerWidth < innerHeight ? 95 : 70;
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
};
addEventListener("resize", resize);
resize();

// 画面で見るとき:ドラッグで見回し、クリックで花火
const cv = renderer.domElement;
let drag = null;
cv.addEventListener("pointerdown", (e) => { drag = { x: e.clientX, y: e.clientY, m: 0 }; cv.setPointerCapture(e.pointerId); });
cv.addEventListener("pointermove", (e) => {
  if (!drag) return;
  const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
  drag.x = e.clientX; drag.y = e.clientY; drag.m += Math.abs(dx) + Math.abs(dy);
  yaw += dx * 0.003; pitch = Math.max(-1.2, Math.min(1.4, pitch + dy * 0.003));
});
cv.addEventListener("pointerup", (e) => {
  if (drag && drag.m < 6 && playing) {
    v1.set((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2, 0.5).unproject(camera).sub(camera.position).normalize();
    if (!omikuji.tap(camera.position, v1)) shootFrom(v0.set(camera.position.x, camera.position.y - 0.4, camera.position.z), v1, e.shiftKey);
  }
  drag = null;
});
cv.addEventListener("pointercancel", () => { drag = null; });
document.addEventListener("visibilitychange", () => {
  if (renderer.xr.isPresenting) return; // VR中はセッション側のイベントで扱う
  if (document.hidden) sound.suspend(); else if (playing) sound.resume();
});

setInside(true);
erase.visible = portal.group.visible = false;

// 全シェーダーを先に準備して、本編中の引っかかりを防ぐ
await renderer.compileAsync(scene, camera);

if (params.has("t")) { // 確認用:指定した時刻で止める
  const t = Number(params.get("t"));
  yaw = Number(params.get("yaw") ?? 0); pitch = Number(params.get("pitch") ?? 0.16);
  camera.rotation.set(pitch, yaw, 0);
  document.body.classList.add("play");
  seek(Math.max(0, t - 6)); now = T;
  U.uPx.value = renderer.domElement.height / 2;
  while (T < t) { step(1 / 60); }
  black = 0; fade.visible = false;
  renderer.info.reset();
  renderer.render(scene, camera);
  window.info = { ...renderer.info.render };
} else {
  seek(13);
  renderer.setAnimationLoop(frame);
}
if (debug) window.app = { stat, get T() { return T; }, seek, get quality() { return quality; }, get inside() { return inside; }, set inside(v) { setInside(v); }, get warm() { return warm; }, get floorY() { return floorY; }, get headTop() { return headTop; }, head, hands, omikuji, camera, renderer };
document.body.classList.add("ready");

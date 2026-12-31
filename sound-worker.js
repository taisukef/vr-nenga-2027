// 効果音とBGMをすべて計算で作る(メインスレッドを止めないようWorkerで実行)
const SR = 32000, TAU = Math.PI * 2;
let seed = 2027;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) | 0) >>> 0) / 4294967296;
const noise = () => rnd() * 2 - 1;
const make = (sec, f) => { const a = new Float32Array(Math.floor(sec * SR)); f(a); return a; };
const normalize = (a, peak) => { let m = 0; for (const v of a) m = Math.max(m, Math.abs(v)); for (let i = 0; i < a.length; i++) a[i] *= peak / m; return a; };

// 除夜の鐘
const bell = () => normalize(make(8, (a) => {
  const ps = [[82, 1, 0.35], [83.1, 0.8, 0.4], [164, 0.6, 0.6], [207, 0.7, 0.8], [247, 0.45, 1.1], [331, 0.4, 1.5], [452, 0.3, 2.3], [597, 0.2, 3.5], [811, 0.13, 5]];
  for (let i = 0; i < a.length; i++) { const t = i / SR; let v = 0; for (const [f, g, d] of ps) v += Math.sin(TAU * f * t) * g * Math.exp(-t * d); a[i] = v * Math.min(1, t * 300) * Math.min(1, (8 - t) * 2) + noise() * Math.exp(-t * 60) * 0.5; }
}), 0.9);

// 花火の「ドン」+パチパチ
const boom = (crackle) => normalize(make(2.6, (a) => {
  let lp = 0, lp2 = 0, ck = 0;
  for (let i = 0; i < a.length; i++) {
    const t = i / SR, n = noise(), c = 0.03 + 0.22 * Math.exp(-t * 14);
    lp += (n - lp) * c; lp2 += (lp - lp2) * c;
    if (rnd() < 0.0035) ck = rnd();
    ck *= 0.985;
    const ce = t > 0.45 ? Math.exp(-(t - 0.45) * 1.9) * Math.min(1, (t - 0.45) * 5) : 0;
    a[i] = lp2 * 3.4 * Math.exp(-t * 2.8) + Math.sin(TAU * (42 * t + 6 * (1 - Math.exp(-t * 9)))) * 1.1 * Math.exp(-t * 4.5) + n * ck * ce * crackle;
  }
}), 0.95);

const whistle = () => normalize(make(1.1, (a) => {
  let ph = 0;
  for (let i = 0; i < a.length; i++) { const t = i / SR / 1.1; ph += (TAU * (700 + 1500 * t + 40 * Math.sin(t * 90))) / SR; a[i] = (Math.sin(ph) + noise() * 0.25) * Math.sin(Math.PI * t) ** 1.2; }
}), 0.6);

const taikoAt = (t) => Math.sin(TAU * (64 * t + 3.2 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 6.5) + noise() * Math.exp(-t * 90) * 0.35;
const taiko = () => normalize(make(1, (a) => { for (let i = 0; i < a.length; i++) a[i] = taikoAt(i / SR); }), 0.95);

// おみくじの箱の中で棒が当たる「カラッ」
const rattle = () => normalize(make(0.32, (a) => {
  for (const [at, f, g] of [[0, 1150, 1], [0.045, 1420, 0.6], [0.08, 980, 0.75], [0.135, 1300, 0.35], [0.19, 1100, 0.2]])
    for (let i = Math.floor(at * SR); i < a.length; i++) { const t = i / SR - at; a[i] += g * (Math.sin(TAU * f * t) * Math.exp(-t * 95) + Math.sin(TAU * f * 2.63 * t) * 0.5 * Math.exp(-t * 150) + noise() * 0.5 * Math.exp(-t * 420)); }
}), 0.7);

// 結果の紙が開くときの鈴
const suzu = () => normalize(make(1.6, (a) => {
  [0, 0.11, 0.2, 0.27, 0.33].forEach((at, k) => {
    for (let i = Math.floor(at * SR); i < a.length; i++) { const t = i / SR - at; let v = 0; for (const f of [2637, 3951, 5274, 6710]) v += Math.sin(TAU * f * (1 + k * 0.004) * t); a[i] += v * Math.exp(-t * 5.5) * Math.min(1, t * 900); }
  });
  for (let i = 0; i < SR * 0.1; i++) a[a.length - 1 - i] *= i / (SR * 0.1);
}), 0.5);

// 琴と笛のBGM(オリジナル、ヨナ抜き音階、16小節で継ぎ目なくループ)
const bgm = () => {
  const beat = 0.58, bars = 16, len = Math.floor(beat * 4 * bars * SR);
  const L = new Float32Array(len), R = new Float32Array(len);
  const hz = (m) => 440 * 2 ** ((m - 69) / 12);
  const mix = (at, src, g, pan) => {
    let p = Math.floor(at * beat * SR) % len;
    const l = g * Math.cos((pan + 1) * 0.785), r = g * Math.sin((pan + 1) * 0.785);
    for (let i = 0; i < src.length; i++) { L[p] += src[i] * l; R[p] += src[i] * r; if (++p == len) p = 0; }
  };
  const kotoCache = {};
  const koto = (m) => kotoCache[m] ??= make(2.4, (a) => { // Karplus-Strong
    const d = SR / hz(m) - 0.5, n = Math.floor(d), fr = d - n, buf = new Float32Array(n + 2);
    let prev = 0;
    for (let i = 0; i < buf.length; i++) buf[i] = prev = prev * 0.35 + noise() * 0.65;
    const dc = buf.reduce((p, v) => p + v) / buf.length; // 直流分を除く
    for (let i = 0; i < buf.length; i++) buf[i] -= dc;
    for (let i = 0; i < a.length; i++) {
      const x = i - n;
      const s0 = x >= 0 ? a[x] : buf[i], s1 = x >= 1 ? a[x - 1] : i ? buf[i - 1] : 0, s2 = x >= 2 ? a[x - 2] : 0;
      const u = s0 * (1 - fr) + s1 * fr, v = s1 * (1 - fr) + s2 * fr;
      a[i] = x >= 0 ? (u * 0.5 + v * 0.5) * 0.9975 : s0;
    }
    const f = SR * 0.2; for (let i = 0; i < f; i++) a[a.length - 1 - i] *= i / f;
  });
  const flute = (m, beats) => make(beats * beat + 0.25, (a) => {
    let ph = 0, lp = 0; const T = a.length / SR;
    for (let i = 0; i < a.length; i++) {
      const t = i / SR, vib = 1 + 0.006 * Math.sin(TAU * 5.2 * t) * Math.min(1, t * 1.6) - 0.03 * Math.exp(-t * 22);
      ph += (TAU * hz(m) * vib) / SR; lp += (noise() - lp) * 0.25;
      const e = Math.min(1, t * 14) * Math.min(1, (T - t) * 5);
      a[i] = (Math.sin(ph) + 0.28 * Math.sin(ph * 2) + 0.1 * Math.sin(ph * 3) + lp * 0.16) * e;
    }
  });
  // 和音(小節ごと)の分散和音
  const ch = { D: [50, 57, 62, 66, 69, 74], B: [47, 54, 62, 66, 71, 74], G: [43, 55, 62, 67, 71, 74], A: [45, 57, 64, 69, 73, 76], E: [52, 59, 64, 67, 71, 76] };
  const prog = "DDBAGDEADBGAGDAD";
  const pat = [0, 2, 3, 4, 5, 4, 3, 2];
  [...prog].forEach((c, b) => pat.forEach((k, i) => mix(b * 4 + i * 0.5, koto(ch[c][k]), i % 4 ? 0.2 : 0.3, -0.4 + k * 0.16)));
  // 旋律 [拍, 音, 長さ]
  const mel = [
    [0, 74, 1.5], [1.5, 76, 0.5], [2, 78, 2], [4, 81, 1.5], [5.5, 78, 0.5], [6, 76, 1], [7, 74, 1],
    [8, 71, 1.5], [9.5, 74, 0.5], [10, 78, 1.5], [11.5, 76, 0.5], [12, 76, 3],
    [16, 74, 1], [17, 71, 1], [18, 74, 1], [19, 76, 1], [20, 78, 1.5], [21.5, 76, 0.5], [22, 74, 2],
    [24, 76, 1], [25, 78, 0.5], [25.5, 76, 0.5], [26, 71, 2], [28, 73, 1], [29, 76, 2.5],
    [32, 81, 1.5], [33.5, 83, 0.5], [34, 81, 1], [35, 78, 1], [36, 78, 1.5], [37.5, 76, 0.5], [38, 74, 2],
    [40, 74, 0.5], [40.5, 76, 0.5], [41, 78, 1], [42, 83, 1.5], [43.5, 81, 0.5], [44, 81, 3],
    [48, 83, 1.5], [49.5, 81, 0.5], [50, 78, 1], [51, 76, 1], [52, 78, 1], [53, 81, 1], [54, 74, 2],
    [56, 76, 1], [57, 78, 0.5], [57.5, 76, 0.5], [58, 73, 1], [59, 76, 1], [60, 74, 3.5],
  ];
  for (const [t, m, l] of mel) { const f = flute(m, l); mix(t, f, 0.13, 0.15); mix(t + 0.62, f, 0.035, -0.6); if (l >= 1) mix(t, koto(m), 0.24, 0.35); }
  // 琴のグリッサンド
  for (const b of [30, 62]) [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86].forEach((m, i) => mix(b + 0.5 + i * 0.125, koto(m), 0.17, -0.5 + i * 0.1));
  const tk = make(1, (a) => { for (let i = 0; i < a.length; i++) a[i] = taikoAt(i / SR); });
  const suzu = make(0.35, (a) => { for (let i = 0; i < a.length; i++) { const t = i / SR; a[i] = (Math.sin(TAU * 5230 * t) + Math.sin(TAU * 6710 * t) + Math.sin(TAU * 7980 * t) + noise()) * 0.25 * Math.exp(-t * 14); } });
  for (let b = 0; b < bars; b++) {
    for (const [t, g] of [[0, 0.55], [1.5, 0.25], [2, 0.42], [3, 0.25], [3.5, b % 4 == 3 ? 0.42 : 0]]) if (g) mix(b * 4 + t, tk, g, 0);
    for (let i = 0; i < 4; i++) mix(b * 4 + i, suzu, i % 2 ? 0.16 : 0.07, 0.5);
  }
  let m = 0; for (let i = 0; i < len; i++) m = Math.max(m, Math.abs(L[i]), Math.abs(R[i]));
  for (let i = 0; i < len; i++) { L[i] *= 0.85 / m; R[i] *= 0.85 / m; }
  return [L, R];
};

for (const [name, f] of Object.entries({ bell: () => [bell()], boom: () => [boom(0.5)], boom2: () => [boom(1.3)], whistle: () => [whistle()], taiko: () => [taiko()], rattle: () => [rattle()], suzu: () => [suzu()], bgm })) {
  const ch = f();
  postMessage({ name, ch, sr: SR }, ch.map((c) => c.buffer));
}
postMessage({ name: "done" });

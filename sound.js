// 音の再生。波形は sound-worker.js が起動時に作っておく。
export class Sound {
  constructor() {
    this.raw = {};
    this.buf = {};
    this.ctx = null;
    this.voices = 0;
    this.wantMusic = false;
    const w = new Worker("./sound-worker.js");
    this.ready = new Promise((resolve) => {
      w.onmessage = ({ data }) => {
        if (data.name == "done") { w.terminate(); resolve(); return; }
        this.raw[data.name] = data;
        if (this.ctx) this.toBuffer(data);
      };
      w.onerror = () => resolve(); // 音が作れなくても映像は動かす
    });
  }
  toBuffer({ name, ch, sr }) {
    const b = this.ctx.createBuffer(ch.length, ch[0].length, sr);
    ch.forEach((c, i) => b.copyToChannel(c, i));
    this.buf[name] = b;
    delete this.raw[name];
    if (name == "bgm" && this.wantMusic) this.music(true);
  }
  // ユーザー操作の中で呼ぶこと
  start() {
    if (this.ctx) { this.ctx.resume(); return; }
    const c = (this.ctx = new AudioContext());
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14; comp.ratio.value = 6;
    this.master = c.createGain();
    comp.connect(this.master).connect(c.destination);
    this.out = c.createGain(); this.out.gain.value = 0.9; this.out.connect(comp);
    this.mus = c.createGain(); this.mus.gain.value = 0; this.mus.connect(comp);
    for (const k in this.raw) this.toBuffer(this.raw[k]);
  }
  // 世界を出入りするときの全体音量。現実側では鳥居の奥から小さく聞こえる
  enter() {
    if (!this.ctx) return;
    this.ctx.resume();
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(1, t, 0.15);
  }
  leave() {
    if (!this.ctx) return;
    const g = this.master.gain, t = this.ctx.currentTime;
    g.cancelScheduledValues(t); g.setTargetAtTime(0.22, t, 0.25);
  }
  suspend() { this.ctx?.suspend(); }
  resume() { this.ctx?.resume(); }
  play(name, vol, rate = 1, delay = 0) {
    if (!this.buf[name]) return;
    const s = this.ctx.createBufferSource(), g = this.ctx.createGain();
    s.buffer = this.buf[name]; s.playbackRate.value = rate; g.gain.value = vol;
    s.connect(g).connect(this.out);
    s.start(this.ctx.currentTime + delay);
  }
  // 立体音響。遠いほど遅れて届く
  playAt(name, x, y, z, vol, rate = 1) {
    if (!this.buf[name] || this.voices >= 9) return;
    const c = this.ctx, s = c.createBufferSource(), p = c.createPanner(), g = c.createGain();
    p.panningModel = "HRTF"; p.distanceModel = "inverse"; p.refDistance = 25; p.rolloffFactor = 0.7;
    p.positionX.value = x; p.positionY.value = y; p.positionZ.value = z;
    s.buffer = this.buf[name]; s.playbackRate.value = rate; g.gain.value = vol;
    s.connect(g).connect(p).connect(this.out);
    this.voices++;
    s.onended = () => { this.voices--; p.disconnect(); };
    s.start(c.currentTime + Math.hypot(x, y, z) / 340);
  }
  music(on, fade = 1.5) {
    this.wantMusic = on;
    if (!this.ctx) return;
    const g = this.mus.gain, t = this.ctx.currentTime;
    if (on && !this.src && this.buf.bgm) {
      this.src = this.ctx.createBufferSource();
      this.src.buffer = this.buf.bgm; this.src.loop = true;
      this.src.connect(this.mus); this.src.start();
    }
    g.cancelScheduledValues(t);
    g.setTargetAtTime(on ? 0.5 : 0, t, fade / 3);
    if (!on && this.src) { this.src.stop(t + fade * 2); this.src = null; }
  }
  listener(p, f, u) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z;
      l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z;
      l.upX.value = u.x; l.upY.value = u.y; l.upZ.value = u.z;
    } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, u.x, u.y, u.z); }
  }
}

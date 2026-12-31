import { PORTAL_Z } from "./portal.js";

// 現実の床の高さを測る。Questの床設定が大きくずれていても、鳥居が床に立つようにする。
// 1) 鳥居の位置で真下へ 2) 見ている先へ、の2本の光線で水平な面を探し、安定した値だけを採用する。
const NEED = 14; // 採用に必要な測定数
const BELOW = 0.95; // 頭からこれ以上低い面だけを床とみなす(机や椅子を除く)[m]

export class FloorFinder {
  constructor() { this.sources = []; this.ys = []; this.run = 0; this.hits = 0; this.last = null; this.found = false; }
  async start(session, space) {
    this.stop();
    this.hits = 0; this.last = null; this.found = false;
    if (!session.requestHitTestSource) return;
    const run = this.run;
    const add = async (make) => {
      try {
        const src = await make();
        if (run == this.run) this.sources.push(src); else src.cancel();
      } catch (e) { console.warn("hit-test:", e.message); } // 使えなければ手動で合わせる
    };
    await Promise.all([
      add(() => session.requestHitTestSource({ space, offsetRay: new XRRay({ x: 0, y: 1.8, z: PORTAL_Z }, { x: 0, y: -1, z: 0 }) })),
      add(async () => session.requestHitTestSource({ space: await session.requestReferenceSpace("viewer") })),
    ]);
  }
  stop() {
    this.run++;
    for (const s of this.sources) { try { s.cancel(); } catch { /* 終了済み */ } }
    this.sources.length = this.ys.length = 0;
  }
  // 床が見つかったら、今の床からの差を返す。その後も、より低い面が見つかれば直す(ソファなどの誤認対策)
  update(frame, space, headTop) {
    for (const s of this.sources) {
      let m;
      try { m = frame.getHitTestResults(s)[0]?.getPose(space)?.transform.matrix; }
      catch (e) { console.warn("hit-test:", e.message); this.stop(); return null; } // 測定だけやめてARは続ける
      if (!m) continue;
      this.hits++; this.last = m[13];
      if (m[5] < 0.95 || headTop - m[13] < BELOW || Math.hypot(m[12], m[14] - PORTAL_Z) > 3) continue;
      this.ys.push(m[13]);
    }
    if (this.ys.length < NEED) return null;
    const a = this.ys.slice(-NEED).sort((p, q) => p - q), y = a[NEED >> 1];
    if (a[NEED - 3] - a[2] > 0.03) { this.ys = this.ys.slice(-NEED + 1); return null; } // まだばらついている
    this.ys.length = 0;
    if (this.found && y > -0.03) return null;
    this.found = true;
    return y;
  }
}

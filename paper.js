// 말풍선 종이. 삼각형 조각으로 나눈 뒤 여러 방향에서 손으로 쥐듯 눌러 공으로 구긴다.
// 좌표 단위는 화면 픽셀이고 x는 오른쪽, y는 위쪽, z는 보는 사람 쪽이 +다.
const Paper = (() => {
  const CORNER = 22, TAIL = 24;
  const SQUEEZE = [[0, 0.46], [0.5, 0.42], [0.98, 0.38], [1.4, 0.36]]; // 쥐는 순간들 [시작, 길이] (초)
  const LENGTH = 1.86; // 다 구겨질 때까지 걸리는 시간(초)

  const tail = w => [w - 82, w - 42, w - 46]; // 꼬리가 시작하는 x, 끝나는 x, 뾰족한 끝의 x

  // 화면의 말풍선(SVG)과 구겨질 종이가 똑같은 모양이 되도록 경로를 여기서만 만든다.
  function bubblePath(w, h) {
    const r = CORNER, [a, tip, b] = tail(w), arc = (x, y) => `A${r} ${r} 0 0 1 ${x} ${y}`;
    return `M${r} 0H${w - r}${arc(w, r)}V${h - r}${arc(w - r, h)}H${b}L${tip} ${h + TAIL}L${a} ${h}H${r}${arc(0, h - r)}V${r}${arc(r, 0)}Z`;
  }

  // 같은 모양을 점으로 늘어놓은 것
  function outline(w, h, step) {
    const r = CORNER, [a, tip, b] = tail(w), p = [];
    const line = (x0, y0, x1, y1) => {
      const n = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0) / step));
      for (let i = 0; i < n; i++) p.push([x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n]);
    };
    const arc = (cx, cy, quarter) => {
      for (let i = 0; i < 5; i++) {
        const t = (quarter + i / 5) * Math.PI / 2;
        p.push([cx + r * Math.cos(t), cy + r * Math.sin(t)]);
      }
    };
    line(r, 0, w - r, 0); arc(w - r, r, 3);
    line(w, r, w, h - r); arc(w - r, h - r, 0);
    line(w - r, h, b, h); line(b, h, tip, h + TAIL); line(tip, h + TAIL, a, h); line(a, h, r, h);
    arc(r, h - r, 1); line(0, h - r, 0, r); arc(r, r, 2);
    return p;
  }

  function inside(poly, x, y) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const [xi, yi] = poly[i], [xj, yj] = poly[j];
      if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) hit = !hit;
    }
    return hit;
  }

  // 부드럽게 변하는 임의의 값(0~1)
  function makeNoise(rnd) {
    const waves = Array.from({ length: 6 }, () => {
      const a = rnd() * Math.PI * 2, f = 0.5 + rnd();
      return [Math.cos(a) * f, Math.sin(a) * f, rnd() * Math.PI * 2];
    });
    return (x, y) => 0.5 + waves.reduce((s, [a, b, c]) => s + Math.sin(a * x + b * y + c), 0) / 8;
  }

  // 점들을 삼각형으로 잇는다(들로네 삼각분할).
  function triangulate(pts) {
    const n = pts.length, p = pts.concat([[-9e4, -9e4], [9e4, -9e4], [0, 9e4]]);
    const make = (a, b, c) => {
      const [ax, ay] = p[a], bx = p[b][0] - ax, by = p[b][1] - ay, cx = p[c][0] - ax, cy = p[c][1] - ay;
      const d = 2 * (bx * cy - by * cx), bb = bx * bx + by * by, cc = cx * cx + cy * cy;
      const ux = (cy * bb - by * cc) / d, uy = (bx * cc - cx * bb) / d;
      return { v: [a, b, c], x: ax + ux, y: ay + uy, r: ux * ux + uy * uy };
    };
    let tris = [make(n, n + 1, n + 2)];
    for (let i = 0; i < n; i++) {
      const rim = new Map(), keep = [];
      for (const t of tris) {
        const dx = p[i][0] - t.x, dy = p[i][1] - t.y;
        if (dx * dx + dy * dy >= t.r) { keep.push(t); continue; }
        for (let k = 0; k < 3; k++) {
          const a = t.v[k], b = t.v[(k + 1) % 3], back = b + "," + a;
          if (rim.has(back)) rim.delete(back); else rim.set(a + "," + b, [a, b]);
        }
      }
      for (const [a, b] of rim.values()) keep.push(make(a, b, i));
      tris = keep;
    }
    return tris.map(t => t.v).filter(v => v.every(i => i < n));
  }

  const unit = v => { const l = Math.hypot(...v); return v.map(x => x / l); };
  const ease = t => t <= 0 ? 0 : t >= 1 ? 1 : 1 - Math.pow(1 - t, 2.2) * (1 + 1.2 * t);

  class Sheet {
    constructor(w, h, rnd = Math.random) {
      this.t = 0;
      const area = w * h, cell = Math.sqrt(area / 330);
      this.ballSize = Math.sqrt(area) * 0.156;

      // 접힌 면의 크기가 제각각이어야 진짜 종이처럼 보인다.
      const noise = makeNoise(rnd), edge = outline(w, h, cell), pts = edge.slice();
      for (let miss = 0; miss < 260;) {
        const x = rnd() * w, y = rnd() * (h + TAIL);
        const r = cell * (0.62 + 0.8 * noise(x / 34, y / 34));
        if (pts.some(q => (q[0] - x) ** 2 + (q[1] - y) ** 2 < r * r)) { miss++; continue; }
        if (inside(edge, x, y)) pts.push([x, y]);
      }

      const n = this.n = pts.length;
      this.p = new Float32Array(n * 3);  // 지금 위치
      this.q = new Float32Array(n * 3);  // 직전 위치
      this.uv = new Float32Array(n * 2);
      this.lift = new Float32Array(n);   // 처음에 종이가 우는 방향
      const wave = makeNoise(rnd), fine = makeNoise(rnd);
      pts.forEach(([x, y], i) => {
        this.p[i * 3] = this.q[i * 3] = x - w / 2;
        this.p[i * 3 + 1] = this.q[i * 3 + 1] = h / 2 - y;
        this.uv[i * 2] = x / w; this.uv[i * 2 + 1] = y / (h + TAIL);
        this.lift[i] = (wave(x / 30, y / 30) - 0.5) * 2 + (fine(x / 13, y / 13) - 0.5) * 0.9;
      });

      this.tris = triangulate(pts).filter(([a, b, c]) => {
        const flat = Math.abs((pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]));
        return flat > 0.5 && inside(edge, (pts[a][0] + pts[b][0] + pts[c][0]) / 3, (pts[a][1] + pts[b][1] + pts[c][1]) / 3);
      }).map(([a, b, c]) => {
        // 글자가 있는 앞면이 보는 사람 쪽을 향하게 순서를 맞춘다.
        const area2 = (pts[b][0] - pts[a][0]) * (pts[c][1] - pts[a][1]) - (pts[b][1] - pts[a][1]) * (pts[c][0] - pts[a][0]);
        return area2 < 0 ? [a, b, c] : [a, c, b];
      });

      // 길이가 변하지 않는 변과, 접히는 변 맞은편의 두 점
      const seen = new Map(), links = [], folds = [];
      const far = (a, b) => Math.hypot(pts[a][0] - pts[b][0], pts[a][1] - pts[b][1]);
      this.tris.forEach(t => t.forEach((a, k) => {
        const b = t[(k + 1) % 3], other = t[(k + 2) % 3], key = a < b ? a * n + b : b * n + a;
        if (seen.has(key)) folds.push([seen.get(key), other, far(seen.get(key), other)]);
        else { seen.set(key, other); links.push([a, b, far(a, b)]); }
      }));
      for (let i = links.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [links[i], links[j]] = [links[j], links[i]]; }
      this.links = links; this.folds = folds;
      this.near = new Set(links.flatMap(([a, b]) => [a * n + b, b * n + a]));

      this.around = Array.from({ length: n }, () => []); // 점마다 맞닿은 삼각형
      this.tris.forEach((t, i) => t.forEach(v => this.around[v].push(i)));
      this.face = new Float32Array(this.tris.length * 3);
      this.data = new Float32Array(this.tris.length * 27);

      // 누르는 방향들. 처음 두 방향(가로, 세로)을 번갈아 세게 쥔다.
      const a = (rnd() - 0.5) * 1.1, c = Math.cos(a), s = Math.sin(a), d = Math.SQRT1_2;
      const dirs = [[c, s, 0.15], [-s, c, -0.2], [(c - s) * d, (s + c) * d, 0.3], [(c + s) * d, (s - c) * d, -0.3], [0, 0, 1],
        [0.6 * c, 0.6 * s, 0.8], [-0.6 * s, 0.6 * c, 0.8], [-0.6 * c, -0.6 * s, 0.8], [0.6 * s, -0.6 * c, 0.8]];
      const share = [[0.42, 0.13, 0.25, 0.2], [0.12, 0.43, 0.25, 0.2]];
      this.press = dirs.map((v, k) => {
        const dir = unit(v);
        let reach = 0;
        for (let i = 0; i < n; i++) reach = Math.max(reach, Math.abs(this.p[i * 3] * dir[0] + this.p[i * 3 + 1] * dir[1]));
        return { dir, from: reach + 60 * dir[2] * dir[2], to: this.ballSize * (0.88 + 0.26 * rnd()), share: share[k] || [0.24, 0.27, 0.27, 0.22], at: 0 };
      });
    }

    get done() { return this.t >= LENGTH; }
    get progress() { return Math.min(1, this.t / LENGTH); }

    // 지금 얼마나 세게 쥐고 있는지(0~1). 소리와 진동에 쓴다.
    static grip(t) { return SQUEEZE.reduce((m, [at, len]) => t > at && t < at + len ? Math.max(m, Math.sin((t - at) / len * Math.PI)) : m, 0); }

    step(dt) {
      this.t += dt;
      const { p, q, n, links, folds, press, lift } = this, t = this.t;
      const push = 260 * dt * dt * 60 * Math.max(0, 1 - t / 0.55);
      for (let i = 0; i < n * 3; i++) {
        const v = (p[i] - q[i]) * 0.84;
        q[i] = p[i];
        p[i] += v + (i % 3 === 2 ? lift[(i - 2) / 3] * push : 0);
      }
      for (const s of press) {
        const done = s.share.reduce((sum, w, j) => sum + w * ease((t - SQUEEZE[j][0]) / SQUEEZE[j][1]), 0);
        s.at = s.from * Math.pow(s.to / s.from, done);
      }
      const stiff = 0.16 * Math.max(0.06, 1 - t / 1.1); // 처음에는 크게 접히고 갈수록 잘게 접힌다.
      for (let round = 0; round < 12; round++) {
        for (const [a, b, len] of links) this.pull(a, b, len, 0.5);
        for (const [a, b, len] of folds) {
          const i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2];
          const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6;
          const k = (d < len * 0.36 ? 0.3 : stiff * 0.5) * (len - d) / d;
          if (d < len) { p[i] -= dx * k; p[i + 1] -= dy * k; p[i + 2] -= dz * k; p[j] += dx * k; p[j + 1] += dy * k; p[j + 2] += dz * k; }
        }
        for (const { dir: [x, y, z], at } of press) {
          for (let i = 0; i < n * 3; i += 3) {
            const d = p[i] * x + p[i + 1] * y + p[i + 2] * z, over = d > at ? d - at : d < -at ? d + at : 0;
            if (over) { p[i] -= x * over * 0.8; p[i + 1] -= y * over * 0.8; p[i + 2] -= z * over * 0.8; }
          }
        }
      }
      this.keepApart(this.ballSize * 0.2);
    }

    pull(a, b, len, k) {
      const p = this.p, i = a * 3, j = b * 3, dx = p[j] - p[i], dy = p[j + 1] - p[i + 1], dz = p[j + 2] - p[i + 2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1e-6, m = k * (d - len) / d;
      p[i] += dx * m; p[i + 1] += dy * m; p[i + 2] += dz * m;
      p[j] -= dx * m; p[j + 1] -= dy * m; p[j + 2] -= dz * m;
    }

    // 종이끼리 한 점으로 겹치지 않고 부피가 남게 한다.
    keepApart(gap) {
      const { p, n, near } = this;
      for (let a = 0; a < n; a++) for (let b = a + 1; b < n; b++) {
        const dx = p[b * 3] - p[a * 3]; if (dx > gap || dx < -gap) continue;
        const dy = p[b * 3 + 1] - p[a * 3 + 1]; if (dy > gap || dy < -gap) continue;
        const dz = p[b * 3 + 2] - p[a * 3 + 2], d2 = dx * dx + dy * dy + dz * dz;
        if (d2 < gap * gap && d2 > 1e-6 && !near.has(a * n + b)) this.pull(a, b, gap, 0.35);
      }
    }

    // 그리기용 배열: 위치 3, 법선 3, 글자 좌표 2, 구석진 정도 1
    mesh() {
      const { p, uv, tris, face, around, data, progress } = this;
      tris.forEach(([a, b, c], i) => {
        const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
        const bx = p[b * 3] - ax, by = p[b * 3 + 1] - ay, bz = p[b * 3 + 2] - az;
        const cx = p[c * 3] - ax, cy = p[c * 3 + 1] - ay, cz = p[c * 3 + 2] - az;
        const x = by * cz - bz * cy, y = bz * cx - bx * cz, z = bx * cy - by * cx, l = Math.hypot(x, y, z) || 1;
        face[i * 3] = x / l; face[i * 3 + 1] = y / l; face[i * 3 + 2] = z / l;
      });
      const deep = Math.min(1, progress * 1.6), size = Math.max(...this.press.map(s => s.at)) * 0.95;
      let o = 0;
      tris.forEach((t, i) => {
        const fx = face[i * 3], fy = face[i * 3 + 1], fz = face[i * 3 + 2];
        for (const v of t) {
          // 완만하게 이어진 면끼리만 법선을 섞어서, 접힌 곳은 날카롭게 남긴다.
          let x = 0, y = 0, z = 0;
          for (const k of around[v]) {
            const dot = face[k * 3] * fx + face[k * 3 + 1] * fy + face[k * 3 + 2] * fz;
            if (dot > 0.86) { x += face[k * 3]; y += face[k * 3 + 1]; z += face[k * 3 + 2]; }
          }
          const l = Math.hypot(x, y, z) || 1, r = Math.hypot(p[v * 3], p[v * 3 + 1], p[v * 3 + 2]) / size;
          const open = Math.min(1, Math.max(0, (r - 0.25) / 0.7));
          data.set([p[v * 3], p[v * 3 + 1], p[v * 3 + 2], x / l, y / l, z / l, uv[v * 2], uv[v * 2 + 1], 1 - deep * (1 - open) * 0.85], o);
          o += 9;
        }
      });
      return data;
    }

    // 지금 종이가 차지하는 가로, 세로 절반 크기(그림자용)
    span() {
      let x = 0, y = 0;
      for (let i = 0; i < this.n * 3; i += 3) { x = Math.max(x, Math.abs(this.p[i])); y = Math.max(y, Math.abs(this.p[i + 1])); }
      return [x, y];
    }

    // 다 구긴 뒤의 반지름(바깥쪽 점들 기준)
    radius() {
      const d = Array.from({ length: this.n }, (_, i) => Math.hypot(this.p[i * 3], this.p[i * 3 + 1], this.p[i * 3 + 2])).sort((a, b) => a - b);
      return d[Math.floor(this.n * 0.88)];
    }
  }

  return { Sheet, bubblePath, TAIL, LENGTH };
})();

if (typeof module !== "undefined") module.exports = Paper;

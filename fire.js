// 불과 연기, 불티.
const Fire = (() => {
  // 뜨거운 공기가 떠오르며 소용돌이치는 흐름을 작은 칸으로 나눠 계산한다.
  class Flame {
    constructor(can) {
      this.nx = 72; this.ny = 116; this.cell = can.r1 / 13;
      this.box = [-this.nx * this.cell / 2, -this.cell * 2, this.nx * this.cell, this.ny * this.cell]; // 왼쪽, 아래, 너비, 높이(px)
      const n = this.nx * this.ny, make = () => new Float32Array(n);
      this.u = make(); this.v = make();       // 흐름(칸/초)
      this.heat = make(); this.smoke = make();
      this.press = make(); this.div = make(); this.curl = make(); this.a = make(); this.b = make();
      this.pixels = new Uint8Array(n * 2);
      this.time = 0;
    }

    // (x, y) 둘레 반지름 r 안을 뜨겁게 한다.
    add(x, y, r, heat, smoke = 0) {
      const { nx, ny, cell, box } = this, cx = (x - box[0]) / cell, cy = (y - box[1]) / cell, cr = Math.max(1.2, r / cell);
      for (let j = Math.max(1, Math.floor(cy - cr)); j <= Math.min(ny - 2, Math.ceil(cy + cr)); j++) {
        for (let i = Math.max(1, Math.floor(cx - cr)); i <= Math.min(nx - 2, Math.ceil(cx + cr)); i++) {
          const d = Math.hypot(i + 0.5 - cx, j + 0.5 - cy) / cr;
          if (d > 1) continue;
          const k = j * nx + i, beat = 0.62 + 0.38 * Math.sin(i * 1.3 + this.time * 17 + Math.sin(j * 0.9 - this.time * 11) * 2);
          const soft = 1 - d * d;
          this.heat[k] = Math.max(this.heat[k], heat * beat * Math.min(1, soft * 1.6));
          this.smoke[k] = Math.min(1, this.smoke[k] + smoke * soft);
          this.u[k] += (Math.random() - 0.5) * 9 * heat;
        }
      }
    }

    // (x, y)에서 공기가 움직이는 속도(px/초)
    wind(x, y) {
      const { nx, ny, cell, box, u, v } = this;
      const i = Math.floor((x - box[0]) / cell), j = Math.floor((y - box[1]) / cell);
      if (i < 0 || j < 0 || i >= nx || j >= ny) return [0, 0];
      return [u[j * nx + i] * cell, v[j * nx + i] * cell];
    }

    // 흐름을 따라 값을 옮긴다.
    carry(from, to, dt, keep) {
      const { nx, ny, u, v } = this;
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        const x = Math.min(nx - 1.01, Math.max(0, i - u[k] * dt)), y = Math.min(ny - 1.01, Math.max(0, j - v[k] * dt));
        const i0 = x | 0, j0 = y | 0, fx = x - i0, fy = y - j0, q = j0 * nx + i0;
        to[k] = ((from[q] * (1 - fx) + from[q + 1] * fx) * (1 - fy) + (from[q + nx] * (1 - fx) + from[q + nx + 1] * fx) * fy) * keep;
      }
    }

    step(dt) {
      this.time += dt;
      const { nx, ny, heat, smoke, press, div, curl } = this;
      let { u, v, a, b } = this;
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        v[k] += dt * (270 * heat[k] + 210 * smoke[k]);
        u[k] -= dt * 5 * (i - nx / 2) * Math.min(1, heat[k] * 2); // 불길이 가운데로 모인다.
        curl[k] = (v[k + 1] - v[k - 1] - u[k + nx] + u[k - nx]) * 0.5;
      }
      // 뭉개져 사라지는 소용돌이를 되살린다.
      for (let j = 2; j < ny - 2; j++) for (let i = 2; i < nx - 2; i++) {
        const k = j * nx + i, gx = Math.abs(curl[k + 1]) - Math.abs(curl[k - 1]), gy = Math.abs(curl[k + nx]) - Math.abs(curl[k - nx]);
        const l = Math.hypot(gx, gy) + 1e-4;
        u[k] += dt * 9 * gy / l * curl[k]; v[k] -= dt * 9 * gx / l * curl[k];
      }
      this.carry(u, a, dt, 0.975); this.carry(v, b, dt, 0.992);
      [this.u, this.a] = [a, u]; [this.v, this.b] = [b, v];
      ({ u, v, a, b } = this);

      // 공기가 한곳에 몰리거나 비지 않게 맞춘다.
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        div[k] = -0.5 * (u[k + 1] - u[k - 1] + v[k + nx] - v[k - nx]);
        press[k] *= 0.9;
      }
      for (let round = 0; round < 18; round++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        press[k] += 1.5 * ((div[k] + press[k - 1] + press[k + 1] + press[k - nx] + press[k + nx]) / 4 - press[k]);
      }
      for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
        const k = j * nx + i;
        u[k] -= 0.5 * (press[k + 1] - press[k - 1]); v[k] -= 0.5 * (press[k + nx] - press[k - nx]);
      }

      this.carry(heat, a, dt, 1); this.carry(smoke, b, dt, 0.996);
      for (let k = 0; k < heat.length; k++) {
        heat[k] = Math.max(0, a[k] - dt * (0.5 + 0.95 * a[k])); smoke[k] = b[k];
        this.pixels[k * 2] = heat[k] * 255; this.pixels[k * 2 + 1] = smoke[k] * 255;
      }
    }
  }

  // 불티와 글자. 뜨거운 바람을 타고 떠오르다 식으면 사라진다.
  class Sparks {
    constructor() { this.list = []; }

    add(x, y, z, glyph = -1) {
      const letter = glyph >= 0;
      if (this.list.length > 420) return;
      this.list.push({ x, y, z, vx: (Math.random() - 0.5) * 60, vy: 40 + Math.random() * 90, glyph,
        size: letter ? 24 + Math.random() * 15 : 3 + Math.random() * 6, turn: (Math.random() - 0.5) * 1.2, spin: (Math.random() - 0.5) * 2.4,
        heat: 1, fade: letter ? 0.36 + Math.random() * 0.16 : 0.5 + Math.random() * 0.9, sway: Math.random() * 6.3 });
    }

    step(dt, flame) {
      for (const s of this.list) {
        const [wx, wy] = flame.wind(s.x, s.y), grab = Math.min(1, dt * (s.glyph < 0 ? 7 : 4)), t = flame.time;
        s.vx += (wx * 0.9 + Math.sin(t * 3.1 + s.sway) * 46 - s.vx) * grab;
        s.vy += (wy * 0.72 + 120 - s.vy) * grab;
        s.x += s.vx * dt; s.y += s.vy * dt; s.turn += s.spin * dt;
        s.heat -= s.fade * dt;
      }
      this.list = this.list.filter(s => s.heat > 0);
    }

    data() { return new Float32Array(this.list.flatMap(s => [s.x, s.y, s.z, s.size, s.turn, s.glyph, s.heat])); }
  }

  return { Flame, Sparks };
})();

if (typeof module !== "undefined") module.exports = Fire;

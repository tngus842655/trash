// 종이공이 날아가 통 안에 쌓이는 움직임.
// 원점은 통 바닥 한가운데, 공은 { at, vel, spin, turn, r } 을 가진다.
const Pile = (() => {
  const GRAVITY = 2300, STEP = 1 / 240;

  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  // 회전 행렬(세로 우선 3x3)을 회전축 벡터만큼 더 돌린다.
  function rotate(m, [x, y, z]) {
    const a = Math.hypot(x, y, z);
    if (a < 1e-6) return m;
    const c = Math.cos(a), s = Math.sin(a), k = 1 - c; x /= a; y /= a; z /= a;
    const r = [c + x * x * k, y * x * k + z * s, z * x * k - y * s, x * y * k - z * s, c + y * y * k, z * y * k + x * s, x * z * k + y * s, y * z * k - x * s, c + z * z * k];
    const out = [];
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push(r[j] * m[i * 3] + r[j + 3] * m[i * 3 + 1] + r[j + 6] * m[i * 3 + 2]);
    return out;
  }

  // from에서 던져 통 입구 to로 떨어지는 첫 속도. arc는 포물선이 더 올라가는 높이다.
  function aim(from, to, arc) {
    const top = Math.max(from[1], to[1]) + arc;
    const up = Math.sqrt(2 * (top - from[1]) / GRAVITY), time = up + Math.sqrt(2 * (top - to[1]) / GRAVITY);
    return { vel: [(to[0] - from[0]) / time, GRAVITY * up, (to[2] - from[2]) / time], time };
  }

  // 공들을 dt초만큼 움직인다. 세게 부딪히면 onHit(공, 속도)를 부른다.
  function move(balls, can, dt, onHit) {
    const k = (can.r1 - can.r0) / can.h, cos = 1 / Math.hypot(1, k), sin = k * cos;
    for (let left = dt; left > 1e-5; left -= STEP) {
      const h = Math.min(STEP, left);
      for (const b of balls) {
        b.old = [...b.at]; b.touch = null;
        b.vel[1] -= GRAVITY * h;
        for (let i = 0; i < 3; i++) b.at[i] += b.vel[i] * h;
      }
      const contact = (b, n, solid) => { if (!b.touch) b.touch = { n, speed: -(b.vel[0] * n[0] + b.vel[1] * n[1] + b.vel[2] * n[2]), solid }; };
      for (let round = 0; round < 6; round++) {
        for (let i = 0; i < balls.length; i++) for (let j = i + 1; j < balls.length; j++) {
          const a = balls[i], b = balls[j], d = b.at.map((v, x) => v - a.at[x]), far = Math.hypot(...d) || 1e-6, over = a.r + b.r - far;
          if (over <= 0) continue;
          const n = d.map(v => v / far);
          for (let x = 0; x < 3; x++) { a.at[x] -= n[x] * over / 2; b.at[x] += n[x] * over / 2; }
          contact(a, n.map(v => -v)); contact(b, n);
          a.inside = b.inside = true; // 쌓인 공 위에 얹힌 공도 통 밖으로 굴러 나가지 않는다.
        }
        for (const b of balls) {
          const [x, y, z] = b.at;
          // 위에서 입구로 들어온 뒤부터 통에 부딪힌다. 날아오는 동안 바깥쪽 벽은 상관하지 않는다.
          if (!b.inside) { b.inside = b.vel[1] < 0 && y < can.h + b.r * 0.4 && Math.hypot(x, z) < can.r1; if (!b.inside) continue; }
          if (y < b.r + 2) { b.at[1] = b.r + 2; contact(b, [0, 1, 0], true); }
          const out = Math.hypot(x, z) || 1e-6, over = (out - can.r0 - k * y) * cos + b.r * 1.07;
          if (over > 0) {
            const n = [-x / out * cos, sin, -z / out * cos];
            for (let i = 0; i < 3; i++) b.at[i] += n[i] * over;
            contact(b, n);
          }
        }
      }
      for (const b of balls) {
        for (let i = 0; i < 3; i++) b.vel[i] = (b.at[i] - b.old[i]) / h;
        if (b.touch) {
          const { n, speed, solid } = b.touch;
          if (speed > 120) {
            for (let i = 0; i < 3; i++) b.vel[i] += n[i] * speed * (solid ? 0.3 : 0.16); // 종이라서 조금만 튄다.
            if (onHit) onHit(b, speed);
          }
          const drag = Math.exp(-7 * h);
          b.vel[0] *= drag; b.vel[2] *= drag;
          const roll = cross(n, b.vel).map(v => v / b.r);
          b.spin = b.spin.map((v, i) => v + (roll[i] - v) * Math.min(1, 26 * h));
        }
        b.turn = rotate(b.turn, b.spin.map(v => v * h));
        b.calm = Math.hypot(...b.vel) < 14 ? (b.calm || 0) + h : 0;
      }
    }
  }

  const still = balls => balls.every(b => b.calm > 0.35);

  // 가장 높이 쌓인 공의 꼭대기 높이
  const height = balls => balls.reduce((m, b) => Math.max(m, b.at[1] + b.r), 0);

  return { aim, move, rotate, still, height };
})();

if (typeof module !== "undefined") module.exports = Pile;

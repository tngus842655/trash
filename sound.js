// 소리. 음원 파일 없이 잡음을 깎아서 종이, 철망, 불 소리를 만든다.
const Sound = (() => {
  const KEY = "trash-sound";
  let ctx = null, out = null, hush = null, roar = null, hiss = null, on = true;
  try { on = localStorage.getItem(KEY) !== "off"; } catch {}

  // 브라우저는 사용자가 뭔가를 누른 순간에만 소리를 허락한다.
  function unlock() {
    if (!ctx) {
      const Audio = window.AudioContext || window.webkitAudioContext;
      if (!Audio) return;
      ctx = new Audio();
      out = ctx.createGain(); out.gain.value = on ? 0.8 : 0;
      const limit = ctx.createDynamicsCompressor();
      out.connect(limit); limit.connect(ctx.destination);
      hush = noise(2.5, () => Math.random() * 2 - 1);
    }
    if (ctx.state !== "running") ctx.resume();
  }

  // 다른 탭으로 가면 장면이 멈추므로 소리도 같이 멈춘다.
  document.addEventListener("visibilitychange", () => { if (ctx) document.hidden ? ctx.suspend() : ctx.resume(); });

  function noise(seconds, make) {
    const buf = ctx.createBuffer(1, Math.ceil(seconds * ctx.sampleRate), ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = make(i);
    return buf;
  }

  function filter(type, freq, q = 0.7) {
    const f = ctx.createBiquadFilter();
    f.type = type; f.frequency.value = freq; f.Q.value = q;
    return f;
  }

  function chain(...nodes) { nodes.reduce((a, b) => (a.connect(b), b)).connect(out); }

  // 잡음 한 토막: 정해진 음역만 남기고 짧게 사라진다.
  function puff(type, freq, q, gain, seconds, at = 0) {
    const src = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime + at;
    src.buffer = hush;
    g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    chain(src, filter(type, freq, q), g);
    src.start(t, Math.random() * 1.5, seconds + 0.02);
  }

  // 종이 구기는 소리: 크기가 제각각인 짧은 딱딱 소리를 쥐는 힘에 맞춰 촘촘히 뿌린다.
  function rustle(seconds, grip, gain) {
    const rate = ctx.sampleRate, buf = ctx.createBuffer(1, Math.ceil(seconds * rate), rate), d = buf.getChannelData(0);
    for (let t = 0; t < seconds;) {
      const force = grip(t);
      t += -Math.log(1 - Math.random()) / (30 + 900 * force * force);
      const size = (0.05 + Math.pow(Math.random(), 5)) * (0.25 + 0.75 * force), fade = rate * (0.0003 + 0.003 * Math.random() ** 2), less = Math.exp(-1 / fade);
      for (let i = 0, k = Math.floor(t * rate), v = size; i < fade * 6 && k + i < d.length; i++, v *= less) d[k + i] += v * (Math.random() * 2 - 1);
    }
    const src = ctx.createBufferSource(), g = ctx.createGain(), body = filter("peaking", 2600, 0.8);
    src.buffer = buf; g.gain.value = gain; body.gain.value = 7;
    chain(src, filter("highpass", 700), body, filter("lowpass", 9500), g);
    src.start();
  }

  const play = f => (...args) => { if (ctx && on) f(...args); };

  return {
    unlock,
    get on() { return on; },
    toggle() {
      on = !on;
      try { localStorage.setItem(KEY, on ? "on" : "off"); } catch {}
      unlock();
      if (out) out.gain.setTargetAtTime(on ? 0.8 : 0, ctx.currentTime, 0.02);
      return on;
    },
    crumple: play((seconds, grip) => rustle(seconds, grip, 0.55)),
    // 통에 떨어지는 소리. 종이가 툭 떨어지고 철망이 가늘게 울린다.
    land: play(force => {
      puff("lowpass", 260, 0.7, 0.9 * force, 0.11);
      rustle(0.09, () => force, 0.5);
      [730, 1190, 1720, 2640, 3410].forEach((f, i) => {
        const osc = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
        osc.frequency.value = f * (0.98 + Math.random() * 0.04);
        g.gain.setValueAtTime(0.035 * force / (1 + i * 0.6), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34 - i * 0.04);
        chain(osc, g); osc.start(t); osc.stop(t + 0.4);
      });
    }),
    // 전등 스위치
    click: play(() => { puff("bandpass", 2400, 1.2, 4, 0.012); puff("bandpass", 1500, 1.4, 3, 0.02, 0.014); }),
    // 불이 확 붙는 소리
    whoosh: play(() => {
      const src = ctx.createBufferSource(), f = filter("bandpass", 160, 0.6), g = ctx.createGain(), t = ctx.currentTime;
      src.buffer = hush;
      f.frequency.setValueAtTime(160, t); f.frequency.exponentialRampToValueAtTime(900, t + 0.28); f.frequency.exponentialRampToValueAtTime(240, t + 0.9);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(1.1, t + 0.2); g.gain.exponentialRampToValueAtTime(0.0001, t + 1);
      chain(src, f, g); src.start(t, 0, 1.1);
    }),
    // 타는 소리. 매 장면마다 불의 세기(0~1)를 넘긴다.
    burn: play(power => {
      if (!roar) {
        let last = 0;
        const src = ctx.createBufferSource();
        src.buffer = noise(4, () => (last = last * 0.985 + (Math.random() * 2 - 1) * 0.12)); src.loop = true;
        roar = ctx.createGain(); roar.gain.value = 0; hiss = ctx.createGain(); hiss.gain.value = 0;
        chain(src, filter("lowpass", 420), roar);
        const air = ctx.createBufferSource(); air.buffer = hush; air.loop = true;
        chain(air, filter("bandpass", 1300, 0.5), hiss);
        src.start(); air.start();
      }
      roar.gain.setTargetAtTime(power * (0.21 + Math.random() * 0.07), ctx.currentTime, 0.07);
      hiss.gain.setTargetAtTime(power * 0.055, ctx.currentTime, 0.1);
      if (Math.random() < power * 0.3) puff("bandpass", 1500 + Math.random() * 3200, 1.6, 0.15 + Math.random() ** 3 * 1.3, 0.008 + Math.random() * 0.02);
    }),
  };
})();

// 화면 배치, 글 적기, 버리기와 소각하기의 순서
(() => {
  const $ = id => document.getElementById(id);
  const root = document.documentElement, stage = $("stage"), say = $("say"), form = $("form"), bubble = $("bubble"), shape = $("shape");
  const words = $("words"), mirror = $("mirror"), burnButton = $("burn"), soundButton = $("sound"), write = $("write");
  const WIDE = matchMedia("(min-width: 640px) and (min-aspect-ratio: 11/10)"), CALM = matchMedia("(prefers-reduced-motion: reduce)");
  const FONT = '"Noto Sans KR", "Apple SD Gothic Neo", "Malgun Gothic", sans-serif', INK = "#1d0f15";
  const HINTS = ["아까 그 말은 하지 말걸", "왜 나한테만 그래", "읽고 답 안 할 거면 왜 물어봤어", "발표하다 목소리 떨린 거", "주말에는 연락하지 마세요", "3년 전 그 일이 자꾸 생각나", "괜찮다고 했지만 안 괜찮아"];

  let scene;
  try { scene = new Scene($("scene")); } catch (e) { console.error(e); }
  if (!scene || !scene.gl) {
    say.textContent = "이 브라우저에서는 화면을 그릴 수 없어요. 크롬이나 사파리 최신 버전에서 열어 주세요.";
    form.hidden = true;
    return;
  }

  let view, can;                 // 화면 배치와 쓰레기통 크기
  let spare = null;              // 다음에 구길 종이(미리 만들어 둔다)
  let act = null;                // 지금 구겨지거나 날아가는 종이
  let blaze = null, flame = null, sparks = null;
  let lamp = 1, clock = 0, sharp = 1;
  const balls = [], tilt = [0, 0], sway = [0, 0];
  const sheet = { at: [0, 0, 0], box: [0, 0, 0], dark: 1 }; // 떠 있는 종이가 벽에 만드는 그림자

  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

  // ---- 화면 배치 ----
  function place() {
    const w = stage.clientWidth, h = stage.clientHeight, wide = WIDE.matches;
    const bw = bubble.clientWidth, bh = bubble.clientHeight, box = bubble.getBoundingClientRect(), top = stage.getBoundingClientRect().top;
    shape.setAttribute("d", Paper.bubblePath(bw, bh));
    let bin, eye, wall;
    if (wide) {
      const tall = clamp(h * 0.47, 130, 440);
      bin = { x: w * 0.735, y: h * 0.885, h: tall };
      eye = [w * 0.56, h * 0.16, clamp(h * 1.95, 800, 2200)]; wall = tall * 0.58;
    } else {
      const floor = h - $("promise").offsetHeight - 70, tall = clamp(floor - (box.bottom - top) - Paper.TAIL - 30, 110, Math.min(w * 0.615, 420));
      bin = { x: w * 0.65, y: floor, h: tall };
      eye = [w * 0.5, h * 0.12, clamp(h * 1.58, 860, 1700)]; wall = tall * 0.7;
    }
    bin.r1 = bin.h * 0.47; bin.r0 = bin.h * 0.35;
    const k = can ? bin.h / can.h : 1; // 통 크기가 바뀌면 담긴 공도 같은 비율로 바꾼다.
    if (k !== 1) for (const b of balls) { b.at = b.at.map(v => v * k); b.r *= k; b.full *= k; b.size *= k; b.fit *= k; b.paper.reach *= k; b.calm = 0; }
    can = bin;
    view = { w, h, dpr: Math.min(devicePixelRatio || 1, 2) * sharp, bin, eye, wall, sheetZ: -wall * 0.76 }; // sheetZ: 말풍선이 떠 있는 깊이. 벽 바로 앞이다.
    const big = w >= 640 && h >= 540, half = big ? 55 : 46;
    burnButton.style.left = (wide ? bin.x - bin.r1 - half * 2.7 : Math.max(14, (bin.x - bin.r1) / 2 - half)) + "px";
    burnButton.style.top = bin.y - (big ? 128 : 100) + "px";
    scene.resize(view);
    spare = newSheet();
    if (!act) restSheet();
    else if (act.body) { const [x, y] = bubbleSpot(); act.from = toWorld(x, y, view.sheetZ); }
    fit(); draw(); wake(); // 크기가 바뀐 캔버스는 비어 있으니 바로 그린다.
  }

  // 화면 좌표를 깊이 z에 있는 세상 좌표로 바꾼다.
  function toWorld(x, y, z) {
    const { eye, bin } = view, w = 1 - z / eye[2];
    return [(x - eye[0]) * w + eye[0] - bin.x, bin.y - eye[1] - (y - eye[1]) * w, z];
  }
  const grown = z => 1 - z / view.eye[2]; // 멀리 있는 만큼 크게 그려야 화면에서 같은 크기로 보인다.

  function bubbleSpot() {
    const a = bubble.getBoundingClientRect(), b = stage.getBoundingClientRect();
    return [a.left - b.left + a.width / 2, a.top - b.top + a.height / 2, a.width, a.height];
  }

  const newSheet = () => new Paper.Sheet(bubble.clientWidth, bubble.clientHeight);

  function restSheet() {
    const [x, y, w, h] = bubbleSpot(), k = grown(view.sheetZ);
    sheet.at = toWorld(x, y, view.sheetZ); sheet.box = [w / 2 * k, h / 2 * k, 22 * k];
  }

  // ---- 글 적기 ----
  function fit() {
    // 짧은 말은 크게, 긴 말은 작게
    const sizes = bubble.clientWidth > 400 && bubble.clientHeight > 190 ? [66, 58, 51, 45, 39, 34, 30, 27, 24, 21] : [46, 41, 36, 32, 28, 25, 22, 20, 18, 17];
    const room = bubble.clientHeight - 26;
    mirror.textContent = (words.value || words.placeholder) + "\u200b";
    mirror.style.overflowWrap = "normal";
    let size = sizes.find(s => {
      mirror.style.fontSize = s + "px"; mirror.style.fontWeight = s < 26 ? 700 : 900;
      return mirror.offsetHeight <= room && mirror.scrollWidth <= mirror.clientWidth;
    });
    mirror.style.overflowWrap = "";
    size = size || sizes[sizes.length - 1];
    const tall = mirror.offsetHeight, line = size * 1.28; // 줄 높이는 style.css와 같다.
    words.style.fontSize = size + "px"; words.style.fontWeight = mirror.style.fontWeight;
    words.style.height = (tall > room ? Math.floor(room / line) * line : tall) + "px"; // 넘치면 줄 단위로 잘라 스크롤한다.
    words.style.overflowY = tall > room ? "auto" : "hidden";
  }

  // 화면에 보이는 글을 줄바꿈까지 그대로 종이 그림으로 옮긴다.
  function paint() {
    const w = bubble.clientWidth, h = bubble.clientHeight, k = Math.min(2, view.dpr * 1.2), c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = Math.round(w * k); c.height = Math.round((h + Paper.TAIL) * k);
    g.scale(c.width / w, c.height / (h + Paper.TAIL));
    g.fillStyle = "#fff"; g.fillRect(0, 0, w, h + Paper.TAIL);
    const style = getComputedStyle(words);
    g.font = `${style.fontWeight} ${style.fontSize} ${FONT}`; g.fillStyle = INK;
    const rise = g.measureText("가").fontBoundingBoxAscent, down = words.offsetTop - words.scrollTop;

    mirror.textContent = words.value;
    const node = mirror.firstChild, from = mirror.getBoundingClientRect(), range = document.createRange(), pieces = [];
    let at = 0, piece = null; // 띄어쓰기에서 끊어 낱말마다 화면과 같은 자리에 그린다.
    for (const ch of words.value) {
      range.setStart(node, at); range.setEnd(node, at += ch.length);
      const r = range.getClientRects()[0];
      if (!r || !r.width || !ch.trim()) { piece = null; continue; }
      const y = r.top - from.top;
      if (piece && Math.abs(piece.y - y) < r.height / 2) piece.text += ch;
      else pieces.push(piece = { text: ch, x: r.left - from.left, y });
    }
    g.save(); g.beginPath(); g.rect(0, words.offsetTop, w, words.offsetHeight); g.clip();
    for (const { text, x, y } of pieces) g.fillText(text, x, y + down + rise);
    g.restore();
    return c;
  }

  // ---- 버리기 ----
  function toss() {
    const text = words.value.trim();
    if (act || blaze) return;
    if (!text) { say.textContent = "버릴 말을 먼저 적어 주세요."; words.focus(); return; }
    if (Pile.height(balls) > can.h * 0.98) { say.textContent = "쓰레기통이 꽉 찼어요. 태우고 나서 버려 주세요."; return; }
    Sound.unlock();
    const [x, y, w, h] = bubbleSpot(), body = spare || newSheet(), k = grown(view.sheetZ);
    spare = null;
    const paper = scene.addPaper(paint(), body.mesh(), [w, h + Paper.TAIL]);
    Object.assign(paper, { at: toWorld(x, y, view.sheetZ), scale: k, reach: Math.hypot(w, h) / 2 * k + 20 });
    act = { body, paper, from: paper.at, scale: k, left: 0, turn: (Math.random() - 0.5) * 1.6, letters: [...text].filter(c => c.trim()), text };
    stage.classList.add("busy"); form.inert = true;
    words.value = ""; words.blur();
    Sound.crumple(Paper.LENGTH + 0.05, Paper.Sheet.grip);
    if (navigator.vibrate) navigator.vibrate([60, 380, 70, 350, 60, 330, 90]);
    draw(); wake();
  }

  function crumple(dt) {
    const { body, paper } = act;
    for (act.left += dt; act.left >= 1 / 120; act.left -= 1 / 120) body.step(1 / 120);
    const p = body.progress, back = smooth(0.8, 1, p);
    scene.bend(paper, body.mesh());
    paper.lit = smooth(0, 0.08, p); paper.crease = smooth(0.03, 0.75, p);
    paper.at = [act.from[0] - back * 10, act.from[1] + Math.sin(p * 9) * 3 * p - back * 14, view.sheetZ * (1 - p * 0.45)];
    paper.turn = Pile.rotate([1, 0, 0, 0, 1, 0, 0, 0, 1], [p * p * 0.5, p * p * act.turn, p * p * act.turn * 0.4]);
    const size = body.span();
    sheet.at = paper.at; sheet.box = [size[0] * act.scale, size[1] * act.scale, 22 + (Math.min(...size) - 22) * Math.sqrt(p)];
    if (body.done) release();
  }

  // 다 구긴 공을 통으로 던진다.
  function release() {
    const { body, paper, letters, text } = act, r = body.radius() * act.scale;
    const spread = can.r1 * 0.3, to = [(Math.random() - 0.5) * spread, can.h, (Math.random() - 0.5) * spread];
    const { vel, time } = Pile.aim(paper.at, to, WIDE.matches ? can.h * 0.13 : 26);
    const fit = Math.min(1, can.r1 * 0.35 / r); // 통에 비해 큰 공은 날아가면서 줄인다. 이 크기면 열두 개 넘게 들어간다.
    const ball = { at: [...paper.at], vel, spin: [4 + Math.random() * 3, Math.random() * 4 - 2, WIDE.matches ? -7 : Math.random() * 6 - 3], turn: paper.turn, r: r * fit * 0.92, size: act.scale, fit: act.scale * fit, hurry: act.scale * (1 - fit) / time, paper, letters, burn: 0 };
    paper.reach = r * 1.15;
    balls.push(ball);
    act = { ball, text, flying: true };
  }

  function settle(ball, speed) {
    const force = clamp(speed / 900, 0, 1);
    if (ball.at[1] < can.h && (!ball.landed || speed > 260)) Sound.land(force);
    if (!CALM.matches) { sway[0] += ball.vel[0] * 0.0012 * force; sway[1] += 0.25 * force * (Math.random() - 0.5); }
    if (act && act.ball === ball && !ball.landed) {
      if (navigator.vibrate) navigator.vibrate(25);
      nextSheet();
    }
    ball.landed = true;
  }

  // 새 종이를 꺼낸다.
  function nextSheet() {
    const hard = /죽고\s*싶|죽어\s*버리고|자살|자해|살기\s*싫/.test(act.text);
    act = null;
    setTimeout(() => { spare = spare || newSheet(); }, 700); // 공이 떨어지는 순간에 만들면 멈칫해서, 굴러 멈춘 뒤에 만든다.
    say.innerHTML = hard ? '많이 힘든 날에는 <a href="tel:109">109</a>에 전화해 주세요. 24시간 받아요.' : `버렸어요. 쓰레기통에 ${balls.length}개 있어요.`;
    hint(); restSheet(); sheet.dark = 0;
    stage.classList.remove("busy"); form.inert = false;
    burnButton.hidden = false;
    if (matchMedia("(hover: hover)").matches) words.focus({ preventScroll: true });
  }

  function hint() {
    const left = HINTS.filter(h => h !== words.placeholder);
    words.placeholder = left[Math.floor(Math.random() * left.length)];
    fit();
  }

  // ---- 소각하기 ----
  function burn() {
    if (blaze || act || !balls.length) return;
    Sound.unlock(); Sound.click();
    const a = burnButton.querySelector("svg").getBoundingClientRect(), b = stage.getBoundingClientRect();
    const from = toWorld(a.left - b.left + a.width / 2, a.top - b.top + a.height * 0.7, 0), to = [0, Pile.height(balls), 0];
    flame = new Fire.Flame(can); sparks = new Fire.Sparks();
    const letters = [...new Set(balls.flatMap(x => x.letters))].slice(0, 64);
    scene.setGlyphs(glyphs(letters));
    balls.forEach(x => { x.glyphs = x.letters.map(c => letters.indexOf(c)).filter(i => i >= 0).slice(0, 26); x.full = x.r; x.wait = Infinity; });
    blaze = { t: 0, from, to, path: Pile.aim(from, to, can.h * 0.32), count: balls.length, power: 0, spot: from };
    burnButton.hidden = true;
    words.blur(); light(false);
    say.textContent = "태우는 중이에요.";
    wake();
  }

  // 방 불을 켜고 끈다.
  function light(on) {
    lamp = on ? 1 : 0;
    root.classList.toggle("dark", !on);
    write.inert = soundButton.inert = !on;
    document.querySelector('meta[name="theme-color"]').content = on ? "#ff91af" : "#12060b";
  }

  // 떠오를 글자들을 한 장에 8x8로 모아 그린다.
  function glyphs(letters) {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = c.height = 512;
    g.fillStyle = "#000"; g.fillRect(0, 0, 512, 512);
    g.fillStyle = "#fff"; g.font = `900 46px ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
    letters.forEach((ch, i) => g.fillText(ch, i % 8 * 64 + 32, Math.floor(i / 8) * 64 + 34));
    return c;
  }

  function blazeOn(dt) {
    const b = blaze;
    b.t += dt;
    const fly = b.t - 0.25;
    let heat = 0, spot = [0, 0, 0];
    if (!b.lit) {
      // 불꽃이 버튼에서 통으로 날아간다.
      const s = clamp(fly, 0, b.path.time);
      b.spot = [b.from[0] + b.path.vel[0] * s, b.from[1] + b.path.vel[1] * s - 1150 * s * s, 0];
      flame.add(b.spot[0], b.spot[1], can.r1 * 0.17, 1);
      b.power += (0.3 - b.power) * Math.min(1, dt * 14);
      if (fly >= b.path.time) {
        b.lit = true; Sound.whoosh();
        for (const x of balls) x.wait = Math.hypot(...x.at.map((v, i) => v - b.to[i])) / (can.r1 * 2.6) + Math.random() * 0.15;
      }
    } else {
      for (const x of [...balls]) {
        if ((x.wait -= dt) > 0) continue;
        x.burn = Math.min(1, x.burn + dt / 2.5);
        const hot = smooth(0, 0.14, x.burn) * (1 - smooth(0.72, 1, x.burn));
        x.r = x.full * (1 - 0.72 * smooth(0.2, 1, x.burn)); x.calm = 0;
        x.paper.burn = x.burn;
        heat += hot; spot = spot.map((v, i) => v + x.at[i] * hot);
        flame.add(x.at[0], x.at[1] + x.r * 0.3, x.full * (0.75 + 0.35 * hot), 0.35 + 0.65 * hot, x.burn > 0.7 ? 0.03 : 0);
        if (Math.random() < dt * 26 * hot) sparks.add(x.at[0] + (Math.random() - 0.5) * x.full, x.at[1] + x.full * 0.5, (Math.random() - 0.5) * can.r1);
        // 적었던 글자가 하나씩 떨어져 나와 날아간다.
        x.next = (x.next || 0) + dt * hot * Math.max(5, x.glyphs.length / 1.5);
        while (x.next >= 1 && x.glyphs.length) {
          x.next -= 1;
          sparks.add(x.at[0] + (Math.random() - 0.5) * x.full * 1.4, x.at[1] + x.full * 0.6, 20 + Math.random() * 40, x.glyphs.shift());
        }
        if (x.burn >= 1) { scene.dropPaper(x.paper); balls.splice(balls.indexOf(x), 1); }
      }
      if (heat > 0) { spot = spot.map(v => v / heat); spot[1] += can.h * 0.12; b.spot = mix(b.spot, spot, Math.min(1, dt * 5)); }
      if ((b.held = (b.held || 0) + dt) < 0.7) flame.add(b.to[0], b.to[1], can.r1 * 0.15, 0.9); // 던져 넣은 불씨가 옮겨붙을 때까지
      b.power += (Math.max(b.held < 0.7 ? 0.3 : 0, 1 - Math.exp(-heat * 1.1)) - b.power) * Math.min(1, dt * 5);
      if (!balls.length) b.after = (b.after || 0) + dt;
    }
    Sound.burn(b.power);
    if (b.after > 0.95) finish();
  }

  function finish() {
    const { count } = blaze;
    blaze = null; light(true);
    Sound.burn(0); Sound.click();
    say.textContent = count > 1 ? `${count}개를 태웠어요. 이제 없어요.` : "태웠어요. 이제 없어요.";
    hint();
    flame.after = 0; sheet.dark = 0;
  }

  // ---- 매 장면 ----
  function update(dt) {
    clock += dt;
    let moving = false;
    if (act && act.body) { crumple(dt); moving = true; }
    if (balls.length && !(Pile.still(balls) && !blaze)) { Pile.move(balls, can, dt, settle); moving = true; }
    if (act && act.flying) { const { at, r, inside } = act.ball; sheet.at = at; sheet.box = [r, r, r]; sheet.dark = inside ? 0 : 1; moving = true; } // 통에 들어간 뒤의 그림자는 공마다 따로 그린다.
    else if (!act && sheet.dark < 1) { sheet.dark = Math.min(1, sheet.dark + dt * 4); moving = true; }

    for (let i = 0; i < 2; i++) { // 공이 부딪히면 통이 살짝 흔들린다.
      sway[i] += (-tilt[i] * 320 - sway[i] * 9) * dt; tilt[i] += sway[i] * dt;
      if (Math.abs(tilt[i]) > 0.0004 || Math.abs(sway[i]) > 0.004) moving = true; else tilt[i] = sway[i] = 0;
    }
    if (blaze) { blazeOn(dt); moving = true; }
    if (flame) {
      if (flame.after !== undefined && (flame.after += dt) < 1.6) flame.add(Math.sin(flame.after * 5) * can.r0 * 0.15, can.h * 0.08, can.r0 * 0.27, 0, 0.4 * (1 - flame.after / 1.6)); // 다 타고 남은 연기
      flame.step(dt); sparks.step(dt, flame);
      if (flame.after > 5) flame = sparks = null;
      moving = true;
    }
    for (const b of balls) {
      const p = b.paper;
      if (b.size > b.fit) { b.size = Math.max(b.fit, b.size - b.hurry * dt); p.reach = b.r * 1.25; }
      p.at = [b.at[0] + tilt[0] * b.at[1], b.at[1], b.at[2] + tilt[1] * b.at[1]]; p.turn = b.turn;
      p.inBin = !!b.inside; p.scale = b.size * (1 - 0.3 * b.burn);
    }
    return moving;
  }

  function draw() {
    let fire = [0, 0, 0, 0];
    if (blaze) {
      const t = clock, f = CALM.matches ? 0 : 1, beat = Math.sin(t * 13) * 0.05 + Math.sin(t * 23.7 + 1) * 0.04 + Math.sin(t * 7.1) * 0.05;
      fire = [blaze.spot[0] + f * Math.sin(t * 11) * can.r1 * 0.07, blaze.spot[1] + f * Math.sin(t * 9.3 + 2) * can.r1 * 0.09, blaze.spot[2] + f * Math.sin(t * 8.1) * can.r1 * 0.07, blaze.power * (1 + f * beat)];
    }
    scene.render({ lamp, fire, tilt, sheet: [...sheet.at, 0.62 * sheet.dark * lamp], sheetBox: sheet.box, flame, sparks: sparks && sparks.data(), time: clock });
  }

  let last = 0, awake = false, slow = 0;
  function wake() { if (!awake) { awake = true; last = 0; requestAnimationFrame(tick); } }
  function tick(now) {
    const gap = last ? (now - last) / 1000 : 1 / 60;
    last = now;
    // 느린 기기에서는 선명도를 낮춰 움직임을 살린다. 절전 모드의 휴대폰은 원래 1초에 30장이라 느린 것으로 치지 않는다.
    slow = gap > 0.04 && gap < 0.2 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 24 && sharp > 0.5) { sharp *= 0.7; slow = 0; view.dpr *= 0.7; scene.resize(view); }
    const moving = update(Math.min(gap, 0.034));
    draw();
    if (moving) requestAnimationFrame(tick); else awake = false;
  }

  // ---- 시작 ----
  form.addEventListener("submit", e => { e.preventDefault(); toss(); });
  bubble.addEventListener("click", () => words.focus());
  words.addEventListener("input", fit);
  words.addEventListener("keydown", e => {
    // 컴퓨터에서는 채팅처럼 엔터로 버린다. 한글을 조합하는 중에 눌린 엔터는 넘긴다.
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing && e.keyCode !== 229 && matchMedia("(hover: hover)").matches) { e.preventDefault(); toss(); }
  });
  burnButton.addEventListener("click", burn);
  const soundText = () => { soundButton.textContent = Sound.on ? "소리 끄기" : "소리 켜기"; };
  soundButton.addEventListener("click", () => { Sound.toggle(); soundText(); });
  scene.onrestore = () => { draw(); };
  new ResizeObserver(place).observe(stage);
  // 소리 장치를 켜는 데 0.1초쯤 걸려서, 버리기를 누르기 전에 미리 켜 둔다.
  for (const type of ["click", "keydown"]) addEventListener(type, Sound.unlock, { once: true });
  soundText(); hint(); place();

  // 종이와 불을 안 보이게 한 번 그려 둔다. 처음 쓰는 그림은 준비가 오래 걸려서, 그냥 두면 태우는 도중에 멈칫한다.
  function rehearse() {
    const paper = scene.addPaper(document.createElement("canvas"), spare.mesh(), [1, 1]);
    Object.assign(paper, { reach: 1, scale: 0.01 });
    scene.setGlyphs(glyphs(["가"]));
    scene.render({ lamp: 0, fire: [0, 0, 0, 1], tilt, sheet: [0, 0, 0, 0], sheetBox: [0, 0, 0], flame: new Fire.Flame(can), sparks: new Float32Array([0, 0, 0, 1, 0, 0, 1]), time: 0 });
    scene.dropPaper(paper);
  }

  document.fonts.load(`400 60px "Gasoek One"`, "감정전용").catch(() => {}).then(() => {
    const c = document.createElement("canvas"), g = c.getContext("2d");
    c.width = 384; c.height = 192;
    g.fillStyle = "#fffdf6"; g.fillRect(0, 0, 384, 192);
    g.strokeStyle = INK; g.lineWidth = 8; g.strokeRect(14, 14, 356, 164);
    g.fillStyle = INK; g.font = `400 80px "Gasoek One", ${FONT}`; g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText("감정 전용", 192, 100);
    scene.setLabel(c); rehearse(); place();
  });
})();

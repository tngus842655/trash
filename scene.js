// 화면 그리기(WebGL2). 방, 쓰레기통, 종이, 불을 한 카메라로 그린다.
// 세상의 원점은 쓰레기통 바닥 한가운데이고, 그 깊이에서 길이 1이 화면 1픽셀이다.
const Scene = (() => {
  const MAX_BALLS = 24;
  const SUN = (v => v.map(x => x / Math.hypot(...v)))([-0.42, 0.72, 0.6]); // 방 불빛이 오는 방향

  const HEAD = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2DShadow;
const float TAU = 6.2831853;
`;

  const CAMERA = `
uniform vec2 uView, uBin;
uniform vec3 uEye; // 소실점의 화면 좌표와 눈까지의 거리
vec4 project(vec3 p) {
  float w = 1.0 - p.z / uEye.z;
  vec2 s = uEye.xy * w + vec2(uBin.x + p.x, uBin.y - p.y) - uEye.xy;
  return vec4(s.x / uView.x * 2.0 - w, w - s.y / uView.y * 2.0, 0.6607 - 1.6786 * p.z / uEye.z, w);
}
`;

  const NOISE = `
// 칸 번호로 만드는 난수. 실수로 계산하면 기기마다 반올림이 달라 무늬가 어긋나므로 정수로만 섞는다.
float hash(vec2 p) {
  uvec2 q = uvec2(ivec2(floor(p))) * uvec2(1597334677u, 3812015801u);
  uint n = q.x ^ q.y;
  n = (n ^ (n >> 15)) * 2246822519u; n = (n ^ (n >> 13)) * 3266489917u;
  return float((n ^ (n >> 16)) >> 8) / 16777216.0;
}
vec3 hash3(vec2 p) { return vec3(hash(p), hash(p + 17.0), hash(p + 41.0)); }
float noise(vec2 p) {
  vec2 i = floor(p), f = p - i; f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
`;

  const LIGHT = `
uniform vec3 uSun;
uniform float uLamp;  // 방 불빛 세기
uniform vec4 uFire;   // 불의 위치와 세기
uniform vec4 uCan;    // 쓰레기통 아래 반지름, 위 반지름, 높이, 철사 굵기 절반
const vec3 GLOW = vec3(1.0, 0.38, 0.09);
const float AROUND = 22.0, ROWS = 7.0;

float thread(float d, float w, float b) { return (1.0 - smoothstep(max(w - b, 0.0), w + b, d)) * min(1.0, 1.3 * w / b); }

// p에서 d 방향으로 나갈 때 철망에 가려지는 정도. 멀수록 그림자가 번진다.
float wireShade(vec3 p, vec3 d, float far, float soft) {
  float k = (uCan.y - uCan.x) / uCan.z, r = uCan.x + k * p.y;
  float a = dot(d.xz, d.xz) - k * k * d.y * d.y, b = dot(p.xz, d.xz) - k * d.y * r, c = dot(p.xz, p.xz) - r * r;
  float q = b * b - a * c, s = 0.0;
  if (q <= 0.0) return 0.0;
  q = sqrt(q);
  for (int i = 0; i < 2; i++) {
    float t = (i == 0 ? -b - q : -b + q) / a;
    if (t <= 0.0 || t >= far) continue;
    vec3 h = p + d * t;
    float v = h.y / uCan.z, blur = soft * t + 0.6;
    if (v < -0.03 || v > 1.05) continue;
    float u = atan(h.x, h.z) / TAU * AROUND;
    vec2 g = abs(fract(vec2(u + v * ROWS, u - v * ROWS) + 0.5) - 0.5) / length(vec2(AROUND / (TAU * length(h.xz)), ROWS / uCan.z));
    float m = max(thread(g.x, uCan.w, blur), thread(g.y, uCan.w, blur)) * step(0.0, v) * step(v, 1.0);
    m = max(m, max(thread(abs(v - 1.0) * uCan.z, uCan.w * 2.4, blur), thread(abs(v) * uCan.z, uCan.w * 2.0, blur)));
    s = 1.0 - (1.0 - s) * (1.0 - m);
  }
  return s;
}
vec3 finish(vec3 c) { return pow(max(c, 0.0), vec3(1.0 / 2.2)); }
`;

  const SHADERS = {
    room: [`
layout(location = 0) in vec2 aUv;
out vec2 vS;
uniform vec2 uView;
void main() {
  vS = vec2(aUv.x, 1.0 - aUv.y) * uView;
  gl_Position = vec4(aUv * 2.0 - 1.0, 1.0, 1.0);
}`, CAMERA + NOISE + LIGHT + `
in vec2 vS;
out vec4 o;
uniform float uWall;
uniform vec4 uSheet;     // 떠 있는 종이의 중심과 그림자 세기
uniform vec3 uSheetBox;  // 그 종이의 가로 절반, 세로 절반, 모서리 둥글기
uniform vec4 uBalls[${MAX_BALLS}];
uniform float uCount;
void main() {
  vec3 eye = vec3(uEye.x - uBin.x, uBin.y - uEye.y, uEye.z);
  vec3 dir = vec3(vS.x - uBin.x, uBin.y - vS.y, 0.0) - eye;
  float tw = 1.0 + uWall / uEye.z, tf = dir.y < 0.0 ? -eye.y / dir.y : 1e6;
  bool ground = tf < tw;
  vec3 p = eye + dir * min(tf, tw), n = ground ? vec3(0, 1, 0) : vec3(0, 0, 1);
  vec3 pink = vec3(1.0, 0.283, 0.434) * (ground ? 0.9 : 1.0);

  // 걸레받이
  if (!ground) pink *= mix(vec3(1.0), vec3(0.93, 0.80, 0.84), 1.0 - smoothstep(12.5, 13.5, p.y));

  float dark = wireShade(p + n * 0.5, uSun, 1e5, 0.022) * 0.8;
  float t = (uSheet.z - p.z) / uSun.z;
  if (uSheet.w > 0.0 && t > 0.0) {
    float b = 5.0 + t * 0.07;
    vec2 q = abs(p.xy + uSun.xy * t - uSheet.xy) - uSheetBox.xy + uSheetBox.z;
    float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - uSheetBox.z;
    dark = 1.0 - (1.0 - dark) * (1.0 - uSheet.w * (1.0 - smoothstep(-b, b, d)));
  }
  for (int i = 0; i < ${MAX_BALLS}; i++) {
    if (float(i) >= uCount) break;
    vec3 c = uBalls[i].xyz - p; float t = dot(c, uSun), b = 1.5 + t * 0.06;
    if (t < 0.0) continue;
    dark = 1.0 - (1.0 - dark) * (1.0 - 0.85 * (1.0 - smoothstep(-b, b, length(c - uSun * t) - uBalls[i].w)));
  }
  // 바닥에 닿은 자리의 어둠
  float touch = ground ? 0.55 * (1.0 - smoothstep(uCan.x * 0.7, uCan.x * 1.35, length(p.xz))) : 0.0;
  vec2 far = (vS - uView * vec2(0.28, 0.2)) / max(uView.x, uView.y);
  float fall = mix(1.03, 0.80, smoothstep(0.1, 1.0, length(far)));
  vec3 light = uLamp * fall * ((0.47 - 0.3 * touch) + 0.95 * max(dot(n, uSun), 0.0) * (1.0 - dark)) * vec3(1.0);

  // 통 안의 불빛. 철망 그림자가 벽으로 퍼진다.
  vec3 f = uFire.xyz - p; float d2 = dot(f, f), size = uCan.z;
  float glow = uFire.w * (0.12 + max(dot(n, f) / sqrt(d2), 0.0)) / (1.0 + d2 / (size * size * 0.34));
  if (uFire.w > 0.0) light += GLOW * 6.5 * glow * (1.0 - 0.88 * wireShade(p + n * 0.5, f, 1.0, 3.2 * uCan.w));
  light += vec3(0.010, 0.006, 0.012) * (1.0 - uLamp);
  vec3 c = pink * light;
  c = mix(c / (1.0 + 0.3 * c), c, uLamp);
  o = vec4(finish(c) + (hash(gl_FragCoord.xy) - 0.5) / 160.0, 1.0);
}`],

    // 빛이 보는 방향에서 종이까지의 거리만 그린다(접힌 종이끼리의 그림자용).
    depth: [`
layout(location = 0) in vec3 aPos;
uniform mat3 uTurn; uniform vec3 uAt; uniform float uSize;
uniform vec3 uSun, uLx, uLy, uLc; uniform float uLs;
void main() {
  vec3 q = uTurn * aPos * uSize + uAt - uLc;
  gl_Position = vec4(dot(q, uLx) / uLs, dot(q, uLy) / uLs, -dot(q, uSun) / uLs, 1.0);
}`, `void main() {}`],

    paper: [CAMERA + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
layout(location = 2) in vec3 aUvo;
uniform mat3 uTurn; uniform vec3 uAt; uniform float uSize;
out vec3 vP, vN, vO, vU;
void main() {
  vO = aPos; vU = aUvo; vN = uTurn * aNor;
  vP = uTurn * aPos * uSize + uAt;
  gl_Position = project(vP);
}`, CAMERA + NOISE + LIGHT + `
in vec3 vP, vN, vO, vU;
out vec4 o;
uniform sampler2D uInk;
uniform sampler2DShadow uShade;
uniform vec3 uLx, uLy, uLc; uniform float uLs;
uniform vec2 uPaper;                 // 종이 크기(px)
uniform float uCrease, uLit, uBurn, uSeed;
const vec2 TAP[12] = vec2[12](vec2(.13,.19), vec2(-.34,.22), vec2(.28,-.38), vec2(-.21,-.49), vec2(.63,.12), vec2(-.66,-.08), vec2(.35,.68), vec2(-.25,.78), vec2(.71,-.55), vec2(-.77,.52), vec2(.05,-.92), vec2(-.72,-.65));

// 종이를 잘게 나눈 칸. 칸마다 기울기가 달라 구김살로 보인다. w는 칸 경계까지의 거리.
vec4 cells(vec2 p) {
  vec2 i = floor(p), f = p - i, id = i; float a = 9.0, b = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = vec2(x, y), h = vec2(hash(i + c), hash(i + c + 9.0)); float d = length(c + h - f);
    if (d < a) { b = a; a = d; id = i + c; } else if (d < b) b = d;
  }
  return vec4(hash3(id) * 2.0 - 1.0, b - a);
}

void main() {
  vec3 n = normalize(vN) * (gl_FrontFacing ? 1.0 : -1.0);
  vec2 s = vU.xy * uPaper;
  vec4 big = cells(s / 19.0 + uSeed), tiny = cells(s / 8.0 + uSeed * 1.7);
  n = normalize(n + uCrease * (big.xyz * 0.34 + tiny.xyz * 0.2));
  float ao = vU.z * (1.0 - uCrease * 0.16 * (1.0 - smoothstep(0.0, 0.14, big.w)));

  vec3 ink = texture(uInk, vU.xy).rgb;
  vec3 paper = gl_FrontFacing ? pow(ink, vec3(2.2)) : vec3(0.93, 0.88, 0.89);

  vec3 q = vP - uLc;
  vec3 l = vec3(dot(q, uLx), dot(q, uLy), -dot(q, uSun)) / uLs * 0.5 + 0.5;
  float lit = 0.0, turn = hash(gl_FragCoord.xy) * TAU; mat2 spin = mat2(cos(turn), sin(turn), -sin(turn), cos(turn));
  for (int i = 0; i < 12; i++) lit += texture(uShade, vec3(l.xy + spin * TAP[i] * 2.6 / uLs, l.z - 1.4 / uLs));
  lit /= 12.0;
  lit *= 1.0 - 0.75 * wireShade(vP, uSun, 1e5, 0.03) * uLit;

  vec3 light = uLamp * (vec3(0.42, 0.37, 0.39) * ao + 0.98 * max(dot(n, uSun), 0.0) * lit + vec3(0.10, 0.035, 0.055) * (0.5 - 0.5 * n.y) * ao);
  vec3 f = uFire.xyz - vP; float d = length(f), facing = dot(n, f / d);
  light += GLOW * uFire.w * (max(facing, 0.0) * 2.2 + max(-facing, 0.0) * 0.5) * (0.4 + 0.6 * ao) / (1.0 + d * d / (uCan.y * uCan.y * 0.8));
  light += (vec3(0.012, 0.008, 0.010) + vec3(0.17, 0.045, 0.02) * uFire.w * ao) * (1.0 - uLamp);

  vec3 c = paper * light;
  c = mix(paper, 1.05 * (1.0 - exp(-1.95 * c)), uLit);

  if (uBurn > 0.0) {
    // 가장자리부터 갈색, 검정, 불씨를 거쳐 사라진다.
    vec2 g = vO.xy / 13.0 + vO.z / 17.0 + uSeed;
    float gone = uBurn * 1.75 - 0.45 - (noise(g) * 0.55 + noise(g * 2.7) * 0.3 + noise(g * 6.0) * 0.15);
    if (gone > 0.16) discard;
    c *= mix(vec3(1.0), vec3(0.42, 0.22, 0.1), smoothstep(-0.42, -0.2, gone));
    c *= 1.0 - 0.94 * smoothstep(-0.24, -0.06, gone);
    c += vec3(2.4, 0.52, 0.06) * smoothstep(0.03, 0.15, gone) * (0.6 + 0.4 * noise(g * 5.0));
  }
  o = vec4(finish(c), 1.0);
}`],

    // 철망. 원뿔 면 위에 비스듬한 철사 무늬를 계산해서 그린다.
    wire: [CAMERA + `
layout(location = 0) in vec2 aAv;
uniform vec4 uCan; uniform vec2 uTilt;
out vec2 vG; out vec3 vP, vN, vT;
void main() {
  float a = aAv.x * TAU, r = mix(uCan.x, uCan.y, aAv.y);
  vG = aAv; vN = vec3(sin(a), 0.0, cos(a)); vT = vec3(cos(a), 0.0, -sin(a));
  vP = vec3(sin(a) * r, aAv.y * uCan.z, cos(a) * r);
  vP.xz += uTilt * vP.y;
  gl_Position = project(vP);
}`, CAMERA + LIGHT + `
in vec2 vG; in vec3 vP, vN, vT;
out vec4 o;
uniform float uInside;
void main() {
  float r = mix(uCan.x, uCan.y, vG.y);
  vec2 slope = vec2(AROUND / (TAU * r), ROWS / uCan.z), g = vec2(vG.x * AROUND + vG.y * ROWS, vG.x * AROUND - vG.y * ROWS);
  float px = 1.0 / length(slope); vec2 e = (fract(g + 0.5) - 0.5) * px, w = fwidth(g), aa = w * px * 0.7;
  vec2 c = 1.0 - smoothstep(vec2(uCan.w) - aa, vec2(uCan.w) + aa, abs(e));
  c = mix(c, vec2(1.6 * uCan.w / px), smoothstep(0.25, 0.7, w));
  float cover = max(c.x, c.y); if (cover < 0.01) discard;
  bool first = c.x > c.y;
  float side = clamp((first ? e.x : e.y) / uCan.w, -1.0, 1.0);
  vec3 across = normalize(vT * slope.x + vec3(0, first ? slope.y : -slope.y, 0));
  vec3 n = normalize((uInside > 0.5 ? -vN : vN) * sqrt(1.0 - side * side * 0.96) + across * side);
  vec3 eye = normalize(vec3(uEye.x - uBin.x, uBin.y - uEye.y, uEye.z) - vP), h = normalize(uSun + eye);
  vec3 col = uLamp * (vec3(0.022, 0.014, 0.018) + 0.05 * max(dot(n, uSun), 0.0) + 0.55 * pow(max(dot(n, h), 0.0), 22.0));
  vec3 f = uFire.xyz - vP; float d = length(f); f /= d;
  col += GLOW * uFire.w * (0.5 * max(dot(n, f), 0.0) + 1.6 * pow(max(dot(n, normalize(f + eye)), 0.0), 14.0)) / (1.0 + d * d / (uCan.y * uCan.y));
  o = vec4(finish(col), 1.0) * cover;
}`],

    solid: [CAMERA + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aNor;
uniform vec2 uTilt;
out vec3 vP, vN;
void main() { vN = aNor; vP = aPos; vP.xz += uTilt * vP.y; gl_Position = project(vP); }`, CAMERA + LIGHT + `
in vec3 vP, vN;
out vec4 o;
void main() {
  vec3 n = normalize(vN), eye = normalize(vec3(uEye.x - uBin.x, uBin.y - uEye.y, uEye.z) - vP);
  float shade = n.y > 0.95 ? 1.0 - 0.7 * wireShade(vP + vec3(0, 1, 0), uSun, 1e5, 0.02) : 1.0;
  vec3 col = uLamp * (vec3(0.024, 0.016, 0.02) + 0.07 * max(dot(n, uSun), 0.0) * shade + 0.7 * pow(max(dot(n, normalize(uSun + eye)), 0.0), 30.0));
  vec3 f = uFire.xyz - vP; float d = length(f); f /= d;
  col += GLOW * uFire.w * (0.5 * max(dot(n, f), 0.0) + 1.5 * pow(max(dot(n, normalize(f + eye)), 0.0), 16.0)) / (1.0 + d * d / (uCan.y * uCan.y));
  o = vec4(finish(col), 1.0);
}`],

    // 통에 붙은 이름표
    label: [CAMERA + `
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec2 aUv;
uniform vec2 uTilt;
out vec3 vP; out vec2 vU;
void main() { vU = aUv; vP = aPos; vP.xz += uTilt * vP.y; gl_Position = project(vP); }`, CAMERA + LIGHT + `
in vec3 vP; in vec2 vU;
out vec4 o;
uniform sampler2D uInk;
void main() {
  vec3 n = normalize(vec3(vP.x, 0.0, vP.z)), c = pow(texture(uInk, vU).rgb, vec3(2.2));
  vec3 light = vec3(uLamp * (0.45 + 0.9 * max(dot(n, uSun), 0.0))) + GLOW * uFire.w * 0.10 + 0.01;
  o = vec4(finish(1.05 * (1.0 - exp(-1.95 * c * light))), 1.0);
}`],

    flame: [CAMERA + `
layout(location = 0) in vec2 aUv;
uniform vec4 uBox; // 불 계산 칸이 놓인 자리: 왼쪽, 아래, 너비, 높이
out vec2 vU; out vec3 vP;
void main() { vU = aUv; vP = vec3(uBox.xy + aUv * uBox.zw, 0.0); gl_Position = project(vP); }`, NOISE + `
in vec2 vU; in vec3 vP;
out vec4 o;
uniform sampler2D uField;
uniform vec4 uBox;
uniform float uTime, uLamp;
// 계산 칸이 네모나게 드러나지 않도록 둘레 칸까지 섞어 읽는다.
vec2 field(vec2 uv) {
  vec2 size = vec2(textureSize(uField, 0)), p = uv * size - 0.5, f = fract(p), g = 1.0 - f; p -= f;
  vec2 w0 = g * g * g / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 a = w0 + w1, b = w2 + w3, lo = (p - 0.5 + w1 / a) / size, hi = (p + 1.5 + w3 / b) / size;
  return a.y * (a.x * texture(uField, lo).rg + b.x * texture(uField, vec2(hi.x, lo.y)).rg)
       + b.y * (a.x * texture(uField, vec2(lo.x, hi.y)).rg + b.x * texture(uField, hi).rg);
}
void main() {
  vec2 g = vP.xy / uBox.z * vec2(24.0, 12.0), up = vec2(0.0, uTime * 5.5);
  vec2 bend = vec2(noise(g - up), noise(g + 31.0 - up)) + 0.5 * vec2(noise(g * 2.2 - up * 1.7), noise(g * 2.2 + 57.0 - up * 1.7)) - 0.75;
  vec2 f = field(vU + bend * vec2(0.040, 0.075 * uBox.z / uBox.w));
  float lick = noise(g * vec2(1.5, 1.2) - up * 1.5) * 0.6 + noise(g * vec2(3.4, 2.6) - up * 2.4) * 0.4;
  float t = f.r * (0.62 + 0.76 * lick);
  vec3 c = mix(vec3(0.80, 0.07, 0.0), vec3(1.0, 0.36, 0.02), smoothstep(0.10, 0.25, t));
  c = mix(c, vec3(1.0, 0.70, 0.14), smoothstep(0.22, 0.46, t));
  c = mix(c, vec3(1.0, 0.95, 0.72), smoothstep(0.48, 0.85, t));
  float a = smoothstep(0.07, 0.19, t);
  float smoke = (1.0 - exp(-4.0 * f.g)) * smoothstep(0.0, 0.09 * uBox.z, vP.y) * (1.0 - a) * mix(0.10, 0.75 * (0.35 + lick), uLamp);
  vec3 grey = mix(vec3(0.20, 0.12, 0.12), vec3(1.0, 0.96, 0.97), uLamp);
  o = vec4(c * a + grey * smoke, a * 0.9 + smoke);
}`],

    // 불티와, 타면서 떠오르는 글자들
    spark: [CAMERA + `
layout(location = 0) in vec4 aPos;  // 위치와 크기
layout(location = 1) in vec3 aLook; // 기울기, 글자 번호(-1이면 불티), 남은 열기
uniform float uDpr;
out vec3 vL;
void main() {
  vL = aLook;
  gl_Position = project(aPos.xyz);
  gl_PointSize = aPos.w * uDpr / gl_Position.w;
}`, NOISE + `
in vec3 vL;
out vec4 o;
uniform sampler2D uGlyphs;
uniform float uLamp;
void main() {
  vec2 p = gl_PointCoord - 0.5; float heat = vL.z;
  vec3 hot = mix(vec3(0.75, 0.05, 0.0), vec3(1.0, 0.45, 0.06), smoothstep(0.05, 0.4, heat));
  hot = mix(hot, vec3(1.0, 0.92, 0.62), smoothstep(0.45, 1.0, heat));
  if (vL.y < 0.0) {
    float r = length(p), a = smoothstep(0.5, 0.0, r); a = a * a * 0.55 + smoothstep(0.2, 0.08, r);
    o = vec4(hot * a * min(1.0, heat * 4.0), 0.0);
    return;
  }
  float c = cos(vL.x), s = sin(vL.x); p = mat2(c, s, -s, c) * p * 1.42 + 0.5;
  if (p.x < 0.0 || p.y < 0.0 || p.x > 1.0 || p.y > 1.0) discard;
  vec2 cell = vec2(mod(vL.y, 8.0), floor(vL.y / 8.0));
  float ink = texture(uGlyphs, (cell + p) / 8.0).r;
  float eaten = smoothstep(0.0, 0.18, heat * 1.5 + 0.12 - noise(p * 9.0 + vL.y * 3.0));
  o = vec4(hot * ink * eaten, ink * eaten * 0.6);
}`],
  };

  function ring(r, y, tube) { // 테두리 철사(도넛 모양)
    const out = [], A = 96, B = 10, at = (i, j) => {
      const a = i / A * Math.PI * 2, b = j / B * Math.PI * 2, c = Math.cos(b);
      return [Math.sin(a) * (r + tube * c), y + tube * Math.sin(b), Math.cos(a) * (r + tube * c), Math.sin(a) * c, Math.sin(b), Math.cos(a) * c];
    };
    for (let i = 0; i < A; i++) for (let j = 0; j < B; j++) out.push(...at(i, j), ...at(i + 1, j), ...at(i + 1, j + 1), ...at(i, j), ...at(i + 1, j + 1), ...at(i, j + 1));
    return out;
  }

  function disc(r, y) {
    const out = [];
    for (let i = 0; i < 64; i++) for (const k of [null, i, i + 1]) {
      const a = k / 64 * Math.PI * 2, s = k === null ? 0 : r;
      out.push(Math.sin(a) * s, y, Math.cos(a) * s, 0, 1, 0);
    }
    return out;
  }

  return class Scene {
    constructor(canvas) {
      this.canvas = canvas;
      this.papers = new Set();
      this.view = null;
      this.gl = canvas.getContext("webgl2", { alpha: false, antialias: true, powerPreference: "high-performance" });
      if (!this.gl) return;
      canvas.addEventListener("webglcontextlost", e => { e.preventDefault(); this.lost = true; });
      canvas.addEventListener("webglcontextrestored", () => { this.lost = false; this.build(); if (this.onrestore) this.onrestore(); });
      this.build();
    }

    build() {
      const gl = this.gl;
      this.prog = {};
      const jobs = Object.entries(SHADERS).map(([name, [vs, fs]]) => {
        const id = gl.createProgram();
        const parts = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
          const s = gl.createShader(type);
          gl.shaderSource(s, HEAD + src); gl.compileShader(s); gl.attachShader(id, s);
          return s;
        });
        gl.linkProgram(id);
        return { name, id, parts };
      });
      for (const { name, id, parts } of jobs) {
        if (!gl.getProgramParameter(id, gl.LINK_STATUS)) throw new Error(name + ": " + parts.map(s => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(id));
        const u = {};
        for (let i = 0; i < gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS); i++) {
          const key = gl.getActiveUniform(id, i).name.replace("[0]", "");
          u[key] = gl.getUniformLocation(id, key);
        }
        this.prog[name] = { id, u };
      }

      const cone = [];
      for (let i = 0; i < 96; i++) { const a = i / 96 - 0.5, b = a + 1 / 96; cone.push(a, 0, b, 0, b, 1, a, 0, b, 1, a, 1); }
      this.cone = this.shape(new Float32Array(cone), [2]);
      this.quad = this.shape(new Float32Array([0, 0, 1, 0, 1, 1, 0, 0, 1, 1, 0, 1]), [2]);
      this.dots = this.shape(new Float32Array(0), [4, 3], true);

      // 접힌 종이끼리의 그림자를 담는 그림
      this.shadeSize = 1024;
      this.shade = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, this.shade);
      gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, this.shadeSize, this.shadeSize);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      this.shadeBuf = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuf);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shade, 0);
      gl.drawBuffers([gl.NONE]);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);

      this.field = this.rim = this.foot = this.label = null;
      this.labelTex = this.image(this.labelImage);
      this.glyphTex = this.image(this.glyphImage);
      for (const p of this.papers) this.upload(p);
      if (this.view) this.resize(this.view);
    }

    shape(data, sizes, dynamic) {
      const gl = this.gl, vao = gl.createVertexArray(), buf = gl.createBuffer(), stride = sizes.reduce((a, b) => a + b);
      gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, data, dynamic ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW);
      sizes.reduce((at, size, i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride * 4, at * 4); return at + size; }, 0);
      gl.bindVertexArray(null);
      return { vao, buf, count: data.length / stride, stride };
    }

    refill(shape, data) {
      const gl = this.gl;
      gl.bindBuffer(gl.ARRAY_BUFFER, shape.buf); gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
      shape.count = data.length / shape.stride;
    }

    free(shape) { if (shape) { this.gl.deleteVertexArray(shape.vao); this.gl.deleteBuffer(shape.buf); } }

    image(source) {
      if (!source) return null;
      const gl = this.gl, tex = gl.createTexture(), aniso = gl.getExtension("EXT_texture_filter_anisotropic");
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      return tex;
    }

    setLabel(source) { this.labelImage = source; this.gl.deleteTexture(this.labelTex); this.labelTex = this.image(source); }
    setGlyphs(source) { this.glyphImage = source; this.gl.deleteTexture(this.glyphTex); this.glyphTex = this.image(source); }

    // 종이 한 장. image는 글이 적힌 그림, data는 Paper.Sheet.mesh()의 배열이다.
    addPaper(image, data, size) {
      const paper = { image, data, size, at: [0, 0, 0], turn: [1, 0, 0, 0, 1, 0, 0, 0, 1], scale: 1, crease: 0, lit: 0, burn: 0, seed: Math.random() * 50 };
      this.papers.add(paper);
      this.upload(paper);
      return paper;
    }
    upload(paper) { paper.tex = this.image(paper.image); paper.shape = this.shape(paper.data, [3, 3, 3], true); }
    bend(paper, data) { paper.data = data; this.refill(paper.shape, data); }
    dropPaper(paper) { this.papers.delete(paper); this.gl.deleteTexture(paper.tex); this.free(paper.shape); }

    // view: { w, h, dpr, bin: {x, y, r0, r1, h}, eye: [x, y, 거리], wall }
    resize(view) {
      this.view = view;
      const { w, h, dpr, bin } = view, wire = this.wireSize = 0.62 + bin.h / 330;
      this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
      [this.rim, this.foot, this.label].forEach(s => this.free(s));
      this.rim = this.shape(new Float32Array(ring(bin.r1, bin.h, wire * 2.3)), [3, 3]);
      this.foot = this.shape(new Float32Array([...disc(bin.r0 - 1, 2), ...ring(bin.r0, wire * 2, wire * 2)]), [3, 3]);
      const tag = [], lo = bin.h * 0.60, hi = lo + bin.h * 0.2, wide = 0.36;
      const at = (i, v) => { const a = (i / 12 - 0.5) * 2 * wide, y = lo + (hi - lo) * v, r = bin.r0 + (bin.r1 - bin.r0) * y / bin.h + 2.5; return [Math.sin(a) * r, y, Math.cos(a) * r, i / 12, 1 - v]; };
      for (let i = 0; i < 12; i++) tag.push(...at(i, 0), ...at(i + 1, 0), ...at(i + 1, 1), ...at(i, 0), ...at(i + 1, 1), ...at(i, 1));
      this.label = this.shape(new Float32Array(tag), [3, 2]);
    }

    use(name, values) {
      const gl = this.gl, { id, u } = this.prog[name];
      gl.useProgram(id);
      for (const set of [this.shared, values]) for (const key in set) {
        const at = u[key], v = set[key];
        if (!at) continue;
        if (typeof v === "number") gl.uniform1f(at, v);
        else if (v.length === 2) gl.uniform2fv(at, v);
        else if (v.length === 3) gl.uniform3fv(at, v);
        else if (v.length === 9) gl.uniformMatrix3fv(at, false, v);
        else gl.uniform4fv(at, v);
      }
      return u;
    }

    draw(shape) { const gl = this.gl; gl.bindVertexArray(shape.vao); gl.drawArrays(gl.TRIANGLES, 0, shape.count); }
    bind(unit, tex) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); }

    // now: { lamp, fire: [x, y, z, 세기], tilt: [x, z], sheet, sheetBox, flame, sparks, time }
    render(now) {
      if (this.lost || !this.view) return;
      const gl = this.gl, { w, h, dpr, bin, eye, wall } = this.view, papers = [...this.papers];
      const lx = (v => v.map(x => x / Math.hypot(...v)))([SUN[2], 0, -SUN[0]]);
      const ly = [SUN[1] * lx[2] - SUN[2] * lx[1], SUN[2] * lx[0] - SUN[0] * lx[2], SUN[0] * lx[1] - SUN[1] * lx[0]];
      this.shared = { uView: [w, h], uBin: [bin.x, bin.y], uEye: eye, uSun: SUN, uLamp: now.lamp, uFire: now.fire, uCan: [bin.r0, bin.r1, bin.h, this.wireSize], uTilt: now.tilt, uLx: lx, uLy: ly };

      // 1. 종이끼리의 그림자
      gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.depthMask(true);
      const lo = [0, 0, 0], hi = [0, bin.h, 0];
      for (const p of papers) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], p.at[i] - p.reach); hi[i] = Math.max(hi[i], p.at[i] + p.reach); }
      const centre = lo.map((v, i) => (v + hi[i]) / 2), span = Math.hypot(...lo.map((v, i) => hi[i] - v)) / 2 + 4;
      Object.assign(this.shared, { uLc: centre, uLs: span });
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuf);
      gl.viewport(0, 0, this.shadeSize, this.shadeSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 2);
      for (const p of papers) { this.use("depth", { uTurn: p.turn, uAt: p.at, uSize: p.scale }); this.draw(p.shape); }
      gl.disable(gl.POLYGON_OFFSET_FILL);

      // 2. 방
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.depthMask(false); gl.disable(gl.DEPTH_TEST);
      const inBin = papers.filter(p => p.inBin).slice(0, MAX_BALLS), balls = new Float32Array(MAX_BALLS * 4);
      inBin.forEach((p, i) => balls.set([...p.at, p.reach * (1 - p.burn)], i * 4));
      this.use("room", { uWall: wall, uSheet: now.sheet, uSheetBox: now.sheetBox, uBalls: balls, uCount: inBin.length });
      this.draw(this.quad);

      // 3. 통의 뒤쪽 절반
      gl.enable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.FRONT);
      this.use("wire", { uInside: 1 }); this.draw(this.cone);
      gl.disable(gl.CULL_FACE); gl.depthMask(true);
      this.use("solid", {}); this.draw(this.foot); this.draw(this.rim);

      // 4. 종이
      gl.disable(gl.BLEND);
      this.bind(1, this.shade);
      for (const p of papers) {
        this.bind(0, p.tex);
        const u = this.use("paper", { uTurn: p.turn, uAt: p.at, uSize: p.scale, uPaper: p.size, uCrease: p.crease, uLit: p.lit, uBurn: p.burn, uSeed: p.seed });
        gl.uniform1i(u.uInk, 0); gl.uniform1i(u.uShade, 1);
        this.draw(p.shape);
      }

      // 5. 불
      gl.enable(gl.BLEND); gl.depthMask(false);
      if (now.flame) this.drawFlame(now.flame, now.time);

      // 6. 통의 앞쪽 절반과 이름표
      gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK);
      this.use("wire", { uInside: 0 }); this.draw(this.cone);
      gl.disable(gl.CULL_FACE);
      if (this.labelTex) { this.bind(0, this.labelTex); gl.uniform1i(this.use("label", {}).uInk, 0); this.draw(this.label); }

      // 7. 불티
      if (now.sparks && now.sparks.length) {
        this.refill(this.dots, now.sparks);
        this.bind(0, this.glyphTex);
        gl.uniform1i(this.use("spark", { uDpr: dpr }).uGlyphs, 0);
        gl.bindVertexArray(this.dots.vao); gl.drawArrays(gl.POINTS, 0, this.dots.count);
      }
      gl.bindVertexArray(null);
    }

    drawFlame({ nx, ny, box, pixels }, time) {
      const gl = this.gl;
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      if (!this.field || this.field.nx !== nx || this.field.ny !== ny) {
        if (this.field) gl.deleteTexture(this.field.tex);
        this.field = { nx, ny, tex: gl.createTexture() };
        this.bind(0, this.field.tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, nx, ny, 0, gl.RG, gl.UNSIGNED_BYTE, pixels);
        for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
      } else {
        this.bind(0, this.field.tex);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, nx, ny, gl.RG, gl.UNSIGNED_BYTE, pixels);
      }
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
      gl.uniform1i(this.use("flame", { uBox: box, uTime: time }).uField, 0);
      this.draw(this.quad);
    }
  };
})();

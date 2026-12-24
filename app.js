const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const $ = (query, from = document) => from.querySelector(query);
const clamp = (x, low = 0, high = 1) => Math.min(high, Math.max(low, x));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (x) => x * x * (3 - 2 * x);
const ramp = (x, from, to) => ease(clamp((x - from) / (to - from)));
const PAPER = "#f4f5f2";
const INK = "#121315";
const HOT = "#e4123a";
const TURN = Math.PI / 180;

const copy = $("#copy");
copy.hidden = false;
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(copy.dataset.copy);
    copy.textContent = "Copied";
  } catch {
    getSelection().selectAllChildren(copy.previousElementSibling);
    copy.textContent = "Selected, now copy it";
  }
  setTimeout(() => (copy.textContent = "Copy"), 2400);
});

const vertex = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0.0, 1.0); }`;

// The picture is made of strings. In tune they lie side by side and nobody can
// tell. Out of tune they thin out, wave about, and stand up where it's bright.
// `uString` is how far each point of each string is from its place, in rows.
const ROWS = 64;
const COLS = 80;
const fragment = `#version 300 es
precision highp float;
uniform sampler2D uOld;
uniform sampler2D uNew;
uniform sampler2D uString;
uniform vec2 uSize;
uniform vec2 uFrom;
uniform float uTurn;
uniform float uTuned;
uniform float uTime;
uniform float uSharp;
uniform vec4 uPoint;
uniform vec4 uQuiet;
uniform vec3 uReach;
out vec4 color;
const float ROWS = ${ROWS}.0;
const float COLS = ${COLS}.0;
const vec3 ink = vec3(0.071, 0.075, 0.082);
float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }
vec3 both(vec2 at, float fresh) {
  if (fresh <= 0.0) return textureLod(uOld, at, 0.0).rgb;
  if (fresh >= 1.0) return textureLod(uNew, at, 0.0).rgb;
  return mix(textureLod(uOld, at, 0.0).rgb, textureLod(uNew, at, 0.0).rgb, fresh);
}
float swing(float row, float x) {
  if (uReach.z == 0.0) return 0.0;
  float c = x * (COLS - 1.0);
  float i = floor(c + 0.5);
  float f = c - i;
  int r = int(row);
  float a = texelFetch(uString, ivec2(int(max(i - 1.0, 0.0)), r), 0).r;
  float b = texelFetch(uString, ivec2(int(i), r), 0).r;
  float d = texelFetch(uString, ivec2(int(min(i + 1.0, COLS - 1.0)), r), 0).r;
  return a * 0.5 * (0.5 - f) * (0.5 - f) + b * (0.75 - f * f) + d * 0.5 * (0.5 + f) * (0.5 + f);
}
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  float high = uSize.y / ROWS;
  float x = pixel.x / uSize.x;
  float far = abs(pixel.x - uFrom.x) / max(uFrom.x, uSize.x - uFrom.x);
  float here = floor(pixel.y / high);
  color = vec4(ink, 1.0);
  // From the nearest string to the farthest: the first one that reaches this
  // pixel hides the rest, and so does the dark under it.
  for (int n = int(uReach.x); n >= -int(uReach.y); n--) {
    float row = here + float(n);
    if (row < 0.0 || row >= ROWS) continue;
    float y = (row + 0.5) * high;
    vec2 off = (vec2(pixel.x, y) - uPoint.xy) / uPoint.z;
    vec2 out2 = max(max(uQuiet.xy - vec2(pixel.x, y), vec2(pixel.x, y) - uQuiet.zw), 0.0);
    float calm = smoothstep(0.0, 70.0 * uSharp, length(out2));
    float loose = max(1.0 - uTuned, uPoint.w * exp(-dot(off, off))) * calm;
    float fresh = uTurn <= 0.0 ? 0.0 : smoothstep(0.0, 0.05, uTurn * (1.08 + 0.7 * hash(row + 3.0)) - far);
    vec2 at = vec2(x, y / uSize.y);
    vec3 seen = both(at, fresh);
    float light = dot(seen, vec3(0.3, 0.59, 0.11));
    float wave = 0.75 * sin(x * 17.0 + uTime * 2.3 + row * 0.33) + 0.5 * sin(x * 41.0 - uTime * 3.7 + row * 1.7);
    float push = swing(row, x) * calm + loose * loose * (wave * (0.35 + light) - light * 3.4);
    float half_ = 0.5 * high * mix(0.13 + 0.3 * light, 1.04, smoothstep(0.35, 1.0, 1.0 - loose));
    float down = pixel.y - (y + push * high);
    if (down < -half_ - 0.75) continue;
    float cover = 1.0 - smoothstep(half_ - 0.75, half_ + 0.75, abs(down));
    if (down < half_ && cover <= 0.0) continue;
    // Its own strip of the picture goes wherever the string goes.
    vec2 strip = vec2(x, clamp(pixel.y - push * high, 0.0, uSize.y) / uSize.y);
    vec3 paint = both(strip, fresh);
    paint = mix(paint, max(paint * 1.12, vec3(0.2)), min(loose * 1.6, 1.0));
    if (down < 0.0 && cover < 1.0) {
      // The top edge, softened onto the string behind it.
      vec2 behind = vec2(x, clamp(pixel.y, 0.0, uSize.y) / uSize.y);
      vec3 back = both(behind, fresh);
      color = vec4(mix(mix(back, ink, clamp(loose * 4.0 + abs(push), 0.0, 1.0)), paint, cover), 1.0);
    } else color = vec4(mix(ink, paint, cover), 1.0);
    return;
  }
}`;

// Real strings, pinned at both ends of the screen.
const makeStrings = () => {
  const off = new Float32Array(ROWS * COLS);
  const speed = new Float32Array(ROWS * COLS);
  const self = { off, energy: 0, most: 0 };
  self.step = (gone) => {
    if (!self.energy) return;
    const slices = 3;
    const d = Math.min(gone, 0.034) / slices;
    let most = 0;
    let wide = 0;
    for (let s = 0; s < slices; s++) {
      for (let r = 0; r < ROWS; r++) {
        const stiff = 620 + r * 9;
        for (let i = r * COLS + 1, end = (r + 1) * COLS - 1; i < end; i++) {
          speed[i] += ((off[i - 1] + off[i + 1] - 2 * off[i]) * 5200 - off[i] * stiff - speed[i] * 5.6) * d;
        }
        for (let i = r * COLS + 1, end = (r + 1) * COLS - 1; i < end; i++) {
          off[i] = clamp(off[i] + speed[i] * d, -3.6, 3.6);
          if (s === slices - 1) {
            const away = Math.abs(off[i]);
            if (away > wide) wide = away;
            most = Math.max(most, away + Math.abs(speed[i]) * 0.02);
          }
        }
      }
    }
    self.energy = most;
    self.most = wide;
    if (most < 0.035) self.still();
  };
  self.still = () => {
    off.fill(0);
    speed.fill(0);
    self.energy = 0;
    self.most = 0;
  };
  self.pluck = (x, row, force, wide = 5) => {
    if (row < 0 || row >= ROWS) return;
    const c = clamp(x) * (COLS - 1);
    for (let i = Math.max(1, Math.floor(c - wide * 2)); i <= Math.min(COLS - 2, c + wide * 2); i++) speed[row * COLS + i] += force * Math.exp(-((i - c) ** 2) / wide);
    self.energy = Math.max(self.energy, 0.2);
  };
  // All of them at once, for when the dial lands.
  self.twang = (force) => {
    for (let r = 0; r < ROWS; r++) self.pluck(0.5 + (Math.random() - 0.5) * 0.5, r, (r % 2 ? 1 : -1) * force * (0.5 + Math.random()), 60);
  };
  return self;
};

const makeField = () => {
  const canvas = document.createElement("canvas");
  canvas.className = "field";
  canvas.setAttribute("aria-hidden", "true");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) return null;
  const program = gl.createProgram();
  for (const [kind, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
    const shader = gl.createShader(kind);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) return null;
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, "at");
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // One picture per slot. A crossing needs two; the rest are the next ones.
  const slots = [0, 1, 2, 3].map(() => {
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    for (const [name, value] of [["MIN_FILTER", gl.LINEAR], ["MAG_FILTER", gl.LINEAR], ["WRAP_S", gl.CLAMP_TO_EDGE], ["WRAP_T", gl.CLAMP_TO_EDGE]]) {
      gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], value);
    }
    return { texture, key: "", used: 0, missing: null };
  });
  const uniform = {};
  for (const name of ["uOld", "uNew", "uString", "uSize", "uFrom", "uTurn", "uTuned", "uTime", "uSharp", "uPoint", "uQuiet", "uReach"]) uniform[name] = gl.getUniformLocation(program, name);
  gl.uniform1i(uniform.uOld, 0);
  gl.uniform1i(uniform.uNew, 1);
  gl.uniform1i(uniform.uString, 2);
  const bend = gl.createTexture();
  gl.activeTexture(gl.TEXTURE2);
  gl.bindTexture(gl.TEXTURE_2D, bend);
  for (const name of ["MIN_FILTER", "MAG_FILTER"]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl.NEAREST);
  for (const name of ["WRAP_S", "WRAP_T"]) gl.texParameteri(gl.TEXTURE_2D, gl[`TEXTURE_${name}`], gl.CLAMP_TO_EDGE);
  return { canvas, gl, uniform, slots };
};

const chainPeriod = 1352 / 760;
const fit = (key, x, y, w, extra = {}) => ({ key, x, y, w, turn: 0, wide: 1, show: 1, ...extra });

const art = {};
const tallness = (key) => art[key]?.ratio || 1;

// `t` is how many seconds this world has been on screen, `p` how far it has
// been scrolled. Both are 0 when it is first tuned in.
const sway = (t, seconds, by = 1) => Math.sin((t * 2 * Math.PI) / seconds) * by;

const worlds = {
  hello: (p, { W, D, tall, under }, t) => {
    // The six projects in one picture. `go` makes a piece a link to its station.
    const s = tall ? Math.min(W * 1.06, (D - under) * 1.12) : Math.min(W * 0.54, D * 1.08);
    const x = (n) => (tall ? W / 2 : W * 0.735) + (n - 0.5) * s;
    const y = (n) => (tall ? D - s * 0.86 : (D - s * 0.9) * 0.5) + n * s;
    const spin = t * 0.55 + p * 3;
    const face = Math.cos(spin);
    const coin = s * 0.23;
    return [
      fit("pal-sun", x(0.56), y(0.47), s * 0.86),
      fit("elo-chain", x(0.24), y(0.12), s * 0.12, { turn: 24 + sway(t, 7, 3), go: "elo" }),
      fit("lune-moon", x(0.75), y(0.2) + sway(t, 9, s * 0.012), s * 0.42, { go: "lune" }),
      fit("gar-pan-full", x(0.86), y(0.63), s * 0.52, { turn: t * 7 + p * 60, go: "garimpo" }),
      fit("learn-bits", x(0.41), y(0.31) + sway(t + 2, 8, s * 0.01), s * 0.26, { turn: -7 + sway(t, 11, 1.5), go: "learn" }),
      fit("pal-hay", x(0.42), y(0.74), s * 0.5, { go: "palheiro" }),
      fit("pal-needle", x(0.55), y(0.535), s * 0.034, { turn: 24, go: "palheiro" }),
      fit("pal-star", x(0.585), y(0.475), s * 0.06 * (1 + sway(t, 2.6, 0.18)), { turn: t * 24, go: "palheiro" }),
      ...[1, 0.5].map((n) => fit("ser-edge", x(0.13) + Math.sin(spin) * coin * 0.05 * n, y(0.68), coin, { wide: Math.max(Math.abs(face), 0.012), go: "serialmint" })),
      fit(face > 0 ? "ser-coin-eye" : "ser-coin-64", x(0.13), y(0.68), coin, { wide: Math.max(Math.abs(face), 0.004), go: "serialmint" }),
      fit("gar-nugget", x(0.68), y(0.86) + sway(t, 5, s * 0.01), s * 0.12, { turn: sway(t, 6, 8), go: "garimpo" }),
    ];
  },
  lune: (p, view, t) => {
    const { W, H, D, tall } = view;
    const moon = moonAt(view, p);
    const { k, top, size } = moon;
    const left = tall ? Math.min(0, Math.max(W - 1600 * k, W * 0.7 - 1313 * k)) : W - 1600 * k;
    const on = (x, y) => [left + x * k, top + y * k];
    const x = moon.x + toys.lune.dx;
    const y = moon.y + toys.lune.dy + sway(t, 12, size * 0.012);
    const [lampX, lampY] = on(1300, 773);
    return [
      fit("lune-stars", W / 2, H * 0.3, Math.max(W, H * 1.6), { show: 0.75 + sway(t, 4, 0.2) }),
      fit("lune-moon", x, y, size),
      fit("lune-land", left + 800 * k, top + 600 * k, 1600 * k),
      fit("lune-glint", x, top + 662 * k + size * 0.13, size * 0.42 * (1 + sway(t, 5, 0.04)), { show: mix(0.5, 1, p) * (0.88 + sway(t, 3.4, 0.12)) }),
      fit("lune-lamp", lampX, lampY, 160 * k, { show: 1 - ramp(p, 0.5, 0.62) }),
    ];
  },
  garimpo: (p, view, t) => {
    const { W, H, D, tall, under } = view;
    const { size, x, y } = panAt(view);
    const turn = -20 + p * 90 + t * 5 + toys.garimpo.spin;
    const man = tall ? Math.min(H * 0.26, W * 0.6, (D - under) * 1.1) : Math.min(H * 0.5, W * 0.3);
    const manX = tall ? W * 0.17 : W * 0.5;
    const ground = D + (tall ? 8 : 4);
    const hills = Math.max(W * 1.15, 900);
    return [
      fit("gar-pan-full", x, y, size, { turn }),
      fit("gar-pan-few", x, y, size, { turn, show: Math.max(ramp(p, 0.35, 0.9), toys.garimpo.washed) }),
      fit("gar-hills", W * 0.46, ground, hills, { foot: 1, drop: 0.45 }),
      fit("gar-stand", manX, ground + man * 0.03, man * 0.42, { foot: 1 }),
      fit("gar-nugget", manX + man * 0.42 * 0.33, ground + man * 0.03 - man * 0.42 * tallness("gar-stand") - man * 0.05 + sway(t, 2.4, man * 0.012), man * mix(0.15, 0.2, p), { turn: -8 + p * 16 + sway(t, 4.8, 5) }),
    ];
  },
  serialmint: (p, view, t) => {
    const { tall } = view;
    const toy = toys.serialmint;
    const { size: full, x, y } = coinAt(view);
    const size = full * (1 - toy.thump * 0.05);
    const spin = mix(-0.42, Math.PI + 0.3, ease(clamp(p * 1.15 - 0.05))) + sway(t, 7, 0.22) + toy.spin;
    const face = Math.cos(spin);
    const lean = Math.sin(spin) * size * 0.05;
    const edge = [1, 0.8, 0.6, 0.4, 0.2].map((n) => fit("ser-edge", x + lean * n, y, size, { wide: Math.max(Math.abs(face), 0.012) }));
    return [
      fit("ser-rose", x, y, size * 1.4, { turn: p * 60 + t * 3, show: tall ? 0.45 : 1 }),
      ...edge,
      fit(face > 0 ? "ser-coin-eye" : "ser-coin-64", x, y, size, { wide: Math.max(Math.abs(face), 0.004) }),
    ];
  },
  palheiro: (p, view, t) => {
    const { W, H, D, tall } = view;
    const { hay, top } = hayAt(view);
    const k = Math.max(W / 1600, (D + 60) / 780);
    const sun = tall ? W * 0.3 : H * 0.27;
    return [
      fit("pal-sun", tall ? W * 0.84 : W * 0.83, mix(tall ? D - hay * 0.5 : H * 0.36, tall ? D - hay * 0.68 : H * 0.24, p), sun),
      fit("pal-cloud", W * (tall ? mix(0.1, 0.02, p) : mix(0.62, 0.7, p)) + sway(t, 26, W * 0.03), tall ? D - hay * 0.7 : H * 0.15, sun * 0.8),
      fit("pal-land", W * 0.5, D + 60 - 780 * k + 600 * k, 1600 * k),
      fit("pal-hay", W / 2, top + hay * 0.37, hay),
    ];
  },
  vistas: (p, view, t, hits) => {
    const { tall } = view;
    const { u, left, top } = kitAt(view);
    const hit = (name) => hits?.[name] ?? 0;
    const piece = (key, x, y, w, name, turn = 0) =>
      fit(`dru-${key}`, left + x * u, top + y * u, w * u * (1 + 0.05 * hit(name)), { turn });
    const stick = (x, y, turn, name) => fit("dru-stick", left + x * u, top + y * u - 26 * u * (1 - hit(name)), 42 * u, { turn });
    return [
      piece("kick", 505, 270, 330, "kick"),
      piece("tom", 400, 330, 220, "tom"),
      piece("tom", 622, 325, 240, "tom"),
      piece("snare", 335, 590, 270, "snare"),
      piece("floor", 745, 610, 320, "floor"),
      piece("hat", 140, 470, 250, "hat", hit("hat") * 5 + sway(t, 5, 1.2)),
      piece("crash", 205, 190, 320, "crash", hit("crash") * 8 + sway(t + 1, 6, 1.5)),
      piece("ride", 840, 270, 350, "ride", hit("ride") * 4 + sway(t + 2, 7, 1.3)),
      stick(395, 800, -14, "snare"),
      stick(640, 800, tall ? 18 : 24, "floor"),
    ];
  },
  potato: (p, { W, H, D, tall, under }, t) => {
    const w = tall ? (D - under) * 1.34 : Math.max(W * 0.53, H * 1.334);
    return [fit("pi-bits", tall ? Math.max(W / 2, W - w / 2) : W * 0.47 + w / 2, tall ? D + 14 - (w * 0.75) / 2 : H - (w * 0.75) / 2, w, { bits: 1 })];
  },
  noaa: (p, { W, H }, t) => [
    fit("lune-stars", W / 2, H * 0.36, Math.max(W, H * 1.6), { show: 0.8 + sway(t, 5, 0.2) }),
    fit("lune-stars", W * 0.4, H * 0.5, Math.max(W, H * 1.6) * 1.3, { turn: 180, show: 0.5 + sway(t + 2, 7, 0.3) }),
  ],
};

// Worlds drawn with code instead of pictures. Same `p` and `t` as above, in
// CSS pixels, over the station's ground.

const board = { bg: "#17251f", well: "#101b16", fg: "#f3f0e4", dim: "#a3b5aa", line: "#3a4d44", stack: "#79c3ec", heap: "#ff9b5e", static: "#f2cf63", ink: "#101b16" };
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const blend = (a, b, t) => {
  const [from, to] = [rgb(a), rgb(b)];
  return `rgb(${from.map((v, i) => Math.round(mix(v, to[i], t))).join(" ")})`;
};
const read = (size, weight = 500) => `${weight} ${size}px "STIX Two Text",Georgia,serif`;
const mono = (size, weight = 600) => `${weight} ${size}px "Recursive",ui-monospace,monospace`;
const between = (p, a, b) => ease(clamp((p - a) / (b - a)));
const wrap = (pen, text, wide) => {
  const lines = [""];
  for (const word of text.split(" ")) {
    const longer = `${lines.at(-1)} ${word}`.trim();
    if (pen.measureText(longer).width > wide && lines.at(-1)) lines.push(word);
    else lines[lines.length - 1] = longer;
  }
  return lines;
};
const curve = (pen, a, b, { grow = 1, show = 1, dash = false, tone = board.fg }) => {
  if (grow <= 0.01 || show <= 0.01) return;
  const dx = (b.x - a.x) * 0.5;
  const at = (t) => {
    const u = 1 - t;
    return [u ** 3 * a.x + 3 * u * u * t * (a.x + dx) + 3 * u * t * t * (b.x - dx) + t ** 3 * b.x, u ** 3 * a.y + 3 * u * u * t * a.y + 3 * u * t * t * b.y + t ** 3 * b.y];
  };
  pen.save();
  pen.globalAlpha *= show;
  pen.strokeStyle = pen.fillStyle = tone;
  pen.lineWidth = 3;
  pen.lineCap = "round";
  pen.beginPath();
  pen.arc(a.x, a.y, 5, 0, 7);
  pen.fill();
  pen.beginPath();
  if (dash) pen.setLineDash([7, 8]);
  pen.moveTo(a.x, a.y);
  for (let i = 1; i <= 36; i++) pen.lineTo(...at((grow * i) / 36));
  pen.stroke();
  const [x, y] = at(grow);
  const [bx, by] = at(Math.max(0, grow - 0.05));
  pen.translate(x, y);
  pen.rotate(Math.atan2(y - by, x - bx));
  pen.beginPath();
  pen.moveTo(5, 0);
  pen.lineTo(-10, -7);
  pen.lineTo(-10, 7);
  pen.fill();
  pen.restore();
};

const word = [..."learn"].map((letter) => ({ letter, code: letter.charCodeAt(0) }));
const steps = [
  [0, "Five letters are five numbers, and each number is eight switches."],
  [0.2, "A String is three fields on the stack. The letters are on the heap."],
  [0.47, "let t = s; copies the three fields. The letters don’t move."],
  [0.72, "Now t owns them, and Rust won’t let anyone touch s."],
];

const signs = [["R$", "#0f8a4b"], ["€", "#7a4be0"], ["$", "#121315"], ["£", "#c2261f"], ["MX$", "#0b7285"]];

const paints = {
  learn: (pen, p, view, t) => {
    const { D, tall } = view;
    const { x0, y0, w, size, top, room, u, gx, bit } = bitsAt(view);
    pen.textBaseline = "middle";

    // What is being shown, in a sentence.
    pen.font = read(size);
    pen.textAlign = "left";
    steps.forEach(([from, text], n) => {
      const until = steps[n + 1]?.[0] ?? 2;
      const show = (n ? between(p, from + 0.02, from + 0.06) : 1) * (1 - between(p, until - 0.02, until + 0.02));
      if (show < 0.01) return;
      pen.globalAlpha = show;
      pen.fillStyle = board.fg;
      wrap(pen, text, w).forEach((line, i) => pen.fillText(line, x0, y0 + size * (0.6 + i * 1.25)));
    });
    pen.globalAlpha = 1;

    // Letters fall into numbers, numbers into switches, by themselves.
    const fold = between(p, 0.17, 0.3);
    const rows = 6;
    const row = Math.min(room / (tall ? 7 : 8.2), 56);
    const wide = Math.min(w * 0.47, 330);
    const a = Math.min((w - wide) * 0.8 / 5, 66);
    const hx = x0 + w - a * 5;
    const head = row * 0.95;
    const sy = top + Math.max(0, (room - head - row * rows) / 2);
    const slot = (i) => sy + head + i * row;
    const hy = slot(3) - a / 2;
    word.forEach(({ letter, code, lit = 0 }, i) => {
      const fall = between(t, 0.35 + i * 0.12, 1.1 + i * 0.12);
      const cx = mix(gx + i * u, hx + i * a, fold);
      const cy = mix(top, hy, fold);
      const c = mix(u, a, fold);
      for (let b = 0; b < 8; b++) {
        const q = between(t, 0.9 + b * 0.09 + i * 0.12, 1.5 + b * 0.09 + i * 0.12) * (1 - between(p, 0.15 + (7 - b) * 0.006, 0.2 + (7 - b) * 0.006));
        if (q < 0.01) continue;
        const on = (code >> (7 - b)) & 1;
        const glow = on ? 0.84 + 0.16 * Math.sin(t * 2.2 - b * 0.55 - i * 0.7) : 0.15;
        pen.globalAlpha = q * glow;
        pen.fillStyle = board.static;
        pen.fillRect(gx + i * u + u * 0.06, mix(top + u, top + u * 1.62 + b * bit, q), u * 0.88, bit * 0.86);
      }
      pen.globalAlpha = 1;
      const tone = blend(board.static, board.heap, fold);
      pen.fillStyle = tone;
      pen.fillRect(cx + 1.5 - lit * 5, cy + 1.5 - lit * 5, c - 3 + lit * 10, c - 3 + lit * 10);
      pen.globalAlpha = 1;
      pen.fillStyle = board.ink;
      pen.textAlign = "center";
      pen.font = fold > 0.5 ? mono(c * 0.5) : read(c * 0.7);
      pen.fillText(letter, cx + c / 2, cy + c * 0.52);
      pen.globalAlpha = fall * (1 - between(p, 0.15, 0.19));
      pen.fillStyle = board.static;
      pen.font = mono(u * 0.3);
      pen.fillText(code, gx + (i + 0.5) * u, top + u * 1.28);
      pen.globalAlpha = 1;
    });

    // The stack frame: s, and then t.
    const frame = between(p, 0.24, 0.34);
    if (frame > 0) {
      const copy = clamp((p - 0.5) / 0.16);
      const lost = between(p, 0.76, 0.86);
      const cell = (x, y, own, key, value, show) => {
        if (show < 0.01) return;
        pen.globalAlpha = show;
        pen.fillStyle = blend(board.bg, board.stack, own);
        pen.strokeStyle = board.stack;
        pen.lineWidth = 2;
        pen.setLineDash(own < 0.5 ? [5, 5] : []);
        pen.fillRect(x, y, wide, row + 1);
        pen.strokeRect(x + 1, y + 1, wide - 2, row - 1);
        pen.setLineDash([]);
        pen.fillStyle = own > 0.5 ? board.ink : board.stack;
        pen.font = mono(Math.min(row * (tall ? 0.56 : 0.46), wide * 0.105));
        pen.textAlign = "left";
        pen.fillText(key, x + row * 0.35, y + row * 0.53);
        pen.textAlign = "right";
        pen.fillText(value, x + wide - row * 0.35, y + row * 0.53);
        pen.globalAlpha = 1;
      };
      pen.globalAlpha = frame;
      pen.textAlign = "left";
      pen.font = mono(Math.min(row * (tall ? 0.56 : 0.46), wide * 0.105));
      pen.fillStyle = board.stack;
      pen.fillText("main", x0, sy + head * 0.45);
      pen.fillStyle = board.heap;
      pen.fillText("heap", hx, hy - row * 0.42);
      pen.globalAlpha = 1;
      ["ptr", "len", "cap"].forEach((key, i) => {
        const value = i ? "5" : "";
        cell(x0, slot(i), 1 - lost, `s.${key}`, value, frame);
        const go = ease(clamp(copy * 1.5 - i * 0.25));
        cell(x0, slot(3 + i), 0, "", "", frame * 0.5 * (1 - go));
        if (go > 0) cell(x0 + Math.sin(Math.PI * go) * 16, mix(slot(i), slot(3 + i), go), 1, go > 0.9 ? `t.${key}` : `s.${key}`, value, 1);
      });
      const out = x0 + wide - row * 0.5;
      curve(pen, { x: out, y: slot(0.5) }, { x: hx - 9, y: hy + a * 0.28 }, { grow: between(p, 0.31, 0.42), show: mix(1, 0.28, lost), dash: lost > 0.5, tone: lost > 0.5 ? board.stack : board.fg });
      curve(pen, { x: out, y: slot(3.5) }, { x: hx - 9, y: hy + a * 0.74 }, { grow: between(p, 0.62, 0.72) });
    }
  },

  // Stablecoins come in on the left, and leave as somebody's local currency.
  blindpay: (pen, p, view) => {
    const { W, D, tall } = view;
    const { x0, y0, lanes, gap, r, step, wall, long } = lanesAt(view);
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillStyle = "#1c46cf";
    pen.fillRect(wall, tall ? y0 : 0, W - wall, D + 260);
    for (let n = 0; n < lanes; n++) {
      const y = y0 + gap * (n + 0.5);
      const [sign, tone] = signs[n];
      const count = Math.round(long / step);
      for (let k = 0; k < count; k++) {
        const x = x0 - r * 3 + ((((toys.blindpay.lanes[n].at + p * 260 + k * step + n * r * 1.9) % long) + long) % long);
        const near = clamp((x - wall) / (r * 1.5), -1, 1);
        const wide = Math.max(Math.abs(Math.sin((near * Math.PI) / 2)), 0.04);
        const grow = tall ? 1 : ease(clamp((x - x0) / (r * 2)));
        if (grow < 0.02) continue;
        pen.save();
        pen.translate(x, y);
        pen.scale(wide * grow, grow);
        if (x < wall) {
          pen.fillStyle = "#f4f5f2";
          pen.beginPath();
          pen.arc(0, 0, r, 0, 7);
          pen.fill();
          pen.strokeStyle = "#2a5bf0";
          pen.lineWidth = r * 0.09;
          pen.beginPath();
          pen.arc(0, 0, r * 0.78, 0, 7);
          pen.stroke();
          pen.fillStyle = "#2a5bf0";
          pen.font = `400 ${r}px "Dela Gothic One",sans-serif`;
          pen.fillText("$", 0, r * 0.04);
        } else {
          pen.fillStyle = "#f4f5f2";
          pen.fillRect(-r * 1.55, -r * 0.86, r * 3.1, r * 1.72);
          pen.strokeStyle = pen.fillStyle = tone;
          pen.lineWidth = r * 0.09;
          pen.strokeRect(-r * 1.38, -r * 0.69, r * 2.76, r * 1.38);
          pen.font = `400 ${r * (sign.length > 2 ? 0.72 : 0.92)}px "Dela Gothic One",sans-serif`;
          pen.fillText(sign, 0, r * 0.04);
        }
        pen.restore();
      }
    }
    pen.fillStyle = PAPER;
    pen.fillRect(wall - 3, tall ? y0 : 0, 6, D + 60);
  },

  // The Hercílio Luz bridge, which is how Florianópolis holds on to Brazil.
  bitdevs: (pen, p, view, t) => {
    const { W, H } = view;
    const { sea, k, cx, span, tower, deck, chain, hangers } = bridgeAt(view);
    pen.fillStyle = "#ffe3a3";
    pen.beginPath();
    pen.arc(cx + 40 * k, sea - 130 * k - p * 60 * k, 150 * k, 0, 7);
    pen.fill();
    const hill = (tone, high, long, shift) => {
      pen.fillStyle = tone;
      pen.beginPath();
      pen.moveTo(0, sea);
      for (let x = 0; x <= W; x += 8) pen.lineTo(x, sea - high * k * (0.55 + 0.45 * Math.sin((x / k + shift) / long)) * (0.7 + 0.3 * Math.sin((x / k + shift) / (long * 0.37))));
      pen.lineTo(W, sea);
      pen.fill();
    };
    hill("#e8745f", 92, 170, 300);
    hill("#b34d57", 52, 120, 90);
    // Deck, towers, the chain with its flat middle, and the hangers.
    const thick = 13 * k;
    pen.strokeStyle = pen.fillStyle = INK;
    pen.lineCap = "butt";
    pen.fillRect(0, deck, W, thick);
    pen.lineWidth = Math.max(1.5, 3 * k);
    pen.beginPath();
    for (let x = cx % (22 * k); x < W; x += 22 * k) {
      if (Math.abs(x - cx) < span * 1.02) continue;
      pen.moveTo(x, deck + thick);
      pen.lineTo(x + 11 * k, deck + 34 * k);
      pen.lineTo(x + 22 * k, deck + thick);
    }
    pen.stroke();
    for (let x = cx + span * 1.5; x < W + 60; x += 120 * k) pen.fillRect(x, deck, 9 * k, sea - deck + 8);
    for (let x = cx - span * 1.5; x > -60; x -= 120 * k) pen.fillRect(x, deck, 9 * k, sea - deck + 8);
    for (const s of [-1, 1]) {
      const x = cx + s * span;
      for (const leg of [-1, 1]) {
        pen.beginPath();
        pen.moveTo(x + leg * 5 * k, sea - tower - 74 * k);
        pen.lineTo(x + leg * 13 * k, sea - tower - 74 * k);
        pen.lineTo(x + leg * 27 * k, sea + 8);
        pen.lineTo(x + leg * 17 * k, sea + 8);
        pen.fill();
      }
      pen.lineWidth = 4 * k;
      pen.beginPath();
      for (let n = 0; n < 5; n++) {
        const y = sea - tower - 60 * k + n * 64 * k;
        const w = (9 + n * 3.2) * k;
        pen.moveTo(x - w, y);
        pen.lineTo(x + w + 3 * k, y + 60 * k);
        pen.moveTo(x + w, y);
        pen.lineTo(x - w - 3 * k, y + 60 * k);
      }
      pen.stroke();
      pen.fillRect(x - 24 * k, sea + 2, 48 * k, 14 * k);
    }
    pen.lineWidth = 7 * k;
    pen.beginPath();
    for (let x = cx - span * 1.86; x <= cx + span * 1.86; x += 6) pen.lineTo(x, chain(x));
    pen.stroke();
    pen.lineWidth = Math.max(1, 2.4 * k);
    pen.beginPath();
    hangers.forEach((x, n) => {
      const { by, t: since } = toys.bitdevs.hang[n];
      const [a, b] = [chain(x), deck];
      pen.moveTo(x, a);
      pen.quadraticCurveTo(x + Math.cos(since * 46) * by * 26 * k, (a + b) / 2, x, b);
    });
    pen.stroke();
    // Lights that cross it, one car at a time.
    for (let n = 0; n < 5; n++) {
      const x = ((t * 46 + n * 0.23 * W + p * 200) % (W + 80)) - 40;
      pen.fillStyle = "#ffe3a3";
      pen.fillRect(x, deck - 9 * k, 20 * k, 9 * k);
    }
    ["#17697a", "#125767", "#0d4553"].forEach((tone, n) => {
      const y = sea + n * (H - sea) * 0.12;
      pen.fillStyle = tone;
      pen.beginPath();
      pen.moveTo(0, H);
      for (let x = 0; x <= W + 10; x += 10) pen.lineTo(x, y + 6 + Math.sin(x / (46 + n * 17) + t * (0.7 + n * 0.25) * (n % 2 ? -1 : 1)) * (4 + n * 2));
      pen.lineTo(W, H);
      pen.fill();
    });
  },

  // A list on a phone, scrolling forever: the first actual job.
  fetchly: (pen, p, view, t) => {
    const { h, w, x: px, y: py, turn } = phoneAt(view, p, t);
    pen.save();
    pen.translate(px, py);
    pen.rotate(turn * TURN);
    pen.fillStyle = INK;
    pen.beginPath();
    pen.roundRect(-w / 2, -h / 2, w, h, w * 0.13);
    pen.fill();
    pen.beginPath();
    pen.roundRect(-w * 0.45, -h / 2 + w * 0.05, w * 0.9, h - w * 0.1, w * 0.09);
    pen.clip();
    pen.fillStyle = PAPER;
    pen.fillRect(-w / 2, -h / 2, w, h);
    const row = w * 0.3;
    const tones = [HOT, "#f6c83a", "#17697a", "#f7931a", "#2a5bf0", "#9ad9bd"];
    const off = toys.fetchly.at + p * h * 0.8;
    const first = Math.floor(off / row);
    for (let n = first; n < first + Math.ceil(h / row) + 2; n++) {
      const y = -h / 2 + w * 0.2 + n * row - off;
      pen.fillStyle = tones[((n % tones.length) + tones.length) % tones.length];
      pen.beginPath();
      if (n % 3) pen.arc(-w * 0.31, y + row * 0.45, row * 0.31, 0, 7);
      else pen.rect(-w * 0.31 - row * 0.3, y + row * 0.15, row * 0.6, row * 0.6);
      pen.fill();
      pen.fillStyle = INK;
      pen.fillRect(-w * 0.16, y + row * 0.24, w * (0.3 + (Math.abs(n * 7) % 5) * 0.05), row * 0.14);
      pen.fillStyle = "#c4c6c0";
      pen.fillRect(-w * 0.16, y + row * 0.52, w * (0.38 + (Math.abs(n * 3) % 4) * 0.04), row * 0.1);
    }
    pen.fillStyle = INK;
    pen.fillRect(-w / 2, -h / 2, w, w * 0.17);
    pen.restore();
  },
};

const grounds = {
  lune: ["#0c2c49", "#17506e", "#5d9aa3"],
  garimpo: ["#f6c83a"],
  elo: ["#f7931a"],
  serialmint: ["#9ad9bd"],
  palheiro: ["#8fc3da"],
  learn: [board.bg],
  blindpay: ["#2a5bf0"],
  bitdevs: ["#ff9d7a", "#ffc49a"],
  fetchly: ["#c6b3f5"],
  vistas: [HOT],
  giants: ["#f8c9d4"],
  bipa: [INK],
  noaa: [INK],
};

// Every station is something to play with. A toy is asked where it can be
// held (`hit`), told what the hand does (`down`, `drag`, `hover`, `up`), moved
// along by `step`, and drawn over its world by `front`. Its world above reads
// the toy too. Sizes are CSS pixels, time is seconds.
let sing = () => {};
let bang = () => {};
const rnd = (a, b) => a + Math.random() * (b - a);
const stamp = (pen, key, x, y, w, turn = 0, wide = 1) => {
  const entry = art[key];
  if (!entry?.ready) return;
  const h = w * entry.ratio;
  pen.save();
  pen.translate(x, y);
  pen.rotate(turn * TURN);
  pen.scale(wide, 1);
  pen.drawImage(entry.image, -w / 2, -h / 2, w, h);
  pen.restore();
};
const spark = (pen, x, y, r, tone, show = 1) => {
  pen.save();
  pen.globalAlpha *= show;
  pen.translate(x, y);
  pen.fillStyle = tone;
  pen.beginPath();
  for (let n = 0; n < 8; n++) pen.lineTo(Math.cos((n * Math.PI) / 4) * r * (n % 2 ? 0.24 : 1), Math.sin((n * Math.PI) / 4) * r * (n % 2 ? 0.24 : 1));
  pen.fill();
  pen.restore();
};
const penta = [50, 52, 54, 57, 59, 62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86, 88, 90];
const near = (list, x, y, reach) => list.reduce((best, one) => {
  const far = Math.hypot(one.x - x, one.y - y);
  return far < reach && far < (best?.far ?? 1e9) ? { one, far } : best;
}, null)?.one;

const panAt = ({ W, H, D, tall, under }) => {
  const size = tall ? Math.min(W * 1.12, (D - under) / 0.66) : Math.min(H * 1.06, W * 0.66);
  return { size, x: tall ? W * 0.8 : W * 0.85, y: tall ? D - size * 0.18 : D - H * 0.27 };
};
const hayAt = ({ W, H, D, tall, under }) => {
  const hay = tall ? Math.min(W * 1.02, (D - under) / 0.76) : Math.min(H * 0.8, W * 0.46);
  const top = D + 12 - hay * 0.74 * 0.945;
  return { hay, x: W / 2, top, crown: top + hay * 0.74 * 0.13, foot: top + hay * 0.7 };
};
const moonAt = ({ W, H, D, tall, under }, p) => {
  const k = tall ? Math.max(0.5, (W / 1600) * 1.7, D / 1500) : Math.max((D + 30) / 850, W / 1600);
  const top = D + 26 - 850 * k;
  const size = tall ? Math.min(W * 0.82, (D - under) * 1.05) : Math.min(H * 1.12, W * 0.66);
  return { k, top, size, x: tall ? W * 0.36 : W * 0.66, y: mix(tall ? top + 590 * k : H * 0.66, tall ? under + size * 0.42 : H * 0.42, ease(p)) };
};
const coinAt = ({ W, H, D, tall, under }) => {
  const size = tall ? Math.min(W * 0.9, (D - under - 12) / 0.8) : Math.min(H * 0.86, W * 0.5);
  return { size, x: tall ? W * 0.5 : W * 0.715, y: tall ? D - size * 0.3 : D * 0.56 };
};
const kitAt = ({ W, D, tall, under }) => {
  const box = tall ? Math.min(W * 1.06, (D - under) / 0.74) : Math.min(D * 1.04, W * 0.56);
  return { u: box / 1000, left: tall ? (W - box) / 2 : W * 0.985 - box, top: tall ? D - box * 0.8 : D * 0.5 - box * 0.45 };
};
const bitsAt = ({ W, D, tall, under, side }) => {
  const x0 = tall ? side : W * 0.49;
  const y0 = tall ? under + 6 : Math.max(76, D * 0.13);
  const w = W - side - x0;
  const size = clamp(w * 0.042, 16.5, 29);
  const top = y0 + size * (tall ? 2.6 : 2.9);
  const room = D - (tall ? 12 : 22) - top;
  const u = Math.min(w / 5.3, room / 8.4, 92);
  return { x0, y0, w, size, top, room, u, gx: x0 + (w - u * 5) / 2, bit: Math.min(u * 0.78, (room - u * 1.7) / 8) };
};
const lanesAt = ({ W, D, tall, under }) => {
  const x0 = tall ? 0 : W * 0.46;
  const y0 = tall ? under + 8 : Math.max(74, D * 0.12);
  const lanes = tall ? 4 : 5;
  const gap = (D - (tall ? 40 : 30) - y0) / lanes;
  const r = Math.min(gap * 0.36, 48);
  const step = r * 5.2;
  return { x0, y0, lanes, gap, r, step, wall: x0 + (W - x0) * 0.5, long: Math.ceil((W - x0 + r * 6) / step) * step };
};
const bridgeAt = ({ W, D, tall, under }) => {
  const sea = tall ? D - (D - under) * 0.2 : D * 0.8;
  const k = tall ? Math.min(W / 760, (D - under) / 560) : Math.min(W / 1530, D / 700);
  const cx = tall ? W * 0.5 : W * 0.755;
  const [span, tower, deck] = [340 * k, 262 * k, sea - 74 * k];
  const chain = (x) => {
    const u = Math.abs(x - cx) / span;
    const topY = sea - tower - 68 * k;
    return u <= 1 ? mix(deck - 52 * k, topY, u * u) : mix(topY, deck, clamp((u - 1) / 0.86));
  };
  return { sea, k, cx, span, tower, deck, chain, hangers: Array.from({ length: 21 }, (_, n) => cx + (n - 10) * span * 0.095) };
};
const phoneAt = ({ W, D, tall, under }, p, t) => {
  const h = tall ? (D - under) * 1.25 : D * 1.02;
  return { h, w: h * 0.52, x: tall ? W * 0.6 : W * 0.77, y: tall ? under + h * 0.56 : D * 0.62, turn: 10 - p * 8 + sway(t, 9, 1) };
};

const toys = {
  // Swirl it until only the gold is left. The gold is bugs.
  garimpo: (() => {
    const gems = ["#7fc8c6", "#f07f55", "#f2a0b8", "#a5cf6a", "#fbf3dc"];
    const self = { cue: "Swirl the pan", short: "Spin the pan", spin: 0, washed: 0 };
    let speed = 0;
    let held = false;
    let last = 0;
    let owed = 0;
    let rest = 0;
    let bits = [];
    self.spot = (view) => { const pan = panAt(view); return [pan.x - pan.size * 0.24, pan.y - pan.size * (view.tall ? 0.36 : 0.3)]; };
    self.hit = (x, y, view) => { const pan = panAt(view); return y < view.D && Math.hypot(x - pan.x, y - pan.y) < pan.size * 0.5; };
    const angleOf = (x, y, view) => { const pan = panAt(view); return Math.atan2(y - pan.y, x - pan.x) / TURN; };
    self.down = (x, y, view) => { held = true; last = angleOf(x, y, view); speed *= 0.4; };
    self.drag = (x, y, view, gone) => {
      const now = angleOf(x, y, view);
      const by = ((now - last + 540) % 360) - 180;
      last = now;
      self.spin += by;
      speed = mix(speed, clamp(by / Math.max(gone, 0.004), -1500, 1500), 0.35);
    };
    self.up = () => { held = false; };
    self.step = (gone, view) => {
      const { x, y, size } = panAt(view);
      if (!held) self.spin += speed * gone;
      speed *= Math.exp(-gone * (held ? 2 : 0.75));
      const rush = Math.abs(speed);
      if (rest > 0) {
        rest -= gone;
        if (rest <= 0) self.note = "";
      } else if (rush < 25 && !held) self.washed = Math.max(0, self.washed - gone * 0.07);
      else if (self.washed < 1 && rush > 90) {
        self.washed = Math.min(1, self.washed + (rush * gone) / 1900);
        owed += (rush * gone) / 13;
        while (owed > 1) {
          owed -= 1;
          const a = rnd(0, Math.PI * 2);
          const r = size * rnd(0.3, 0.48);
          const go = Math.sign(speed) * Math.min(rush, 700) * TURN * r;
          bits.push({ x: x + Math.cos(a) * r, y: y + Math.sin(a) * r, vx: -Math.sin(a) * go * 0.8 + Math.cos(a) * 90, vy: Math.cos(a) * go * 0.8 - 160, r: size * rnd(0.011, 0.023), tone: gems[Math.floor(rnd(0, 5))], a: rnd(0, 6), va: rnd(-6, 6), life: 0 });
          if (Math.random() < 0.3) sing("wood", penta[Math.floor(rnd(6, 14))], 0.5);
        }
        if (self.washed === 1) {
          rest = 5;
          self.note = "Gold! In here, that’s a bug";
          for (let n = 0; n < 9; n++) bits.push({ x: x - size * 0.1 + rnd(-1, 1) * size * 0.12, y: y - size * 0.1, vx: rnd(-420, 160), vy: rnd(-980, -520), r: size * rnd(0.035, 0.06), gold: true, a: rnd(-20, 20), va: rnd(-160, 160), life: 0 });
          [62, 66, 69, 74, 78].forEach((note, n) => sing("bell", note + 12, 0.8, n * 0.07));
        }
      }
      for (const one of bits) {
        one.life += gone;
        one.vy += 1500 * gone;
        one.x += one.vx * gone;
        one.y += one.vy * gone;
        one.a += one.va * gone;
      }
      bits = bits.filter((one) => one.y < view.H + 80 && one.life < 5).slice(-220);
    };
    self.front = (pen) => {
      for (const one of bits) {
        if (one.gold) { stamp(pen, "gar-nugget", one.x, one.y, one.r * 2, one.a); continue; }
        pen.save();
        pen.translate(one.x, one.y);
        pen.rotate(one.a);
        pen.fillStyle = one.tone;
        pen.strokeStyle = "#17120d";
        pen.lineWidth = Math.max(1.5, one.r * 0.2);
        pen.beginPath();
        pen.ellipse(0, 0, one.r, one.r * 0.86, 0, 0, 7);
        pen.fill();
        pen.stroke();
        pen.lineWidth *= 0.7;
        pen.beginPath();
        for (const n of [-0.3, 0, 0.3]) { pen.moveTo(one.r * n, one.r * 0.1); pen.lineTo(one.r * n, one.r * 0.6); }
        pen.stroke();
        pen.restore();
      }
    };
    return self;
  })(),

  // There really is a needle in there, somewhere else every time.
  palheiro: (() => {
    const self = { cue: "Find the needle", found: 0 };
    let size = "";
    let straws = [];
    let needle = { x: 0, y: 0, turn: 0 };
    let began = 0;
    let clock = 0;
    let won = 0;
    let glints = [];
    const lay = (view) => {
      const { hay, x, top, foot } = hayAt(view);
      const high = foot - top - hay * 0.09;
      const count = view.tall ? 620 : 1150;
      const inside = (u) => Math.sqrt(1 - u ** 2.3);
      straws = Array.from({ length: count }, (_, n) => {
        const up = Math.random() ** 1.15;
        const across = rnd(-1, 1) * inside(up) * 0.445;
        return {
          hx: x + across * hay, hy: foot - up * high, ha: across * 70 + rnd(-32, 32), long: hay * rnd(0.05, 0.1), bend: rnd(-0.3, 0.3),
          tone: ["#8f5e17", "#c98a24", "#f7da7c", "#fbe9ac", "#e9b13d", "#dc9f30"][n % 6], x: 0, y: 0, vx: 0, vy: 0, a: 0, va: 0, loose: false, wait: rnd(0, 0.5), back: 1,
        };
      });
      for (const one of straws) Object.assign(one, { x: one.hx, y: one.hy, a: one.ha });
      hide(view);
    };
    const hide = (view) => {
      const { hay, x, top, foot } = hayAt(view);
      const up = rnd(0.12, 0.66);
      // Not behind the words.
      const across = view.tall ? rnd(-0.32, 0.32) : rnd(-0.2, 0.34);
      needle = { x: x + across * hay * Math.sqrt(1 - up ** 2.3), y: foot - up * (foot - top) * 0.86, turn: rnd(-70, 70), size: hay * 0.024 };
      began = 0;
    };
    self.spot = (view) => { const { x, top, hay } = hayAt(view); return [x, top + hay * 0.36]; };
    self.hit = (x, y, view) => {
      const { hay, x: cx, top, foot } = hayAt(view);
      const up = (foot - y) / (foot - top);
      return y < view.D && up > 0 && up < 0.96 && Math.abs(x - cx) < hay * 0.47 * Math.sqrt(1 - up ** 2.3);
    };
    const bare = () => straws.filter((one) => !one.loose && Math.hypot(one.x - needle.x, one.y - needle.y) < needle.size * 1.7).length < 7;
    const rake = (x, y, vx, vy, view) => {
      if (won) return;
      began ||= clock;
      const reach = hayAt(view).hay * 0.062;
      let moved = 0;
      for (const one of straws) {
        const far = Math.hypot(one.x - x, one.y - y);
        if (far > reach || (one.loose && one.vy > 60)) continue;
        const push = 1 - far / reach;
        if (!one.loose) moved += 1;
        one.loose = true;
        one.back = 0;
        one.vx = clamp(vx, -1400, 1400) * rnd(0.15, 0.55) + ((one.x - x) / reach) * 160;
        one.vy = clamp(vy, -1400, 1400) * rnd(0.15, 0.5) - rnd(120, 420) * (0.5 + push);
        one.va = rnd(-700, 700);
      }
      if (moved > 2) sing("string", penta[clamp(Math.round((1 - y / view.D) * 17), 0, 17)], 0.35);
    };
    const take = (x, y, view) => {
      if (won || Math.hypot(x - needle.x, y - needle.y) > Math.max(needle.size * 2.6, 34) || !bare()) return false;
      won = clock;
      const took = Math.max(clock - began, 0.1);
      self.note = `Achou! ${took.toFixed(1).replace(".", ",")} s`;
      self.lang = "pt-BR";
      glints = Array.from({ length: 16 }, (_, n) => ({ a: (n / 16) * 6.283, go: rnd(120, 340) }));
      [69, 74, 78, 81, 86].forEach((note, n) => sing("string", note, 1.3, n * 0.08));
      return true;
    };
    self.down = (x, y, view) => { if (!take(x, y, view)) rake(x, y, 0, -200, view); };
    self.drag = (x, y, view, gone, dx, dy) => rake(x, y, dx / gone, dy / gone, view);
    self.hover = (x, y, view, gone, dx, dy) => { if (self.hit(x, y, view) && Math.hypot(dx, dy) > 2) rake(x, y, dx / gone, dy / gone, view); };
    self.up = () => {};
    self.step = (gone, view) => {
      const now = `${view.W} ${view.H} ${view.under}`;
      if (now !== size) { size = now; lay(view); }
      clock += gone;
      const ground = view.H + 40;
      const again = won && clock - won > 3.2;
      if (again) {
        won = 0;
        self.note = "";
        self.lang = "";
        hide(view);
        for (const one of straws) if (one.loose) Object.assign(one, { loose: false, back: 0, x: one.hx + rnd(-30, 30), y: rnd(-340, -20), vy: 0, a: rnd(-90, 90) });
      }
      self.found += ((won ? 1 : 0) - self.found) * (1 - Math.exp(-gone * 7));
      if (self.found < 0.004) self.found = 0;
      for (const one of straws) {
        if (one.loose) {
          if (one.y > ground) continue;
          one.vy += 1500 * gone;
          one.vx *= Math.exp(-gone * 0.9);
          one.x += one.vx * gone;
          one.y += one.vy * gone;
          one.a += one.va * gone;
        } else if (one.back < 1) {
          one.wait -= gone;
          if (one.wait > 0) continue;
          one.vy += 1900 * gone;
          one.y = Math.min(one.y + one.vy * gone, one.hy);
          one.a = mix(one.a, one.ha, 1 - Math.exp(-gone * 6));
          one.x = mix(one.x, one.hx, 1 - Math.exp(-gone * 6));
          if (one.y === one.hy) Object.assign(one, { back: 1, x: one.hx, a: one.ha, vy: 0, wait: rnd(0, 0.5) });
        }
      }
    };
    self.front = (pen, view, p, t) => {
      if (!straws.length) return;
      const { crown, hay, top, foot, x: cx } = hayAt(view);
      const s = needle.size;
      const at = [mix(needle.x, cx, ease(self.found)), mix(needle.y, crown - s * 6, ease(self.found))];
      const drawNeedle = () => {
        const grow = 1 + self.found * 1.7;
        stamp(pen, "pal-needle", at[0], at[1], s * 0.72 * grow, needle.turn * (1 - self.found));
        spark(pen, at[0] + s * 0.4, at[1] - s * 1.2 * grow, s * (0.7 + self.found) * (0.7 + 0.3 * Math.sin(t * 5)), "#fffdf0", 0.95);
      };
      // It's dark in there.
      pen.save();
      pen.beginPath();
      const dig = foot - hay * 0.012;
      for (let n = 0; n <= 40; n++) {
        const up = 1 - Math.abs(n / 20 - 1);
        const high = 1 - (1 - up) ** 1.7;
        pen.lineTo(cx + Math.sign(n - 20) * Math.sqrt(Math.max(0, 1 - high ** 2.3)) * hay * 0.462, dig - high * (foot - top - hay * 0.115));
      }
      pen.closePath();
      pen.fillStyle = "#74460f";
      pen.fill();
      pen.clip();
      pen.strokeStyle = "#93601c";
      pen.lineWidth = hay * 0.007;
      pen.beginPath();
      for (let n = 0; n < 90; n++) {
        const [a, b] = [cx + Math.sin(n * 12.9) * hay * 0.45, dig - ((n * 0.618) % 1) * hay * 0.6];
        pen.moveTo(a, b);
        pen.lineTo(a + Math.cos(n) * hay * 0.05, b + Math.sin(n) * hay * 0.02);
      }
      pen.stroke();
      pen.restore();
      if (!self.found) drawNeedle();
      pen.lineCap = "round";
      pen.lineWidth = Math.max(2.8, hay * 0.0076);
      for (const one of straws) {
        if (one.y > view.H + 30) continue;
        const [c, d] = [Math.cos(one.a * TURN) * one.long * 0.5, Math.sin(one.a * TURN) * one.long * 0.5];
        pen.strokeStyle = one.tone;
        pen.beginPath();
        pen.moveTo(one.x - c, one.y - d);
        pen.quadraticCurveTo(one.x - d * one.bend * 2, one.y + c * one.bend * 2, one.x + c, one.y + d);
        pen.stroke();
      }
      if (self.found) {
        const since = clock - won;
        if (won) for (const { a, go } of glints) spark(pen, at[0] + Math.cos(a) * go * ease(clamp(since * 1.6)), at[1] + Math.sin(a) * go * ease(clamp(since * 1.6)), 13 * clamp(1.5 - since), "#fffdf0");
        drawNeedle();
      }
    };
    return self;
  })(),

  // The sky is a music box: a star plays when the loop gets to it, and keeps
  // playing after you've gone to bed.
  lune: (() => {
    const self = { cue: "Tap the sky to put up a star", dx: 0, dy: 0, stars: [[0.52, 0.2], [0.66, 0.1], [0.9, 0.3]].map(([x, y]) => ({ x, y, lit: 0 })) };
    let held = false;
    let vx = 0;
    let vy = 0;
    let beat = -1;
    let heard = -9;
    const steps = 16;
    const area = ({ W, D, tall, under }) => ({ left: tall ? 0 : W * 0.02, top: tall ? under : 64, wide: tall ? W : W * 0.96, high: tall ? (D - under) * 0.6 : D * 0.62 });
    const place = (one, view) => { const { left, top, wide, high } = area(view); return [left + one.x * wide, top + one.y * high]; };
    const slot = (one) => Math.floor(one.x * steps) % steps;
    const noteOf = (one) => penta[clamp(Math.round((1 - one.y) * 13) + 4, 0, 17)];
    self.spot = (view) => { const { left, top, wide, high } = area(view); return [left + wide * (view.tall ? 0.6 : 0.68), top + high * (view.tall ? 0.16 : 0.3)]; };
    const onMoon = (x, y, view) => { const m = moonAt(view, self.p ?? 0); return Math.hypot(x - m.x - self.dx, y - m.y - self.dy) < m.size * 0.36; };
    self.hit = (x, y, view) => { const { top, high } = area(view); return onMoon(x, y, view) || (y > top && y < top + high); };
    self.grab = (x, y, view) => onMoon(x, y, view);
    self.down = (x, y, view) => { held = onMoon(x, y, view); };
    self.drag = (x, y, view, gone, dx, dy) => {
      if (!held) return;
      self.dx += dx;
      self.dy += dy;
      vx = mix(vx, dx / gone, 0.4);
      vy = mix(vy, dy / gone, 0.4);
    };
    self.up = (x, y, view, moved) => {
      held = false;
      const { left, top, wide, high } = area(view);
      if (moved > 8 || y < top || y > top + high) return;
      const old = self.stars.find((one) => { const [a, b] = place(one, view); return Math.hypot(a - x, b - y) < 24; });
      if (old) self.stars = self.stars.filter((one) => one !== old);
      else {
        const one = { x: clamp((x - left) / wide, 0, 0.999), y: clamp((y - top) / high), lit: 1 };
        self.stars = [...self.stars, one].slice(-24);
        sing("bell", noteOf(one), 0.9);
      }
    };
    // Asked by the player once per eighth note.
    self.at = (count, now) => {
      heard = now;
      return self.stars.filter((one) => slot(one) === count % steps).map((one) => { one.lit = 1; return noteOf(one); });
    };
    self.step = (gone, view, p, t) => {
      self.p = p;
      if (!held) {
        vx += (-self.dx * 9 - vx * 2.6) * gone;
        vy += (-self.dy * 9 - vy * 2.6) * gone;
        self.dx += vx * gone;
        self.dy += vy * gone;
      }
      // Without the sound the stars still keep time.
      const now = Math.floor(t / eighth);
      if (now !== beat && performance.now() - heard > 900) for (const one of self.stars) if (slot(one) === now % steps) one.lit = 1;
      beat = now;
      for (const one of self.stars) one.lit *= Math.exp(-gone * 3.2);
    };
    self.front = (pen, view) => {
      const sorted = [...self.stars].sort((a, b) => a.x - b.x).map((one) => [one, ...place(one, view)]);
      pen.strokeStyle = "#fdf0cc";
      pen.lineWidth = 1.5;
      pen.globalAlpha = 0.5;
      pen.beginPath();
      for (const [, x, y] of sorted) pen.lineTo(x, y);
      pen.stroke();
      pen.globalAlpha = 1;
      for (const [one, x, y] of sorted) {
        if (one.lit > 0.03) {
          pen.globalAlpha = one.lit * 0.6;
          pen.lineWidth = 2;
          pen.beginPath();
          pen.arc(x, y, 12 + (1 - one.lit) * 40, 0, 7);
          pen.stroke();
          pen.globalAlpha = 1;
        }
        spark(pen, x, y, 13 + one.lit * 15, "#fff7dc");
      }
    };
    return self;
  })(),

  // A chain with weight. Pull it and more of it comes down.
  elo: (() => {
    const self = { cue: "Pull the chain", heavy: true };
    let size = "";
    let nodes = [];
    let held = null;
    let hand = [0, 0];
    let paid = 0;
    let count = 0;
    let quiet = 0;
    const plan = ({ W, H, D, tall, under }) => (tall
      ? { gap: Math.min(W * 0.17, (D - under) * 0.3), x: -30, y: under + (D - under) * 0.22 }
      : { gap: Math.min(H * 0.155, W * 0.1), x: W * 0.745, y: -H * 0.12 });
    const lay = (view) => {
      const { gap, x, y } = plan(view);
      const need = view.tall ? Math.ceil((view.W + 60) / gap) + 2 : Math.ceil((view.D + gap - y) / gap);
      nodes = Array.from({ length: need }, (_, n) => {
        const at = view.tall ? [mix(x, view.W + 30, n / (need - 1)), y + Math.sin((n / (need - 1)) * Math.PI) * gap * 1.5] : [x + n * gap * 0.12, y + n * gap];
        return { x: at[0], y: at[1], px: at[0], py: at[1], id: n };
      });
      count = need;
    };
    self.spot = (view) => (view.tall ? [view.W * 0.5, view.under + (view.D - view.under) * 0.2] : [view.W * 0.745 + plan(view).gap * 1.5, view.D * 0.5]);
    self.hit = (x, y, view) => Boolean(near(nodes, x, y, plan(view).gap * 0.75));
    self.down = (x, y, view) => { held = near(nodes, x, y, plan(view).gap * 0.95); hand = [x, y]; sing("metal", 62, 0.7); };
    self.drag = (x, y) => { hand = [x, y]; };
    self.up = () => { held = null; };
    self.step = (gone, view, p, t) => {
      const now = `${view.W} ${view.H} ${view.under}`;
      if (now !== size) { size = now; held = null; lay(view); }
      const { gap, x, y } = plan(view);
      const slices = 2;
      const d = Math.min(gone, 0.034) / slices;
      for (let s = 0; s < slices; s++) {
        for (const one of nodes) {
          // Heavy things have a top speed, however hard they're yanked.
          const hurry = Math.hypot(one.x - one.px, one.y - one.py);
          const slow = Math.min(0.996, (gap * 13 * d) / Math.max(hurry, 1e-6));
          const [vx, vy] = [(one.x - one.px) * slow, (one.y - one.py) * slow];
          [one.px, one.py] = [one.x, one.y];
          one.x += vx + Math.sin(t * 0.9 + one.id * 0.2) * 26 * d * d;
          one.y += vy + 2300 * d * d;
        }
        const far = held ? Math.hypot(hand[0] - held.x, hand[1] - held.y) : 0;
        const lead = Math.min(1, (gap * 30 * d) / Math.max(far, 1e-6));
        const to = held ? [mix(held.x, hand[0], lead), mix(held.y, hand[1], lead)] : null;
        for (let k = 0; k < 18; k++) {
          if (held) { held.x = mix(held.x, to[0], 0.5); held.y = mix(held.y, to[1], 0.5); }
          for (let n = 1; n < nodes.length; n++) {
            const [a, b] = [nodes[n - 1], nodes[n]];
            const [dx, dy] = [b.x - a.x, b.y - a.y];
            const far = Math.hypot(dx, dy) || 1;
            const by = ((far - gap) / far) * 0.5;
            a.x += dx * by; a.y += dy * by; b.x -= dx * by; b.y -= dy * by;
          }
          nodes[0].x = x;
          nodes[0].y = y + paid;
          if (view.tall) Object.assign(nodes.at(-1), { x: view.W + 30, y });
        }
      }
      // Pulled tight, it gives: the next link comes over the top.
      if (!view.tall) {
        const at = held ? nodes.indexOf(held) : -1;
        const tight = at > 0 ? Math.hypot(hand[0] - nodes[0].x, hand[1] - nodes[0].y) - at * gap : 0;
        if (tight > 0) paid += Math.min(tight * 9, 1500) * gone;
        else if (!held && paid > 0) paid += (paid > gap * 0.4 ? 260 : -160) * gone;
        paid = Math.max(0, paid);
        while (paid >= gap) {
          paid -= gap;
          nodes.unshift({ x, y, px: x, py: y, id: count });
          count += 1;
          self.links = (self.links ?? 0) + 1;
          self.note = `${self.links} ${self.links === 1 ? "link" : "links"} checked`;
          sing("metal", penta[4 + (self.links % 9)], 1);
        }
        const calm = nodes.every((one) => Math.hypot(one.x - one.px, one.y - one.py) < gap * 6 * d);
        while (calm && nodes.length > 4 && nodes.at(-1).y > view.H + gap * 1.5 && nodes.at(-2).y > view.H + gap * 0.5 && nodes.at(-1) !== held) nodes.pop();
      }
      // Links knock when the chain whips.
      quiet -= gone;
      const whip = nodes.reduce((most, one) => Math.max(most, Math.hypot(one.x - one.px, one.y - one.py) / d), 0);
      if (whip > 1100 && quiet < 0) { quiet = rnd(0.07, 0.16); sing("metal", penta[Math.floor(rnd(5, 12))], clamp(whip / 5000, 0.15, 0.5)); }
    };
    const link = (pen, a, b, w, flat) => {
      const long = Math.hypot(b.x - a.x, b.y - a.y);
      const h = long * 1.5;
      const thick = w * 0.3;
      pen.save();
      pen.translate((a.x + b.x) / 2, (a.y + b.y) / 2);
      pen.rotate(Math.atan2(b.y - a.y, b.x - a.x) - Math.PI / 2);
      const wide = flat ? thick * 1.05 : w;
      const path = (shift = 0, less = 0) => {
        pen.beginPath();
        if (flat) pen.roundRect(-thick * 0.52 + shift, -h / 2 + less, thick * 1.04, h - less * 2, thick * 0.52);
        else pen.roundRect(-wide / 2 + thick / 2 + shift, -h / 2 + thick / 2, wide - thick, h - thick, (wide - thick) / 2);
      };
      pen.lineJoin = "round";
      if (flat) {
        path(); pen.fillStyle = "#1540e8"; pen.fill();
        pen.lineWidth = 4; pen.strokeStyle = INK; pen.stroke();
        pen.fillStyle = "#fff"; pen.beginPath(); pen.roundRect(-thick * 0.32, -h / 2 + thick * 0.4, thick * 0.34, h - thick * 0.8, thick * 0.17); pen.fill();
      } else {
        path(); pen.lineWidth = thick + 8; pen.strokeStyle = INK; pen.stroke();
        pen.lineWidth = thick; pen.strokeStyle = "#1540e8"; pen.stroke();
        path(-thick * 0.14); pen.lineWidth = thick * 0.42; pen.strokeStyle = "#fff"; pen.stroke();
      }
      pen.restore();
    };
    self.front = (pen, view) => {
      const w = plan(view).gap * 0.98;
      const pairs = nodes.slice(1).map((one, n) => [nodes[n], one, one.id]);
      const odd = (id) => ((id % 2) + 2) % 2;
      const alternate = pairs.map(([a, b], n) => [a, b, (n + (nodes.length ? odd(nodes.at(-1).id + nodes.length) : 0)) % 2]);
      // A shadow that leans, like the rest of the poster.
      pen.save();
      pen.globalAlpha = 0.9;
      pen.strokeStyle = "#c96a0c";
      pen.lineWidth = w * 0.72;
      pen.lineCap = pen.lineJoin = "round";
      pen.translate(w * 0.42, w * 0.3);
      pen.beginPath();
      for (const one of nodes) pen.lineTo(one.x, one.y);
      pen.stroke();
      pen.restore();
      for (const [a, b, flat] of alternate) if (!flat) link(pen, a, b, w, false);
      for (const [a, b, flat] of alternate) if (flat) link(pen, a, b, w, true);
    };
    return self;
  })(),

  // Flick it to spin it. Tap it and it strikes another one.
  serialmint: (() => {
    const self = { cue: "Tap the coin to strike another", spin: 0, thump: 0 };
    let speed = 0;
    let held = false;
    let coins = [];
    let struck = 0;
    self.spot = (view) => { const coin = coinAt(view); return [coin.x, coin.y - coin.size * 0.34]; };
    self.hit = (x, y, view) => { const coin = coinAt(view); return y < view.D && Math.hypot(x - coin.x, y - coin.y) < coin.size * 0.5; };
    self.down = () => { held = true; };
    self.drag = (x, y, view, gone, dx) => { const by = dx * 0.011; self.spin += by; speed = mix(speed, by / gone, 0.4); };
    self.up = (x, y, view, moved) => {
      held = false;
      if (moved > 8) return;
      const { size } = coinAt(view);
      speed += 5;
      self.thump = 1;
      struck += 1;
      self.note = `${struck * 64} sat`;
      coins.push({ x, y, vx: rnd(-420, 420), vy: rnd(-900, -560), r: size * rnd(0.055, 0.085), a: rnd(0, 360), va: rnd(-300, 300), flip: rnd(0, 6), vf: rnd(7, 13) });
      coins = coins.slice(-40);
      sing("coin", penta[8 + (struck % 7)], 1.3);
    };
    self.step = (gone, view) => {
      const { W, D, H, radius } = view;
      if (!held) self.spin += speed * gone;
      speed *= Math.exp(-gone * 1.1);
      if (!held && Math.abs(speed) < 1.6) {
        // It comes to rest facing one way or the other.
        const rest = Math.round(self.spin / Math.PI) * Math.PI;
        self.spin += (rest - self.spin) * (1 - Math.exp(-gone * 3));
      }
      self.thump *= Math.exp(-gone * 9);
      const [cx, cy] = [W / 2, D + radius];
      for (const one of coins) {
        one.vy += 1900 * gone;
        one.x += one.vx * gone;
        one.y += one.vy * gone;
        one.a += one.va * gone;
        one.flip += one.vf * gone;
        // The dial is a hill, and they roll down it.
        const [dx, dy] = [one.x - cx, one.y - cy];
        const far = Math.hypot(dx, dy);
        const floor = radius + one.r + 2;
        if (far < floor && one.y < cy) {
          const [nx, ny] = [dx / far, dy / far];
          const into = one.vx * nx + one.vy * ny;
          one.x = cx + nx * floor;
          one.y = cy + ny * floor;
          if (into < 0) {
            const back = into < -90 ? 1.52 : 1;
            one.vx -= into * nx * back;
            one.vy -= into * ny * back;
            if (into < -130) { sing("coin", penta[clamp(Math.round(12 - one.r / 6) + Math.floor(rnd(0, 4)), 0, 17)], clamp(-into / 1500, 0.08, 0.6)); one.vf *= 0.55; }
            else one.vf *= Math.exp(-gone * 9);
            one.va = ((one.vx * -ny + one.vy * nx) / one.r) / TURN;
          }
        }
      }
      coins = coins.filter((one) => one.y < H + 60 && one.x > -80 && one.x < W + 80);
    };
    self.front = (pen) => {
      for (const one of coins) {
        const face = Math.abs(one.vf) < 0.6 ? 1 : Math.cos(one.flip);
        stamp(pen, face > 0 ? "ser-coin-64" : "ser-coin-eye", one.x, one.y, one.r * 2, one.a, Math.max(Math.abs(face), 0.1));
      }
    };
    return self;
  })(),

  // The switches work.
  learn: (() => {
    const self = { cue: "Flip a switch" };
    let last = "";
    const cell = (x, y, view) => {
      const { gx, top, u, bit } = bitsAt(view);
      const i = Math.floor((x - gx) / u);
      const b = Math.floor((y - top - u * 1.62) / bit);
      return (self.p ?? 0) < 0.15 && i >= 0 && i < 5 && b >= 0 && b < 8 ? [i, b] : null;
    };
    const flip = (x, y, view) => {
      const at = cell(x, y, view);
      if (!at || `${at}` === last) return;
      last = `${at}`;
      const one = word[at[0]];
      one.code ^= 1 << (7 - at[1]);
      one.letter = one.code > 32 && (one.code < 127 || one.code > 160) ? String.fromCharCode(one.code) : "";
      one.lit = 1;
      sing("keys", penta[clamp(15 - at[1] + (at[0] % 3), 0, 17)], 1.1);
      const now = word.map((each) => each.letter || " ").join("");
      self.note = now === "learn" ? "" : `“${now.trim() || "nothing"}”`;
    };
    self.spot = (view) => { const { gx, top, u, bit } = bitsAt(view); return [gx + u * 5 + 84, top + u * 1.62 + bit * 7.4]; };
    self.hit = (x, y, view) => Boolean(cell(x, y, view));
    self.down = (x, y, view) => { last = ""; flip(x, y, view); };
    self.drag = (x, y, view) => flip(x, y, view);
    self.up = () => { last = ""; };
    self.step = (gone, view, p) => { self.p = p; for (const one of word) one.lit = (one.lit ?? 0) * Math.exp(-gone * 6); };
    return self;
  })(),

  // Each lane slides under the hand like a record.
  blindpay: (() => {
    const self = { cue: "Push the money across", lanes: signs.map((_, n) => ({ at: 0, v: 0, base: 34 + (n * 13) % 29, passed: 0 })) };
    let held = null;
    const lane = (y, view) => { const { y0, gap, lanes } = lanesAt(view); const n = Math.floor((y - y0) / gap); return n >= 0 && n < lanes ? n : null; };
    self.spot = (view) => { const { wall, y0, gap } = lanesAt(view); return [wall, y0 + gap * 2]; };
    self.hit = (x, y, view) => x > lanesAt(view).x0 && y < view.D && lane(y, view) !== null;
    self.down = (x, y, view) => { held = lane(y, view); };
    self.drag = (x, y, view, gone, dx) => { const one = self.lanes[held]; if (!one) return; one.at += dx; one.v = mix(one.v, clamp(dx / gone, -3600, 3600), 0.4); };
    self.up = (x, y, view, moved) => { const one = self.lanes[held]; if (one && moved < 8) one.v += 1300; held = null; };
    self.step = (gone, view, p) => {
      const { step, wall, x0, r } = lanesAt(view);
      self.lanes.forEach((one, n) => {
        if (n !== held) one.at += (one.base + one.v) * gone;
        one.v *= Math.exp(-gone * 1.3);
        const passed = Math.floor((one.at + p * 260 + n * r * 1.9 + x0 - r * 3 - wall) / step);
        if (passed !== one.passed && Math.abs(passed - one.passed) < 5 && Math.abs(one.v) > 40) sing("coin", penta[5 + n * 2], clamp(Math.abs(one.v) / 2200, 0.2, 0.8));
        one.passed = passed;
      });
    };
    return self;
  })(),

  // The Hercílio Luz bridge is a harp. Look at it.
  bitdevs: (() => {
    const self = { cue: "The bridge is a harp", hang: Array.from({ length: 21 }, () => ({ by: 0, t: 0 })) };
    const pluck = (n, by) => {
      self.hang[n] = { by: clamp(by, -1, 1) || 1, t: 0 };
      const out = Math.abs(n - 10);
      sing("harp", penta[17 - out - (n > 10 ? 0 : 1)] ?? 62, 0.9);
    };
    self.spot = (view) => { const { cx, chain, k } = bridgeAt(view); return [cx, chain(cx) - 74 * k]; };
    self.hit = (x, y, view) => { const { cx, span, deck, chain } = bridgeAt(view); return Math.abs(x - cx) < span && y > chain(x) - 24 && y < deck + 24; };
    self.down = (x, y, view) => { const { hangers } = bridgeAt(view); pluck(hangers.reduce((best, at, n) => (Math.abs(at - x) < Math.abs(hangers[best] - x) ? n : best), 0), 1); };
    self.hover = self.drag = (x, y, view, gone, dx) => {
      if (!dx || !self.hit(x, y, view)) return;
      bridgeAt(view).hangers.forEach((at, n) => { if ((at - x) * (at - x + dx) <= 0) pluck(n, dx / 14); });
    };
    self.up = () => {};
    self.step = (gone) => { for (const one of self.hang) { one.t += gone; one.by *= Math.exp(-gone * 2.6); } };
    return self;
  })(),

  fetchly: (() => {
    const self = { cue: "Flick the list", short: "Tap the list", at: 0 };
    let v = 0;
    let held = false;
    let row = 0;
    self.spot = (view) => { const phone = phoneAt(view, 0, 0); return [phone.x, view.D * (view.tall ? 0.8 : 0.42)]; };
    self.hit = (x, y, view) => { const phone = phoneAt(view, 0, 0); return y < view.D && Math.abs(x - phone.x) < phone.w * 0.55 && Math.abs(y - phone.y) < phone.h * 0.52; };
    self.down = () => { held = true; v = 0; };
    self.drag = (x, y, view, gone, dx, dy) => { self.at -= dy; v = mix(v, clamp(-dy / gone, -5000, 5000), 0.4); };
    self.up = (x, y, view, moved) => { held = false; if (moved < 8) v += 1500; };
    self.step = (gone, view) => {
      if (!held) self.at += (26 + v) * gone;
      v *= Math.exp(-gone * 1.2);
      const now = Math.floor(self.at / (phoneAt(view, 0, 0).w * 0.3));
      if (now !== row && Math.abs(v) > 60) sing("box", penta[(((now * 3) % 11) + 11) % 11 + 5], 0.6);
      row = now;
    };
    return self;
  })(),

  // The kit is a kit.
  vistas: (() => {
    const pieces = [["kick", 505, 270, 165], ["tom", 400, 330, 105], ["tom", 622, 325, 115], ["snare", 335, 590, 130], ["floor", 745, 610, 155], ["hat", 140, 470, 122], ["crash", 205, 190, 155], ["ride", 840, 270, 170]];
    const self = { cue: "Play the drums: click them, or press A S D F G H J", short: "Tap the drums", mine: -9e9, keys: { a: "hat", s: "snare", d: "kick", f: "tom", g: "floor", h: "ride", j: "crash" } };
    const at = (x, y, view) => { const { u, left, top } = kitAt(view); return pieces.findLast(([, px, py, r]) => Math.hypot(x - left - px * u, y - top - py * u) < r * u)?.[0]; };
    self.play = (name) => { self.mine = performance.now(); bang(name); };
    self.spot = (view) => { const { u, left, top } = kitAt(view); return [left + 540 * u, top + 760 * u]; };
    self.hit = (x, y, view) => y < view.D && Boolean(at(x, y, view));
    let last = "";
    self.down = (x, y, view) => { last = at(x, y, view); self.play(last); };
    self.drag = (x, y, view) => { const now = at(x, y, view); if (now && now !== last) self.play(now); last = now; };
    self.up = () => { last = ""; };
    return self;
  })(),
};

const beat = [
  ["kick", "ride"], [], ["snare", "ride"], ["kick"],
  ["kick", "ride"], [], ["snare", "ride"], [],
  ["kick", "ride"], [], ["snare", "ride"], ["kick"],
  ["kick", "ride"], ["snare"], ["tom", "ride"], ["floor"],
  ["kick", "crash"], [], ["snare", "hat"], ["kick"],
  ["kick", "hat"], [], ["snare", "hat"], [],
  ["kick", "hat"], [], ["snare", "hat"], ["kick"],
  ["snare", "tom"], ["snare", "tom"], ["floor"], ["floor", "crash"],
];

const start = () => {
  const field = makeField();
  if (!field) return;
  root.classList.add("live");
  const { canvas, gl, uniform, slots } = field;
  const main = $("main");
  const dial = $(".dial");
  const list = $("ul", dial);
  const ring = $("canvas", dial);
  const pen = ring.getContext("2d");
  const needle = $(".needle");
  const pips = $(".pips", dial);
  const reads = $(".reads", dial);
  const stage = document.createElement("div");
  stage.className = "worlds";
  stage.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas, stage);

  const labels = [...list.children].map((item) => ({ item, link: $("a", item), faint: item.classList.contains("faint") }));
  const stations = [...main.querySelectorAll(":scope > section")].map((element, index) => ({
    element, index, id: element.id, band: element.dataset.band, clock: 0,
    say: $(".say", element), words: $(".words", element), titles: [...element.querySelectorAll(".big span")], ...labels[index],
  }));
  const pass = stations.at(-1);
  const mine = stations.filter((one) => one.band === "own");
  const picture = $(".picture");
  const photo = $("img", picture);
  const caption = $(".pass figcaption");
  const scan = document.createElement("i");
  scan.className = "scan";
  $(".pass").append(scan);
  const satellite = new Image();
  satellite.className = "sat";
  satellite.alt = "";
  satellite.src = "assets/art/sat.webp";
  document.body.append(satellite);

  const files = { "pi-bits": "assets/raspberry-pi-bits.png", "learn-bits": "assets/art/learn-bits.svg" };
  const load = (key) => {
    if (art[key]) return art[key];
    const image = new Image();
    image.decoding = "async";
    const entry = { image, ready: false };
    art[key] = entry;
    image.onload = () => image.decode().catch(() => {}).then(() => {
      entry.ready = true;
      entry.ratio = image.naturalHeight / image.naturalWidth;
      for (const slot of slots) if (slot.missing?.has(key)) slot.key = "";
      wake();
    });
    image.src = files[key] || `assets/art/${key}.webp`;
    return entry;
  };

  let over = false;
  let view = {};
  let shots = 0;
  let station = stations[0];
  let pos = 0;
  let trip = null;
  let trips = 0;
  let angle = 0;
  let speed = 0;
  let peek = null;
  let jumping = false;
  let last = 0;
  let frame = 0;
  // Where the strings are the toy.
  const strung = new Set(["hello", "bipa", "vinteum", "giants", "potato"]);
  let step = -1;
  let hits = {};
  let settled = "";
  let told = null;
  let lastNotch = 0;
  const strings = makeStrings();
  // Where the hand is, and how far the strings around it have been pushed apart.
  const hand = { x: 0, y: 0, press: 0, at: 0, hold: null, moved: 0 };
  let intro = location.hash && location.hash !== "#hello" ? 1 : 0;
  let wild = false;
  const cue = document.createElement("div");
  cue.className = "cue";
  cue.setAttribute("aria-hidden", "true");
  document.body.append(cue);
  const used = new Set();
  const rang = new Map();
  const sheet = document.createElement("canvas");
  const brush = sheet.getContext("2d");

  const layers = (one, p) => {
    view.under = one.under + 14;
    return worlds[one.id]?.(p, view, one.clock, hits) ?? [];
  };
  const boxOf = (layer) => {
    const ratio = art[layer.key].ratio || 1;
    const w = layer.w;
    const h = w * ratio;
    let y = layer.y;
    if (layer.foot) y -= h / 2 - h * (layer.drop || 0);
    return { w, h, x: layer.x, y };
  };

  const quit = () => {
    over = true;
    root.classList.remove("live");
    clearTimeout(ahead);
    for (const extra of [canvas, stage, satellite, scan, cue]) extra.remove();
    for (const moved of [dial, picture, photo, caption]) moved.removeAttribute("style");
    for (const one of stations) {
      one.item.removeAttribute("style");
      one.element.classList.remove("on", "clear", "taking", "got");
    }
    player.leave();
  };
  canvas.addEventListener("webglcontextlost", quit);

  const build = (one) => {
    if (one.world) return;
    one.world = document.createElement("div");
    one.world.className = "world";
    const ground = grounds[one.id] || [PAPER];
    one.world.style.background = ground.length > 1 ? `linear-gradient(${ground.join(",")})` : ground[0];
    stage.append(one.world);
    one.sprites = [];
    if (paints[one.id]) {
      one.sheet = document.createElement("canvas");
      one.world.append(one.sheet);
    }
    if (toys[one.id]?.front) {
      one.front = document.createElement("canvas");
      one.front.className = "front";
      one.world.append(one.front);
    }
  };
  const drawFront = (one, p) => {
    const { W, H, sharp } = view;
    if (one.front.width !== canvas.width || one.front.height !== canvas.height) {
      one.front.width = canvas.width;
      one.front.height = canvas.height;
    }
    const pen = one.front.getContext("2d");
    pen.setTransform(sharp, 0, 0, sharp, 0, 0);
    pen.clearRect(0, 0, W, H);
    view.under = one.under + 14;
    pen.save();
    toys[one.id].front(pen, view, p, one.clock);
    pen.restore();
  };

  const place = (one, p) => {
    build(one);
    if (one.sheet) {
      const { W, H, sharp } = view;
      if (one.sheet.width !== canvas.width || one.sheet.height !== canvas.height) {
        one.sheet.width = canvas.width;
        one.sheet.height = canvas.height;
      }
      const pen = one.sheet.getContext("2d");
      pen.setTransform(sharp, 0, 0, sharp, 0, 0);
      pen.clearRect(0, 0, W, H);
      view.under = one.under + 14;
      paints[one.id](pen, p, view, one.clock);
    }
    layers(one, p).forEach((layer, n) => {
      const entry = load(layer.key);
      let sprite = one.sprites[n];
      if (!sprite) {
        sprite = document.createElement("img");
        sprite.alt = "";
        one.world.append(sprite);
        one.sprites[n] = sprite;
      }
      if (sprite.dataset.key !== layer.key) {
        sprite.dataset.key = layer.key;
        sprite.src = entry.image.src;
        sprite.width = entry.image.naturalWidth || 1;
        sprite.classList.toggle("bits", Boolean(layer.bits));
      }
      if (!entry.ready) return;
      const { w, h, x, y } = boxOf(layer);
      const size = w / entry.image.naturalWidth;
      if (sprite.width !== entry.image.naturalWidth) sprite.width = entry.image.naturalWidth;
      sprite.style.opacity = layer.show;
      sprite.style.transform = `translate(${x}px,${y}px) rotate(${layer.turn}deg) scaleX(${layer.wide}) translate(${-w / 2}px,${-h / 2}px) scale(${size})`;
    });
    if (one.front) drawFront(one, p);
  };

  const write = (one) => {
    const base = one.say.getBoundingClientRect();
    brush.textBaseline = "alphabetic";
    for (const line of one.titles) {
      const style = getComputedStyle(line);
      const box = line.getBoundingClientRect();
      brush.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
      brush.fillStyle = style.color;
      const size = brush.measureText(line.textContent);
      const rise = size.fontBoundingBoxAscent;
      const fall = size.fontBoundingBoxDescent;
      brush.fillText(line.textContent, box.left - base.left, box.top - base.top + (box.height - rise - fall) / 2 + rise);
    }
  };

  const keyOf = (one, p) => `${one.id} ${p.toFixed(3)} ${one.clock.toFixed(2)}`;
  const shoot = (one, p, keep) => {
    const key = keyOf(one, p);
    const had = slots.find((slot) => slot.key === key);
    const slot = had || slots.filter((each) => each !== keep).reduce((a, b) => (b.used < a.used ? b : a));
    slot.used = ++shots;
    if (had) return slot;
    const { W, H, sharp } = view;
    const missing = new Set();
    if (sheet.width !== canvas.width || sheet.height !== canvas.height) {
      sheet.width = canvas.width;
      sheet.height = canvas.height;
    }
    brush.setTransform(sharp, 0, 0, sharp, 0, 0);
    const ground = grounds[one.id] || [PAPER];
    let fill = ground[0];
    if (ground.length > 1) {
      fill = brush.createLinearGradient(0, 0, 0, H);
      ground.forEach((tone, n) => fill.addColorStop(n / (ground.length - 1), tone));
    }
    brush.fillStyle = fill;
    brush.fillRect(0, 0, W, H);
    if (paints[one.id]) {
      brush.save();
      view.under = one.under + 14;
      paints[one.id](brush, p, view, one.clock);
      brush.restore();
      brush.setTransform(sharp, 0, 0, sharp, 0, 0);
      brush.setLineDash([]);
      brush.textAlign = "left";
      brush.globalAlpha = 1;
    }
    for (const layer of layers(one, p)) {
      const entry = load(layer.key);
      if (!entry.ready) {
        missing.add(layer.key);
        continue;
      }
      const { w, h, x, y } = boxOf(layer);
      brush.save();
      brush.globalAlpha = layer.show;
      brush.imageSmoothingEnabled = !layer.bits;
      brush.translate(x, y);
      brush.rotate(layer.turn * TURN);
      brush.scale(layer.wide, 1);
      brush.drawImage(entry.image, -w / 2, -h / 2, w, h);
      brush.restore();
    }
    if (toys[one.id]?.front) {
      brush.save();
      view.under = one.under + 14;
      toys[one.id].front(brush, view, p, one.clock);
      brush.restore();
    }
    write(one);
    try {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, slot.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    } catch {
      quit();
      return slot;
    }
    Object.assign(slot, { key, missing });
    return slot;
  };

  const measure = () => {
    if (over) return;
    const W = root.clientWidth;
    const H = innerHeight;
    root.style.setProperty("--high", `${H}px`);
    const tall = W < 760 || W < H * 0.86;
    const deep = parseFloat(getComputedStyle(dial).height) - 60;
    const sharp = Math.min(devicePixelRatio || 1, tall ? 2 : 1.5);
    const radius = tall ? 640 : Math.max(W * 0.98, 900);
    const side = parseFloat(getComputedStyle(stations[0].say).paddingLeft);
    view = { W, H, D: H - deep, deep, tall, sharp, radius, side, gap: tall ? 0.9 : 0.62 };
    canvas.width = Math.round(W * sharp);
    canvas.height = Math.round(H * sharp);
    gl.viewport(0, 0, canvas.width, canvas.height);
    const crisp = Math.min(devicePixelRatio || 1, 2);
    ring.width = Math.round(W * crisp);
    ring.height = Math.round((deep + 60) * crisp);
    view.crisp = crisp;
    const top = scrollY;
    let at = 0;
    let before = 0;
    for (const one of stations) {
      const box = one.element.getBoundingClientRect();
      one.from = box.top + top;
      one.to = one.from + box.height - H;
      one.width = one.link.offsetWidth;
      const half = (one.width / 2 + (tall ? 14 : 26)) / radius / TURN;
      at += one.index ? before + half : 0;
      one.at = at;
      one.half = half;
      before = half;
      one.under = one.words.offsetTop + one.words.offsetHeight;
      one.element.style.setProperty("--under", `${one.under}px`);
      const words = one.words;
      one.quiet = [words.offsetLeft - 14, words.offsetTop - 6, words.offsetLeft + words.offsetWidth + 14, words.offsetTop + words.offsetHeight + 10].map((n) => n * sharp);
    }
    const room = H - (tall ? 218 : 150);
    if (tall) {
      const w = Math.min(W, (room * 492) / 1040);
      view.shot = { w, h: (w * 1040) / 492, x: (W - w) / 2, y: 0 };
      photo.style.width = `${view.shot.h}px`;
      photo.style.height = `${w}px`;
      photo.style.transformOrigin = "0 0";
    } else {
      const w = Math.min(W, (room * 1040) / 492);
      view.shot = { w, h: (w * 492) / 1040, x: (W - w) / 2, y: 0 };
      photo.style.width = `${w}px`;
      photo.style.height = `${view.shot.h}px`;
    }
    picture.style.width = `${view.shot.w}px`;
    picture.style.height = `${view.shot.h}px`;
    scan.style.width = tall ? "4px" : `${view.shot.w}px`;
    scan.style.height = tall ? `${view.shot.h}px` : "4px";
    caption.style.top = `${view.shot.h + 18}px`;
    caption.style.bottom = "auto";
    for (const slot of slots) slot.key = "";
    settled = "";
    wake();
  };

  const locate = (scroll) => {
    const { H } = view;
    const slack = H * 0.05;
    let index = stations.findIndex((one) => scroll < one.to + slack);
    if (index < 0) index = stations.length - 1;
    const here = stations[index];
    const top = here.from - slack;
    if (scroll >= top || index === 0) {
      return { pos: index, locked: true, p: clamp((scroll - here.from) / Math.max(here.to - here.from, 1)), at: here.at };
    }
    const back = stations[index - 1];
    const u = clamp((scroll - back.to - slack) / Math.max(top - back.to - slack, 1));
    return { pos: index - 1 + u, locked: false, p: 0, at: mix(back.at, here.at, ease(u)) };
  };

  const paintDial = () => {
    const { W, deep, radius, crisp, tall } = view;
    const cx = W / 2;
    const cy = 60 + radius;
    pen.setTransform(crisp, 0, 0, crisp, 0, 0);
    pen.clearRect(0, 0, W, deep + 60);
    pen.beginPath();
    pen.arc(cx, cy, radius, 0, 2 * Math.PI);
    pen.fillStyle = PAPER;
    pen.fill();
    // The stretch of the dial where every station is a project of mine.
    const [a, b] = [mine[0], mine.at(-1)].map((one, n) => ((one.at + (n ? 1 : -1) * one.half - angle - 90) * TURN));
    pen.beginPath();
    pen.arc(cx, cy, radius, a, b);
    pen.arc(cx, cy, radius - 29, b, a, true);
    pen.fillStyle = "#f6c83a";
    pen.fill();
    pen.beginPath();
    pen.arc(cx, cy, radius, 0, 2 * Math.PI);
    pen.lineWidth = 5;
    pen.strokeStyle = INK;
    pen.stroke();
    const shown = Math.asin(Math.min(1, (W / 2 + 20) / radius)) / TURN;
    const gap = view.gap;
    const from = Math.ceil((angle - shown) / gap);
    const to = Math.floor((angle + shown) / gap);
    pen.fillStyle = INK;
    for (let n = from; n <= to; n++) {
      const turn = (n * gap - angle) * TURN;
      const rung = Math.max(0, 1 - (performance.now() - (rang.get(n) ?? -9e9)) / 500);
      const long = (n % 5 === 0 ? 19 : 10) + rung * 9;
      const wide = (n % 5 === 0 ? 3 : 1.5) + rung * 2;
      pen.save();
      pen.translate(cx, cy);
      pen.rotate(turn);
      pen.fillRect(-wide / 2, -radius + 8, wide, long);
      pen.restore();
    }
    for (const one of stations) {
      const off = one.at - angle;
      const near = Math.abs(off) < shown + (one.width / radius / TURN) * 0.6;
      if (!near) {
        if (one.seen !== false) one.item.style.transform = "translate(-999px,-999px)";
        one.seen = false;
        continue;
      }
      one.seen = true;
      const depth = radius - (tall ? 30 : 32);
      const x = cx + Math.sin(off * TURN) * depth;
      const y = cy - Math.cos(off * TURN) * depth;
      const drop = one.faint ? (tall ? 4 : 8) : 0;
      one.item.style.transform = `translate(${x}px,${y}px) rotate(${off}deg) translate(-50%,${drop}px)`;
    }
  };

  // Every notch that passes under the needle is a tooth of a music box.
  const pluck = (now) => {
    const notch = Math.round(angle / view.gap);
    if (notch === lastNotch) return;
    const way = Math.sign(notch - lastNotch);
    if (Math.abs(notch - lastNotch) < 40) {
      for (let n = lastNotch + way; n !== notch + way; n += way) rang.set(n, now);
      if (trip || Math.abs(pos % 1) > 0.02) for (let n = 0; n < 5; n++) strings.pluck(Math.random(), Math.floor(Math.random() * ROWS), way * rnd(14, 34));
      player.notch(notch);
    }
    lastNotch = notch;
    for (const [n, when] of rang) if (now - when > 600) rang.delete(n);
  };

  const follow = (p) => {
    const { W, H, D, radius, tall, shot: frame } = view;
    const taking = p > 0.16;
    const got = ramp(p, 0.2, 0.86);
    pass.element.classList.toggle("taking", taking);
    pass.element.classList.toggle("got", p > 0.87);
    const { x, y, w, h } = frame;
    if (tall) {
      const cut = w * (1 - got);
      picture.style.transform = `translate(${x - cut}px,${y}px)`;
      photo.style.transform = `translate(${cut}px,${h}px) rotate(-90deg)`;
      scan.style.transform = `translate(${x + w * got - 2}px,${y}px)`;
    } else {
      const cut = h * (1 - got);
      picture.style.transform = `translate(${x}px,${y - cut}px)`;
      photo.style.transform = `translate(0,${cut}px)`;
      scan.style.transform = `translate(${x}px,${y + h * got - 2}px)`;
    }
    scan.style.opacity = got > 0 && got < 1 ? 1 : 0;
    const span = Math.asin(Math.min(1, (W / 2 + 120) / (radius + 120))) / TURN;
    const over = mix(-span, span, ramp(p, 0.06, 0.88));
    const high = radius + (tall ? 118 : 150);
    const sx = W / 2 + Math.sin(over * TURN) * high;
    const sy = D + radius - Math.cos(over * TURN) * high;
    const wide = satellite.offsetWidth;
    satellite.style.visibility = p > 0.05 && p < 0.9 ? "visible" : "hidden";
    satellite.style.transform = `translate(${sx - wide / 2}px,${sy - wide * 0.27}px) rotate(${over * 0.7}deg)`;
    const reach = Math.hypot(sx - W / 2, D - sy) - wide * 0.2;
    return { turn: Math.atan2(sx - W / 2, D - sy) / TURN, reach: clamp(reach, 40, H), on: p > 0.05 && p < 0.9, sink: ramp(p, 0.84, 0.95) * (view.deep + 80), got };
  };

  const strike = (names, now) => {
    for (const name of names) hits[name] = 1;
    hits.at = now;
  };

  const bands = { own: "my own projects", work: "work and teaching", rest: "everything else" };
  const tell = (one) => {
    if (told === one) return;
    told = one;
    const band = stations.filter((each) => one.band && each.band === one.band);
    pips.replaceChildren(...band.map((each) => {
      const pip = document.createElement("i");
      pip.classList.toggle("lit", each === one);
      return pip;
    }));
    dial.dataset.band = one.band || "";
    reads.textContent = band.length ? `${bands[one.band]}, ${band.indexOf(one) + 1} of ${band.length}` : "turn the dial";
  };

  // `pos` is the station on screen, counted in stations: 2.5 is halfway between
  // the third and the fourth. A `trip` goes straight from one station to any
  // other, so a jump along the dial crosses once and not once per station.
  const tick = (now) => {
    frame = 0;
    if (over) return;
    const gone = Math.min(now - last, 60) / 1000;
    last = now;
    const spot = locate(scrollY);
    const aimed = Math.round(spot.pos);

    if (!trip && Math.abs(spot.pos - pos) > 1.2) {
      const from = Math.round(pos);
      const to = aimed === from ? Math.floor(spot.pos) : aimed;
      if (to === from) pos = spot.pos;
      else trip = { from, to, began: now, time: 480 };
    }
    let old;
    let fresh;
    let turn = 0;
    if (trip) {
      turn = clamp((now - trip.began) / trip.time);
      if (!trip.scrolls && turn < 0.4 && aimed !== trip.to && aimed !== trip.from) trip.to = aimed;
      [old, fresh] = [stations[trip.from], stations[trip.to]];
      pos = turn < 0.5 ? trip.from : trip.to;
      if (turn >= 1) {
        trip = null;
        turn = 0;
        old = fresh;
      }
    } else {
      pos += (spot.pos - pos) * (1 - Math.exp(-gone * 13));
      if (Math.abs(spot.pos - pos) < 0.004) pos = spot.pos;
      const low = Math.floor(pos);
      turn = pos - low;
      old = stations[low];
      fresh = stations[Math.min(low + 1, stations.length - 1)];
    }
    const clear = turn === 0;
    const one = clear ? old : turn < 0.5 ? old : fresh;
    const target = stations[aimed];
    const locked = spot.locked && one === target && (clear || Math.abs(pos - aimed) < 0.12) && !trip;

    // How far each side of a crossing has been scrolled.
    const scrolled = (each) => {
      if (trip && each.index === trip.from) return each.left ?? 0;
      if (trip?.scrolls) return 0;
      if (spot.locked && each === target) return spot.p;
      return each.index < spot.pos ? 1 : 0;
    };

    if (one !== station) {
      station.element.classList.remove("on", "clear");
      station.item.classList.remove("here");
      station = one;
      step = -1;
      hits = {};
    }

    const aim = peek ? peek.at : spot.at;
    const pull = (aim - angle) * 210 - speed * 24;
    speed += pull * gone;
    angle += speed * gone;
    if (Math.abs(aim - angle) < 0.004 && Math.abs(speed) < 0.02) {
      angle = aim;
      speed = 0;
    }
    pluck(now);

    // In the middle of a crossing nothing is in tune. The very first picture
    // has to be tuned in as well.
    if (one.id !== "hello") intro = 1;
    if (intro < 1 && (art["gar-pan-full"]?.ready || now - born > 2500)) intro = Math.min(1, intro + gone / 2.1);
    const apart = clear ? 1 : clamp(Math.abs(turn * 2 - 1) * 1.12 - 0.12);
    const tuned = Math.min(apart * apart * (3 - 2 * apart), one.id === "hello" ? ease(intro) ** 0.7 : 1);
    hand.press *= Math.exp(-gone * (now - hand.at > 90 ? 3.2 : 0.4));
    if (hand.press < 0.012) hand.press = 0;
    strings.step(gone);
    if (landed !== clear) {
      if (clear) {
        strings.twang(7);
        player.land(one);
      }
      landed = clear;
    }
    const still = clear && tuned === 1 && !strings.energy && !hand.press;
    wild = !still;

    const p = scrolled(one);
    if (clear && toys[one.id]) {
      view.under = one.under + 14;
      toys[one.id].step?.(gone, view, p, one.clock);
    }
    if (one.id === "vistas" && locked && !player.drumming && now - toys.vistas.mine > 4000) {
      const at = Math.floor(p * 63);
      if (at !== step) {
        if (step >= 0) strike(beat[((at % 32) + 32) % 32], now);
        step = at;
      }
    }
    for (const name of Object.keys(hits)) {
      if (name === "at") continue;
      hits[name] *= Math.exp(-gone * 13);
      if (hits[name] < 0.01) hits[name] = 0;
    }

    if (clear) {
      one.clock += gone;
      one.left = p;
      if (still) place(one, p);
      if (now - since > 260 && !ahead) prepare(one);
    } else since = now;
    const state = `${one.id}${locked}${still}${tuned > 0.9}`;
    if (state !== settled) {
      settled = state;
      for (const each of stations) each.world?.classList.toggle("shown", still && each === one);
      one.element.classList.toggle("on", locked && tuned > 0.9);
      one.element.classList.toggle("clear", still);
      one.item.classList.toggle("here", locked);
      canvas.style.visibility = still ? "hidden" : "visible";
    }

    let sink = 0;
    let track = null;
    if (one === pass && clear) {
      track = follow(p);
      sink = track.sink;
    } else if (tracked) {
      satellite.style.visibility = "hidden";
      scan.style.opacity = 0;
      pass.element.classList.remove("taking", "got");
    }
    tracked = one === pass && clear;

    if (wild) {
      const a = shoot(old, scrolled(old));
      const b = clear ? a : shoot(fresh, scrolled(fresh), a);
      if (over) return;
      [a, b].forEach((slot, n) => {
        gl.activeTexture(gl.TEXTURE0 + n);
        gl.bindTexture(gl.TEXTURE_2D, slot.texture);
      });
      gl.activeTexture(gl.TEXTURE2);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, COLS, ROWS, 0, gl.RED, gl.FLOAT, strings.off);
      gl.uniform2f(uniform.uSize, canvas.width, canvas.height);
      gl.uniform2f(uniform.uFrom, canvas.width / 2, view.D * view.sharp);
      gl.uniform1f(uniform.uTurn, clear ? 0 : turn);
      gl.uniform1f(uniform.uTuned, tuned);
      gl.uniform1f(uniform.uTime, (now / 1000) % 1000);
      gl.uniform1f(uniform.uSharp, view.sharp);
      gl.uniform4f(uniform.uPoint, hand.x * view.sharp, hand.y * view.sharp, (view.tall ? 110 : 165) * view.sharp, hand.press);
      // No string is farther from its place than this, so none need looking for.
      const loose = Math.max(1 - tuned, hand.press) ** 2;
      gl.uniform3f(uniform.uReach, Math.min(9, Math.ceil(strings.most + loose * 4.7 + 0.55)), Math.min(6, Math.ceil(strings.most + loose * 1.75 + 0.55)), strings.energy);
      gl.uniform4fv(uniform.uQuiet, locked && intro === 1 ? one.quiet : [1e6, 1e6, 1e6 + 1, 1e6 + 1]);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    point(one, locked, still);

    paintDial();
    dial.style.transform = sink ? `translateY(${sink}px)` : "";
    const long = track?.on ? track.reach / view.H : clear ? 0.052 : 0.13;
    needleLong += (long - needleLong) * (1 - Math.exp(-gone * 14));
    const lean = track?.on ? track.turn : clamp(speed * 0.12, -7, 7);
    needle.style.transform = `translateY(${-(view.deep - 26) + sink}px) rotate(${lean}deg) scaleY(${needleLong})`;
    needle.style.opacity = sink > view.deep ? 0 : 1;
    tell(target);
    player.tune({ old, fresh, turn, one, locked, got: track?.got ?? 0 });

    // Worlds keep moving while they can be seen.
    if (scrollY < pass.to + view.H * 1.05) wake();
  };
  let landed = true;
  const born = performance.now();
  let needleLong = 0.052;
  let tracked = true;
  let since = 0;
  let ahead = 0;
  // Draws the neighbours' pictures while nothing is happening, so that the first
  // frame of a crossing doesn't have to.
  const prepare = (one) => {
    if (one.ahead === shots) return;
    ahead = setTimeout(() => {
      ahead = 0;
      if (over || station !== one || trip) return;
      const next = stations[one.index + 1];
      const back = stations[one.index - 1];
      const todo = [next && [next, 0], back && [back, 1]].filter(Boolean).find(([each, p]) => !slots.some((slot) => slot.key === keyOf(each, p) && !slot.missing.size));
      if (todo) shoot(...todo);
      else one.ahead = shots;
    }, 60);
  };
  const wake = () => {
    if (over || document.hidden) return;
    if (!frame) frame = requestAnimationFrame(tick);
  };

  let goal = null;
  // A word about what can be done here, until somebody has done it.
  let cued = "";
  const point = (one, locked, still) => {
    const toy = toys[one.id];
    const plays = toy || strung.has(one.id);
    const text = toy?.note || (used.has(one.id) || !plays ? "" : toy ? (view.tall && toy.short) || toy.cue : view.tall ? "" : "Strum it");
    const show = locked && text && !(one.id === "learn" && locate(scrollY).p > 0.14) && !song.playing && intro === 1;
    const key = show ? `${one.id} ${text} ${view.W} ${view.H}` : "";
    if (key === cued) return;
    cued = key;
    cue.classList.toggle("up", Boolean(show));
    if (!show) return;
    cue.lang = toy?.lang || "en";
    cue.textContent = text;
    view.under = one.under + 14;
    const [x, y] = toy ? toy.spot(view) : [view.W * (one.id === "hello" ? 0.75 : 0.8), one.id === "hello" ? view.D * 0.9 : view.D * 0.14];
    const wide = cue.offsetWidth;
    cue.style.left = `${clamp(x - wide / 2, 12, view.W - wide - 12)}px`;
    cue.style.top = `${clamp(y - cue.offsetHeight / 2, 64, view.D - cue.offsetHeight - 14)}px`;
  };
  const jump = (one) => {
    if (over) {
      one.element.scrollIntoView();
      return;
    }
    peek = null;
    const target = one.from + 2;
    const far = Math.abs(target - scrollY);
    if (far < 4) return;
    history.replaceState(null, "", `#${one.id}`);
    const from = scrollY;
    const began = performance.now();
    const time = clamp(700 + (far / view.H) * 50, 800, 1500);
    const start = Math.round(pos);
    goal = one;
    const mark = start === one.index ? null : { from: start, to: one.index, began, time, scrolls: true };
    trip = mark;
    const mine = ++trips;
    jumping = true;
    const go = (now) => {
      if (!jumping || mine !== trips) return;
      const t = clamp((now - began) / time);
      scrollTo({ top: mix(from, target, ease(t)), behavior: "instant" });
      wake();
      if (t < 1) requestAnimationFrame(go);
      else jumping = false;
    };
    requestAnimationFrame(go);
  };
  const halt = () => {
    jumping = false;
    trips += 1;
  };

  list.addEventListener("click", (event) => {
    const link = event.target.closest("a");
    if (!link) return;
    event.preventDefault();
    if (dragged) return;
    jump(stations.find((one) => one.link === link));
  });
  list.addEventListener("focusin", (event) => {
    if (!event.target.matches(":focus-visible")) return;
    dial.scrollLeft = 0;
    peek = stations.find((one) => one.link === event.target);
    wake();
  });
  list.addEventListener("focusout", () => {
    peek = null;
    wake();
  });
  dial.addEventListener("scroll", () => dial.scrollTo(0, 0));
  $(".top .tag").addEventListener("click", (event) => {
    event.preventDefault();
    jump(stations[0]);
  });
  main.addEventListener("focusin", (event) => {
    if (over) return;
    const one = stations.find((each) => each.say.contains(event.target));
    if (one && (one !== station || jumping)) jump(one);
  });

  let dragged = false;
  let grip = null;
  dial.addEventListener("pointerdown", (event) => {
    if (event.button || over) return;
    halt();
    grip = { x: event.clientX, scroll: scrollY, moved: 0, fast: 0, last: event.clientX, when: event.timeStamp };
    dragged = false;
  });
  addEventListener("pointermove", (event) => {
    if (!grip) return;
    const moved = event.clientX - grip.x;
    const spent = Math.max(event.timeStamp - grip.when, 1);
    grip.fast = mix(grip.fast, (event.clientX - grip.last) / spent, 0.35);
    grip.last = event.clientX;
    grip.when = event.timeStamp;
    if (Math.abs(moved) > 6 && !dragged) {
      dragged = true;
      dial.classList.add("held");
    }
    if (!dragged) return;
    const arc = -moved / view.radius / TURN;
    const from = dialAt(grip.scroll);
    scrollTo({ top: scrollFor(from + arc), behavior: "instant" });
  });
  const release = (event) => {
    if (!grip) return;
    const fast = event.timeStamp - grip.when > 80 ? 0 : grip.fast;
    grip = null;
    dial.classList.remove("held");
    if (!dragged) return;
    // It has weight: let go of it moving and it coasts to wherever it stops.
    const coast = angle - (fast * 520) / view.radius / TURN;
    const nearest = stations.reduce((a, b) => (Math.abs(b.at - coast) < Math.abs(a.at - coast) ? b : a));
    const spot = locate(scrollY);
    if (!spot.locked || stations[Math.round(spot.pos)] !== nearest) glide(nearest);
    setTimeout(() => (dragged = false), 0);
  };
  addEventListener("pointerup", release);
  addEventListener("pointercancel", release);
  const dialAt = (scroll) => locate(scroll).at;
  const scrollFor = (at) => {
    const slack = view.H * 0.05;
    let index = stations.findIndex((one) => one.at >= at);
    if (index < 0) return pass.from + 2;
    if (index === 0) return stations[0].from;
    const [a, b] = [stations[index - 1], stations[index]];
    const t = (at - a.at) / (b.at - a.at);
    const u = 0.5 - Math.sin(Math.asin(1 - 2 * clamp(t)) / 3);
    return mix(a.to + slack, b.from - slack, u) + (u > 0.999 ? slack : 0);
  };
  const glide = (one) => {
    const target = scrollY > one.to ? one.to - 2 : one.from + 2;
    const from = scrollY;
    const began = performance.now();
    const time = clamp(260 + (Math.abs(target - from) / view.H) * 260, 300, 1700);
    const mine = ++trips;
    const go = (now) => {
      if (grip || mine !== trips || over) return;
      const t = clamp((now - began) / time);
      scrollTo({ top: mix(from, target, 1 - (1 - t) ** 3), behavior: "instant" });
      if (t < 1) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  };

  // The picture on the first station is a menu too.
  const under = (event) => {
    if (over || trip || station.id !== "hello" || trip || pos % 1 || event.target.closest?.("a,button,.dial")) return null;
    const hit = layers(station, locate(scrollY).p).findLast((layer) => {
      if (!layer.go || !art[layer.key]?.ready) return false;
      const { w, h, x, y } = boxOf(layer);
      const [dx, dy] = [event.clientX - x, event.clientY - y];
      const turn = -layer.turn * TURN;
      const [u, v] = [dx * Math.cos(turn) - dy * Math.sin(turn), dx * Math.sin(turn) + dy * Math.cos(turn)];
      const thick = layer.go === "serialmint" ? 1 : layer.wide;
      return ["lune-moon", "gar-pan-full"].includes(layer.key) ? Math.hypot(u, v) < w * 0.5 : Math.abs(u) < (w * thick) / 2 && Math.abs(v) < h / 2;
    });
    return hit && stations.find((one) => one.id === hit.go);
  };
  addEventListener("click", (event) => {
    const one = under(event);
    if (one) return jump(one);
    // Links between stations turn the dial.
    const link = event.target.closest?.('main a[href^="#"], .skip');
    const to = link && !over && stations.find((each) => `#${each.id}` === link.getAttribute("href"));
    if (!to) return;
    event.preventDefault();
    jump(to);
  });

  // The hand. On a station with a toy it goes to the toy, and everywhere else
  // it runs across the strings.
  const off = (event) => over || grip || event.target.closest?.("a,button,iframe,.dial,.words,.tape,footer,.taking");
  const toyHere = () => (!trip && pos % 1 === 0 && intro === 1 && scrollY < pass.to + 4 ? toys[station.id] : null);
  const touched = () => {
    if (!used.has(station.id)) used.add(station.id);
    if (!player.on) $("#sound").classList.add("ask");
  };
  addEventListener("pointerdown", (event) => {
    if (event.button || off(event)) return;
    const [x, y] = [event.clientX, event.clientY];
    Object.assign(hand, { x, y, when: event.timeStamp, moved: 0 });
    const toy = toyHere();
    view.under = station.under + 14;
    if (toy?.hit(x, y, view)) {
      hand.hold = toy;
      toy.down(x, y, view);
      touched();
      if (event.pointerType === "mouse") event.preventDefault();
      root.classList.add("holding");
    } else if (!toys[station.id] && strung.has(station.id) && !under(event)) strum(x, y - 40, x, y + 40, 0.03);
  });
  const strum = (x0, y0, x1, y1, gone) => {
    const high = view.H / ROWS;
    const [a, b] = [y0 / high - 0.5, y1 / high - 0.5];
    const way = Math.sign(b - a);
    const fast = Math.hypot(x1 - x0, y1 - y0) / gone;
    const force = clamp(fast / 26, 8, 60);
    hand.press = Math.min(0.62, hand.press + 0.04 + fast / 26000);
    hand.at = performance.now();
    let rings = 0;
    for (let row = way > 0 ? Math.ceil(a) : Math.floor(a); way && (row - b) * way <= 0; row += way) {
      strings.pluck(mix(x0, x1, clamp((row - a) / (b - a || 1))) / view.W, row, way * force);
      if (row % 2 === 0 && rings++ < 5) sing("harp", penta[clamp(Math.round((1 - row / ROWS) * 20 - 1), 0, 17)], clamp(force / 60, 0.25, 0.7), rings * 0.012);
    }
    if (Math.abs(x1 - x0) > 3) strings.pluck(x1 / view.W, Math.round(b), Math.sign(x1 - x0) * Math.min(force * 0.5, 16));
    wake();
  };
  addEventListener("pointermove", (event) => {
    if (over || grip) return;
    const [x, y] = [event.clientX, event.clientY];
    const gone = clamp((event.timeStamp - (hand.when ?? 0)) / 1000, 0.004, 0.1);
    const [px, py] = [hand.x, hand.y];
    Object.assign(hand, { x, y, when: event.timeStamp });
    hand.moved += Math.hypot(x - px, y - py);
    view.under = station.under + 14;
    if (hand.hold) return hand.hold.drag(x, y, view, gone, x - px, y - py);
    if (off(event)) {
      root.style.cursor = "";
      return;
    }
    const toy = toyHere();
    if (event.pointerType === "mouse") root.style.cursor = under(event) ? "pointer" : toy?.hit(x, y, view) ? (toy.grab && !toy.grab(x, y, view) ? "crosshair" : "grab") : "";
    if (toy) {
      if (toy.hover && event.pointerType === "mouse") {
        const before = toy.hit(x, y, view);
        toy.hover(x, y, view, gone, x - px, y - py);
        if (before && Math.hypot(x - px, y - py) > 2) touched();
      }
    } else if ((strung.has(station.id) && !trip) || pos % 1) {
      strum(px, py, x, y, gone);
      if (hand.moved > 500) touched();
    }
  }, { passive: true });
  // On a phone, up and down scrolls and sideways plays. The chain needs both.
  addEventListener("touchstart", (event) => {
    if (event.cancelable && event.touches.length === 1 && hand.hold?.heavy) event.preventDefault();
  }, { passive: false });
  // Dragging a toy isn't selecting text or dragging a picture.
  addEventListener("mousedown", (event) => {
    if (!off(event)) event.preventDefault();
  });
  const letGo = (event) => {
    if (!hand.hold) return;
    view.under = station.under + 14;
    hand.hold.up(event.clientX, event.clientY, view, event.type === "pointercancel" ? 1e3 : hand.moved);
    hand.hold = null;
    root.classList.remove("holding");
  };
  addEventListener("pointerup", letGo);
  addEventListener("pointercancel", letGo);

  addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (over) return;
    const drum = station.id === "vistas" && !event.repeat && toys.vistas.keys[event.key.toLowerCase()];
    if (drum) {
      toys.vistas.play(drum);
      touched();
      return;
    }
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const now = peek || (jumping && goal) || stations[Math.round(locate(scrollY).pos)];
    const next = stations[clamp(now.index + move, 0, stations.length - 1)];
    if (list.contains(document.activeElement)) next.link.focus({ preventScroll: true });
    else jump(next);
  });
  addEventListener("wheel", halt, { passive: true });
  addEventListener("touchstart", halt, { passive: true });
  addEventListener("scroll", wake, { passive: true });
  addEventListener("visibilitychange", () => {
    player.hush(document.hidden);
    if (!document.hidden) wake();
  });

  const player = makePlayer({ strike, photo });
  const width = { now: innerWidth, high: innerHeight };
  addEventListener("resize", () => {
    if (innerWidth === width.now && matchMedia("(pointer: coarse)").matches && Math.abs(innerHeight - width.high) < 160) return;
    width.now = innerWidth;
    width.high = innerHeight;
    const keep = station;
    const p = locate(scrollY).p;
    measure();
    scrollTo({ top: mix(keep.from, keep.to, p), behavior: "instant" });
  });

  measure();
  const soon = ["hello", "garimpo", "palheiro", "lune", "elo", "serialmint", "vistas", "potato"];
  const fetchArt = () => {
    const id = soon.shift();
    if (!id) return;
    const keys = new Set(layers(stations.find((one) => one.id === id), 0).map((layer) => layer.key));
    if (id === "hello") keys.add("ser-coin-64");
    Promise.all([...keys].map((key) => load(key).image.decode().catch(() => {}))).then(fetchArt);
  };
  fetchArt();
  for (const face of ['80px "Dela Gothic One"', '500 80px "STIX Two Text"', '600 20px "Recursive"']) document.fonts.load(face).then(() => measure());
  document.fonts.ready.then(() => measure());
  if (location.hash) {
    const one = stations.find((each) => `#${each.id}` === location.hash);
    if (one) scrollTo({ top: one.from + 2, behavior: "instant" });
  }
  const here = locate(scrollY);
  pos = Math.round(here.pos);
  station = stations[pos];
  angle = here.at;
  lastNotch = Math.round(angle / view.gap);
};

// Garoa Seca, off our own videoclip. Nothing is asked of YouTube until
// somebody presses play; without JavaScript the button is a plain link to it.
const song = (() => {
  const button = $("#song");
  const words = button.textContent;
  const self = { playing: false, changed: () => {} };
  let tape = null;
  let screen = null;
  let fading = 0;
  let level = 100;
  const send = (func, ...args) => screen?.contentWindow?.postMessage(JSON.stringify({ event: "command", func, args }), "https://www.youtube-nocookie.com");
  const show = (yes) => {
    self.playing = yes;
    button.textContent = yes ? "Stop Garoa Seca" : words;
    tape?.classList.toggle("playing", yes);
    self.changed();
  };
  const volume = (value) => {
    level = value;
    send("setVolume", Math.round(value));
  };
  self.play = () => {
    clearInterval(fading);
    if (!tape) {
      tape = document.createElement("div");
      tape.className = "tape";
      screen = document.createElement("iframe");
      screen.title = "Vistas, Garoa Seca (videoclip)";
      screen.allow = "autoplay; encrypted-media; fullscreen; picture-in-picture";
      screen.referrerPolicy = "strict-origin-when-cross-origin";
      screen.src = `https://www.youtube-nocookie.com/embed/fwFskXDLzzw?enablejsapi=1&autoplay=1&playsinline=1&rel=0&origin=${encodeURIComponent(location.origin)}`;
      screen.addEventListener("load", () => screen.contentWindow.postMessage(JSON.stringify({ event: "listening", id: 1 }), "https://www.youtube-nocookie.com"));
      tape.append(screen);
      $("#vistas .say").append(tape);
    } else {
      volume(100);
      send("playVideo");
    }
    show(true);
  };
  // Tuning away turns it down first, like a radio.
  self.stop = (slowly) => {
    if (!self.playing) return;
    clearInterval(fading);
    show(false);
    if (!slowly) return send("pauseVideo");
    fading = setInterval(() => {
      volume(Math.max(0, level - 9));
      if (level > 0) return;
      clearInterval(fading);
      send("pauseVideo");
    }, 60);
  };
  addEventListener("message", (event) => {
    if (!screen || event.source !== screen.contentWindow) return;
    let state;
    try {
      state = JSON.parse(event.data).info?.playerState;
    } catch {
      return;
    }
    if (state === 0) show(false);
  });
  button.setAttribute("role", "button");
  button.addEventListener("click", (event) => {
    if (event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    if (self.playing) self.stop();
    else self.play();
  });
  button.addEventListener("keydown", (event) => {
    if (event.key !== " ") return;
    event.preventDefault();
    button.click();
  });
  return self;
})();

// Every station has a tune. They share a clock and the notes of D major, so any
// two of them sound right together while the dial is between them.
// chord: the notes held underneath. line: one note per eighth, 0 is a rest.
const tunes = {
  hello: { chord: [50, 57, 61, 66], voice: "box", level: 0.5, line: [78, 0, 0, 81, 0, 0, 85, 0, 83, 0, 0, 78, 0, 0, 0, 0] },
  garimpo: { chord: [43, 50, 59, 64], voice: "wood", level: 0.8, line: [67, 0, 71, 74, 0, 71, 0, 76, 0, 74, 71, 0, 67, 0, 69, 0] },
  palheiro: { chord: [45, 52, 61, 66], voice: "string", level: 0.75, line: [57, 64, 69, 73, 76, 73, 69, 64, 57, 64, 71, 74, 78, 74, 71, 64] },
  lune: { chord: [47, 54, 61, 62], voice: "bell", level: 0.45, line: [0, 0, 78, 0, 0, 0, 0, 74, 0, 0, 0, 0, 73, 0, 0, 0] },
  elo: { chord: [38, 45, 57, 64], voice: "metal", level: 0.5, line: [62, 0, 0, 69, 0, 0, 64, 0, 0, 69, 0, 0, 66, 0, 69, 0] },
  serialmint: { chord: [42, 49, 57, 64], voice: "coin", level: 0.42, line: [85, 0, 0, 0, 88, 0, 0, 0, 0, 0, 81, 0, 85, 0, 0, 0] },
  learn: { chord: [43, 54, 59, 62], voice: "keys", level: 0.75, line: [55, 62, 66, 69, 71, 69, 66, 62, 54, 61, 66, 69, 73, 69, 66, 61] },
  blindpay: { chord: [40, 47, 55, 62], voice: "keys", level: 0.7, line: [64, 0, 71, 0, 67, 0, 74, 0, 64, 0, 71, 0, 69, 0, 76, 0] },
  bipa: { chord: [35, 47, 54, 62], voice: "wood", level: 0.7, line: [59, 0, 66, 0, 0, 62, 0, 0, 59, 0, 66, 0, 69, 0, 0, 0] },
  vinteum: { chord: [43, 50, 57, 59], voice: "string", level: 0.65, line: [62, 0, 67, 0, 69, 0, 71, 0, 74, 0, 71, 0, 69, 0, 67, 0] },
  bitdevs: { chord: [45, 52, 59, 64], voice: "keys", level: 0.65, line: [69, 0, 0, 73, 0, 0, 76, 0, 0, 0, 74, 0, 71, 0, 0, 0] },
  fetchly: { chord: [50, 54, 57, 64], voice: "box", level: 0.5, line: [74, 78, 0, 81, 0, 78, 0, 0, 76, 81, 0, 85, 0, 81, 0, 0] },
  giants: { chord: [38, 50, 57, 66], voice: "bell", level: 0.45, line: [74, 0, 0, 0, 78, 0, 0, 0, 81, 0, 0, 0, 78, 0, 0, 0] },
  potato: { chord: [43, 50, 59, 66], voice: "wood", level: 0.7, line: [55, 0, 0, 62, 0, 0, 59, 0, 55, 0, 0, 62, 0, 64, 0, 0] },
  noaa: { chord: [47, 54, 59, 66], voice: "bell", level: 0.3, line: [0, 0, 0, 0, 83, 0, 0, 0, 0, 0, 0, 0, 0, 0, 78, 0] },
};
const scale = [62, 64, 66, 69, 71, 74, 76, 78, 81, 83, 86];
const pitch = (note) => 440 * 2 ** ((note - 69) / 12);
const eighth = 60 / 92 / 2;

const makePlayer = ({ strike, photo }) => {
  const button = $("#sound");
  button.hidden = false;
  let context = null;
  let on = false;
  let out, hall, hush, drums, timer, next;
  let count = 0;
  let beats = 0;
  let nextBeat = 0;
  let lastNote = 0;
  let line = -1;
  let lights = null;
  let vistas = false;
  const live = new Map();
  const player = { drumming: false };
  const knob = (param, value, time = 0.05) => param.setTargetAtTime(value, context.currentTime, time);
  const open = () => {
    context = new AudioContext();
    out = context.createGain();
    out.gain.value = 0;
    const limit = context.createDynamicsCompressor();
    limit.threshold.value = -16;
    out.connect(limit).connect(context.destination);
    const rate = context.sampleRate;
    // A big soft room, made of noise that dies away and gets duller as it does.
    const room = context.createBuffer(2, rate * 3, rate);
    for (let side = 0; side < 2; side++) {
      const data = room.getChannelData(side);
      let dull = 0;
      for (let i = 0; i < data.length; i++) {
        const t = i / data.length;
        dull += (Math.random() * 2 - 1 - dull) * mix(0.5, 0.06, Math.sqrt(t));
        data[i] = dull * (1 - t) ** 3 * Math.min(1, i / (rate * 0.012));
      }
    }
    hall = context.createConvolver();
    hall.buffer = room;
    const back = context.createGain();
    back.gain.value = 0.55;
    hall.connect(back).connect(out);
    hush = context.createBuffer(1, rate * 3, rate);
    const data = hush.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    drums = context.createGain();
    drums.gain.value = 0.6;
    drums.connect(out);
    drums.connect(hall);
    next = context.currentTime + 0.1;
  };

  const tone = (into, at, { type = "sine", from, level, length, rise = 0.004 }) => {
    const source = context.createOscillator();
    const gain = context.createGain();
    source.type = type;
    source.frequency.value = from;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(level, at + rise);
    gain.gain.exponentialRampToValueAtTime(0.0002, at + length);
    source.connect(gain).connect(into);
    source.start(at);
    source.stop(at + length + 0.02);
  };
  const voices = {
    box: (into, at, f) => { tone(into, at, { from: f, level: 0.2, length: 1.4 }); tone(into, at, { from: f * 3.01, level: 0.035, length: 0.5 }); },
    wood: (into, at, f) => { tone(into, at, { from: f, level: 0.3, length: 0.5 }); tone(into, at, { from: f * 3.98, level: 0.06, length: 0.09 }); },
    string: (into, at, f) => { tone(into, at, { type: "triangle", from: f, level: 0.2, length: 1.1 }); tone(into, at, { from: f * 2.002, level: 0.05, length: 0.6 }); },
    bell: (into, at, f) => { tone(into, at, { from: f, level: 0.2, length: 3.2 }); tone(into, at, { from: f * 2.76, level: 0.03, length: 1.4 }); },
    metal: (into, at, f) => { tone(into, at, { from: f, level: 0.22, length: 1.2 }); tone(into, at, { from: f * 2.41, level: 0.05, length: 0.5 }); },
    coin: (into, at, f) => { tone(into, at, { from: f, level: 0.13, length: 0.16 }); tone(into, at + 0.07, { from: f * 4 / 3, level: 0.16, length: 1.3 }); },
    harp: (into, at, f) => { tone(into, at, { type: "triangle", from: f, level: 0.15, length: 1.5, rise: 0.002 }); tone(into, at, { from: f * 2.001, level: 0.05, length: 0.5, rise: 0.002 }); },
    keys: (into, at, f) => { tone(into, at, { type: "triangle", from: f, level: 0.17, length: 1.6, rise: 0.008 }); tone(into, at, { from: f * 2, level: 0.045, length: 0.8, rise: 0.008 }); },
  };

  // What the hands play, over whatever the station is playing.
  let hands = null;
  let busy = [];
  sing = (voice, note, level = 1, later = 0) => {
    if (!on || song.playing) return;
    const now = context.currentTime;
    busy = busy.filter((when) => now - when < 0.1);
    if (busy.length > 9) return;
    busy.push(now);
    if (!hands) {
      hands = context.createGain();
      hands.gain.value = 0.8;
      hands.connect(out);
      hands.connect(hall);
    }
    const soft = context.createGain();
    soft.gain.value = level;
    soft.connect(hands);
    voices[voice](soft, now + 0.004 + later, pitch(note));
    setTimeout(() => soft.disconnect(), 4000 + later * 1000);
  };
  bang = (name) => {
    strike([name], performance.now());
    if (on && !song.playing) kit[name](context.currentTime + 0.002);
  };
  // The dial has landed: the station's own chord, strummed.
  player.land = (one) => tunes[one.id]?.chord.forEach((note, n) => sing("harp", note + 12, 0.5, n * 0.035));

  const enter = (id) => {
    if (live.has(id)) return live.get(id);
    const tune = tunes[id];
    const gain = context.createGain();
    gain.gain.value = 0;
    gain.connect(out);
    gain.connect(hall);
    const soft = context.createBiquadFilter();
    soft.type = "lowpass";
    soft.frequency.value = 620;
    soft.Q.value = 0.3;
    const under = context.createGain();
    under.gain.value = 0.042;
    soft.connect(under).connect(gain);
    const slow = context.createOscillator();
    const depth = context.createGain();
    slow.frequency.value = 0.09;
    depth.gain.value = 220;
    slow.connect(depth).connect(soft.frequency);
    slow.start();
    const sources = tune.chord.flatMap((note) => [-5, 5].map((off) => {
      const source = context.createOscillator();
      source.type = "sawtooth";
      source.frequency.value = pitch(note);
      source.detune.value = off;
      source.connect(soft);
      source.start();
      return source;
    }));
    const one = { tune, gain, level: 0, sources: [...sources, slow], gone: 0 };
    live.set(id, one);
    return one;
  };

  const burst = (at, { length, low, high, level }) => {
    const source = context.createBufferSource();
    source.buffer = hush;
    const filter = context.createBiquadFilter();
    filter.type = high ? "highpass" : "bandpass";
    filter.frequency.value = high || low;
    const gain = context.createGain();
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
    source.connect(filter).connect(gain).connect(drums);
    source.start(at, Math.random() * 1.5, length);
  };
  const thump = (at, from, to, length, level) => {
    const source = context.createOscillator();
    const gain = context.createGain();
    source.frequency.setValueAtTime(from, at);
    source.frequency.exponentialRampToValueAtTime(to, at + length * 0.6);
    gain.gain.setValueAtTime(level, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + length);
    source.connect(gain).connect(drums);
    source.start(at);
    source.stop(at + length);
  };
  const kit = {
    kick: (at) => { thump(at, 170, 44, 0.26, 1); burst(at, { length: 0.02, low: 3200, level: 0.3 }); },
    snare: (at) => { thump(at, 260, 170, 0.12, 0.45); burst(at, { length: 0.15, high: 1500, level: 0.4 }); },
    tom: (at) => thump(at, 230, 120, 0.26, 0.7),
    floor: (at) => thump(at, 140, 68, 0.36, 0.85),
    hat: (at) => burst(at, { length: 0.05, high: 7600, level: 0.2 }),
    ride: (at) => { burst(at, { length: 0.14, high: 7000, level: 0.09 }); },
    crash: (at) => burst(at, { length: 1.1, high: 4600, level: 0.25 }),
  };

  const schedule = () => {
    const now = context.currentTime;
    // A tab that was asleep starts again from here, not from where it stopped.
    if (next < now - 0.2) next = now + 0.05;
    while (next < now + 0.14) {
      for (const { tune, gain, level } of live.values()) {
        const note = tune.line[count % tune.line.length];
        if (note && level > 0.04) voices[tune.voice](gain, next + 0.01 * Math.random(), pitch(note));
      }
      if (live.get("lune")?.level > 0.1) for (const note of toys.lune.at(count, performance.now())) voices.bell(live.get("lune").gain, next, pitch(note));
      next += eighth;
      count += 1;
    }
    for (const [id, one] of live) {
      if (one.level > 0) one.gone = 0;
      else if (!one.gone) one.gone = now;
      else if (now - one.gone > 4) {
        for (const source of one.sources) source.stop();
        one.gain.disconnect();
        live.delete(id);
      }
    }
    while (player.drumming && nextBeat < now + 0.12) {
      const names = beat[beats % beat.length];
      names.forEach((name) => kit[name](nextBeat));
      setTimeout(() => {
        if (player.drumming) strike(names, performance.now());
      }, Math.max(0, (nextBeat - now) * 1000));
      nextBeat += 60 / 196 / 2;
      beats += 1;
    }
  };
  const drumming = (yes) => {
    if (yes === player.drumming) return;
    player.drumming = yes;
    if (!yes) return;
    beats = 0;
    nextBeat = context.currentTime + 0.06;
  };

  // The satellite's picture, played line by line: the brighter, the higher.
  const receive = (got) => {
    const lines = 72;
    if (!lights) {
      if (!photo.complete || !photo.naturalWidth) return;
      const sheet = document.createElement("canvas");
      [sheet.width, sheet.height] = [2, lines];
      const brush = sheet.getContext("2d");
      brush.drawImage(photo, photo.naturalWidth * 0.1, 0, photo.naturalWidth * 0.8, photo.naturalHeight, 0, 0, 2, lines);
      const pixels = brush.getImageData(0, 0, 2, lines).data;
      const all = Array.from({ length: lines * 2 }, (_, i) => pixels[i * 4] + pixels[i * 4 + 1] + pixels[i * 4 + 2]);
      const [low, high] = [Math.min(...all), Math.max(...all)];
      lights = all.map((light) => (light - low) / Math.max(high - low, 1));
    }
    const now = Math.floor(got * lines);
    if (now === line || now >= lines) return;
    line = now;
    const into = enter("noaa").gain;
    [0, 1].forEach((side) => voices.box(into, context.currentTime + 0.01 + side * 0.09, pitch(scale[Math.round(lights[line * 2 + side] * (scale.length - 1))])));
  };

  player.notch = (n) => {
    if (!on || song.playing) return;
    const now = context.currentTime;
    if (now - lastNote < 0.045) return;
    lastNote = now;
    // Up the scale and back down, so turning either way makes a tune.
    const round = scale.length * 2 - 2;
    const at = ((n % round) + round) % round;
    const bus = [...live.values()][0]?.gain ?? out;
    voices.box(bus, now + 0.005, pitch(scale[at < scale.length ? at : round - at] + 12));
  };

  let state = null;
  player.tune = (now) => {
    state = now;
    const { old, fresh, turn, one, locked, got } = now;
    // The clip plays until the dial leaves the station.
    if (one.id === "vistas") vistas = vistas || locked;
    else if (vistas) {
      vistas = false;
      song.stop(true);
    }
    if (!on) return;
    const wanted = new Map();
    if (!song.playing) {
      // Equal power, so that halfway isn't a hole.
      wanted.set(old.id, Math.cos((turn * Math.PI) / 2));
      wanted.set(fresh.id, Math.max(wanted.get(fresh.id) ?? 0, Math.sin((turn * Math.PI) / 2)));
    }
    for (const id of new Set([...live.keys(), ...wanted.keys()])) {
      if (!tunes[id]) continue;
      const level = (wanted.get(id) ?? 0) * tunes[id].level;
      const it = level > 0.001 ? enter(id) : live.get(id);
      if (!it || Math.abs(it.level - level) < 0.002) continue;
      it.level = level < 0.002 ? 0 : level;
      knob(it.gain.gain, it.level, 0.12);
    }
    drumming(one.id === "vistas" && locked && !song.playing && performance.now() - toys.vistas.mine > 4000);
    if (one.id === "noaa" && got > 0 && got < 1) receive(got);
  };
  song.changed = () => {
    if (state) player.tune(state);
  };
  player.leave = () => {
    drumming(false);
    clearInterval(timer);
    if (context) knob(out.gain, 0);
    on = false;
    button.hidden = true;
  };
  player.hush = (away) => {
    if (on) knob(out.gain, away ? 0 : 0.85, 0.2);
    if (away && context) drumming(false);
  };
  button.addEventListener("click", () => {
    if (!context) open();
    context.resume();
    on = !on;
    player.on = on;
    button.classList.remove("ask");
    clearInterval(timer);
    if (on) timer = setInterval(schedule, 40);
    else {
      drumming(false);
      for (const one of live.values()) one.level = 0;
      for (const one of live.values()) knob(one.gain.gain, 0, 0.12);
    }
    knob(out.gain, on ? 0.85 : 0, on ? 0.4 : 0.1);
    button.setAttribute("aria-pressed", String(on));
    button.textContent = on ? "Turn the sound off" : "Turn the sound on";
  });
  return player;
};

if (!calm.matches && innerHeight >= 520 && innerWidth >= 320) start();

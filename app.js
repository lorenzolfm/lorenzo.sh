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

// Tuning from one station to the next: waves spread from the needle, and each
// one brings more of the new picture until nothing is left of the old one.
const fragment = `#version 300 es
precision highp float;
uniform sampler2D uOld;
uniform sampler2D uNew;
uniform vec2 uSize;
uniform vec2 uFrom;
uniform float uTurn;
uniform float uWaves;
out vec4 color;
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 way = pixel - uFrom;
  float far = length(way);
  float reach = max(length(uFrom), length(vec2(uSize.x - uFrom.x, uFrom.y)));
  float angle = atan(way.x, -way.y);
  float d = far / reach + 0.012 * sin(angle * 5.0 + uTurn * 7.0) * smoothstep(0.0, 0.3, far / reach);
  const float band = 0.62;
  float q = clamp((uTurn * (1.0 + band) - d) / band, 0.0, 1.0);
  float ring = fract(d * uWaves - uTurn * uWaves * 0.55);
  float fine = max(uWaves * 1.4 / reach, 0.0005);
  float thick = q * q * (3.0 - 2.0 * q) * 0.5;
  float edge = abs(ring - 0.5);
  float fresh = q <= 0.0 ? 0.0 : q >= 1.0 ? 1.0 : 1.0 - smoothstep(thick - fine, thick + fine, edge);
  // No hairlines where a wave is only starting, or has all but closed.
  fresh = mix(0.0, fresh, smoothstep(fine, fine * 4.0, thick));
  fresh = mix(1.0, fresh, smoothstep(fine, fine * 4.0, 0.5 - thick));
  float bend = sin((ring - 0.5) * 6.2832) * q * (1.0 - q) * 4.0 * 0.008 * reach;
  vec2 at = (pixel + way / max(far, 1.0) * bend) / uSize;
  color = vec4(mix(texture(uOld, at).rgb, texture(uNew, at).rgb, fresh), 1.0);
}`;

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
  for (const name of ["uOld", "uNew", "uSize", "uFrom", "uTurn", "uWaves"]) uniform[name] = gl.getUniformLocation(program, name);
  gl.uniform1i(uniform.uOld, 0);
  gl.uniform1i(uniform.uNew, 1);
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
  lune: (p, { W, H, D, tall, under }, t) => {
    const k = tall ? Math.max(0.5, (W / 1600) * 1.7, D / 1500) : Math.max((D + 30) / 850, W / 1600);
    const left = tall ? Math.min(0, Math.max(W - 1600 * k, W * 0.7 - 1313 * k)) : W - 1600 * k;
    const top = D + 26 - 850 * k;
    const on = (x, y) => [left + x * k, top + y * k];
    const size = tall ? Math.min(W * 0.82, (D - under) * 1.05) : Math.min(H * 1.12, W * 0.66);
    const x = tall ? W * 0.36 : W * 0.66;
    const y = mix(tall ? top + 590 * k : H * 0.66, tall ? under + size * 0.42 : H * 0.42, ease(p)) + sway(t, 12, size * 0.012);
    const [lampX, lampY] = on(1300, 773);
    return [
      fit("lune-stars", W / 2, H * 0.3, Math.max(W, H * 1.6), { show: 0.75 + sway(t, 4, 0.2) }),
      fit("lune-moon", x, y, size),
      fit("lune-land", left + 800 * k, top + 600 * k, 1600 * k),
      fit("lune-glint", x, top + 662 * k + size * 0.13, size * 0.42 * (1 + sway(t, 5, 0.04)), { show: mix(0.5, 1, p) * (0.88 + sway(t, 3.4, 0.12)) }),
      fit("lune-lamp", lampX, lampY, 160 * k, { show: 1 - ramp(p, 0.5, 0.62) }),
    ];
  },
  garimpo: (p, { W, H, D, tall, under }, t) => {
    const size = tall ? Math.min(W * 1.12, (D - under) / 0.66) : Math.min(H * 1.06, W * 0.66);
    const x = tall ? W * 0.8 : W * 0.85;
    const y = tall ? D - size * 0.18 : D - H * 0.27;
    const man = tall ? Math.min(H * 0.26, W * 0.6, (D - under) * 1.1) : Math.min(H * 0.5, W * 0.3);
    const manX = tall ? W * 0.17 : W * 0.5;
    const ground = D + (tall ? 8 : 4);
    const hills = Math.max(W * 1.15, 900);
    return [
      fit("gar-pan-full", x, y, size, { turn: -20 + p * 90 + t * 5, show: 1 }),
      fit("gar-pan-few", x, y, size, { turn: -20 + p * 90 + t * 5, show: ramp(p, 0.35, 0.9) }),
      fit("gar-hills", W * 0.46, ground, hills, { foot: 1, drop: 0.45 }),
      fit("gar-stand", manX, ground + man * 0.03, man * 0.42, { foot: 1 }),
      fit("gar-nugget", manX + man * 0.42 * 0.33, ground + man * 0.03 - man * 0.42 * tallness("gar-stand") - man * 0.05 + sway(t, 2.4, man * 0.012), man * mix(0.15, 0.2, p), { turn: -8 + p * 16 + sway(t, 4.8, 5) }),
    ];
  },
  elo: (p, { W, H, D, tall, under }, t) => {
    const room = (D - under) / W;
    const w = tall ? W * Math.min(0.62, room * 0.8) : Math.min(H * 0.66, W * 0.42);
    const turn = tall ? mix(86, 64, ramp(room, 0.25, 0.75)) : 31;
    const step = w * chainPeriod;
    const long = step * 2;
    const slip = ((p * 1.5 + t * 0.05) % 1) * step;
    const [cx, cy] = tall ? [W * 0.5, D - w * 0.55] : [W * 0.74, D * 0.5];
    const along = [-Math.sin(turn * TURN), Math.cos(turn * TURN)];
    return [-1.5, -0.5, 0.5].map((n) => {
      const far = n * long + slip + step * 0.4;
      return fit("elo-chain", cx + along[0] * far, cy + along[1] * far, w, { turn });
    });
  },
  serialmint: (p, { W, H, D, tall, under }, t) => {
    const size = tall ? Math.min(W * 0.9, (D - under - 12) / 0.8) : Math.min(H * 0.86, W * 0.5);
    const x = tall ? W * 0.5 : W * 0.715;
    const y = tall ? D - size * 0.3 : D * 0.56;
    const spin = mix(-0.42, Math.PI + 0.3, ease(clamp(p * 1.15 - 0.05))) + sway(t, 7, 0.22);
    const face = Math.cos(spin);
    const lean = Math.sin(spin) * size * 0.05;
    const edge = [1, 0.8, 0.6, 0.4, 0.2].map((n) => fit("ser-edge", x + lean * n, y, size, { wide: Math.max(Math.abs(face), 0.012) }));
    return [
      fit("ser-rose", x, y, size * 1.4, { turn: p * 60 + t * 3, show: tall ? 0.45 : 1 }),
      ...edge,
      fit(face > 0 ? "ser-coin-eye" : "ser-coin-64", x, y, size, { wide: Math.max(Math.abs(face), 0.004) }),
    ];
  },
  palheiro: (p, { W, H, D, tall, under }, t) => {
    const k = Math.max(W / 1600, (D + 60) / 780);
    const hay = tall ? Math.min(W * 1.02, (D - under) / 0.76) : Math.min(H * 0.8, W * 0.46);
    const top = D + 12 - hay * 0.74 * 0.945;
    const crown = top + hay * 0.74 * 0.13;
    const needle = hay * 0.062;
    const sun = tall ? W * 0.3 : H * 0.27;
    return [
      fit("pal-sun", tall ? W * 0.84 : W * 0.83, mix(tall ? D - hay * 0.5 : H * 0.36, tall ? D - hay * 0.68 : H * 0.24, p), sun),
      fit("pal-cloud", W * (tall ? mix(0.1, 0.02, p) : mix(0.62, 0.7, p)) + sway(t, 26, W * 0.03), tall ? D - hay * 0.7 : H * 0.15, sun * 0.8),
      fit("pal-land", W * 0.5, D + 60 - 780 * k + 600 * k, 1600 * k),
      fit("pal-needle", W / 2, crown + needle * 2.5 - ease(clamp(p * 1.5)) * needle * 3.4, needle),
      fit("pal-hay", W / 2, top + hay * 0.37, hay),
      fit("pal-star", W / 2 + needle * 0.9, crown - needle * 1.6, needle * 1.5 * ramp(p, 0.55, 0.72), { turn: p * 90 + t * 20 }),
    ];
  },
  vistas: (p, { W, H, D, tall, under }, t, hits) => {
    const box = tall ? Math.min(W * 1.06, (D - under) / 0.74) : Math.min(D * 1.04, W * 0.56);
    const left = tall ? (W - box) / 2 : W * 0.985 - box;
    const top = tall ? D - box * 0.8 : D * 0.5 - box * 0.45;
    const u = box / 1000;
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
  learn: (pen, p, { W, D, tall, under, side }, t) => {
    const x0 = tall ? side : W * 0.49;
    const y0 = tall ? under + 6 : Math.max(76, D * 0.13);
    const w = W - side - x0;
    const h = D - y0 - (tall ? 26 : 22);
    pen.textBaseline = "middle";

    // What is being shown, in a sentence.
    const size = clamp(w * 0.042, 16.5, 29);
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
    const top = y0 + size * (tall ? 2.6 : 2.9);
    const room = D - (tall ? 12 : 22) - top;

    // Letters fall into numbers, numbers into switches, by themselves.
    const fold = between(p, 0.17, 0.3);
    const u = Math.min(w / 5.3, room / 8.4, 92);
    const gx = x0 + (w - u * 5) / 2;
    const bit = Math.min(u * 0.78, (room - u * 1.7) / 8);
    const rows = 6;
    const row = Math.min(room / (tall ? 7 : 8.2), 56);
    const wide = Math.min(w * 0.47, 330);
    const a = Math.min((w - wide) * 0.8 / 5, 66);
    const hx = x0 + w - a * 5;
    const head = row * 0.95;
    const sy = top + Math.max(0, (room - head - row * rows) / 2);
    const slot = (i) => sy + head + i * row;
    const hy = slot(3) - a / 2;
    word.forEach(({ letter, code }, i) => {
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
            pen.fillRect(cx + 1.5, cy + 1.5, c - 3, c - 3);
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
  blindpay: (pen, p, { W, D, tall, under, side }, t) => {
    const x0 = tall ? 0 : W * 0.46;
    const y0 = tall ? under + 8 : Math.max(74, D * 0.12);
    const y1 = D - (tall ? 40 : 30);
    const lanes = tall ? 4 : 5;
    const gap = (y1 - y0) / lanes;
    const r = Math.min(gap * 0.36, 48);
    const wall = x0 + (W - x0) * 0.5;
    const run = W - x0 + r * 6;
    const step = r * 5.2;
    pen.textAlign = "center";
    pen.textBaseline = "middle";
    pen.fillStyle = "#1c46cf";
    pen.fillRect(wall, tall ? y0 : 0, W - wall, D + 260);
    for (let n = 0; n < lanes; n++) {
      const y = y0 + gap * (n + 0.5);
      const [sign, tone] = signs[n];
      const count = Math.ceil(run / step);
      const long = count * step;
      for (let k = 0; k < count; k++) {
        const x = x0 - r * 3 + ((t * (34 + (n * 13) % 29) + p * 260 + k * step + n * r * 1.9) % long);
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
  bitdevs: (pen, p, { W, H, D, tall, under }, t) => {
    const sea = tall ? D - (D - under) * 0.2 : D * 0.8;
    const k = tall ? Math.min(W / 760, (D - under) / 560) : Math.min(W / 1530, D / 700);
    const cx = tall ? W * 0.5 : W * 0.755;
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
    const span = 340 * k;
    const tower = 262 * k;
    const deck = sea - 74 * k;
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
    const chain = (x) => {
      const u = Math.abs(x - cx) / span;
      const topY = sea - tower - 68 * k;
      if (u <= 1) return mix(deck - 52 * k, topY, u * u);
      return mix(topY, deck, clamp((u - 1) / 0.86));
    };
    pen.lineWidth = 7 * k;
    pen.beginPath();
    for (let x = cx - span * 1.86; x <= cx + span * 1.86; x += 6) pen.lineTo(x, chain(x));
    pen.stroke();
    pen.lineWidth = Math.max(1, 2.4 * k);
    pen.beginPath();
    for (let x = -span * 0.95; x <= span * 0.96; x += span * 0.095) {
      pen.moveTo(cx + x, chain(cx + x));
      pen.lineTo(cx + x, deck);
    }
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
  fetchly: (pen, p, { W, D, tall, under }, t) => {
    const h = tall ? (D - under) * 1.25 : D * 1.02;
    const w = h * 0.52;
    pen.save();
    pen.translate(tall ? W * 0.6 : W * 0.77, tall ? under + h * 0.56 : D * 0.62);
    pen.rotate((10 - p * 8 + sway(t, 9, 1)) * TURN);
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
    const off = t * 26 + p * h * 0.8;
    const first = Math.floor(off / row);
    for (let n = first; n < first + Math.ceil(h / row) + 2; n++) {
      const y = -h / 2 + w * 0.2 + n * row - off;
      pen.fillStyle = tones[n % tones.length];
      pen.beginPath();
      if (n % 3) pen.arc(-w * 0.31, y + row * 0.45, row * 0.31, 0, 7);
      else pen.rect(-w * 0.31 - row * 0.3, y + row * 0.15, row * 0.6, row * 0.6);
      pen.fill();
      pen.fillStyle = INK;
      pen.fillRect(-w * 0.16, y + row * 0.24, w * (0.3 + ((n * 7) % 5) * 0.05), row * 0.14);
      pen.fillStyle = "#c4c6c0";
      pen.fillRect(-w * 0.16, y + row * 0.52, w * (0.38 + ((n * 3) % 4) * 0.04), row * 0.1);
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
  let step = -1;
  let hits = {};
  let settled = "";
  let told = null;
  let lastNotch = 0;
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
    for (const extra of [canvas, stage, satellite, scan]) extra.remove();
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

    const p = scrolled(one);
    if (one.id === "vistas" && locked && !player.drumming) {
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
      place(one, p);
      if (now - since > 260 && !ahead) prepare(one);
    } else since = now;
    const state = `${one.id}${locked}${clear}`;
    if (state !== settled) {
      settled = state;
      for (const each of stations) each.world?.classList.toggle("shown", clear && each === one);
      one.element.classList.toggle("on", locked);
      one.element.classList.toggle("clear", clear);
      one.item.classList.toggle("here", locked);
      canvas.style.visibility = clear ? "hidden" : "visible";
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

    if (!clear) {
      const a = shoot(old, scrolled(old));
      const b = shoot(fresh, scrolled(fresh), a);
      if (over) return;
      [a, b].forEach((slot, n) => {
        gl.activeTexture(gl.TEXTURE0 + n);
        gl.bindTexture(gl.TEXTURE_2D, slot.texture);
      });
      gl.uniform2f(uniform.uSize, canvas.width, canvas.height);
      gl.uniform2f(uniform.uFrom, canvas.width / 2, view.D * view.sharp);
      // Always inside to outside, whichever way the dial goes.
      gl.uniform1f(uniform.uTurn, turn);
      gl.uniform1f(uniform.uWaves, view.tall ? 9 : 11);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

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
    grip = { x: event.clientX, scroll: scrollY, moved: 0 };
    dragged = false;
  });
  addEventListener("pointermove", (event) => {
    if (!grip) return;
    const moved = event.clientX - grip.x;
    if (Math.abs(moved) > 6 && !dragged) {
      dragged = true;
      dial.classList.add("held");
    }
    if (!dragged) return;
    const arc = -moved / view.radius / TURN;
    const from = dialAt(grip.scroll);
    scrollTo({ top: scrollFor(from + arc), behavior: "instant" });
  });
  const release = () => {
    if (!grip) return;
    grip = null;
    dial.classList.remove("held");
    if (!dragged) return;
    const nearest = stations.reduce((a, b) => (Math.abs(b.at - angle) < Math.abs(a.at - angle) ? b : a));
    const spot = locate(scrollY);
    if (!spot.locked) glide(nearest);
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
    const go = (now) => {
      if (grip) return;
      const t = clamp((now - began) / 260);
      scrollTo({ top: mix(from, target, ease(t)), behavior: "instant" });
      if (t < 1) requestAnimationFrame(go);
    };
    requestAnimationFrame(go);
  };

  // The picture on the first station is a menu too.
  const under = (event) => {
    if (over || trip || station.id !== "hello" || !station.element.classList.contains("clear") || event.target.closest?.("a,button,.dial")) return null;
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
  addEventListener("pointermove", (event) => {
    if (event.pointerType === "mouse" && !grip) root.style.cursor = under(event) ? "pointer" : "";
  }, { passive: true });

  addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (over) return;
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
    keys: (into, at, f) => { tone(into, at, { type: "triangle", from: f, level: 0.17, length: 1.6, rise: 0.008 }); tone(into, at, { from: f * 2, level: 0.045, length: 0.8, rise: 0.008 }); },
  };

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
    drumming(one.id === "vistas" && locked && !song.playing);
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

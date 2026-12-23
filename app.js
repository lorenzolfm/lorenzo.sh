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

const fragment = `#version 300 es
precision highp float;
uniform sampler2D uPicture;
uniform vec2 uSize;
uniform float uCell;
uniform float uTuned;
uniform float uDial;
uniform float uSide;
uniform float uGrain;
uniform vec4 uQuiet;
uniform float uQuietness;
uniform float uFuzz;
out vec4 color;
const vec3 paper = vec3(0.957, 0.961, 0.949);
const vec3 ink = vec3(0.071, 0.075, 0.082);
const vec3 hot = vec3(0.894, 0.071, 0.227);
float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}
float wave(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}
void main() {
  vec2 pixel = vec2(gl_FragCoord.x, uSize.y - gl_FragCoord.y);
  vec2 cell = floor(pixel / uCell);
  float away = 1.0 - uTuned;
  float row = cell.y;
  float slow = wave(vec2(row * 0.028, uDial * 0.9));
  float quick = wave(vec2(row * 0.31, uDial * 2.7));
  float jump = (hash(vec2(row, floor(uDial * 1.6 + hash(vec2(row, 7.0))))) - 0.5) * step(0.58, quick);
  float slide = (slow - 0.5) * 1.1 * away * away + jump * 0.2 * away * sqrt(away) + uSide * away * away * 0.42;
  vec2 at = (cell + 0.5) * uCell / uSize;
  at.x += slide;
  at.y += uSide * away * away * away * 0.5;
  float light = dot(texture(uPicture, fract(at)).rgb, vec3(0.3, 0.59, 0.11));
  light = smoothstep(0.06, 0.9, light);
  float drift = wave(vec2(cell.x * 0.004 + uDial, row * 0.045 - uDial));
  light *= 1.0 - uFuzz * smoothstep(0.18, 0.75, drift) * (0.35 + 0.65 * smoothstep(0.25, 0.8, pixel.x / uSize.x));
  float run = 1.0 + floor(3.5 * hash(vec2(row, 3.0)) * hash(vec2(row, 11.0)));
  vec2 grain = vec2(floor((cell.x + floor(hash(vec2(row, 5.0)) * 9.0)) / run), row);
  float turn = floor(uGrain + hash(grain + 91.0));
  float noise = hash(grain + turn * 17.31);
  float even = fract(52.9829189 * fract(dot(cell, vec2(0.06711056, 0.00583715))));
  float share = smoothstep(0.03, 0.78, uTuned);
  float cloud = 0.6 + 0.62 * (wave(vec2(row * 0.05 + uDial * 0.7, uDial * 0.5)) - 0.5) + 0.26 * (wave(cell * 0.022 + uDial * 0.4) - 0.5);
  float threshold = mix(noise, mix(noise, even, 0.72), share);
  float bit = step(threshold, mix(cloud, light, share));
  vec2 reach = max((uQuiet.xy - pixel) * vec2(1.0, 6.0), pixel - uQuiet.zw);
  float hush = uQuietness * (1.0 - smoothstep(-1.0 * uCell, 15.0 * uCell, max(reach.x, reach.y)));
  bit = max(bit, step(noise, hush * 1.01));
  vec3 mark = mix(ink, hot, step(0.988, hash(vec2(row, floor(uDial * 3.0)))) * step(0.12, uTuned));
  vec3 rough = mix(mark, paper, bit);
  float held = step(hash(vec2(floor(row / 2.0), 41.0)), smoothstep(0.74, 0.995, uTuned) * 1.01);
  vec3 clean = texture(uPicture, vec2(pixel.x / uSize.x + slide * 0.35, pixel.y / uSize.y)).rgb;
  color = vec4(mix(rough, clean, held), 1.0);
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
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.bindAttribLocation(program, 0, "at");
  gl.vertexAttribPointer(gl.getAttribLocation(program, "at"), 2, gl.FLOAT, false, 0, 0);
  gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  const uniform = {};
  for (const name of ["uSize", "uCell", "uTuned", "uDial", "uSide", "uGrain", "uQuiet", "uQuietness", "uFuzz"]) {
    uniform[name] = gl.getUniformLocation(program, name);
  }
  return { canvas, gl, uniform };
};

const chainPeriod = 1352 / 760;
const fit = (key, x, y, w, extra = {}) => ({ key, x, y, w, turn: 0, wide: 1, show: 1, ...extra });

const art = {};
const tallness = (key) => art[key]?.ratio || 1;

const worlds = {
  hello: () => [{ ...fit("noaa", 0.5, 0.5, 1), cover: 1 }],
  lune: (p, { W, H, D, tall, under }) => {
    const k = tall ? Math.max(0.5, (W / 1600) * 1.7, D / 1500) : Math.max((D + 30) / 850, W / 1600);
    const left = tall ? Math.min(0, Math.max(W - 1600 * k, W * 0.7 - 1313 * k)) : W - 1600 * k;
    const top = D + 26 - 850 * k;
    const on = (x, y) => [left + x * k, top + y * k];
    const size = tall ? Math.min(W * 0.82, (D - under) * 1.05) : Math.min(H * 1.12, W * 0.66);
    const x = tall ? W * 0.36 : W * 0.66;
    const y = mix(tall ? top + 590 * k : H * 0.66, tall ? under + size * 0.42 : H * 0.42, ease(p));
    const [lampX, lampY] = on(1300, 773);
    return [
      fit("lune-stars", W / 2, H * 0.3, Math.max(W, H * 1.6), { show: 0.8 }),
      fit("lune-moon", x, y, size),
      fit("lune-land", left + 800 * k, top + 600 * k, 1600 * k),
      fit("lune-glint", x, top + 662 * k + size * 0.13, size * 0.42, { show: mix(0.5, 1, p) }),
      fit("lune-lamp", lampX, lampY, 160 * k, { show: 1 - ramp(p, 0.5, 0.62) }),
    ];
  },
  garimpo: (p, { W, H, D, tall, under }) => {
    const size = tall ? Math.min(W * 1.12, (D - under) / 0.66) : Math.min(H * 1.06, W * 0.66);
    const x = tall ? W * 0.8 : W * 0.85;
    const y = tall ? D - size * 0.18 : D - H * 0.27;
    const man = tall ? Math.min(H * 0.26, W * 0.6, (D - under) * 1.1) : Math.min(H * 0.5, W * 0.3);
    const manX = tall ? W * 0.17 : W * 0.5;
    const ground = D + (tall ? 8 : 4);
    const hills = Math.max(W * 1.15, 900);
    return [
      fit("gar-pan-full", x, y, size, { turn: -20 + p * 90, show: 1 }),
      fit("gar-pan-few", x, y, size, { turn: -20 + p * 90, show: ramp(p, 0.35, 0.9) }),
      fit("gar-hills", W * 0.46, ground, hills, { foot: 1, drop: 0.45 }),
      fit("gar-stand", manX, ground + man * 0.03, man * 0.42, { foot: 1 }),
      fit("gar-nugget", manX + man * 0.42 * 0.33, ground + man * 0.03 - man * 0.42 * tallness("gar-stand") - man * 0.05, man * mix(0.15, 0.2, p), { turn: -8 + p * 16 }),
    ];
  },
  elo: (p, { W, H, D, tall, under }) => {
    const room = (D - under) / W;
    const w = tall ? W * Math.min(0.62, room * 0.8) : Math.min(H * 0.66, W * 0.42);
    const turn = tall ? mix(86, 64, ramp(room, 0.25, 0.75)) : 31;
    const step = w * chainPeriod;
    const long = step * 2;
    const slip = p * step * 1.5;
    const [cx, cy] = tall ? [W * 0.5, D - w * 0.55] : [W * 0.74, D * 0.5];
    const along = [-Math.sin(turn * TURN), Math.cos(turn * TURN)];
    return [-1.5, -0.5, 0.5].map((n) => {
      const far = n * long + slip + step * 0.4;
      return fit("elo-chain", cx + along[0] * far, cy + along[1] * far, w, { turn });
    });
  },
  serialmint: (p, { W, H, D, tall, under }) => {
    const size = tall ? Math.min(W * 0.9, (D - under - 12) / 0.8) : Math.min(H * 0.86, W * 0.5);
    const x = tall ? W * 0.5 : W * 0.715;
    const y = tall ? D - size * 0.3 : D * 0.56;
    const spin = mix(-0.42, Math.PI + 0.3, ease(clamp(p * 1.15 - 0.05)));
    const face = Math.cos(spin);
    const lean = Math.sin(spin) * size * 0.05;
    const edge = [1, 0.8, 0.6, 0.4, 0.2].map((n) => fit("ser-edge", x + lean * n, y, size, { wide: Math.max(Math.abs(face), 0.012) }));
    return [
      fit("ser-rose", x, y, size * 1.4, { turn: p * 60, show: tall ? 0.45 : 1 }),
      ...edge,
      fit(face > 0 ? "ser-coin-eye" : "ser-coin-64", x, y, size, { wide: Math.max(Math.abs(face), 0.004) }),
    ];
  },
  palheiro: (p, { W, H, D, tall, under }) => {
    const k = Math.max(W / 1600, (D + 60) / 780);
    const hay = tall ? Math.min(W * 1.02, (D - under) / 0.76) : Math.min(H * 0.8, W * 0.46);
    const top = D + 12 - hay * 0.74 * 0.945;
    const crown = top + hay * 0.74 * 0.13;
    const needle = hay * 0.062;
    const sun = tall ? W * 0.3 : H * 0.27;
    return [
      fit("pal-sun", tall ? W * 0.84 : W * 0.83, mix(tall ? D - hay * 0.5 : H * 0.36, tall ? D - hay * 0.68 : H * 0.24, p), sun),
      fit("pal-cloud", W * (tall ? mix(0.1, 0.02, p) : mix(0.62, 0.7, p)), tall ? D - hay * 0.7 : H * 0.15, sun * 0.8),
      fit("pal-land", W * 0.5, D + 60 - 780 * k + 600 * k, 1600 * k),
      fit("pal-needle", W / 2, crown + needle * 2.5 - ease(clamp(p * 1.5)) * needle * 3.4, needle),
      fit("pal-hay", W / 2, top + hay * 0.37, hay),
      fit("pal-star", W / 2 + needle * 0.9, crown - needle * 1.6, needle * 1.5 * ramp(p, 0.55, 0.72), { turn: p * 90 }),
    ];
  },
  vistas: (p, { W, H, D, tall, under }, hits) => {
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
      piece("hat", 140, 470, 250, "hat", hit("hat") * 5),
      piece("crash", 205, 190, 320, "crash", hit("crash") * 8),
      piece("ride", 840, 270, 350, "ride", hit("ride") * 4),
      stick(395, 800, -14, "snare"),
      stick(640, 800, tall ? 18 : 24, "floor"),
    ];
  },
  potato: (p, { W, H, D, tall, under }) => {
    const w = tall ? (D - under) * 1.34 : Math.max(W * 0.53, H * 1.334);
    return [fit("pi-bits", tall ? Math.max(W / 2, W - w / 2) : W * 0.47 + w / 2, tall ? D + 14 - (w * 0.75) / 2 : H - (w * 0.75) / 2, w, { bits: 1 })];
  },
};

const grounds = {
  lune: ["#0c2c49", "#17506e", "#5d9aa3"],
  garimpo: ["#f6c83a"],
  elo: ["#f7931a"],
  serialmint: ["#9ad9bd"],
  palheiro: ["#8fc3da"],
  vistas: [HOT],
  bipa: [INK],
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
  const { canvas, gl, uniform } = field;
  const main = $("main");
  const dial = $(".dial");
  const list = $("ul", dial);
  const ring = $("canvas", dial);
  const pen = ring.getContext("2d");
  const needle = $(".needle");
  const bars = [...dial.querySelectorAll(".bars i")];
  const reads = $(".reads", dial);
  const stage = document.createElement("div");
  stage.className = "worlds";
  stage.setAttribute("aria-hidden", "true");
  document.body.prepend(canvas, stage);

  const labels = [...list.children].map((item) => ({ item, link: $("a", item), faint: item.classList.contains("faint") }));
  const stations = [...main.querySelectorAll(":scope > section")].map((element, index) => ({
    element, index, id: element.id, kind: element.dataset.kind, name: element.dataset.name,
    say: $(".say", element), words: $(".words", element), titles: [...element.querySelectorAll(".big span")], ...labels[index],
  }));
  const pass = stations.at(-1);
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

  const files = { noaa: "assets/noaa-19.webp", "pi-bits": "assets/raspberry-pi-bits.png" };
  const load = (key) => {
    if (art[key]) return art[key];
    const image = new Image();
    image.decoding = "async";
    const entry = { image, ready: false };
    art[key] = entry;
    image.onload = () => image.decode().catch(() => {}).then(() => {
      entry.ready = true;
      entry.ratio = image.naturalHeight / image.naturalWidth;
      if (shot && shot.missing.has(key)) shot = null;
      if (station) placed = null;
      wake();
    });
    image.src = files[key] || `assets/art/${key}.webp`;
    return entry;
  };

  let over = false;
  let view = {};
  let shot = null;
  let placed = null;
  let station = stations[0];
  let tuned = 0;
  let angle = 0;
  let speed = 0;
  let peek = null;
  let jumping = false;
  let grain = 0;
  let last = 0;
  let frame = 0;
  let lastScroll = scrollY;
  let step = -1;
  let hits = {};
  let settled = "";
  const sheet = document.createElement("canvas");
  const brush = sheet.getContext("2d");

  const layers = (id, p) => {
    if (!worlds[id]) return [];
    view.under = stations.find((one) => one.id === id).under + 14;
    return worlds[id](p, view, hits);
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
    for (const extra of [canvas, stage, satellite, scan]) extra.remove();
    for (const moved of [dial, picture, photo, caption]) moved.removeAttribute("style");
    for (const one of stations) one.item.removeAttribute("style");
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
  };

  const place = (one, p) => {
    build(one);
    layers(one.id, p).forEach((layer, n) => {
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

  const snap = (one, p) => {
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
    for (const layer of layers(one.id, p)) {
      const entry = load(layer.key);
      if (!entry.ready) {
        missing.add(layer.key);
        continue;
      }
      if (layer.cover) {
        const { naturalWidth: nw, naturalHeight: nh } = entry.image;
        const [sx, sw, sh] = [nw * 0.09, nw * 0.85, nh];
        const k = Math.max(W / sw, H / sh);
        brush.filter = "grayscale(1) blur(1px) contrast(1.15) brightness(1.55)";
        brush.drawImage(entry.image, sx + (sw - W / k) * 0.62, 0, W / k, H / k, 0, 0, W, H);
        brush.filter = "none";
        const veil = view.tall ? brush.createLinearGradient(0, 0, 0, H * 0.62) : brush.createLinearGradient(0, 0, W, 0);
        [[0, 0.93], [0.4, 0.86], [view.tall ? 0.72 : 0.6, 0]].forEach(([at, much]) => veil.addColorStop(at, `rgba(244,245,242,${much})`));
        brush.fillStyle = veil;
        brush.fillRect(0, 0, W, H);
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
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet);
    } catch {
      quit();
      return;
    }
    shot = { id: one.id, p, missing };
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
    view = { W, H, D: H - deep, deep, tall, sharp, radius };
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
      before = half;
      const base = one.say.getBoundingClientRect();
      const words = one.words.getBoundingClientRect();
      one.under = one.words.offsetTop + one.words.offsetHeight;
      one.quiet = [words.left - base.left - 40, one.words.offsetTop + 2, words.right - base.left + 20, one.under + 30].map((x) => x * sharp);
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
    shot = null;
    placed = null;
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
      return { one: here, want: 1, p: clamp((scroll - here.from) / Math.max(here.to - here.from, 1)), at: here.at, side: 0 };
    }
    const back = stations[index - 1];
    const u = clamp((scroll - back.to - slack) / Math.max(top - back.to - slack, 1));
    const near = Math.abs(u - 0.5) * 2;
    return {
      one: u < 0.5 ? back : here, want: Math.pow(near, 0.8) * 0.64, p: u < 0.5 ? 1 : 0,
      at: mix(back.at, here.at, ease(u)), side: u < 0.5 ? 1 : -1,
    };
  };

  const ceiling = { hello: 0.73, faint: 0.66, pass: 0.62 };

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
    pen.lineWidth = 5;
    pen.strokeStyle = INK;
    pen.stroke();
    const shown = Math.asin(Math.min(1, (W / 2 + 20) / radius)) / TURN;
    const gap = tall ? 0.9 : 0.62;
    const from = Math.ceil((angle - shown) / gap);
    const to = Math.floor((angle + shown) / gap);
    pen.fillStyle = INK;
    for (let n = from; n <= to; n++) {
      const turn = (n * gap - angle) * TURN;
      const long = n % 5 === 0 ? 19 : 10;
      pen.save();
      pen.translate(cx, cy);
      pen.rotate(turn);
      pen.fillRect(-1, -radius + 8, n % 5 === 0 ? 3 : 1.5, long);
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

  const tell = (one, power, moving) => {
    let words = "nothing but static";
    if (power > 0.12) words = "picking something up";
    if (!moving) {
      if (one.kind === "faint") words = "a weaker station";
      else if (one.kind === "pass") words = "137.1 MHz, and that one’s real";
      else if (one.kind === "hello") words = "warming up";
      else words = "loud and clear";
    }
    if (reads.textContent !== words) reads.textContent = words;
    const level = Math.round(power * 9);
    bars.forEach((bar, n) => bar.classList.toggle("lit", n < level));
  };

  const tick = (now) => {
    frame = 0;
    if (over) return;
    const gone = Math.min(now - last, 60) / 1000;
    last = now;
    const scroll = scrollY;
    const rush = Math.abs(scroll - lastScroll);
    lastScroll = scroll;
    const spot = locate(scroll);
    const { one, p } = spot;
    if (one !== station) {
      station.element.classList.remove("on", "clear");
      station.item.classList.remove("here");
      station.world?.classList.remove("shown");
      station = one;
      tuned = Math.min(tuned, 0.12);
      step = -1;
      hits = {};
    }
    const top = ceiling[one.kind] ?? 1;
    const locked = spot.want === 1 && !jumping;
    let want = locked ? top : Math.min(spot.want, top * 0.98);
    if (jumping || rush > view.H * 0.5) want = 0;
    tuned += (want - tuned) * (1 - Math.exp(-gone * (locked ? 11 : 16)));
    if (Math.abs(want - tuned) < 0.004) tuned = want;

    const aim = peek ? peek.at : spot.at;
    const pull = (aim - angle) * 210 - speed * 24;
    speed += pull * gone;
    angle += speed * gone;
    if (Math.abs(aim - angle) < 0.004 && Math.abs(speed) < 0.02) {
      angle = aim;
      speed = 0;
    }

    let alive = tuned !== want || angle !== aim;
    const clear = tuned === 1;
    if (one.id === "vistas" && locked && !player.drumming) {
      const at = Math.floor(p * 63);
      if (at !== step) {
        if (step >= 0) strike(beat[((at % 32) + 32) % 32], now);
        step = at;
      }
    }
    if (hits.at) {
      let busy = false;
      for (const name of Object.keys(hits)) {
        if (name === "at") continue;
        hits[name] *= Math.exp(-gone * 13);
        if (hits[name] < 0.01) hits[name] = 0;
        else busy = true;
      }
      if (busy) alive = true;
      placed = null;
    }

    if (clear) {
      const key = `${one.id}${p}`;
      if (placed !== key) {
        place(one, p);
        placed = key;
      }
    }
    const state = `${one.id}${locked}${clear}`;
    if (state !== settled) {
      settled = state;
      one.element.classList.toggle("on", locked);
      one.element.classList.toggle("clear", clear);
      one.item.classList.toggle("here", locked);
      build(one);
      one.world.classList.toggle("shown", clear);
      canvas.style.visibility = clear ? "hidden" : "visible";
    }

    let sink = 0;
    let track = null;
    if (one === pass) {
      track = follow(spot.want === 1 ? p : 0);
      sink = track.sink;
    } else if (tracked) {
      satellite.style.visibility = "hidden";
      pass.element.classList.remove("taking", "got");
    }
    tracked = one === pass;

    if (!clear) {
      const end = p > 0.5 && one.kind !== "pass" && one.kind !== "hello" ? 1 : 0;
      if (!shot || shot.id !== one.id || shot.p !== end) snap(one, end);
      if (over) return;
      const receiving = track && track.got > 0;
      const force = receiving ? 0.05 : tuned;
      grain += gone * (0.55 + Math.min(Math.abs(speed), 60) * 0.12);
      gl.uniform2f(uniform.uSize, canvas.width, canvas.height);
      gl.uniform1f(uniform.uCell, Math.max(2, Math.round((view.tall ? 2 : 3) * view.sharp)));
      gl.uniform1f(uniform.uTuned, force);
      gl.uniform1f(uniform.uDial, angle * 0.35 + (receiving ? track.got * 9 : 0));
      gl.uniform1f(uniform.uSide, spot.side);
      gl.uniform1f(uniform.uGrain, grain);
      gl.uniform4fv(uniform.uQuiet, track && track.got === 1 ? [-99, -99, canvas.width + 99, canvas.height + 99] : one.quiet);
      const quiet = track && track.got === 1 ? ramp(p, 0.86, 0.94) : ceiling[one.kind] && !receiving ? ramp(tuned, 0.36, 0.55) : 0;
      gl.uniform1f(uniform.uQuietness, quiet);
      gl.uniform1f(uniform.uFuzz, { faint: 0.62, pass: 0.5 }[one.kind] ?? 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    paintDial();
    dial.style.transform = sink ? `translateY(${sink}px)` : "";
    const loose = clear ? 0.052 : view.tall && locked && ceiling[one.kind] ? (view.D - one.under - 6) / view.H : 1;
    const long = track?.on ? track.reach / view.H : loose;
    needleLong += (long - needleLong) * (1 - Math.exp(-gone * 14));
    if (Math.abs(long - needleLong) > 0.001) alive = true;
    else needleLong = long;
    const lean = track?.on ? track.turn : 0;
    needle.style.transform = `translateY(${-(view.deep - 26) + sink}px) rotate(${lean}deg) scaleY(${needleLong})`;
    needle.style.opacity = sink > view.deep ? 0 : 1;
    const power = track ? (track.on ? 0.25 + 0.75 * Math.cos(clamp(Math.abs(track.turn) / 90) * 1.5) : 0.2) : tuned / top * (one.kind === "faint" ? 0.42 : 1);
    tell(one, clamp(locked || tuned > 0.1 ? power : 0), !locked);
    player.tune({ one, tuned: tuned / top, away: Math.abs(spot.at - one.at), locked, got: track?.got ?? 0, step: p });

    const visible = scroll < pass.to + view.H * 1.05;
    if (alive) wake();
    else if (!clear && visible) idle();
  };
  let needleLong = 1;
  let resting = 0;
  let tracked = true;
  const wake = () => {
    if (over) return;
    if (resting) clearTimeout(resting);
    resting = 0;
    if (!frame) frame = requestAnimationFrame(tick);
  };
  const idle = () => {
    if (resting || document.hidden) return;
    resting = setTimeout(() => {
      resting = 0;
      wake();
    }, 80);
  };

  let trip = 0;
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
    const time = clamp(500 + far / view.H * 60, 600, 1500);
    jumping = true;
    goal = one;
    const mine = ++trip;
    const go = (now) => {
      const t = clamp((now - began) / time);
      if (!jumping || mine !== trip) return;
      scrollTo({ top: mix(from, target, ease(t)), behavior: "instant" });
      wake();
      if (t < 1) requestAnimationFrame(go);
      else {
        jumping = false;
        wake();
      }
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
    if (spot.want !== 1) glide(nearest);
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

  addEventListener("keydown", (event) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (over) return;
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const now = peek || (jumping && goal) || station;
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

  const player = makePlayer({ strike, wake, photo, beat });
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
  angle = locate(scrollY).at;
  const soon = ["lune", "garimpo", "elo", "serialmint", "palheiro", "vistas", "potato"];
  const fetchArt = () => {
    const id = soon.shift();
    if (!id) return;
    const keys = new Set(layers(id, 0).map((layer) => layer.key));
    if (id === "serialmint") keys.add("ser-coin-64");
    Promise.all([...keys].map((key) => load(key).image.decode().catch(() => {}))).then(fetchArt);
  };
  fetchArt();
  document.fonts.load('80px "Dela Gothic One"').then(() => measure());
  document.fonts.ready.then(() => measure());
  if (location.hash) {
    const one = stations.find((each) => `#${each.id}` === location.hash);
    if (one) scrollTo({ top: one.from + 2, behavior: "instant" });
  }
};

const makePlayer = ({ strike, wake, photo, beat }) => {
  const button = $("#sound");
  button.hidden = false;
  let context = null;
  let on = false;
  let hiss, whistle, tone, out, hush, drums, satellite, timer, next, count;
  const player = { drumming: false };
  const noise = (seconds) => {
    const buffer = context.createBuffer(1, context.sampleRate * seconds, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    return buffer;
  };
  const knob = (param, value, time = 0.05) => param.setTargetAtTime(value, context.currentTime, time);
  const open = () => {
    context = new AudioContext();
    out = context.createGain();
    out.gain.value = 0;
    const limit = context.createDynamicsCompressor();
    out.connect(limit).connect(context.destination);
    hush = noise(3);
    const source = context.createBufferSource();
    source.buffer = hush;
    source.loop = true;
    const band = context.createBiquadFilter();
    band.type = "bandpass";
    band.frequency.value = 1900;
    band.Q.value = 0.45;
    hiss = context.createGain();
    hiss.gain.value = 0;
    source.connect(band).connect(hiss).connect(out);
    source.start();
    tone = context.createOscillator();
    whistle = context.createGain();
    whistle.gain.value = 0;
    tone.connect(whistle).connect(out);
    tone.start();
    drums = context.createGain();
    drums.gain.value = 0.9;
    drums.connect(out);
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
    source.start(at, Math.random() * 2, length);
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
    kick: (at) => { thump(at, 170, 44, 0.26, 1); burst(at, { length: 0.02, low: 3200, level: 0.4 }); },
    snare: (at) => { thump(at, 260, 170, 0.12, 0.45); burst(at, { length: 0.16, high: 1300, level: 0.6 }); },
    tom: (at) => thump(at, 230, 120, 0.26, 0.7),
    floor: (at) => thump(at, 140, 68, 0.36, 0.85),
    hat: (at) => burst(at, { length: 0.05, high: 7600, level: 0.3 }),
    ride: (at) => burst(at, { length: 0.2, high: 6200, level: 0.17 }),
    crash: (at) => burst(at, { length: 1.1, high: 4200, level: 0.4 }),
  };
  const drum = () => {
    while (next < context.currentTime + 0.12) {
      const names = beat[count % beat.length];
      names.forEach((name) => kit[name](next));
      setTimeout(() => {
        if (!player.drumming) return;
        strike(names, performance.now());
        wake();
      }, Math.max(0, (next - context.currentTime) * 1000));
      next += 60 / 196 / 2;
      count += 1;
    }
  };
  const drumming = (yes) => {
    if (yes === player.drumming) return;
    player.drumming = yes;
    clearInterval(timer);
    if (!yes) return;
    count = 0;
    next = context.currentTime + 0.06;
    timer = setInterval(drum, 40);
  };
  const receive = () => {
    const sheet = document.createElement("canvas");
    sheet.width = photo.naturalWidth;
    sheet.height = photo.naturalHeight;
    const brush = sheet.getContext("2d");
    brush.drawImage(photo, 0, 0);
    let pixels;
    try {
      pixels = brush.getImageData(0, 0, sheet.width, sheet.height).data;
    } catch {
      return null;
    }
    const rate = context.sampleRate;
    const line = Math.round(rate / 4);
    const buffer = context.createBuffer(1, line * sheet.height, rate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      const row = Math.floor(i / line);
      const at = (row * sheet.width + Math.floor(((i % line) / line) * sheet.width)) * 4;
      const light = (pixels[at] * 0.3 + pixels[at + 1] * 0.59 + pixels[at + 2] * 0.11) / 255;
      data[i] = Math.sin((2 * Math.PI * 2400 * i) / rate) * (0.06 + 0.94 * light);
    }
    return { buffer, seconds: buffer.duration };
  };
  const listen = (yes, got) => {
    if (!yes) {
      if (satellite?.source) {
        knob(satellite.gain.gain, 0, 0.08);
        satellite.source.stop(context.currentTime + 0.5);
        satellite.source = null;
      }
      return;
    }
    satellite ??= receive() || { silent: true };
    if (satellite.silent || satellite.source) return;
    satellite.gain = context.createGain();
    satellite.gain.gain.value = 0;
    satellite.source = context.createBufferSource();
    satellite.source.buffer = satellite.buffer;
    satellite.source.loop = true;
    satellite.source.connect(satellite.gain).connect(out);
    satellite.source.start(0, clamp(got, 0, 0.98) * satellite.seconds);
    knob(satellite.gain.gain, 0.16, 0.2);
  };
  player.tune = ({ one, tuned, away, locked, got }) => {
    if (!on) return;
    const receiving = one.kind === "pass" && got > 0 && got < 1;
    const rest = { faint: 0.055, hello: 0.05, pass: 0.04 }[one.kind] ?? 0;
    knob(hiss.gain, receiving ? 0.03 : mix(0.26, rest, ease(clamp(tuned))));
    const close = locked ? 0 : clamp(1 - away / 5);
    knob(tone.frequency, 90 + Math.min(away, 8) * 420, 0.03);
    knob(whistle.gain, close * 0.035);
    drumming(one.id === "vistas" && locked);
    listen(receiving, got);
  };
  player.hush = (away) => {
    if (on) knob(out.gain, away ? 0 : 0.9);
    if (away && context) drumming(false);
  };
  button.addEventListener("click", () => {
    if (!context) open();
    context.resume();
    on = !on;
    knob(out.gain, on ? 0.9 : 0);
    if (!on) {
      drumming(false);
      listen(false);
    }
    button.setAttribute("aria-pressed", String(on));
    button.textContent = on ? "Turn the sound off" : "Turn the sound on";
    wake();
  });
  return player;
};

if (!calm.matches && innerHeight >= 520 && innerWidth >= 320) start();

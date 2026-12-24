// The script runs, and every world it can draw uses pictures that exist and
// belongs to a station on the page.
import { existsSync, readFileSync } from "node:fs";
import vm from "node:vm";

const site = process.argv[2];
const page = readFileSync(`${site}/index.html`, "utf8");
const script = readFileSync(`${site}/app.js`, "utf8");

// Enough of a browser for the parts outside `start`. Reduced motion is on, so
// the page stays the plain one.
const anything = new Proxy(function () {}, {
  get: (_, key) => (key === Symbol.toPrimitive ? () => "" : anything),
  set: () => true,
  apply: () => anything,
  construct: () => anything,
});
const context = vm.createContext({
  document: anything,
  addEventListener() {},
  matchMedia: () => ({ matches: true }),
  innerWidth: 1440,
  innerHeight: 900,
  location: { origin: "http://site" },
});
const found = vm.runInContext(`${script}\n;({ worlds, paints, grounds, tunes })`, context, { filename: "app.js" });

const problems = [];
const stations = [...page.matchAll(/<section id="([^"]+)"/g)].map((match) => match[1]);
const dial = [...page.match(/<nav class="dial"[\s\S]*?<\/nav>/)[0].matchAll(/href="#([^"]+)"/g)].map((match) => match[1]);
// The script pairs them by position.
if (`${stations}` !== `${dial}`) problems.push(`the dial says ${dial}, but the stations are ${stations}`);
for (const [name, group] of Object.entries(found)) {
  for (const id of Object.keys(group)) if (!stations.includes(id)) problems.push(`${name}.${id} is not a station`);
}
// Vistas plays the drums instead.
for (const id of stations) if (!found.tunes[id] && id !== "vistas") problems.push(`${id} has no tune`);

const files = { "pi-bits": "assets/raspberry-pi-bits.png", "learn-bits": "assets/art/learn-bits.svg" };
const keys = new Set();
const views = [
  { W: 1440, H: 900, D: 706, under: 460, side: 72, tall: false },
  { W: 390, H: 844, D: 690, under: 400, side: 20, tall: true },
];
for (const [id, world] of Object.entries(found.worlds)) {
  for (const view of views) {
    for (let step = 0; step <= 40; step++) {
      for (const layer of world(step / 40, view, step * 0.7, {})) {
        keys.add(layer.key);
        const numbers = [layer.x, layer.y, layer.w, layer.turn, layer.wide, layer.show];
        if (!numbers.every(Number.isFinite)) problems.push(`${id}: ${layer.key} is placed at ${numbers}`);
      }
    }
  }
}
for (const key of keys) {
  const file = files[key] ?? `assets/art/${key}.webp`;
  if (!existsSync(`${site}/${file}`)) problems.push(`${file} does not exist`);
}
if (problems.length || !keys.size) {
  console.error([...new Set(problems)].join("\n") || "no pictures found");
  process.exit(1);
}
console.log(`${stations.length} stations, ${keys.size} pictures`);

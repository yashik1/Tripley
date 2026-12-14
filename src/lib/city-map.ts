/**
 * The street map behind a trip on the home screen: an illustration, not the
 * real streets (no map service, nothing to download). The same trip always
 * gets the same streets, laid out for the card's size so they look the same
 * on a phone and a wide screen. No React here, so it can be tested.
 */

type Pt = { x: number; y: number };
type Road = { a: Pt; b: Pt };

export type CityMap = {
  /** Main roads, side streets, a river or coast, and a park, as SVG paths. */
  major: string[];
  minor: string[];
  water: string;
  park: string;
  /** Streetlights, where main roads cross. */
  lights: Pt[];
  /** A walk through the city, and where it stops. */
  route: string;
  stops: Pt[];
};

/** A small seeded random number generator (mulberry32 over an FNV-1a hash). */
export function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  let s = h >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const r1 = (n: number) => Math.round(n * 10) / 10;
const line = ({ a, b }: Road) => `M${r1(a.x)} ${r1(a.y)} L${r1(b.x)} ${r1(b.y)}`;

function cross(p: Road, q: Road): Pt | null {
  const d = (p.b.x - p.a.x) * (q.b.y - q.a.y) - (p.b.y - p.a.y) * (q.b.x - q.a.x);
  if (Math.abs(d) < 1e-9) return null;
  const t = ((q.a.x - p.a.x) * (q.b.y - q.a.y) - (q.a.y - p.a.y) * (q.b.x - q.a.x)) / d;
  const u = ((q.a.x - p.a.x) * (p.b.y - p.a.y) - (q.a.y - p.a.y) * (p.b.x - p.a.x)) / d;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return { x: r1(p.a.x + t * (p.b.x - p.a.x)), y: r1(p.a.y + t * (p.b.y - p.a.y)) };
}

/** Roads across the card about every `gap` px, each a little off straight. */
function roads(rand: () => number, across: number, along: number, gap: number, tilt: number, horizontal: boolean): Road[] {
  const out: Road[] = [];
  for (let at = gap * (0.35 + rand() * 0.4); at < across; at += gap * (0.8 + rand() * 0.45)) {
    const lean = (rand() - 0.5) * tilt;
    const a = horizontal ? { x: -10, y: at } : { x: at, y: -10 };
    const b = horizontal ? { x: along + 10, y: at + lean } : { x: at + lean, y: along + 10 };
    out.push({ a, b });
  }
  return out;
}

export function cityMap(seed: string, width: number, height: number): CityMap {
  const rand = seeded(seed);
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const mainAcross = roads(rand, h, w, 74, 70, true);
  const mainDown = roads(rand, w, h, 92, 60, false);
  const sideAcross = roads(rand, h, w, 26, 30, true);
  const sideDown = roads(rand, w, h, 34, 24, false);

  // A boulevard that curves through the middle.
  const by = h * (0.35 + rand() * 0.3);
  const boulevard = `M-10 ${r1(by)} C${r1(w * 0.25)} ${r1(by - 30 + rand() * 60)}, ${r1(w * 0.5)} ${r1(by + 40 - rand() * 80)}, ${r1(w * 0.7)} ${r1(by)} S${r1(w + 10)} ${r1(by - 20 + rand() * 40)}, ${r1(w + 10)} ${r1(by + 10)}`;

  // Water along one bottom corner.
  const left = rand() < 0.5;
  const wx = w * (0.45 + rand() * 0.2);
  const wy = h * (0.72 + rand() * 0.12);
  const water = left
    ? `M${r1(w - wx)} ${h + 10} C${r1((w - wx) * 0.7)} ${r1(h - 20)}, ${r1((w - wx) * 0.4)} ${r1(wy + 10)}, -10 ${r1(wy)} L-10 ${h + 10} Z`
    : `M${r1(wx)} ${h + 10} C${r1(wx + (w - wx) * 0.3)} ${r1(h - 20)}, ${r1(wx + (w - wx) * 0.6)} ${r1(wy + 10)}, ${w + 10} ${r1(wy)} L${w + 10} ${h + 10} Z`;

  // A park, away from the water.
  const px = left ? w * (0.6 + rand() * 0.25) : w * (0.12 + rand() * 0.25);
  const py = h * (0.18 + rand() * 0.3);
  const pr = 22 + rand() * 16;
  const parkPts = Array.from({ length: 7 }, (_, i) => {
    const a = (i / 7) * Math.PI * 2;
    const r = pr * (0.75 + rand() * 0.45);
    return `${r1(px + Math.cos(a) * r * 1.3)} ${r1(py + Math.sin(a) * r)}`;
  });
  const park = `M${parkPts.join(' L')} Z`;

  const lights: Pt[] = [];
  for (const p of mainAcross) for (const q of mainDown) {
    const x = cross(p, q);
    if (x && x.x > 4 && x.x < w - 4 && x.y > 4 && x.y < h - 4) lights.push(x);
  }

  // A walk through three crossings in the upper middle of the card (the panel covers the bottom).
  const candidates = lights.filter((p) => p.y > h * 0.12 && p.y < h * 0.62 && p.x > w * 0.12 && p.x < w * 0.88).sort((a, b) => a.x - b.x);
  let stops: Pt[] = [];
  if (candidates.length >= 3) {
    const first = candidates[Math.floor(rand() * Math.max(1, candidates.length / 3))];
    const rest = candidates.filter((p) => p.x > first.x + w * 0.15);
    const mid = rest[Math.floor(rand() * Math.max(1, rest.length / 2))];
    const last = mid ? rest.filter((p) => p.x > mid.x + w * 0.12).pop() : undefined;
    stops = [first, mid, last].filter((p): p is Pt => !!p);
  }
  if (stops.length < 2) stops = [{ x: r1(w * 0.25), y: r1(h * 0.42) }, { x: r1(w * 0.5), y: r1(h * 0.3) }, { x: r1(w * 0.75), y: r1(h * 0.4) }];
  const [s0, ...more] = stops;
  let route = `M${s0.x} ${s0.y}`;
  let prev = s0;
  for (const s of more) {
    const mx = r1((prev.x + s.x) / 2);
    route += ` C${mx} ${prev.y}, ${mx} ${s.y}, ${s.x} ${s.y}`;
    prev = s;
  }

  return {
    major: [...mainAcross.map(line), ...mainDown.map(line), boulevard],
    minor: [...sideAcross, ...sideDown].map(line),
    water,
    park,
    lights,
    route,
    stops,
  };
}

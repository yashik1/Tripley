/**
 * The wallpaper behind Spasso's screens: little line drawings of friends
 * setting off somewhere (walking together, a road trip, a plane, a balloon,
 * a suitcase, a pin at the end of a dotted route). One square tile, repeated.
 * Plain shape data, drawn by TravelDoodles in Paper.tsx.
 */
export type Doodle = {
  /** Where the drawing's own 0,0 sits in the tile. */
  at: [number, number];
  rotate?: number;
  scale?: number;
  /** Mirrored left to right. */
  flip?: boolean;
  paths?: string[];
  /** cx, cy, r */
  circles?: [number, number, number][];
  /** Drawn as a dotted line (routes and trails). */
  dotted?: string[];
};

/** The tile's width and height. */
export const DOODLE_TILE = 300;

/** A person seen from the front: head, body, legs; arms are added per drawing. */
const person = (x: number) => [`M${x} 15 L${x} 32`, `M${x} 32 L${x - 5} 44`, `M${x} 32 L${x + 5} 44`];
const head = (x: number): [number, number, number] => [x, 10, 5];

/** Three friends walking hand in hand: a suitcase, a cap, a little flag. */
const friends: Omit<Doodle, 'at'> = {
  paths: [
    ...person(10),
    ...person(32),
    ...person(54),
    // Arms: hands held between them, the last one holding up a flag.
    'M10 20 L4 27', 'M10 20 L21 27', 'M32 20 L21 27', 'M32 20 L43 27', 'M54 20 L43 27', 'M54 20 L61 13',
    // Suitcase in the first one's hand.
    'M-1 29 h9 a1.5 1.5 0 0 1 1.5 1.5 v6 a1.5 1.5 0 0 1 -1.5 1.5 h-9 a1.5 1.5 0 0 1 -1.5 -1.5 v-6 a1.5 1.5 0 0 1 1.5 -1.5 Z', 'M2 29 L2 27 L6 27 L6 29',
    // A cap with a peak.
    'M27 7 Q32 1 37 7 L41 7',
    // The flag.
    'M61 13 L61 0', 'M61 0 L69 3 L61 6',
  ],
  circles: [head(10), head(32), head(54)],
};

/** Two friends, one in a sun hat pointing the way. */
const pair: Omit<Doodle, 'at'> = {
  paths: [
    ...person(10),
    ...person(30),
    'M10 20 L4 27', 'M10 20 L20 26', 'M30 20 L20 26', 'M30 20 L40 14',
    // The sun hat.
    'M24 6.5 Q30 0 36 6.5', 'M21 7 H39',
  ],
  circles: [head(10), head(30)],
};

const van: Omit<Doodle, 'at'> = {
  paths: [
    // Body, windows, windscreen, bumper line.
    'M6 10 H44 Q50 10 53 16 L56 23 V30 Q56 32 54 32 H2 Q0 32 0 30 V16 Q0 10 6 10 Z',
    'M6 14 h11 v7 h-11 Z', 'M21 14 h11 v7 h-11 Z', 'M37 14 H45 Q48 14 50 21 H37 Z', 'M0 26 H56',
    // Surfboard on the roof.
    'M4 6 Q28 0 52 6 Q28 10 4 6 Z',
    // Going places.
    'M-12 16 H-5', 'M-15 23 H-6', 'M-11 30 H-5',
  ],
  circles: [[14, 33, 5], [44, 33, 5], [14, 33, 1.5], [44, 33, 1.5]],
};

const plane: Omit<Doodle, 'at'> = {
  paths: ['M24 2 C26 2 27 4 27 7 V18 L44 27 V31 L27 26 V38 L32 42 V45 L24 43 L16 45 V42 L21 38 V26 L4 31 V27 L21 18 V7 C21 4 22 2 24 2 Z'],
  dotted: ['M24 50 C24 70 6 76 -4 92 C-12 104 -2 118 -18 128'],
};

const balloon: Omit<Doodle, 'at'> = {
  paths: [
    'M20 0 C8 0 0 9 0 20 C0 30 10 36 14 42 H26 C30 36 40 30 40 20 C40 9 32 0 20 0 Z',
    'M20 0 C13 10 13 30 17 42', 'M20 0 C27 10 27 30 23 42',
    'M14 42 L15 48', 'M26 42 L25 48', 'M14 48 h12 v6 a2 2 0 0 1 -2 2 h-8 a2 2 0 0 1 -2 -2 Z',
  ],
};

const suitcase: Omit<Doodle, 'at'> = {
  paths: [
    'M4 8 H26 Q30 8 30 12 V30 Q30 34 26 34 H4 Q0 34 0 30 V12 Q0 8 4 8 Z',
    'M10 8 V3 Q10 1 12 1 H18 Q20 1 20 3 V8', 'M8 8 V34', 'M22 8 V34',
  ],
  circles: [[6, 37, 2], [24, 37, 2]],
};

const pin: Omit<Doodle, 'at'> = {
  paths: ['M12 0 C5 0 0 5 0 12 C0 20 12 30 12 30 C12 30 24 20 24 12 C24 5 19 0 12 0 Z'],
  circles: [[12, 12, 4]],
};

const palm: Omit<Doodle, 'at'> = {
  paths: ['M18 40 Q20 26 16 14', 'M16 14 Q8 7 0 12', 'M16 14 Q10 3 3 2', 'M16 14 Q22 3 30 4', 'M16 14 Q26 9 33 16', 'M2 40 Q18 34 34 40'],
};

const mountains: Omit<Doodle, 'at'> = {
  paths: ['M0 30 L14 12 L22 22 L30 8 L46 30', 'M26 13.5 L30 8 L34 13.5 L31.5 12 L29 14 Z'],
  circles: [[8, 4, 4]],
};

const sparkle: Omit<Doodle, 'at'> = { paths: ['M5 0 L6 4 L10 5 L6 6 L5 10 L4 6 L0 5 L4 4 Z'] };

export const DOODLES: Doodle[] = [
  { ...friends, at: [22, 28], rotate: -4 },
  { dotted: ['M96 64 C112 70 124 58 130 44 C134 34 140 36 146 40'], at: [0, 0] },
  { ...pin, at: [140, 6], rotate: 8 },
  { ...plane, at: [214, 8], rotate: 40, scale: 0.9 },
  { ...van, at: [34, 128], rotate: -3 },
  { ...balloon, at: [148, 104], rotate: 6, scale: 0.9 },
  { ...suitcase, at: [236, 140], rotate: 10 },
  { ...palm, at: [26, 222], rotate: -6 },
  { ...mountains, at: [110, 234] },
  { ...pair, at: [238, 218], flip: true, scale: 0.95 },
  { ...sparkle, at: [108, 104] },
  { ...sparkle, at: [204, 88], scale: 0.8 },
  { ...sparkle, at: [278, 112], scale: 0.7 },
  { ...sparkle, at: [182, 214], scale: 0.9 },
  { ...sparkle, at: [8, 176], scale: 0.7 },
];

/** The SVG transform that places a drawing in the tile. */
export function doodleTransform(d: Doodle): string {
  const s = d.scale ?? 1;
  return `translate(${d.at[0]} ${d.at[1]}) rotate(${d.rotate ?? 0}) scale(${d.flip ? -s : s} ${s})`;
}

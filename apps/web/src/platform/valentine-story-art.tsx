// apps/web — the pictures of Valentine's story (docs/VALENTINE.md §3c): the bus, and the thirteen other
// places the two of you get to, drawn on the characters' own pixels (docs/CHARACTER.md), one cell of a place to
// one of theirs. The nine people a player can pick are made up, like every starting character, and are never a
// player.
import type { ReactElement, ReactNode } from 'react';
import { character, valentine } from '@quad/core';
import { Person, type Over } from './character';
import { LETTERS, canShow } from './ride-scene';

const INK = character.INK;
const RED = '#e8112d';
const RED_DEEP = '#b00c22';
const LAMP = '#ffc23d';
const PAPER = '#fff6f0';
const NAVY = '#2a2f4f';
const WALL = '#f7e6d3';
const WALL_DEEP = '#dcbfa6';
const FLOOR = '#4b3a5c';
const FLOOR_LIGHT = '#5d4a70';
const WOOD = '#b5673a';
const WOOD_DEEP = '#8a4829';
const LIT = '#ffe08a';

/** An outdoors: three bands of sky, and the buildings against it. */
interface Air {
  readonly sky: readonly [string, string, string];
  readonly halls: string;
}
/** The end of a February afternoon, the middle of a day, a wet one, sunset, and night. */
const DUSK: Air = { sky: ['#ff8a6b', '#ffa777', '#ffc98a'], halls: '#7a3b62' };
const DAY: Air = { sky: ['#8fd0ff', '#b4e1ff', '#dbf1ff'], halls: '#c98a6b' };
const WET: Air = { sky: ['#5f7397', '#7588a8', '#8f9fb8'], halls: '#47547a' };
const SUNSET: Air = { sky: ['#8d4a9e', '#ec6a7c', '#ffb36b'], halls: '#4b2a5e' };
const NIGHT: Air = { sky: ['#171c44', '#20265a', '#2b3270'], halls: '#11152f' };

/** The whole picture, in cells. A narrow screen shows the middle of it, around `cameraOf`. */
export const SCENE = { w: 168, h: 64 } as const;
/** Where the person across sits, and where you do once you are beside them. */
const THEM = 76;
const BESIDE = 114;
const MIDDLE = (THEM + BESIDE) / 2;
/** How far down a sitting person's face is, so the seat lands on `SEAT_TOP`; and a standing one's. */
const FACE = 27;
const SEAT_TOP = FACE - 21 + character.SEAT;
const STANDING = FACE + 2;

const base = character.parse(character.STARTERS[0]!)!;
const person = (over: Over): string => character.encode({ ...base, mouth: 0, earrings: 0, glasses: 0, beard: 0, cheeks: 0, ...over });

/** What each of the cast looks like (@quad/core `CAST` says who they are). Nine adults who do not exist. */
export const LOOKS: Readonly<Record<string, string>> = {
  lena: person({ skin: 4, hair: 18, hairColor: 3, eyes: 7, eyeColor: 2, brows: 0, lips: 1, top: 1, topColor: 14, bottomColor: 11 }),
  mina: person({ skin: 5, hair: 17, hairColor: 0, eyes: 7, eyeColor: 1, brows: 0, lips: 1, top: 10, topColor: 12, bottomColor: 11 }),
  talia: person({ skin: 21, hair: 41, hairColor: 1, eyes: 7, brows: 4, lips: 1, earrings: 2, top: 4, topColor: 1, bottomColor: 11 }),
  cole: person({ skin: 3, head: 3, cheeks: 1, hair: 8, hairColor: 4, eyes: 1, eyeColor: 5, brows: 5, build: 1, top: 2, topColor: 9, bottomColor: 17 }),
  dre: person({ skin: 14, cheeks: 1, hair: 9, hairColor: 1, beard: 4, eyes: 0, eyeColor: 2, brows: 2, build: 1, top: 0, topColor: 7, neck: 1, bottomColor: 11 }),
  arjun: person({ skin: 19, hair: 34, hairColor: 0, eyes: 2, brows: 2, beard: 1, beardColor: 0, head: 3, build: 3, top: 12, topColor: 11, bottomColor: 1 }),
  ari: person({ skin: 14, hair: 35, hairColor: 0, eyes: 2, brows: 4, earrings: 4, build: 0, top: 4, topColor: 8, bottomColor: 1 }),
  remy: person({ skin: 24, hair: 31, hairColor: 2, eyes: 7, brows: 0, earrings: 2, build: 1, top: 5, topColor: 5, bottomColor: 1 }),
  juno: person({ skin: 6, hair: 38, hairColor: 5, eyes: 2, brows: 2, glasses: 1, build: 1, top: 10, topColor: 3, bottomColor: 11 }),
};
export const lookOf = (who: valentine.Cast): string => LOOKS[who.id]!;

/** The passenger beside them until the seat opens up, and the roommate. */
export const PASSENGER = character.encode({ ...base, skin: 11, hair: 36, hairColor: 8, hat: 8, hatColor: 11, glasses: 1, beard: 6, beardColor: 8, eyes: 4, mouth: 2, earrings: 0, top: 4, topColor: 2, bottomColor: 1 });
const ROOMMATE = person({ skin: 9, hair: 36, hairColor: 2, glasses: 1, eyes: 4, mouth: 2, top: 2, topColor: 6, bottomColor: 1 });

const MOODS: Readonly<Record<valentine.Mood, Over>> = {
  look: {},
  smile: { mouth: 0, cheeks: 0 },
  grin: { eyes: 5, mouth: 4 },
  laugh: { eyes: 5, mouth: 12 },
  shy: { eyes: 12, mouth: 0, cheeks: 2 },
  surprise: { eyes: 9, brows: 6, mouth: 3 },
  flat: { eyes: 4, mouth: 2 },
  smirk: { eyes: 8, mouth: 7 },
};
/** Your own face while they laugh, and while they do not: you take it as they do. */
const YOURS: Readonly<Partial<Record<valentine.Mood, Over>>> = { grin: { eyes: 5, mouth: 4 }, laugh: { eyes: 5, mouth: 4 }, flat: { mouth: 2 }, shy: { cheeks: 2 } };

/** A thing in a place that belongs to one moment of it. */
/** `nobody`: who sits across is not known yet, so their seat holds a question. */
export type Prop =
  | 'nobody'
  | 'glove-yours' | 'glove-theirs' | 'phone-number' | 'phones' | 'heart' | 'fries' | 'note' | 'asleep' | 'menu' | 'bill' | 'plates'
  | 'roommate' | 'snoring' | 'notebook' | 'hoodie' | 'umbrella' | 'bus-here' | 'kiss' | 'song' | 'tears' | 'soup' | 'laptop' | 'tissues' | 'curb' | 'dry';

/** What a picture shows. All of it follows from the story so far (`sceneOf`). */
export interface Scene {
  readonly place: valentine.Place;
  readonly rider: string;
  readonly mood: valentine.Mood;
  /** The player's own character, once they are together. */
  readonly you: string | null;
  /** Someone else still has the seat beside them. */
  readonly taken: boolean;
  /** What the bus's sign says, and the post at the stop. */
  readonly sign: string;
  /** The bus is in the turn. */
  readonly leaning: boolean;
  /** Headphones: on their ears or round their neck. */
  readonly headphones: 'ears' | 'neck' | null;
  readonly props: readonly Prop[];
  readonly ending: valentine.Ending | null;
}

/** The cell the camera is over: them, or the two of you. */
export const cameraOf = (scene: Pick<Scene, 'you' | 'ending' | 'place'>): number => (scene.ending === 'wave' ? THEM : scene.you || scene.ending ? MIDDLE : THEM + 8);

/** What is in the picture at a moment, by its card, and how they look before you have done anything. Anything not here is the place itself, and a smile. */
const PROPS: Readonly<Record<string, readonly Prop[]>> = {
  'text-first': ['phones'], 'text-name': ['phones'], 'text-voice': ['phones'], 'text-pic': ['phones'], 'text-end': ['phones'],
  crowd: ['plates'], 'lunch-fries': ['fries'], 'lunch-ask': ['plates'], 'lunch-friend': ['plates', 'roommate'], 'lunch-go': ['plates'],
  'study-for': ['laptop'], 'study-note': ['note'], 'study-stuck': ['laptop'], 'study-sleep': ['asleep'], 'study-bet': ['laptop'],
  'date-order': ['menu'], 'date-phone': ['plates'], 'date-deep': ['plates'], 'date-bill': ['bill'],
  'room-mate': ['roommate'], 'room-look': ['notebook'], 'room-hoodie': ['hoodie'], 'room-lights': ['snoring'],
  'rain-umbrella': ['umbrella'], 'rain-bus': ['umbrella', 'bus-here'], 'rain-kiss': ['umbrella', 'kiss'], 'rain-tell': ['umbrella'],
  'rough-cry': ['tears'], 'rough-song': ['song'],
  'sick-soup': ['soup'], 'sick-watch': ['laptop'], 'sick-mom': ['laptop'], 'sick-both': ['tissues'],
  'party-dance': ['song'], 'party-word': ['curb'],
};
const RESTING: Readonly<Record<string, valentine.Mood>> = {
  tempo: 'look', 'ride-seat': 'look', 'ride-music': 'look', 'ride-turn': 'surprise', 'lunch-ask': 'look', 'study-stuck': 'flat', 'date-order': 'look', 'date-deep': 'look', 'rain-kiss': 'shy',
  'ex-texted': 'flat', jealous: 'flat', 'after-fight': 'flat', honesty: 'flat', sorry: 'flat', 'fight-rule': 'look', 'rough-day': 'flat', 'rough-fix': 'flat', sick: 'flat', 'would-move': 'flat', 'party-word': 'shy', 'hard-truth': 'look', 'last-ask': 'look',
};
const ENDED: Readonly<Record<valentine.Ending, valentine.Mood>> = { together: 'grin', number: 'smirk', wave: 'smile', missed: 'laugh', official: 'grin', tomorrow: 'smile', loop: 'laugh', friends: 'grin' };

export interface Showing {
  readonly day: number;
  readonly seat: valentine.Seat;
  readonly rider: string;
  readonly you: string;
  readonly route: string | null;
  /** The picks of this scene so far, in order. */
  readonly picks: readonly number[];
  /** The last thing done is still being looked at. */
  readonly after: boolean;
  /** What the whole story holds, for an ending that looks back. */
  readonly answers?: valentine.Answers;
}

/**
 * The picture for a scene as far as it has got. One function, so a picture never disagrees with the story.
 */
export function sceneOf({ day, seat, rider, you, route, picks, after, answers = {} }: Showing): Scene {
  const scene = valentine.STORY[day - 1]!;
  const ended = after ? null : valentine.endOf(scene, picks, answers);
  const at = after || ended ? picks.length - 1 : picks.length;
  const now = scene.moments[at]!;
  const last = after ? now.choices[picks[at]!] : undefined;
  const did = (card: string): string | null => {
    const i = scene.moments.findIndex((m) => m.card === card);
    return scene.moments[i]?.choices[picks[i] ?? -1]?.means ?? null;
  };
  const ending = ended?.ending ?? null;
  const first = day === 1;
  const together = !first || did('ride-seat') === 'close' || did('ride-turn') === 'fall' || ending === 'missed' || ending === 'together';
  const shown = ended ? [] : (PROPS[now.card] ?? []);
  const sign = route && canShow(route) ? route : 'BUS';
  return {
    place: scene.place,
    rider,
    mood: ended ? (ending ? ENDED[ending] : 'grin') : last ? last.mood : (RESTING[now.card] ?? 'smile'),
    you: together ? you : null,
    // From the other side it is the place beside you that opens, so theirs stays taken until they cross to you.
    taken: first && !together && (at === 0 || (seat === 'sat' && at <= 1)),
    sign: ending === 'missed' || ending === 'loop' ? 'LAST' : !ended && now.card === 'ride-last' ? '10' : sign,
    leaning: now.card === 'ride-turn' && !after && !ended,
    headphones: now.card !== 'ride-music' || seat !== 'on' ? null : did('ride-music') === 'talk' ? 'neck' : 'ears',
    props: [
      ...shown,
      ...(now.card === 'ride-music' && did('ride-music') !== 'talk' ? (['song'] as const) : []),
      ...(now.card === 'ride-drop' && !after && !ended ? ([seat === 'on' ? 'glove-yours' : 'glove-theirs'] as const) : []),
      ...(ending === 'number' ? (['phone-number'] as const) : []),
      ...(ending === 'official' ? (['heart'] as const) : []),
    ],
    ending,
  };
}

// ---- Drawing. Everything is whole cells, with ink round each thing and its shadow down and to the right. ----

interface At {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly fill: string;
}
const Box = ({ x, y, w, h, fill }: At): ReactElement => <rect x={x} y={y} width={w} height={h} fill={fill} />;
/** A filled box with one cell of ink round it and its corners left off. */
const Inked = ({ x, y, w, h, fill }: At): ReactElement => (
  <>
    <path d={`M${x} ${y - 1}H${x + w}V${y}H${x + w + 1}V${y + h}H${x + w}V${y + h + 1}H${x}V${y + h}H${x - 1}V${y}H${x}Z`} fill={INK} />
    <Box x={x} y={y} w={w} h={h} fill={fill} />
  </>
);
/** A small picture from rows of letters. */
function Dots({ x, y, rows, fills }: { readonly x: number; readonly y: number; readonly rows: readonly string[]; readonly fills: Readonly<Record<string, string>> }): ReactElement {
  const d: Record<string, string> = {};
  rows.forEach((row, v) => {
    for (const run of row.matchAll(/([^.])\1*/g)) d[run[1]!] = `${d[run[1]!] ?? ''}M${x + run.index} ${y + v}h${run[0].length}v1h-${run[0].length}z`;
  });
  return (
    <>
      {Object.entries(d).map(([k, path]) => (
        <path key={k} d={path} fill={fills[k] ?? INK} />
      ))}
    </>
  );
}

/** A lit sign: the letters of the bus's own sign (ride-scene.tsx), a lamp to a cell. */
function Sign({ x, y = 1, text, lamp = LAMP }: { readonly x: number; readonly y?: number; readonly text: string; readonly lamp?: string }): ReactElement {
  const w = text.length * 6 - 1;
  const left = Math.round(x - w / 2);
  return (
    <g data-sign={text}>
      <Inked x={left - 4} y={y} w={w + 8} h={9} fill={INK} />
      {[...text].map((letter, i) => (
        <Dots key={i} x={left + i * 6} y={y + 1} rows={(LETTERS[letter] ?? '').replaceAll('0', '.').split(' ')} fills={{ 1: lamp }} />
      ))}
    </g>
  );
}

/** One stretch of campus, 84 cells wide: it is laid end to end, and slides by outside a bus. */
const TURN = 84;
const BLOCKS = [[0, 14, 18], [18, 20, 12], [40, 10, 20], [50, 16, 10], [68, 18, 16]] as const;
const Campus = ({ air, times = 2 }: { readonly air: Air; readonly times?: number }): ReactElement => (
  <>
    {Array.from({ length: times }, (_, n) => (
      <g key={n} transform={`translate(${n * TURN} 0)`}>
        {BLOCKS.map(([x, h, w]) => (
          <g key={x}>
            <Box x={x} y={38 - h} w={w} h={h} fill={air.halls} />
            {Array.from({ length: Math.floor((w - 3) / 4) * Math.floor((h - 3) / 4) }, (_w, i) => {
              const across = Math.floor((w - 3) / 4);
              return (i * 7 + x) % 3 === 0 ? <Box key={i} x={x + 2 + (i % across) * 4} y={38 - h + 2 + Math.floor(i / across) * 4} w={2} h={2} fill={LIT} /> : null;
            })}
          </g>
        ))}
      </g>
    ))}
  </>
);

const Sky = ({ x, y, w, h, air }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly air: Air }): ReactElement => (
  <>
    {air.sky.map((fill, i) => (
      <Box key={fill} x={x} y={y + Math.round((h * i) / 3)} w={w} h={Math.ceil(h / 3) + 1} fill={fill} />
    ))}
  </>
);
const MOON = ['..mmm.', '.mmm..', 'mmm...', 'mmm...', 'mmmm.m', '.mmmmm', '..mmm.'];
const Stars = ({ at }: { readonly at: readonly (readonly [number, number])[] }): ReactElement => (
  <>
    {at.map(([x, y]) => (
      <Box key={`${x}|${y}`} x={x} y={y} w={1} h={1} fill={PAPER} />
    ))}
  </>
);

/** A window in a wall, with the outdoors in it, cut to its frame. */
const Pane = ({ x, y, w, h, air, drop = 0, children }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly air: Air; readonly drop?: number; readonly children?: ReactNode }): ReactElement => (
  <>
    <Inked x={x} y={y} w={w} h={h} fill={air.sky[0]} />
    <svg x={x} y={y} width={w} height={h} viewBox={`${x} ${y} ${w} ${h}`}>
      <Sky x={x} y={y} w={w} h={h} air={air} />
      <g transform={`translate(0 ${drop})`}>
        <Campus air={air} />
      </g>
      {children}
    </svg>
  </>
);

const Seat = ({ x, color = RED, deep = RED_DEEP, back = 17 }: { readonly x: number; readonly color?: string; readonly deep?: string; readonly back?: number }): ReactElement => (
  <>
    <Inked x={x - 16} y={SEAT_TOP - back} w={32} h={back + 1} fill={color} />
    <Box x={x + 13} y={SEAT_TOP - back} w={3} h={back + 1} fill={deep} />
    <Inked x={x - 17} y={SEAT_TOP + 1} w={34} h={5} fill={deep} />
  </>
);
const Ground = ({ y, fill, line }: { readonly y: number; readonly fill: string; readonly line: string }): ReactElement => (
  <>
    <Box x={0} y={y} w={SCENE.w} h={SCENE.h - y} fill={fill} />
    <Box x={0} y={y} w={SCENE.w} h={1} fill={line} />
  </>
);

const GLOVE = ['.kkkk...', 'kpqpqk..', 'kpqpqkkk', 'kppppkpk', 'kpppppk.', '.kpppk..', '.krrrk..', '.kkkkk..'];
const NOTE = ['.kkkk', '.k..k', '.k..k', 'kk.kk', 'kk.kk'];
const HEART = ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'];
const RING = ['k...k', '.k.k.', '.....'];
const FRIES = ['..y.y.y..', '.yyyyyyy.', '.yyyyyyy.', 'krrrrrrrk', 'krrrrrrrk', '.krrrrrk.', '.kkkkkkk.'];
const PLATE = ['....bbbbbb....', '..bbbbbbbbbb..', 'kwwwwwwwwwwwwk', '.kwwwwwwwwwwk.', '..kkkkkkkkkk..'];
const CUP = ['kkkkkk', 'kwwwwkk', 'kwwwwk.k', 'kwwwwkk', 'kwwwwk', '.kkkk.'];
const SHAKE = ['...k....', '..kk....', '.ppppp..', 'kpppppk.', 'kwwwwwk.', '.kwwwk..', '.kwwwk..', '.kkkkk..'];
const LAPTOP = ['.kkkkkkkkkkkkkkkk.', '.kggggggggggggggk.', '.kggggggggggggggk.', '.kgggggwwwwgggggk.', '.kgggggwwwwgggggk.', '.kggggggggggggggk.', '.kggggggggggggggk.', '.kkkkkkkkkkkkkkkk.', 'kggggggggggggggggk', 'kkkkkkkkkkkkkkkkkk'];
const PAGE = ['kkkkkkkkkkkk', 'kwwwwwwwwwwk', 'kwllllllwwwk', 'kwwwwwwwwwwk', 'kwlllllllwwk', 'kwwwwwwwrwwk', 'kwwwwwwrrrwk', 'kkkkkkkkkkkk'];
const BOOK = ['.kkkkkkkkkkkkkkkk.', 'kwwwwwwwkkwwwwwwwk', 'kwllllwwkkwwllllwk', 'kwwwwwwwkkwwwwwwwk', 'kwlllwwwkkwlllllwk', 'kwwwwwwwkkwwwwwwwk', 'kkkkkkkkkkkkkkkkkk'];
const BOWL = ['...s..s...', '..s..s....', 'kkkkkkkkkk', 'kooooooook', 'kwwwwwwwwk', '.kwwwwwwk.', '..kkkkkk..'];
const BOX = ['...www...', '..wwwww..', 'kkkkkkkkk', 'kbbbbbbbk', 'kbbwwwbbk', 'kbbbbbbbk', 'kkkkkkkkk'];
const HOODIE = ['....kkkkkk....', '..kkhhhhhhkk..', '.khhhjjjjhhhk.', 'khhhhhjjhhhhhk', 'khkhhhhhhhhkhk', 'khkhhhhhhhhkhk', 'khkhhjjjjhhkhk', 'kkkhhjjjjhhkkk', '..khhhhhhhhk..', '..kkkkkkkkkk..'];
const ASK = ['...kkkkkkkk...', '..kwwwwwwwwk..', '.kwwwwwwwwwwk.', 'kwwwwkkkkwwwwk', 'kwwwk....kwwwk', 'kwwwk....kwwwk', '.kkk.....kwwwk', '........kwwwwk', '......kkwwwwk.', '.....kwwwwwk..', '....kwwwwkk...', '....kwwwk.....', '....kwwwk.....', '....kkkkk.....', '....kkkkk.....', '....kwwwk.....', '....kwwwk.....', '....kwwwk.....', '....kkkkk.....'];
const ZED = ['kkkk', '..k.', '.k..', 'kkkk'];
const FILLS = { y: LAMP, r: RED, b: '#3ba7ff', w: PAPER, p: '#ff9ab8', g: '#9194a6', l: '#b9a9c4', o: '#ff9a3c', s: PAPER, h: '#2f7d5c', j: '#21593f', m: '#fff1c4' } as const;

/** A phone held up in front of you, with their number on it. */
const HandPhone = ({ x }: { readonly x: number }): ReactElement => (
  <g>
    <Inked x={x} y={42} w={16} h={24} fill={NAVY} />
    <Box x={x + 2} y={44} w={12} h={20} fill={PAPER} />
    <Dots x={x + 5} y={49} rows={HEART} fills={FILLS} />
    <Dots x={x + 6} y={37} rows={RING} fills={{}} />
  </g>
);

/** The two people, as the place has them. */
const Them = ({ scene, pose, y = FACE, x = THEM, over = {} }: { readonly scene: Scene; readonly pose: character.Pose; readonly y?: number; readonly x?: number; readonly over?: Over }): ReactElement => (
  <Person look={scene.rider} x={x} y={y} r={12} over={{ ...MOODS[scene.mood], ...over }} pose={pose} />
);
const You = ({ scene, pose, y = FACE, x = BESIDE, over = {} }: { readonly scene: Scene; readonly pose: character.Pose; readonly y?: number; readonly x?: number; readonly over?: Over }): ReactElement | null => (scene.you ? <Person look={scene.you} x={x} y={y} r={12} over={{ ...YOURS[scene.mood], ...over }} pose={pose} /> : null);
const laughing = (scene: Scene, otherwise: character.Pose): character.Pose => (scene.mood === 'laugh' ? 'laugh' : otherwise);

/** Inside the bus: in the afternoon on the first day, at night on the last. */
function Bus({ scene, night = false }: { readonly scene: Scene; readonly night?: boolean }): ReactElement {
  const { w, h } = SCENE;
  const air = night ? NIGHT : DUSK;
  const dark = night && scene.ending === 'loop';
  const wall = dark ? '#4a4468' : night ? '#e7cfd0' : WALL;
  const over: Over = scene.headphones === 'ears' ? { hat: 14, hatColor: 8 } : scene.headphones === 'neck' ? { neck: 8, neckColor: 8 } : {};
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill={wall} />
      <Inked x={4} y={13} w={w - 8} h={26} fill={air.sky[0]} />
      <svg x={4} y={13} width={w - 8} height={26} viewBox={`4 13 ${w - 8} 26`}>
        <Sky x={0} y={13} w={w} h={26} air={air} />
        {night ? <Stars at={[[30, 16], [61, 19], [94, 15], [99, 21], [136, 17]]} /> : null}
        <g className="vr-outside" data-still={dark ? '' : undefined}>
          <Campus air={air} times={4} />
        </g>
      </svg>
      {[20, 132].map((x) => (
        <Box key={x} x={x} y={12} w={3} h={28} fill={INK} />
      ))}
      <Box x={0} y={42} w={w} h={2} fill={dark ? '#3a3556' : night ? '#c9a6b4' : WALL_DEEP} />
      <Ground y={SEAT_TOP + 4} fill={FLOOR} line={FLOOR_LIGHT} />
      {[THEM - 38, THEM, BESIDE, BESIDE + 38].map((x) => (
        <Seat key={x} x={x} />
      ))}
      {scene.props.includes('nobody') ? <Dots x={THEM - 7} y={21} rows={ASK} fills={FILLS} /> : <Them scene={scene} pose={laughing(scene, 'sit')} over={over} />}
      {scene.you ? <You scene={scene} pose="sit" over={scene.ending ? { eyes: 5, mouth: 4 } : {}} /> : scene.taken ? <Person look={PASSENGER} x={BESIDE} y={FACE} r={12} pose="sit" /> : null}
      {/* The pole stands between the seats, nearer than both. */}
      <Inked x={MIDDLE - 1} y={-2} w={2} h={h + 4} fill={LAMP} />
      <Sign x={cameraOf(scene)} text={scene.sign} />
    </>
  );
}

/** Off the bus: the pavement, and the bus behind, or going. */
function Outside({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  return (
    <>
      <Sky x={0} y={0} w={w} h={45} air={DUSK} />
      <g transform="translate(0 6)">
        <Campus air={DUSK} />
      </g>
      <Box x={0} y={44} w={w} h={h - 44} fill={FLOOR} />
      <Box x={0} y={56} w={w} h={1} fill={FLOOR_LIGHT} />
      {scene.ending === 'wave' ? (
        <>
          <Inked x={10} y={2} w={w - 20} h={54} fill={RED} />
          <Box x={10} y={48} w={w - 20} h={3} fill={RED_DEEP} />
          <Inked x={THEM - 24} y={8} w={48} h={34} fill={DUSK.sky[2]} />
          <svg x={THEM - 24} y={8} width={48} height={34} viewBox={`${THEM - 24} 8 48 34`}>
            <Them scene={scene} pose="cheer" />
          </svg>
          {[THEM - 58, THEM + 34].map((x) => (
            <Inked key={x} x={x} y={8} w={24} h={34} fill={DUSK.sky[1]} />
          ))}
          {[THEM - 42, THEM + 42].map((x) => (
            <Inked key={x} x={x - 6} y={51} w={12} h={10} fill={NAVY} />
          ))}
        </>
      ) : (
        <>
          <Inked x={-4} y={10} w={56} h={40} fill={RED} />
          <Box x={-4} y={42} w={56} h={3} fill={RED_DEEP} />
          <Inked x={4} y={16} w={16} h={16} fill={DUSK.sky[2]} />
          <Inked x={28} y={16} w={18} h={16} fill={DUSK.sky[2]} />
          <Inked x={16} y={46} w={12} h={9} fill={NAVY} />
          <Them scene={scene} pose="stand" y={STANDING} x={THEM + 4} />
          <You scene={scene} pose="stand" y={STANDING} x={BESIDE - 4} over={{ eyes: 5, mouth: 4 }} />
        </>
      )}
    </>
  );
}

/** A bed, seen from its side, wide enough for the two of them. */
const Bed = ({ x, w, cover, deep }: { readonly x: number; readonly w: number; readonly cover: string; readonly deep: string }): ReactElement => (
  <>
    <Inked x={x - 3} y={SEAT_TOP - 16} w={4} h={28} fill={WOOD} />
    <Inked x={x} y={SEAT_TOP} w={w} h={9} fill={cover} />
    <Box x={x} y={SEAT_TOP + 6} w={w} h={3} fill={deep} />
    <Inked x={x + 2} y={SEAT_TOP - 5} w={16} h={6} fill={PAPER} />
  </>
);

/** Two rooms at once, one each side of the wall between them: theirs is warm, yours is blue. */
function Apart({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  return (
    <>
      <Box x={0} y={0} w={MIDDLE} h={h} fill="#8c4a63" />
      <Box x={MIDDLE} y={0} w={w - MIDDLE} h={h} fill="#3b4b86" />
      <Box x={0} y={58} w={MIDDLE} h={6} fill="#5c2d47" />
      <Box x={MIDDLE} y={58} w={w - MIDDLE} h={6} fill="#26305e" />
      <Pane x={30} y={6} w={24} h={22} air={NIGHT} drop={2}>
        <Dots x={42} y={8} rows={MOON} fills={FILLS} />
      </Pane>
      <Pane x={136} y={6} w={24} h={22} air={NIGHT} drop={2}>
        <Stars at={[[141, 9], [150, 11], [155, 8]]} />
      </Pane>
      {/* Their lamp, and your band's poster. */}
      <Inked x={60} y={8} w={9} h={6} fill={LAMP} />
      <Box x={64} y={15} w={1} h={14} fill={INK} />
      <Inked x={124} y={8} w={9} h={13} fill="#ff6b8a" />
      <Dots x={126} y={12} rows={NOTE} fills={{}} />
      <Bed x={28} w={MIDDLE - 30} cover="#ff9a6b" deep="#d9693f" />
      <Bed x={MIDDLE + 4} w={w - MIDDLE} cover="#6fb7ff" deep="#3f86d6" />
      <Them scene={scene} pose="play" />
      <You scene={scene} pose="play" />
      <Box x={MIDDLE - 1} y={0} w={3} h={h} fill={INK} />
    </>
  );
}

/** A table in front of the two of them, and what is on it. */
const Table = ({ top, deep, children }: { readonly top: string; readonly deep: string; readonly children?: ReactNode }): ReactElement => (
  <>
    <Inked x={THEM - 22} y={53} w={BESIDE - THEM + 44} h={4} fill={top} />
    <Box x={THEM - 22} y={56} w={BESIDE - THEM + 44} h={1} fill={deep} />
    <Inked x={MIDDLE - 3} y={58} w={6} h={8} fill={deep} />
    {children}
  </>
);

function Lunch({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  const has = (p: Prop): boolean => scene.props.includes(p);
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill="#ffe3b0" />
      <Box x={0} y={40} w={w} h={12} fill="#e8894a" />
      <Ground y={52} fill="#a8553a" line="#c76c4a" />
      <Pane x={8} y={8} w={44} h={26} air={DAY} drop={-4} />
      <Pane x={62} y={8} w={66} h={26} air={DAY} drop={-4} />
      <Pane x={138} y={8} w={44} h={26} air={DAY} drop={-4} />
      {[57, 133].map((x) => (
        <g key={x}>
          <Box x={x} y={0} w={1} h={8} fill={INK} />
          <Inked x={x - 4} y={8} w={9} h={4} fill={RED} />
        </g>
      ))}
      <Seat x={THEM} color={WOOD} deep={WOOD_DEEP} back={8} />
      <Seat x={BESIDE} color={WOOD} deep={WOOD_DEEP} back={8} />
      {has('roommate') ? <Person look={ROOMMATE} x={42} y={FACE + 1} r={12} over={{ mouth: 4 }} pose="stand" /> : null}
      <Them scene={scene} pose={laughing(scene, 'sit')} />
      <You scene={scene} pose="sit" />
      <Table top={PAPER} deep="#d8c3b4">
        {has('fries') ? (
          <Dots x={MIDDLE - 4} y={46} rows={FRIES} fills={FILLS} />
        ) : (
          <>
            <Dots x={THEM + 2} y={49} rows={PLATE} fills={{ ...FILLS, b: '#58b368' }} />
            <Dots x={BESIDE - 14} y={49} rows={PLATE} fills={{ ...FILLS, b: '#e8a33c' }} />
          </>
        )}
        <Dots x={THEM - 18} y={47} rows={CUP} fills={FILLS} />
      </Table>
    </>
  );
}

/** A shelf of books: every one its own width, height and color. */
const SPINES = [[3, 9, '#e8112d'], [2, 8, '#ffc23d'], [4, 10, '#3ba7ff'], [3, 7, '#fff6f0'], [2, 10, '#58b368'], [3, 8, '#ff9ab8'], [4, 9, '#7a5cff'], [2, 7, '#ff9a3c']] as const;
function Shelf({ x, y, w, from }: { readonly x: number; readonly y: number; readonly w: number; readonly from: number }): ReactElement {
  const books: ReactElement[] = [];
  for (let at = x + 1, i = from; ; i += 1) {
    const [wide, tall, fill] = SPINES[(i * 5) % SPINES.length]!;
    if (at + wide > x + w) break;
    // A gap now and then, where one is out.
    if (i % 6 !== 4) books.push(<Box key={i} x={at} y={y + 12 - tall} w={wide} h={tall} fill={fill} />);
    at += wide + 1;
  }
  return (
    <>
      <Box x={x} y={y} w={w} h={12} fill="#3d2130" />
      {books}
      <Box x={x - 1} y={y + 12} w={w + 2} h={2} fill={WOOD} />
    </>
  );
}

function Library({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  const has = (p: Prop): boolean => scene.props.includes(p);
  const asleep = has('asleep');
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill="#5a2f3f" />
      <Ground y={52} fill="#3a2433" line="#4d3145" />
      {[4, 126].map((x, i) => (
        <g key={x}>
          <Inked x={x} y={2} w={44} h={46} fill={WOOD_DEEP} />
          {[3, 18, 33].map((y, row) => (
            <Shelf key={y} x={x + 2} y={y} w={40} from={i * 3 + row * 2} />
          ))}
        </g>
      ))}
      <Pane x={56} y={4} w={62} h={32} air={NIGHT} drop={0}>
        <Dots x={92} y={7} rows={MOON} fills={FILLS} />
        <Stars at={[[62, 8], [71, 13], [84, 7], [109, 11]]} />
      </Pane>
      <Box x={86} y={3} w={2} h={34} fill={INK} />
      <Seat x={THEM} color="#58734f" deep="#3c5138" back={10} />
      <Seat x={BESIDE} color="#58734f" deep="#3c5138" back={10} />
      <Them scene={scene} pose={laughing(scene, 'sit')} over={asleep && scene.mood === 'smile' ? { eyes: 5 } : {}} />
      <You scene={scene} pose="sit" />
      <Table top={WOOD} deep={WOOD_DEEP}>
        {has('note') ? <Dots x={MIDDLE - 6} y={44} rows={PAGE} fills={FILLS} /> : <Dots x={BESIDE - 6} y={43} rows={LAPTOP} fills={FILLS} />}
        {has('note') ? null : <Dots x={THEM - 12} y={46} rows={BOOK} fills={FILLS} />}
        {/* The green lamp of every reading room. */}
        {has('note') ? null : (
          <>
            <Inked x={MIDDLE - 5} y={38} w={11} h={4} fill="#3ddc84" />
            <Box x={MIDDLE} y={43} w={1} h={9} fill={LAMP} />
            <Box x={MIDDLE - 3} y={51} w={7} h={2} fill={LAMP} />
          </>
        )}
      </Table>
      {asleep ? <Dots x={THEM + 15} y={8} rows={ZED} fills={{ k: PAPER }} /> : null}
    </>
  );
}

function Diner({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  const has = (p: Prop): boolean => scene.props.includes(p);
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill="#39c0b3" />
      <Box x={0} y={38} w={w} h={14} fill={PAPER} />
      <Box x={0} y={38} w={w} h={2} fill={RED} />
      <Ground y={52} fill="#2b2f4a" line="#454b70" />
      <Pane x={8} y={12} w={152} h={22} air={NIGHT} drop={-2}>
        <Stars at={[[20, 15], [48, 17], [90, 14], [121, 18], [150, 15]]} />
      </Pane>
      <Sign x={MIDDLE} text="DINER" lamp="#ff6b8a" />
      <Seat x={THEM} back={24} />
      <Seat x={BESIDE} back={24} />
      <Them scene={scene} pose={laughing(scene, 'sit')} />
      <You scene={scene} pose="sit" />
      <Table top="#ffd9e3" deep="#ff9ab8">
        {has('menu') ? <Dots x={THEM - 9} y={44} rows={BOOK} fills={{ ...FILLS, w: '#ffe08a', l: RED }} /> : <Dots x={THEM + 2} y={49} rows={PLATE} fills={{ ...FILLS, b: '#e8a33c' }} />}
        {has('bill') ? <Dots x={MIDDLE - 2} y={44} rows={PAGE} fills={{ ...FILLS, r: '#58b368' }} /> : null}
        {has('menu') || has('bill') ? null : <Dots x={BESIDE - 14} y={49} rows={PLATE} fills={{ ...FILLS, b: '#e8a33c' }} />}
        <Dots x={BESIDE + 6} y={45} rows={SHAKE} fills={FILLS} />
      </Table>
    </>
  );
}

/** A dorm room, by day or by night: a bed, a window, a desk, and the other half that is somebody else's. */
function Dorm({ scene, night }: { readonly scene: Scene; readonly night: boolean }): ReactElement {
  const { w, h } = SCENE;
  const has = (p: Prop): boolean => scene.props.includes(p);
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill={night ? '#54498a' : '#ffd0a8'} />
      <Ground y={56} fill={night ? '#332c5c' : '#c98a5b'} line={night ? '#463d78' : '#e0a674'} />
      <Pane x={82} y={4} w={30} h={24} air={night ? NIGHT : DAY} drop={-2}>
        {night ? <Dots x={100} y={6} rows={MOON} fills={FILLS} /> : null}
      </Pane>
      <Box x={96} y={3} w={2} h={26} fill={INK} />
      {/* The desk: a lamp, and whatever is lying on it. */}
      <Inked x={136} y={42} w={36} h={4} fill={WOOD} />
      <Inked x={140} y={47} w={5} h={12} fill={WOOD_DEEP} />
      <Inked x={150} y={25} w={10} h={6} fill={night ? LAMP : RED} />
      <Box x={155} y={32} w={1} h={9} fill={INK} />
      {/* Two posters: a planet and a tune. */}
      <Inked x={121} y={6} w={12} h={15} fill="#ff6b8a" />
      <Dots x={124} y={11} rows={NOTE} fills={{}} />
      <Inked x={61} y={6} w={12} h={15} fill="#3ddc84" />
      <Inked x={65} y={11} w={4} h={4} fill={LAMP} />
      {/* The roommate's bed, and the roommate when they are in it. */}
      <Inked x={4} y={43} w={44} h={12} fill="#58b368" />
      <Box x={4} y={51} w={44} h={4} fill="#3c8a4d" />
      <Inked x={32} y={37} w={14} h={7} fill={PAPER} />
      {has('snoring') ? (
        <>
          <svg x={28} y={22} width={24} height={23} viewBox="28 22 24 23">
            <Person look={ROOMMATE} x={40} y={38} r={12} over={{ eyes: 5, glasses: 0 }} />
          </svg>
          <Inked x={4} y={44} w={44} h={11} fill="#58b368" />
          <Dots x={53} y={25} rows={ZED} fills={{ k: PAPER }} />
          <Dots x={58} y={18} rows={ZED} fills={{ k: PAPER }} />
        </>
      ) : null}
      {has('roommate') ? <Person look={ROOMMATE} x={42} y={STANDING} r={12} pose="stand" /> : null}
      <Bed x={54} w={80} cover={night ? '#ff8fb1' : '#6fb7ff'} deep={night ? '#c2587a' : '#3f86d6'} />
      <Them scene={scene} pose={laughing(scene, 'sit')} />
      <You scene={scene} pose="sit" />
      {has('notebook') ? <Dots x={MIDDLE - 9} y={46} rows={BOOK} fills={FILLS} /> : null}
      {has('hoodie') ? <Dots x={MIDDLE - 7} y={43} rows={HOODIE} fills={FILLS} /> : null}
      {has('soup') ? <Dots x={MIDDLE - 5} y={45} rows={BOWL} fills={FILLS} /> : null}
      {has('laptop') ? <Dots x={MIDDLE - 9} y={43} rows={LAPTOP} fills={{ ...FILLS, g: NAVY }} /> : null}
      {has('tissues') ? <Dots x={MIDDLE - 4} y={45} rows={BOX} fills={FILLS} /> : null}
      {has('tears') ? (
        <>
          <Box x={THEM - 7} y={FACE + 3} w={2} h={4} fill="#6fd0ff" />
          <Box x={THEM + 5} y={FACE + 4} w={2} h={3} fill="#6fd0ff" />
        </>
      ) : null}
    </>
  );
}

/** Where the drops are: a handful, far apart, each falling from its own place. */
const DROPS = [[8, 4], [22, 30], [35, 12], [49, 40], [57, 6], [64, 24], [95, 2], [93, 26], [128, 10], [134, 34], [141, 20], [150, 5], [158, 42], [163, 16]] as const;
const CANOPY = ['..........kkkkkkkk..........', '......kkkkrrrrrrrrkkkk......', '...kkkrrrrrrddddrrrrrrkkk...', '..krrrrrrrrddddddrrrrrrrrk..', '.krrrrrrrrrddddddrrrrrrrrrk.', 'krrrrrrrrrrddddddrrrrrrrrrrk', 'kkk..kkkkk...kk...kkkkk..kkk'];
function Stop({ scene }: { readonly scene: Scene }): ReactElement {
  const { w } = SCENE;
  const has = (p: Prop): boolean => scene.props.includes(p);
  const under = has('umbrella');
  const air = has('dry') ? DUSK : WET;
  const [them, you] = has('kiss') ? [THEM + 5, BESIDE - 5] : under ? [THEM + 3, BESIDE - 3] : [THEM, BESIDE];
  return (
    <>
      <Sky x={0} y={0} w={w} h={50} air={air} />
      <g transform="translate(0 10)">
        <Campus air={air} />
      </g>
      <Ground y={48} fill="#39425f" line="#5b668a" />
      {/* Puddles hold a little of the sky. */}
      <Box x={18} y={58} w={22} h={2} fill="#8f9fb8" />
      <Box x={120} y={60} w={26} h={2} fill="#8f9fb8" />
      {has('bus-here') ? (
        <g className="vr-bob">
          <Inked x={4} y={8} w={w - 8} h={44} fill={RED} />
          <Box x={4} y={46} w={w - 8} h={3} fill={RED_DEEP} />
          {[10, 36, 62, 102, 128].map((x) => (
            <Inked key={x} x={x} y={18} w={20} h={18} fill={LIT} />
          ))}
          <Inked x={88} y={18} w={10} h={33} fill={LIT} />
          <Sign x={24} y={8} text={scene.sign} />
          {[24, 140].map((x) => (
            <Inked key={x} x={x} y={48} w={11} h={9} fill={NAVY} />
          ))}
        </g>
      ) : (
        <>
          {/* The shelter, glass under a roof, until they are out in it with an umbrella; and the post with the route on it. */}
          {under ? null : (
            <>
              <Inked x={46} y={10} w={98} h={38} fill="#a9bcd6" />
              <Box x={94} y={10} w={2} h={38} fill={INK} />
              <Inked x={40} y={5} w={110} h={5} fill={RED} />
            </>
          )}
          <Box x={28} y={14} w={2} h={38} fill={INK} />
          <Sign x={29} y={10} text={scene.sign} />
        </>
      )}
      <Them scene={scene} pose={laughing(scene, 'stand')} y={STANDING} x={them} />
      <You scene={scene} pose="stand" y={STANDING} x={you} />
      {under ? (
        <>
          <Box x={MIDDLE} y={11} w={1} h={32} fill={INK} />
          <g transform={`translate(${MIDDLE - 28} 1) scale(2 1.5)`}>
            <Dots x={0} y={1} rows={CANOPY} fills={{ r: LAMP, d: '#e09a1f' }} />
          </g>
        </>
      ) : null}
      {has('dry') ? null : (
        <g className="vr-rain">
          {DROPS.map(([x, y]) => (
            <Box key={x} x={x} y={y} w={1} h={5} fill="#d6e6fa" />
          ))}
        </g>
      )}
      {has('kiss') ? <Dots x={MIDDLE - 3} y={16} rows={HEART} fills={FILLS} /> : null}
    </>
  );
}

/** The steps of the oldest hall on campus, in the middle of an afternoon. */
function Steps({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  return (
    <>
      <Sky x={0} y={0} w={w} h={40} air={DAY} />
      <Inked x={26} y={6} w={138} h={40} fill="#e6b08a" />
      <Inked x={20} y={2} w={150} h={6} fill={PAPER} />
      <Inked x={84} y={16} w={22} h={30} fill="#7a3b2a" />
      <Box x={95} y={16} w={1} h={30} fill={INK} />
      {[34, 54, 132, 152].map((x) => (
        <g key={x}>
          <Inked x={x} y={9} w={8} h={37} fill={PAPER} />
          <Box x={x + 6} y={9} w={2} h={37} fill="#d8c3b4" />
        </g>
      ))}
      <Inked x={4} y={22} w={12} h={10} fill="#58b368" />
      <Inked x={9} y={33} w={2} h={14} fill={WOOD_DEEP} />
      {[[45, '#f2e2d2'], [52, '#e2cdb9'], [59, '#cfb7a1']].map(([y, fill]) => (
        <Inked key={y} x={-2} y={y as number} w={w + 4} h={7} fill={fill as string} />
      ))}
      <Box x={0} y={h - 1} w={w} h={1} fill={INK} />
      <Them scene={scene} pose={laughing(scene, 'sit')} />
      <You scene={scene} pose="sit" />
    </>
  );
}

/** A dorm hallway late at night: one light, and their door. */
function Hall({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill="#6a6f9a" />
      <Box x={0} y={36} w={w} h={16} fill="#4f5480" />
      <Ground y={52} fill="#383c61" line="#565c8a" />
      {[[6, '#3f7bbf', '211'], [126, '#3f7bbf', '215']].map(([x, fill, no]) => (
        <g key={no}>
          <Inked x={x as number} y={10} w={28} h={42} fill={fill as string} />
          <Inked x={(x as number) + 6} y={15} w={16} h={7} fill={PAPER} />
          <Box x={(x as number) + 23} y={32} w={2} h={3} fill={LAMP} />
        </g>
      ))}
      {/* Theirs is open, and the light is on. */}
      <Inked x={62} y={8} w={30} h={44} fill={LIT} />
      <Box x={62} y={8} w={4} h={44} fill="#e8a33c" />
      <Inked x={MIDDLE + 6} y={0} w={16} h={3} fill={PAPER} />
      <Them scene={scene} pose="stand" y={STANDING} />
      <You scene={scene} pose="stand" y={STANDING} />
    </>
  );
}

const CROWD = [[14, 30, '#3d1d63'], [32, 26, '#4a2475'], [50, 31, '#3d1d63'], [136, 28, '#4a2475'], [154, 31, '#3d1d63']] as const;
function Party({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  if (scene.props.includes('curb')) return <Curb scene={scene} />;
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill="#5d2e91" />
      <Ground y={52} fill="#2c1549" line="#43226b" />
      {/* The lights over the floor, and where they land. */}
      <path d="M60 0H70L60 52H24Z" fill="#8a45c9" />
      <path d="M120 0H130L166 52H130Z" fill="#8a45c9" />
      {CROWD.map(([x, y, fill]) => (
        <g key={x}>
          <Box x={x - 5} y={y} w={10} h={2} fill={fill} />
          <Box x={x - 7} y={y + 2} w={14} h={11} fill={fill} />
          <Box x={x - 6} y={y + 13} w={12} h={30} fill={fill} />
        </g>
      ))}
      <Box x={0} y={3} w={w} h={1} fill={INK} />
      {[8, 26, 44, 62, 80, 98, 116, 134, 152].map((x, i) => (
        <Inked key={x} x={x} y={5} w={3} h={4} fill={[LAMP, '#ff6b8a', '#3ddc84'][i % 3]!} />
      ))}
      <Box x={MIDDLE} y={3} w={1} h={5} fill={INK} />
      <Inked x={MIDDLE - 4} y={8} w={9} h={8} fill={PAPER} />
      <Box x={MIDDLE - 2} y={10} w={2} h={2} fill="#3ba7ff" />
      <Box x={MIDDLE + 2} y={12} w={2} h={2} fill="#ff6b8a" />
      <Them scene={scene} pose={scene.props.includes('song') ? 'cheer' : laughing(scene, 'stand')} y={STANDING} />
      <You scene={scene} pose={scene.props.includes('song') && scene.mood !== 'smile' ? 'cheer' : 'stand'} y={STANDING} />
    </>
  );
}

/** Outside the party, sitting on the curb under a streetlight. */
function Curb({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  return (
    <>
      <Sky x={0} y={0} w={w} h={46} air={NIGHT} />
      <Stars at={[[60, 6], [84, 3], [101, 9], [126, 5]]} />
      <Inked x={4} y={8} w={46} h={44} fill="#5d2e91" />
      <Inked x={10} y={14} w={13} h={12} fill="#ff6b8a" />
      <Inked x={30} y={14} w={13} h={12} fill={LAMP} />
      <Inked x={20} y={34} w={12} h={18} fill={LIT} />
      <Box x={140} y={10} w={2} h={42} fill={INK} />
      <Inked x={130} y={6} w={14} h={5} fill={LIT} />
      <Inked x={-2} y={SEAT_TOP} w={w + 4} h={6} fill="#9194a6" />
      <Box x={0} y={SEAT_TOP + 7} w={w} h={h - SEAT_TOP} fill="#2b2f4a" />
      <Them scene={scene} pose={laughing(scene, 'sit')} />
      <You scene={scene} pose="sit" />
    </>
  );
}

/** Up on the roof as the sun goes: the whole campus is below you. */
function Roof({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  return (
    <>
      <Sky x={0} y={0} w={w} h={50} air={SUNSET} />
      <Box x={MIDDLE - 9} y={21} w={18} h={20} fill={LIT} />
      <Box x={MIDDLE - 7} y={19} w={14} h={2} fill={LIT} />
      <g transform="translate(0 10)">
        <Campus air={SUNSET} />
      </g>
      {/* The water tower, over everything. */}
      <Inked x={140} y={10} w={18} h={13} fill={RED} />
      <Inked x={143} y={6} w={12} h={4} fill={RED_DEEP} />
      <Box x={143} y={24} w={2} h={24} fill={INK} />
      <Box x={153} y={24} w={2} h={24} fill={INK} />
      <Inked x={-2} y={SEAT_TOP} w={w + 4} h={5} fill="#c9764f" />
      <Box x={0} y={SEAT_TOP + 6} w={w} h={h - SEAT_TOP} fill="#8a4636" />
      <Them scene={scene} pose={laughing(scene, 'sit')} />
      <You scene={scene} pose="sit" />
    </>
  );
}

const PLACES: Readonly<Record<valentine.Place, (props: { readonly scene: Scene }) => ReactElement>> = {
  bus: ({ scene }) => (scene.ending === 'together' || scene.ending === 'wave' ? <Outside scene={scene} /> : <Bus scene={scene} />),
  apart: Apart,
  lunch: Lunch,
  library: Library,
  diner: Diner,
  dorm: ({ scene }) => <Dorm scene={scene} night={false} />,
  dormnight: ({ scene }) => <Dorm scene={scene} night />,
  stop: Stop,
  steps: Steps,
  hall: Hall,
  party: Party,
  roof: Roof,
  lastbus: ({ scene }) => <Bus scene={scene} night />,
};

/** What floats over any place: a song, a heart, a glove at somebody's shoe, a number on your phone. */
function Above({ scene }: { readonly scene: Scene }): ReactElement {
  const has = (p: Prop): boolean => scene.props.includes(p);
  return (
    <>
      {has('song') ? (
        <g className="vr-song">
          <Dots x={THEM + 16} y={14} rows={NOTE} fills={{ k: scene.place === 'bus' ? INK : PAPER }} />
          <Dots x={THEM - 22} y={20} rows={NOTE} fills={{ k: scene.place === 'bus' ? INK : PAPER }} />
        </g>
      ) : null}
      {has('heart') ? (
        <g className="vr-bob">
          <g transform={`translate(${MIDDLE - 7} 14) scale(2)`}>
            <Dots x={0} y={0} rows={HEART} fills={FILLS} />
          </g>
        </g>
      ) : null}
      {has('glove-yours') || has('glove-theirs') ? (
        // At your shoe it is nearer, so it is twice the size.
        <g className="vr-bob">
          <g transform={has('glove-theirs') ? `translate(${THEM + 9} 52)` : `translate(${THEM + 14} 47) scale(2)`}>
            <Dots x={0} y={0} rows={GLOVE} fills={{ p: '#3ba7ff', q: '#1f7fd0', r: PAPER }} />
          </g>
        </g>
      ) : null}
      {has('phone-number') ? <HandPhone x={THEM + (scene.you ? 30 : 16)} /> : null}
    </>
  );
}

/** A thing in the picture that can be touched instead of its key: where it is, in cells, and what touching it means. */
export interface Touch {
  readonly means: string;
  readonly at: readonly [x: number, y: number, w: number, h: number];
}
const FACE_AT = [THEM - 14, 12, 28, 30] as const;
const TOUCHES: Readonly<Record<string, Readonly<Partial<Record<valentine.Seat, Touch>>>>> = {
  tempo: { on: { means: 'calm', at: FACE_AT }, sat: { means: 'calm', at: FACE_AT } },
  'ride-seat': { on: { means: 'close', at: [BESIDE - 17, SEAT_TOP - 18, 34, 25] } },
  'ride-music': { on: { means: 'share', at: FACE_AT } },
  'ride-turn': { on: { means: 'hold', at: [MIDDLE - 7, 11, 14, 53] }, sat: { means: 'hold', at: [MIDDLE - 7, 11, 14, 53] } },
  'ride-drop': { on: { means: 'sweet', at: [THEM + 13, 46, 18, 18] }, sat: { means: 'quiet', at: [THEM + 6, 48, 14, 14] } },
};
/** What can be touched in the picture at a moment, if anything. */
export const touchOf = (card: string, seat: valentine.Seat): Touch | null => TOUCHES[card]?.[seat] ?? null;

/** The picture. It is as wide as `SCENE`; the stage shows the part the camera is over (valentine-story.css). */
export function StoryPicture({ scene, touch = null, onTouch }: { readonly scene: Scene; readonly touch?: Touch | null; readonly onTouch?: (means: string) => void }): ReactElement {
  const Place = PLACES[scene.place];
  return (
    <svg className="vr-picture" viewBox={`0 0 ${SCENE.w} ${SCENE.h}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false" data-place={scene.place} data-mood={scene.mood} data-lean={scene.leaning ? '' : undefined}>
      <Place scene={scene} />
      <Above scene={scene} />
      {/* The same press as its key, for a thumb: the key is what a keyboard and a screen reader have. */}
      {touch && onTouch ? <rect className="vr-touch" x={touch.at[0]} y={touch.at[1]} width={touch.at[2]} height={touch.at[3]} fill="transparent" data-means={touch.means} onClick={() => onTouch(touch.means)} /> : null}
    </svg>
  );
}

/** The picture a match is opened on: the bus at night, and the real person in the seat beside yours. */
export const reunionOf = ({ you, them, route }: { readonly you: string; readonly them: string; readonly route: string | null }): Scene => ({
  place: 'lastbus',
  rider: them,
  mood: 'grin',
  you,
  taken: false,
  sign: route && canShow(route) ? route : 'BUS',
  leaning: false,
  headphones: null,
  props: ['heart'],
  ending: null,
});

/** Before anybody has been picked: you on the bus, and the seat across. */
export const waitingOf = ({ you, route }: { readonly you: string; readonly route: string | null }): Scene => ({ ...reunionOf({ you, them: PASSENGER, route }), place: 'bus', mood: 'look', props: ['nobody'] });

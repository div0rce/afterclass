// apps/web — the picture of the date on the bus (docs/VALENTINE.md §3a): the inside of the campus bus, drawn
// on the characters' own pixels (docs/CHARACTER.md), one cell of the bus to one of theirs. The people across
// from you are made up, like every starting character, and are never a player.
import type { ReactElement } from 'react';
import { character, valentine } from '@quad/core';
import { Person, type Over } from './character';
import { LETTERS, canShow } from './ride-scene';

const INK = character.INK;
const RED = '#e8112d';
const RED_DEEP = '#b00c22';
const LAMP = '#ffc23d';
const WALL = '#f7e6d3';
const WALL_DEEP = '#dcbfa6';
const FLOOR = '#4b3a5c';
const FLOOR_LIGHT = '#5d4a70';
/** The campus going by at the end of a February afternoon. */
const SKY = ['#ff8a6b', '#ffa777', '#ffc98a'] as const;
const HALLS = '#7a3b62';
const HALLS_LIT = '#ffe08a';

/** The whole picture, in cells. A narrow screen shows the middle of it, around `cameraOf`. */
export const SCENE = { w: 168, h: 64 } as const;
/** Where the person across sits, and the seat beside them. */
const THEM = 76;
const BESIDE = 114;
/** How far down a sitting person's face is, so the seat lands on `SEAT_TOP`. */
const FACE = 27;
const SEAT_TOP = FACE - 21 + character.SEAT;

export interface Rider {
  readonly id: string;
  readonly gender: valentine.Gender;
  readonly look: string;
}

const base = character.parse(character.STARTERS[0]!)!;
const person = (id: string, gender: valentine.Gender, over: Over): Rider => ({ id, gender, look: character.encode({ ...base, mouth: 0, earrings: 0, glasses: 0, beard: 0, cheeks: 0, ...over }) });

/** Six adults who do not exist, two for each answer to "who are you into". */
export const CAST: readonly Rider[] = [
  person('waves', 'woman', { skin: 21, hair: 18, hairColor: 1, eyes: 7, brows: 4, mouth: 6, lips: 1, earrings: 2, makeup: 1, build: 1, top: 4, topColor: 1, bottomColor: 11 }),
  person('curtains', 'man', { skin: 9, hair: 34, hairColor: 1, eyes: 2, brows: 2, beard: 1, beardColor: 1, head: 3, build: 3, top: 12, topColor: 11, bottomColor: 1 }),
  person('pixie', 'nonbinary', { skin: 14, hair: 35, hairColor: 0, eyes: 2, brows: 4, mouth: 7, piercing: 2, earrings: 4, build: 0, top: 4, topColor: 8, bottomColor: 1 }),
  person('wolf', 'woman', { skin: 5, hair: 41, hairColor: 0, eyes: 2, brows: 0, mouth: 6, lips: 3, makeup: 1, earrings: 1, build: 1, top: 8, topColor: 3, bottomColor: 1 }),
  person('twists', 'man', { skin: 27, hair: 38, hairColor: 0, eyes: 2, brows: 2, beard: 5, head: 3, earrings: 1, build: 3, top: 10, topColor: 7, bottomColor: 11 }),
  person('locs', 'nonbinary', { skin: 24, hair: 31, hairColor: 2, eyes: 7, brows: 0, mouth: 0, piercing: 1, earrings: 2, build: 1, top: 5, topColor: 5, bottomColor: 1 }),
];

/** Who sits across on a player's nth ride (0 first): the people they said they are into, in turn. */
export function riderFor(into: readonly valentine.Gender[], ride: number): Rider {
  const fits = CAST.filter((c) => into.includes(c.gender));
  const from = fits.length > 0 ? fits : CAST;
  return from[ride % from.length]!;
}

/** The passenger beside them until the seat opens up. */
const PASSENGER = character.encode({ ...base, skin: 11, hair: 36, hairColor: 8, hat: 8, hatColor: 11, glasses: 1, beard: 6, beardColor: 8, eyes: 4, mouth: 2, earrings: 0, top: 4, topColor: 2, bottomColor: 1 });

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

/** What the picture shows. All of it follows from the ride so far (`sceneOf`). */
export interface Scene {
  readonly rider: string;
  readonly mood: valentine.Mood;
  /** The player's own character, once they sit together. */
  readonly you: string | null;
  /** Someone else still has the seat beside them. */
  readonly taken: boolean;
  readonly sign: string;
  /** The bus is standing: nothing goes by outside. */
  readonly stopped: boolean;
  /** The bus is in the turn. */
  readonly leaning: boolean;
  /** Headphones: on their ears or round their neck, and the song in the air when there is one. */
  readonly headphones: 'ears' | 'neck' | null;
  readonly song: boolean;
  /** The glove, by whose shoe it is lying at. */
  readonly glove: 'yours' | 'theirs' | null;
  /** A phone ringing: in their hands, or held up in yours. */
  readonly phone: 'yours' | 'theirs' | 'number' | null;
  readonly ending: valentine.Ending | null;
}

/** The cell the camera is over: them, or the two of you. */
export const cameraOf = (scene: Pick<Scene, 'you' | 'taken' | 'ending'>): number => (scene.ending === 'wave' ? THEM : scene.you || scene.ending ? (THEM + BESIDE) / 2 : THEM + 8);

/**
 * The picture for a ride: the seat it is from, who is across, the moments answered so far and, while the
 * last answer is still being looked at, `after`. One function, so a picture never disagrees with the story.
 */
export function sceneOf(ride: { readonly seat: valentine.Seat; readonly rider: string; readonly you: string; readonly route: string | null; readonly picks: readonly number[]; readonly after: boolean }): Scene {
  const { seat, picks, after } = ride;
  const ended = valentine.endOf(picks);
  const at = after || ended ? picks.length - 1 : picks.length;
  const did = (card: string): string | null => {
    const i = valentine.MOMENTS.findIndex((m) => m.card === card);
    return valentine.MOMENTS[i]?.choices[picks[i] ?? -1]?.means ?? null;
  };
  const now = valentine.MOMENTS[at]!.card;
  const last = valentine.MOMENTS[at]!.choices[picks[at] ?? -1];
  const open = last === undefined;
  const together = did('ride-seat') === 'close' || did('ride-turn') === 'fall' || ended?.ending === 'missed' || ended?.ending === 'together';
  // From the other seat it is the place beside you that opens, so theirs stays taken until they cross to you.
  const taken = !together && (at === 0 || (seat === 'sat' && at <= 1));
  const route = ride.route && canShow(ride.route) ? ride.route : 'BUS';
  return {
    rider: ride.rider,
    mood: ended ? ({ together: 'grin', number: 'smirk', wave: 'smile', missed: 'laugh' } as const)[ended.ending] : last ? last.mood : 'look',
    you: together ? ride.you : null,
    taken,
    sign: ended?.ending === 'missed' ? 'LAST' : ended ? route : now === 'ride-stop' ? 'STOP' : now === 'ride-last' ? '10' : route,
    stopped: !ended && now === 'ride-stop' && open,
    leaning: now === 'ride-turn' && open,
    headphones: now !== 'ride-music' || seat !== 'on' ? null : did('ride-music') === 'talk' ? 'neck' : 'ears',
    song: now === 'ride-music' && did('ride-music') !== 'talk',
    glove: now === 'ride-drop' && open ? (seat === 'on' ? 'yours' : 'theirs') : null,
    phone: ended?.ending === 'number' ? 'number' : now === 'ride-call' && !ended ? (seat === 'on' ? 'theirs' : 'yours') : null,
    ending: ended?.ending ?? null,
  };
}

// ---- Drawing. Everything is whole cells, with ink round each thing and its shadow down and to the right. ----

const Box = ({ x, y, w, h, fill }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: string }): ReactElement => <rect x={x} y={y} width={w} height={h} fill={fill} />;
/** A filled box with one cell of ink round it and its corners left off. */
const Inked = ({ x, y, w, h, fill }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number; readonly fill: string }): ReactElement => (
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

/** The sign over the window: the letters of the bus's own sign (ride-scene.tsx), a lamp to a cell. */
function Sign({ x, text }: { readonly x: number; readonly text: string }): ReactElement {
  const w = text.length * 6 - 1;
  const left = Math.round(x - w / 2);
  return (
    <g data-sign={text}>
      <Inked x={left - 4} y={1} w={w + 8} h={9} fill={INK} />
      {[...text].map((letter, i) => (
        <Dots key={i} x={left + i * 6} y={2} rows={(LETTERS[letter] ?? '').replaceAll('0', '.').split(' ')} fills={{ 1: LAMP }} />
      ))}
    </g>
  );
}

/** One stretch of campus, 84 cells wide: it is laid end to end and slides by. */
const TURN = 84;
const BLOCKS = [[0, 14, 18], [18, 20, 12], [40, 10, 20], [50, 16, 10], [68, 18, 16]] as const;
const Campus = (): ReactElement => (
  <>
    {[0, 1, 2, 3].map((n) => (
      <g key={n} transform={`translate(${n * TURN} 0)`}>
        {BLOCKS.map(([x, h, w]) => (
          <g key={x}>
            <Box x={x} y={38 - h} w={w} h={h} fill={HALLS} />
            {Array.from({ length: Math.floor((w - 3) / 4) * Math.floor((h - 3) / 4) }, (_, i) => {
              const across = Math.floor((w - 3) / 4);
              return (i * 7 + x) % 3 === 0 ? <Box key={i} x={x + 2 + (i % across) * 4} y={38 - h + 2 + Math.floor(i / across) * 4} w={2} h={2} fill={HALLS_LIT} /> : null;
            })}
          </g>
        ))}
      </g>
    ))}
  </>
);

const Sky = ({ x, y, w, h }: { readonly x: number; readonly y: number; readonly w: number; readonly h: number }): ReactElement => (
  <>
    {SKY.map((fill, i) => (
      <Box key={fill} x={x} y={y + Math.round((h * i) / 3)} w={w} h={Math.ceil(h / 3) + 1} fill={fill} />
    ))}
  </>
);

const Bench = ({ x }: { readonly x: number }): ReactElement => (
  <>
    <Inked x={x - 16} y={SEAT_TOP - 17} w={32} h={18} fill={RED} />
    <Box x={x + 13} y={SEAT_TOP - 17} w={3} h={18} fill={RED_DEEP} />
    <Inked x={x - 17} y={SEAT_TOP + 1} w={34} h={5} fill={RED_DEEP} />
  </>
);

const GLOVE = ['.kkkk...', 'kpqpqk..', 'kpqpqkkk', 'kppppkpk', 'kpppppk.', '.kpppk..', '.krrrk..', '.kkkkk..'];
const NOTE = ['.kkkk', '.k..k', '.k..k', 'kk.kk', 'kk.kk'];
const HEART = ['.rr.rr.', 'rrrrrrr', 'rrrrrrr', '.rrrrr.', '..rrr..', '...r...'];
const RING = ['k...k', '.k.k.', '.....'];

/** A phone held up in front of you, with what is on it. */
const HandPhone = ({ x, heart }: { readonly x: number; readonly heart: boolean }): ReactElement => (
  <g className={heart ? undefined : 'vr-ring'}>
    <Inked x={x} y={42} w={16} h={24} fill="#2a2f4f" />
    <Box x={x + 2} y={44} w={12} h={20} fill="#fff6f0" />
    {heart ? <Dots x={x + 5} y={49} rows={HEART} fills={{ r: RED }} /> : <Inked x={x + 5} y={49} w={6} h={6} fill="#3ddc84" />}
    <Dots x={x + 6} y={37} rows={RING} fills={{}} />
  </g>
);

function Inside({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  const over: Over = { ...MOODS[scene.mood], ...(scene.headphones === 'ears' ? { hat: 14, hatColor: 8 } : scene.headphones === 'neck' ? { neck: 8, neckColor: 8 } : {}) };
  const pose = scene.phone === 'theirs' ? 'play' : scene.mood === 'laugh' ? 'laugh' : 'sit';
  return (
    <>
      <Box x={0} y={0} w={w} h={h} fill={WALL} />
      <Inked x={4} y={13} w={w - 8} h={26} fill={SKY[0]} />
      <svg x={4} y={13} width={w - 8} height={26} viewBox={`4 13 ${w - 8} 26`}>
        <Sky x={0} y={13} w={w} h={26} />
        <g className="vr-outside" data-still={scene.stopped ? '' : undefined}>
          <Campus />
        </g>
      </svg>
      {[20, 132].map((x) => (
        <Box key={x} x={x} y={12} w={3} h={28} fill={INK} />
      ))}
      <Box x={0} y={42} w={w} h={2} fill={WALL_DEEP} />
      <Box x={0} y={SEAT_TOP + 4} w={w} h={h - SEAT_TOP} fill={FLOOR} />
      {Array.from({ length: 12 }, (_, i) => (
        <Box key={i} x={4 + i * 14} y={SEAT_TOP + 9} w={6} h={1} fill={FLOOR_LIGHT} />
      ))}
      <Bench x={THEM - 38} />
      <Bench x={THEM} />
      <Bench x={BESIDE} />
      <Bench x={BESIDE + 38} />
      <Person look={scene.rider} x={THEM} y={FACE} r={12} over={over} pose={pose} />
      {scene.you ? <Person look={scene.you} x={BESIDE} y={FACE} r={12} over={scene.mood === 'laugh' || scene.ending ? { eyes: 5, mouth: 4 } : undefined} pose="sit" /> : scene.taken ? <Person look={PASSENGER} x={BESIDE} y={FACE} r={12} pose="sit" /> : null}
      {scene.song ? (
        <g className="vr-song">
          <Dots x={THEM + 16} y={14} rows={NOTE} fills={{}} />
          <Dots x={THEM - 22} y={20} rows={NOTE} fills={{}} />
        </g>
      ) : null}
      {/* The pole stands between the seats, nearer than both. */}
      <Inked x={(THEM + BESIDE) / 2 - 1} y={-2} w={2} h={h + 4} fill={LAMP} />
      <Sign x={cameraOf(scene)} text={scene.sign} />
      {scene.glove ? (
        // At your shoe it is nearer, so it is twice the size.
        <g className="vr-bob">
          <g transform={scene.glove === 'theirs' ? `translate(${THEM + 9} 52)` : `translate(${THEM + 14} 47) scale(2)`}>
            <Dots x={0} y={0} rows={GLOVE} fills={{ p: '#3ba7ff', q: '#1f7fd0', r: '#fff6f0' }} />
          </g>
        </g>
      ) : null}
      {scene.phone === 'theirs' ? <Dots x={THEM - 2} y={2 + FACE + 7} rows={RING} fills={{}} /> : null}
      {scene.phone === 'yours' || scene.phone === 'number' ? <HandPhone x={THEM + (scene.you ? 30 : 16)} heart={scene.phone === 'number'} /> : null}
    </>
  );
}

/** Off the bus: the pavement, and the bus behind, or going. */
function Outside({ scene }: { readonly scene: Scene }): ReactElement {
  const { w, h } = SCENE;
  const wave = scene.ending === 'wave';
  return (
    <>
      <Sky x={0} y={0} w={w} h={45} />
      <g transform="translate(0 6)">
        <Campus />
      </g>
      <Box x={0} y={44} w={w} h={h - 44} fill={FLOOR} />
      <Box x={0} y={56} w={w} h={1} fill={FLOOR_LIGHT} />
      {wave ? (
        <>
          <Inked x={10} y={2} w={w - 20} h={54} fill={RED} />
          <Box x={10} y={48} w={w - 20} h={3} fill={RED_DEEP} />
          <Inked x={THEM - 24} y={8} w={48} h={34} fill={SKY[2]} />
          <svg x={THEM - 24} y={8} width={48} height={34} viewBox={`${THEM - 24} 8 48 34`}>
            <Person look={scene.rider} x={THEM} y={27} r={12} over={MOODS[scene.mood]} pose="cheer" />
          </svg>
          {[THEM - 58, THEM + 34].map((x) => (
            <Inked key={x} x={x} y={8} w={24} h={34} fill={SKY[1]} />
          ))}
          {[THEM - 42, THEM + 42].map((x) => (
            <Inked key={x} x={x - 6} y={51} w={12} h={10} fill="#2a2f4f" />
          ))}
        </>
      ) : (
        <>
          <Inked x={-4} y={10} w={56} h={40} fill={RED} />
          <Box x={-4} y={42} w={56} h={3} fill={RED_DEEP} />
          <Inked x={4} y={16} w={16} h={16} fill={SKY[2]} />
          <Inked x={28} y={16} w={18} h={16} fill={SKY[2]} />
          <Inked x={16} y={46} w={12} h={9} fill="#2a2f4f" />
          <Person look={scene.rider} x={THEM + 4} y={FACE + 2} r={12} over={MOODS[scene.mood]} />
          {scene.you ? <Person look={scene.you} x={BESIDE - 4} y={FACE + 2} r={12} over={{ eyes: 5, mouth: 4 }} /> : null}
        </>
      )}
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
  'ride-turn': { on: { means: 'hold', at: [(THEM + BESIDE) / 2 - 7, 11, 14, 53] }, sat: { means: 'hold', at: [(THEM + BESIDE) / 2 - 7, 11, 14, 53] } },
  'ride-drop': { on: { means: 'sweet', at: [THEM + 13, 46, 18, 18] }, sat: { means: 'quiet', at: [THEM + 6, 48, 14, 14] } },
  'ride-call': { on: { means: 'both', at: [THEM - 10, 35, 20, 16] } },
};
/** What can be touched in the picture at a moment, if anything. */
export const touchOf = (card: string, seat: valentine.Seat): Touch | null => TOUCHES[card]?.[seat] ?? null;

/** The picture. It is as wide as `SCENE`; the stage shows the part the camera is over (valentine-ride.css). */
export function RidePicture({ scene, touch = null, onTouch }: { readonly scene: Scene; readonly touch?: Touch | null; readonly onTouch?: (means: string) => void }): ReactElement {
  const outside = scene.ending === 'together' || scene.ending === 'wave';
  return (
    <svg className="vr-picture" viewBox={`0 0 ${SCENE.w} ${SCENE.h}`} shapeRendering="crispEdges" aria-hidden="true" focusable="false" data-mood={scene.mood} data-lean={scene.leaning ? '' : undefined}>
      {outside ? <Outside scene={scene} /> : <Inside scene={scene} />}
      {/* The same press as its key, for a thumb: the key is what a keyboard and a screen reader have. */}
      {touch && onTouch ? <rect className="vr-touch" x={touch.at[0]} y={touch.at[1]} width={touch.at[2]} height={touch.at[3]} fill="transparent" data-means={touch.means} onClick={() => onTouch(touch.means)} /> : null}
    </svg>
  );
}

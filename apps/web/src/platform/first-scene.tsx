'use client';

// apps/web — where first run happens (docs/FRONTEND.md §9b). Class is out: a street in the daytime and the bus
// pulling in, the back of the bus at sunset with three friends on it and a seat kept for you, and your own dorm room
// at night. Drawn like the ride to a player's room, by scripts/start-art.mjs and scripts/ride-art.mjs; the people are
// the players' own characters. It stays on screen for the whole of first run, and going on to the next place is a
// slide from the right, like every step.
import './first-scene.css';
import { useEffect, useState, type CSSProperties, type ReactElement, type ReactNode } from 'react';
import type { StaticImageData } from 'next/image';
import cabinPhone from './first/cabin-phone.png';
import cabinWide from './first/cabin-wide.png';
import roomPhone from './first/room-phone.png';
import deskPhone from './first/room-phone-desk.png';
import fernPhone from './first/room-phone-fern.png';
import boardPhone from './first/room-phone-whiteboard.png';
import roomWide from './first/room-wide.png';
import deskWide from './first/room-wide-desk.png';
import fernWide from './first/room-wide-fern.png';
import boardWide from './first/room-wide-whiteboard.png';
import stopPhone from './first/stop-phone.png';
import stopWide from './first/stop-wide.png';
import town from './first/town.png';
import { PARTY, PARTY_BEATS, PIECE_KEYS, PLACES, SCRIPT, useBeat, yoursAt, type Act, type Piece, type Place } from './first-beat';
import { Somebody } from './first-people';
import { FRIENDS } from './regulars';
import { RIDE_ART, RIDE_SIZE, signPath } from './ride-scene';

/** A phone's drawing and everybody else's. Which one is up is a question for the window (first-scene.css has the same one). */
interface Art {
  readonly phone: StaticImageData;
  readonly wide: StaticImageData;
}
export const FITS_PHONE = '(max-width: 440px) and (max-height: 956px)';
const STREET: Art = { phone: stopPhone, wide: stopWide };
const BUS: Art = { phone: RIDE_ART.day.phone.right, wide: RIDE_ART.day.wide.right };
const CABIN: Art = { phone: cabinPhone, wide: cabinWide };
const ROOM: Art = { phone: roomPhone, wide: roomWide };
const PIECE_ART: Readonly<Record<Piece, Art>> = {
  desk: { phone: deskPhone, wide: deskWide },
  whiteboard: { phone: boardPhone, wide: boardWide },
  fern: { phone: fernPhone, wide: fernWide },
};
/** Every drawing of the scene, for the test that each is there. */
export const ALL_ART: readonly Art[] = [STREET, BUS, CABIN, ROOM, ...Object.values(PIECE_ART)];

/** Where a piece is in the phone's drawing of the room: x, y, width, height. */
export const PIECE_AT: Readonly<Record<Piece, readonly [number, number, number, number]>> = {
  desk: [3, 448, 179, 140],
  whiteboard: [307, 375, 122, 76],
  fern: [99, 433, 103, 110],
};
export const PIECE_NAME: Readonly<Record<Piece, string>> = { desk: 'Desk', whiteboard: 'Whiteboard', fern: 'Fern' };

// From the middle of the drawing, so a place is the same place in the phone's drawing and the wide one.
type Spot = readonly [number, number];
/** The bench: two friends, the seat that is yours, and the third. */
export const BENCH: readonly [Spot, Spot, Spot] = [[-141, 102], [-51, 103], [137, 106]];
export const YOUR_SEAT: Spot = [43, 104];
/** In your room you stand on the rug, and the three have a cushion each. */
export const CUSHIONS: readonly [Spot, Spot, Spot] = [[-150, 114], [20, 67], [150, 114]];
export const YOUR_RUG: Spot = [0, 177];

/** What the bus says over its windshield on the way home. */
export const HEADSIGN = 'HOME';

const Drawing = ({ art, className = 'fs-art' }: { readonly art: Art; readonly className?: string }): ReactElement => (
  <picture>
    <source media={FITS_PHONE} srcSet={art.phone.src} width={art.phone.width} height={art.phone.height} />
    <img className={className} src={art.wide.src} alt="" width={art.wide.width} height={art.wide.height} draggable={false} />
  </picture>
);

/** The arrow over a place that is still yours to take: it steps up and down on the beat. */
const ARROW = 'M3 0h7v6h3v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1v1h-1v-1h-1v-1h-1v-1h-1v-1h-1v-1h-1v-1h-1v-1h3z';
const Arrow = ({ at: [x, y], up }: { readonly at: Spot; readonly up: boolean }): ReactElement => (
  <svg className="fs-at fs-arrow" style={{ '--x': x - 22, '--y': y - (up ? 8 : 0), '--w': 45, '--h': 48 } as CSSProperties} viewBox="-1 -1 15 16" shapeRendering="crispEdges" focusable="false">
    <path className="fs-arrow-edge" d={ARROW} />
    <path className="fs-arrow-face" d={ARROW} />
  </svg>
);

/** A laugh, spelled out beside whoever is laughing. */
const Ha = ({ at: [x, y], beat, tilt }: { readonly at: Spot; readonly beat: number; readonly tilt: number }): ReactElement => (
  <span className="fs-at fs-ha" style={{ '--x': x - 30, '--y': y - 168 - (beat % 2) * 5, '--w': 60, '--h': 30, rotate: `${tilt}deg` } as CSSProperties}>
    HA
  </span>
);

/** Paper falling when you are in. Each piece has its own column and its own start. */
const PAPER = ['#d8203a', '#f4f1e8', '#5fd0f4', '#8a5fc7', '#53c07b'] as const;
const Paper = ({ beat }: { readonly beat: number }): ReactElement => (
  <>
    {Array.from({ length: 40 }, (_, i) => {
      const flat = (beat + i) % 2 === 0;
      const at = { '--x': -215 + ((i * 97) % 430), '--y': -230 + ((i * 83 + beat * 26) % 430), '--w': flat ? 12 : 6, '--h': flat ? 6 : 12, background: PAPER[i % PAPER.length] } as CSSProperties;
      return <i key={i} className="fs-at" style={at} />;
    })}
  </>
);

/** Who is in the place that was kept for you: no one, somebody without a name yet, or you. */
export type Seat = 'open' | 'nobody' | { readonly look: string };

export interface SceneProps {
  readonly place: Place;
  readonly seat: Seat;
  /** What is in the room so far. */
  readonly pieces?: readonly Piece[];
  /** The friends have come round to your room. */
  readonly round?: boolean;
  /** Go up to the seat: what is being typed decides who is in it. */
  readonly near?: boolean;
  /** Each new number gets a laugh out of everybody. */
  readonly cheer?: number;
  /** You are in: your phone is out too, nobody stops laughing, and paper falls. */
  readonly party?: boolean;
  /** What the opening says here. */
  readonly line?: ReactNode;
}

function Stop(): ReactElement {
  return (
    <>
      <Drawing art={STREET} />
      <div className="fs-bus">
        <Drawing art={BUS} />
        {(['phone', 'wide'] as const).map((shape) => (
          <svg key={shape} className="fs-art fs-sign" data-shape={shape} viewBox={`0 0 ${RIDE_SIZE[shape].w} ${RIDE_SIZE[shape].h}`} focusable="false">
            <path d={signPath(HEADSIGN, shape, 'right')} fill="#ffc23d" />
          </svg>
        ))}
      </div>
    </>
  );
}

interface Cast {
  readonly beat: number;
  readonly happy: boolean;
  readonly acts: readonly [Act, Act, Act];
}

/** Everybody in the picture, and the place kept for you in it. */
function People({ scene, cast, spots, yours, light }: { readonly scene: SceneProps; readonly cast: Cast; readonly spots: readonly Spot[]; readonly yours: Spot; readonly light: 'bus' | 'room' }): ReactElement {
  const { seat, near = false, party = false } = scene;
  const { beat, happy, acts } = cast;
  const mine = seat === 'open' ? '' : seat === 'nobody' ? 'nobody' : seat.look;
  const act = yoursAt(beat, happy, party);
  return (
    <>
      {spots.map((at, i) => (
        <Somebody key={i} who={FRIENDS[i]!} at={at} light={light} pose={acts[i]!.pose} over={acts[i]!.over} />
      ))}
      {mine ? (
        // Whoever has just sat down, or just changed, lands on the cushion.
        <Somebody key={mine} className="fs-land fs-you" who={mine} at={yours} light={light} pose={light === 'room' ? 'stand' : act.pose} over={mine === 'nobody' ? undefined : act.over} />
      ) : (
        <Arrow at={[yours[0], yours[1] - (light === 'room' ? 78 : 110)]} up={beat % 2 === 0} />
      )}
      {near ? null : spots.map((at, i) => (acts[i]!.ha ? <Ha key={i} at={at} beat={beat} tilt={i === 2 ? 12 : -12} /> : null))}
    </>
  );
}

function Inside({ scene, cast }: { readonly scene: SceneProps; readonly cast: Cast }): ReactElement {
  if (scene.place === 'stop') return <Stop />;
  if (scene.place === 'bus') {
    return (
      <>
        <div className="fs-out">
          <i data-look="live" style={{ backgroundImage: `url(${town.src})` }} />
        </div>
        <Drawing art={CABIN} />
        <People scene={scene} cast={cast} spots={BENCH} yours={YOUR_SEAT} light="bus" />
      </>
    );
  }
  return (
    <>
      <Drawing art={ROOM} />
      {PIECE_KEYS.filter((piece) => scene.pieces?.includes(piece)).map((piece) => (
        <Drawing key={piece} art={PIECE_ART[piece]} className="fs-art fs-drop" />
      ))}
      <People scene={scene} cast={cast} spots={scene.round ? CUSHIONS : []} yours={YOUR_RUG} light="room" />
      {scene.party ? <Paper beat={cast.beat} /> : null}
    </>
  );
}

/** How long the place that is left takes to slide away: the length of fs-leave in first-scene.css. */
const LEAVES_MS = 420;
const kept = new Map<string, HTMLImageElement>();

export function Scene(scene: SceneProps): ReactElement {
  const { place, near = false, cheer = 0, party = false, line } = scene;
  const beat = useBeat();
  // The beat the last laugh began on, noted as it is drawn so nobody is a beat late.
  const [since, setSince] = useState({ cheer, beat: -PARTY_BEATS });
  if (since.cheer !== cheer) setSince({ cheer, beat });
  const happy = party || (cheer > 0 && beat - since.beat < PARTY_BEATS);
  const cast: Cast = { beat, happy, acts: happy ? PARTY[beat % PARTY.length]! : SCRIPT[beat % SCRIPT.length]! };

  // The place that was here a moment ago stays, as it was, while it slides away.
  const [here, setHere] = useState(scene);
  const [gone, setGone] = useState<(SceneProps & { readonly way: 'left' | 'right' }) | null>(null);
  if (here.place !== place) {
    // The opening goes round: after the last place the first one comes, and that is still onward.
    const on = PLACES.indexOf(place) > PLACES.indexOf(here.place) || Boolean(here.line && line);
    setGone({ ...here, way: on ? 'left' : 'right' });
    setHere(scene);
  } else if (here.seat !== scene.seat || here.pieces !== scene.pieces || here.line !== line) setHere(scene);
  useEffect(() => {
    if (!gone) return undefined;
    const timer = setTimeout(() => setGone(null), LEAVES_MS);
    return () => clearTimeout(timer);
  }, [gone]);

  // The places further on, fetched while you are in the first, so none of them comes in empty.
  useEffect(() => {
    const shape = window.matchMedia(FITS_PHONE).matches ? 'phone' : 'wide';
    for (const { src } of [...ALL_ART.map((art) => art[shape]), town]) {
      if (kept.has(src)) continue;
      const image = new Image();
      image.fetchPriority = 'low';
      image.src = src;
      kept.set(src, image);
    }
  }, []);

  return (
    <div className="fs" aria-hidden="true" {...(near ? { 'data-near': '' } : {})}>
      {gone && gone.place !== place ? (
        <div key={gone.place} className="fs-place fs-place--gone" data-place={gone.place} data-to={gone.way}>
          <div className="fs-camera" data-layout="free">
            <Inside scene={gone} cast={cast} />
          </div>
          {gone.line}
        </div>
      ) : null}
      <div key={place} className="fs-place" data-place={place} data-from={gone ? (gone.way === 'left' ? 'right' : 'left') : undefined}>
        <div className="fs-camera" data-layout="free">
          <Inside scene={scene} cast={cast} />
        </div>
        {line}
      </div>
    </div>
  );
}

/** One piece, cut out of the drawing it is dropped into. */
export function PieceArt({ kind }: { readonly kind: Piece }): ReactElement {
  const [x, y, w, h] = PIECE_AT[kind];
  const art = PIECE_ART[kind].phone;
  return (
    <svg viewBox={`${x} ${y} ${w} ${h}`} aria-hidden="true" focusable="false">
      <image href={art.src} width={art.width} height={art.height} />
    </svg>
  );
}

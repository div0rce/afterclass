'use client';

// apps/web — start a character from a photo (docs/CHARACTER.md §4a). Three screens: a yes, the photo behind
// an oval, and a few people to pick from. The photo is opened, read (selfie-read.ts) and thrown away right
// here in the page: this file sends nothing and stores nothing, and selfie.test.tsx holds it to that.
import { useEffect, useId, useRef, useState, type ChangeEvent, type KeyboardEvent, type PointerEvent, type ReactElement } from 'react';
import { Face, tileOf } from './character';
import { Sprite } from './pixels';
import { moved, opened, widest, zoomed, CLOSEST, type View } from './selfie-fit';
import { PHOTO, people, read } from './selfie-read';
import { Notice } from './ui';

/** The longest side a photo is kept at while it is on the screen: plenty for a frame this size. */
const KEPT = 1200;
/** Points of the photo's canvas for each point of the frame. */
const SHARP = 4;
const OVAL = `M${PHOTO.x - PHOTO.rx} ${PHOTO.y}a${PHOTO.rx} ${PHOTO.ry} 0 1 0 ${PHOTO.rx * 2} 0a${PHOTO.rx} ${PHOTO.ry} 0 1 0 ${-PHOTO.rx * 2} 0Z`;

function draw(canvas: HTMLCanvasElement, photo: HTMLCanvasElement, view: View, sharp: number): void {
  if (canvas.width !== PHOTO.width * sharp) [canvas.width, canvas.height] = [PHOTO.width * sharp, PHOTO.height * sharp];
  const pen = canvas.getContext('2d', { willReadFrequently: sharp === 1 });
  if (!pen) return;
  pen.setTransform(sharp, 0, 0, sharp, 0, 0);
  pen.drawImage(photo, view.x, view.y, photo.width * view.scale, photo.height * view.scale);
}

/** Empties a canvas for good: its picture goes with its size. */
function wipe(canvas: HTMLCanvasElement | null): void {
  if (canvas) canvas.width = canvas.height = 0;
}

/** The chosen file as a canvas of its own, turned the right way up. Null when this browser cannot open it. */
async function open(file: File): Promise<HTMLCanvasElement | null> {
  try {
    const picture = await createImageBitmap(file);
    const by = Math.min(1, KEPT / Math.max(picture.width, picture.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * by));
    canvas.height = Math.max(1, Math.round(picture.height * by));
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    return canvas;
  } catch {
    return null;
  }
}

/** The oval to look through: what is outside it goes dim. */
function Oval(): ReactElement {
  return (
    <svg className="ch-oval" viewBox={`0 0 ${PHOTO.width} ${PHOTO.height}`} aria-hidden="true">
      <path d={`M0 0H${PHOTO.width}V${PHOTO.height}H0Z${OVAL}`} fillRule="evenodd" className="ch-oval-dim" />
      <path d={OVAL} className="ch-oval-line" />
    </svg>
  );
}

function Ask({ look, problem, onFile }: { readonly look: string; readonly problem: string; readonly onFile: (event: ChangeEvent<HTMLInputElement>) => void }): ReactElement {
  return (
    <>
      <div className="ch-frame ch-frame--ask">
        <Face look={look} />
        <svg className="ch-corners" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M3 3h7v2H5v5H3zM30 3h7v7h-2V5h-5zM3 30h2v5h5v2H3zM35 30h2v7h-7v-2h5z" />
        </svg>
      </div>
      {problem ? <Notice tone="bad">{problem}</Notice> : null}
      <p>Your photo stays on this device. We read its colors and don&apos;t keep it.</p>
      <div className="ch-photo-keys">
        <label className="ch-key ch-key--camera">
          <input type="file" accept="image/*" capture="user" className="ac-sr" onChange={onFile} />
          Take a photo
        </label>
        <label className="ch-key ch-key--plain">
          <input type="file" accept="image/*" className="ac-sr" onChange={onFile} />
          Choose one
        </label>
      </div>
    </>
  );
}

function Fit({ photo, onUse }: { readonly photo: HTMLCanvasElement; readonly onUse: (view: View) => void }): ReactElement {
  const canvas = useRef<HTMLCanvasElement>(null);
  const fingers = useRef(new Map<number, { readonly x: number; readonly y: number }>());
  const [view, setView] = useState<View>(() => opened(photo));
  const least = widest(photo);

  useEffect(() => {
    if (canvas.current) draw(canvas.current, photo, view, SHARP);
  }, [photo, view]);
  useEffect(() => {
    const shown = canvas.current;
    return () => wipe(shown);
  }, []);

  /** Where a finger is, in points of the frame. */
  function spot(event: PointerEvent<HTMLElement>): { readonly x: number; readonly y: number } {
    const box = event.currentTarget.getBoundingClientRect();
    return { x: ((event.clientX - box.left) / box.width) * PHOTO.width, y: ((event.clientY - box.top) / box.height) * PHOTO.height };
  }
  function drag(event: PointerEvent<HTMLElement>): void {
    const was = fingers.current.get(event.pointerId);
    if (!was) return;
    const to = spot(event);
    const other = [...fingers.current].find(([id]) => id !== event.pointerId)?.[1];
    fingers.current.set(event.pointerId, to);
    if (!other) return setView((v) => moved(v, photo, to.x - was.x, to.y - was.y));
    const spread = (p: typeof to): number => Math.max(1, Math.hypot(p.x - other.x, p.y - other.y));
    setView((v) => zoomed(v, photo, (v.scale * spread(to)) / spread(was), { x: (to.x + other.x) / 2, y: (to.y + other.y) / 2 }));
  }
  function nudge(event: KeyboardEvent): void {
    const by = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[event.key];
    if (!by) return;
    event.preventDefault();
    setView((v) => moved(v, photo, by[0]!, by[1]!));
  }
  const lift = (event: PointerEvent): void => void fingers.current.delete(event.pointerId);

  return (
    <>
      <div
        className="ch-frame ch-frame--fit"
        tabIndex={0}
        role="group"
        aria-label="Your photo. The arrow keys move it."
        onKeyDown={nudge}
        onPointerDown={(event) => {
          event.currentTarget.setPointerCapture(event.pointerId);
          fingers.current.set(event.pointerId, spot(event));
        }}
        onPointerMove={drag}
        onPointerUp={lift}
        onPointerCancel={lift}
      >
        <canvas ref={canvas} />
        <Oval />
      </div>
      <label className="ch-zoom">
        <span className="ac-sr">Zoom</span>
        <Sprite name="minus" size={16} />
        <input type="range" min={1} max={CLOSEST} step={0.05} value={view.scale / least} onChange={(e) => setView((v) => zoomed(v, photo, Number(e.target.value) * least))} />
        <Sprite name="plus" size={16} />
      </label>
      <div className="ch-photo-keys">
        <button type="button" className="ch-key" onClick={() => onUse(view)}>
          Use this
        </button>
      </div>
    </>
  );
}

function Pick({ offered, onPick, onAgain }: { readonly offered: readonly string[]; readonly onPick: (look: string) => void; readonly onAgain: () => void }): ReactElement {
  return (
    <>
      <div className="ch-offered">
        {offered.map((look, i) => (
          <button key={look} type="button" className="ch-option ch-option--back" style={{ background: tileOf(look) }} aria-label={`Person ${i + 1}`} onClick={() => onPick(look)}>
            <Face look={look} />
          </button>
        ))}
      </div>
      <div className="ch-photo-keys">
        <button type="button" className="ch-key ch-key--plain" onClick={onAgain}>
          Another photo
        </button>
      </div>
    </>
  );
}

/** Over the maker, as a dialog: Escape and the cross leave everything as it was. */
export function Selfie({ look, onPick, onClose }: { readonly look: string; readonly onPick: (look: string) => void; readonly onClose: () => void }): ReactElement {
  const dialog = useRef<HTMLDialogElement>(null);
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [offered, setOffered] = useState<readonly string[] | null>(null);
  const [problem, setProblem] = useState('');
  const title = useId();
  const heading = useRef<HTMLHeadingElement>(null);
  const screen = offered ? 'Who is closest?' : photo ? 'Fit your face in the oval' : 'Start from a photo';
  useEffect(() => dialog.current?.showModal(), []);
  // The key that was pressed is gone with its screen, so the next one is announced from its heading.
  useEffect(() => heading.current?.focus(), [screen]);
  // The photo is wiped the moment it is not on the screen any more, however it left.
  useEffect(() => () => wipe(photo), [photo]);

  async function choose(event: ChangeEvent<HTMLInputElement>): Promise<void> {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const next = await open(file);
    input.value = '';
    if (!dialog.current) return wipe(next); // closed while the photo was opening
    setProblem(next ? '' : 'That photo will not open here. Try another.');
    setPhoto(next);
  }

  function use(view: View): void {
    if (!photo) return;
    const small = document.createElement('canvas');
    draw(small, photo, view, 1);
    const pixels = small.getContext('2d')?.getImageData(0, 0, PHOTO.width, PHOTO.height);
    wipe(small);
    if (pixels) {
      setOffered(people(read(pixels), look));
      pixels.data.fill(0);
    }
    setPhoto(null);
  }

  return (
    <dialog ref={dialog} className="ch-selfie" aria-labelledby={title} onClose={onClose}>
      <header className="ch-top">
        <button type="button" className="ch-round" aria-label="Close" onClick={() => dialog.current?.close()}>
          <Sprite name="cross" size={20} />
        </button>
      </header>
      <div className="ch-photo">
        <h2 id={title} ref={heading} tabIndex={-1}>
          {screen}
        </h2>
        {offered ? <Pick offered={offered} onPick={onPick} onAgain={() => setOffered(null)} /> : photo ? <Fit photo={photo} onUse={use} /> : <Ask look={look} problem={problem} onFile={(e) => void choose(e)} />}
      </div>
    </dialog>
  );
}

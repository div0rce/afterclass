// The iPhone app has a character maker of its own (docs/IOS.md §1c). What it offers, under which names and in
// which order, is written here from the site's (maker-rules.ts), and so is a list of answers its rules are
// held to: CI works each one out in Swift and compares (apps/ios/Checks/MakerChecks.swift). After changing what the
// maker offers or how a photo is read, run `npx vitest run src/platform/native-maker.test.ts -u` in apps/web.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { character } from '@quad/core';
import { describe, expect, it } from 'vitest';
import { BLINK, CHEER, GROUPS, SHUT, STEPS_KEPT, nudged, parts, type Nudge, type Part } from './maker-rules';
import { CLOSEST, moved, opened, zoomed, type View } from './selfie-fit';
import { OFFERED, PHOTO, STYLES, WRAPS, people, read, type Pixels } from './selfie-read';

const file = (path: string): string => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8');
const swift = (name: string): string => file(`../../../ios/Afterclass/${name}`);
/** What a Swift file does, without what it says about it. */
const code = (name: string): string => swift(name).replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '');
/** One line to a thing in a list, so a change reads as a change. */
const lines = (value: object): string => `{\n${Object.entries(value).map(([key, part]) => `${JSON.stringify(key)}:${Array.isArray(part) && typeof part[0] === 'object' ? `[\n${part.map((p) => JSON.stringify(p)).join(',\n')}\n]` : JSON.stringify(part)}`).join(',\n')}\n}\n`;

const every = GROUPS.flatMap((group) => group.parts);
const start = character.parse(character.STARTERS[0]!)!;
const wear = (over: Partial<Record<character.Field, number>>): string => character.encode({ ...start, ...over });

/** People who between them meet every rule: each thing worn or used, with and without what covers it. */
function crowd(): readonly string[] {
  const looks = new Set<string>(character.STARTERS);
  for (const field of ['hat', 'neck', 'move', 'glasses', 'beard', 'earrings', 'piercing', 'hair'] as const) {
    for (let n = 0; n < character.OPTIONS[field].length; n++) for (const hat of [0, 1]) looks.add(wear({ hat, [field]: n }));
  }
  return [...looks];
}

const fields = (is: (part: Part) => boolean): readonly string[] => every.filter(is).map((part) => part.field);
const shown = (look: string): object => {
  const picks = character.parse(look)!;
  return {
    look,
    gone: fields((part) => part.gone?.(picks) ?? false),
    off: fields((part) => part.color?.(picks).off?.(picks) ?? false),
    neck: every.find((part) => part.field === 'neck')!.color!(picks).field,
    counts: GROUPS.map((group) => parts(group, picks).length),
    wearing: GROUPS.map((group) => group.art?.over?.(picks) ?? {}),
  };
};

const labels = Object.fromEntries(crowd().flatMap((look) => {
  const picks = character.parse(look)!;
  return every.flatMap((part) => (part.color ? [[part.color(picks).field, part.color(picks).label]] : []));
}));

const MAKER = {
  names: character.FIELDS.map((field) => character.OPTIONS[field]),
  starters: character.STARTERS,
  kept: STEPS_KEPT,
  colors: labels,
  blink: BLINK,
  shut: SHUT,
  cheer: CHEER,
  styles: STYLES,
  wraps: WRAPS,
  groups: GROUPS.map(({ key, label, art, parts: list }) => ({
    key,
    label,
    crop: art?.crop,
    parts: list.map(({ field, label: name, near, as, crop, over, colorStays, nudge }) => ({ field, label: name, near, as, crop, over, colorStays, nudge })),
  })),
};

/** The same numbers in the same order in both languages: what chance is replaced with in a check. */
function dice(seed: number): () => number {
  let n = seed;
  return () => (n = (Math.imul(n, 1103515245) + 12345) & 0x7fffffff) / 0x80000000;
}

// ---- Photos of nobody: flat shapes on a wall, painted the same way in Swift -----------------------------------
/** [round or square, middle x and y, reach across and down, color, 0 plain, 1 straight strands or 2 curls] */
type Shape = readonly ['round' | 'square', number, number, number, number, string, 0 | 1 | 2];
interface Photo {
  readonly wall: string;
  readonly shapes: readonly Shape[];
}

function painted({ wall, shapes }: Photo): Pixels {
  const { width, height } = PHOTO;
  const data = new Uint8ClampedArray(width * height * 4);
  const all: readonly Shape[] = [['square', 0, 0, width, height, wall, 0], ...shapes];
  for (const [kind, cx, cy, rx, ry, color, grain] of all) {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16)) as [number, number, number];
    for (let y = Math.max(0, cy - ry); y <= Math.min(height - 1, cy + ry); y++) {
      for (let x = Math.max(0, cx - rx); x <= Math.min(width - 1, cx + rx); x++) {
        if (kind === 'round' && (x - cx) ** 2 * ry * ry + (y - cy) ** 2 * rx * rx > rx * rx * ry * ry) continue;
        const bump = grain === 0 ? 0 : grain === 1 ? (x % 3 === 0 ? 10 : 0) : ((x >> 2) + (y >> 2)) % 2 === 0 ? 26 : -10;
        const at = (y * width + x) * 4;
        data[at] = r + bump;
        data[at + 1] = g + bump;
        data[at + 2] = b + bump;
        data[at + 3] = 255;
      }
    }
  }
  return { width, height, data };
}

function photos(): readonly Photo[] {
  const { x, y, rx, ry } = PHOTO;
  const sit = (skin: string, more: { readonly wall?: string; readonly hair?: string; readonly down?: number; readonly curls?: boolean; readonly beard?: string; readonly chin?: boolean; readonly glasses?: boolean; readonly cloth?: string; readonly shirt?: string }): Photo => {
    const shapes: Shape[] = [['square', x, 239, 88, 43, more.shirt ?? '#2d5fb8', 0]];
    const strands = more.curls ? 2 : 1;
    if (more.hair) shapes.push(['round', x, y - 14, 60, 66, more.hair, strands]);
    if (more.hair && more.down) shapes.push(['square', x, y + more.down / 2, 62, more.down / 2, more.hair, strands]);
    if (more.cloth) shapes.push(['round', x, y, 70, 82, more.cloth, 0], ['square', x, y + 70, 70, 30, more.cloth, 0]);
    else shapes.push(['square', x, y + 60, 21, 29, skin, 0]);
    shapes.push(['round', x, y, rx, ry, skin, 0]);
    if (more.beard) shapes.push(['round', x, y + 36, more.chin ? 15 : 32, 18, more.beard, 0], ['square', x, y + 26, 10, 5, '#96504a', 0]);
    if (more.glasses) shapes.push(['square', x, y - 6, 38, 2, '#14141a', 0]);
    return { wall: more.wall ?? '#b9c4cc', shapes };
  };
  const out: Photo[] = [{ wall: '#000000', shapes: [] }, { wall: '#ffffff', shapes: [] }];
  for (const skin of ['#f3d6c3', '#d29d7b', '#ae6c43', '#67412d', '#3b2219']) {
    out.push(sit(skin, {}), sit(skin, { wall: '#5d7a4a' }));
    for (const down of [0, 70, 126]) for (const curls of [false, true]) out.push(sit(skin, { hair: curls ? '#1a1512' : '#7b4a2b', down, curls }));
    out.push(sit(skin, { hair: '#2e211a', beard: '#1a1512' }), sit(skin, { hair: '#2e211a', beard: '#1a1512', chin: true, glasses: true, shirt: '#f2efe8' }), sit(skin, { hair: '#c9a26b', wall: '#c8a470', glasses: true }));
  }
  for (const cloth of ['#1a1512', '#d6336c', '#f2efe8', '#2d6a4f']) out.push(sit('#ae6c43', { cloth }));
  return out;
}

/** Each photo with what was read off it. Read once: it is a million cells of painting. */
const seen = photos().map((photo) => ({ photo, reading: read(painted(photo)) }));

/** Fingers on a photo, and where it ends up. */
function fits(): readonly object[] {
  return [[1200, 900], [900, 1200], [400, 1200], [180, 240], [33, 71]].map(([width, height], n) => {
    const roll = dice(n + 1);
    const photo = { width: width!, height: height! };
    let view: View = opened(photo);
    const seen = [view];
    const moves: number[][] = [];
    for (let i = 0; i < 24; i++) {
      const [a, b, c] = [Math.round(roll() * 200 - 100), Math.round(roll() * 200 - 100), Math.round(roll() * 80 + 5) / 10];
      moves.push([a!, b!, c!]);
      view = i % 3 === 0 ? zoomed(view, photo, view.scale * c!, { x: 90 + a! / 2, y: 112 + b! / 2 }) : moved(view, photo, a!, b!);
      seen.push(view);
    }
    return { width, height, moves, views: seen.map(({ x, y, scale }) => [x, y, scale]) };
  });
}

/** A list of nudges tried from every place, both ways. */
const pushed = (nudge: Nudge): readonly object[] =>
  character.OPTIONS[nudge.field].map((_, n) => ({ field: nudge.field, look: wear({ [nudge.field]: n }), back: nudged(wear({ [nudge.field]: n }), nudge, -1), on: nudged(wear({ [nudge.field]: n }), nudge, 1) }));

const COLORED = [...new Set([...Object.keys(labels), 'skin', 'tile'])] as readonly character.Field[];

describe('the character maker in the iPhone app', () => {
  it('offers what the site offers, in the same words and order', async () => {
    await expect(lines(MAKER)).toMatchFileSnapshot('../../../ios/Afterclass/Maker.json');
  });

  it('is held to the site\'s own answers', async () => {
    const roll = dice(1225);
    const answers = {
      people: crowd().map(shown),
      swatches: character.STARTERS.slice(0, 6).flatMap((look) => COLORED.map((field) => ({ look, field, colors: character.swatches(field, character.parse(look)!) }))),
      nudges: every.flatMap((part) => (part.nudge ? pushed(part.nudge) : [])),
      shuffles: Array.from({ length: 200 }, () => character.shuffle(roll)),
      photos: seen.map(({ photo, reading }, i) => {
        const look = character.STARTERS[i % character.STARTERS.length]!;
        return { ...photo, look, offered: people(reading, look) };
      }),
      fits: fits(),
    };
    await expect(lines(answers)).toMatchFileSnapshot('../../../ios/Checks/maker.json');
    // Two hundred people drawn in every metal: a second here, several on a busy runner.
  }, 30_000);

  it('paints photos that ask something of the reader', () => {
    const all = seen.map(({ reading }) => reading);
    expect(new Set(all.map((r) => r.hair))).toEqual(new Set(Object.keys(STYLES)));
    expect(new Set(all.map((r) => r.beard)).size).toBeGreaterThan(2);
    expect(all.some((r) => r.glasses) && all.some((r) => !r.glasses) && all.some((r) => r.wrapped !== null)).toBe(true);
  });

  it('keeps to the photo\'s frame and its limits', () => {
    const reader = swift('Rules/SelfieRead.swift');
    expect(reader).toContain(`static let width = ${PHOTO.width}, height = ${PHOTO.height}`);
    expect(reader).toContain(`static let x = ${PHOTO.x}.0, y = ${PHOTO.y}.0, rx = ${PHOTO.rx}.0, ry = ${PHOTO.ry}.0`);
    expect(reader).toContain(`static let closest = ${CLOSEST}.0`);
    expect(reader).toContain(`static let offered = ${OFFERED}\n`);
  });

  it('says what the site says', () => {
    const said = (page: string): string => file(page).replaceAll('&apos;', "'");
    const words: Readonly<Record<string, readonly string[]>> = {
      maker: ['Your character', 'Save', 'Done', 'Undo', 'Shuffle', 'Your photo', 'Your headwear covers your hair.', 'Headwear', 'Start from someone'],
      selfie: ['Start from a photo', 'Fit your face in the oval', 'Who is closest?', "Your photo stays on this device. We read its colors and don't keep it.", 'Take a photo', 'Choose one', 'Use this', 'Another photo', 'That photo will not open here. Try another.'],
    };
    for (const [page, lines] of Object.entries(words)) {
      const site = said(`./${page}.tsx`) + said('../app/(platform)/character/page.tsx');
      for (const line of lines) {
        expect(site, line).toContain(line);
        expect(swift(`${page === 'maker' ? 'Maker' : 'Selfie'}.swift`), line).toContain(line);
      }
    }
  });
});

// CHARACTER-INV-4, for the files a player's photo passes through on an iPhone.
describe('a photo in the iPhone app goes nowhere', () => {
  const WAYS_OUT = /\b(URLSession|URLRequest|NWConnection|API|Router|Session|WebKit|WK\w+|UserDefaults|AppStorage|SceneStorage|FileManager|FileHandle|NSTemporaryDirectory|URL\(fileURLWithPath|write|NSCache|CoreData|SwiftData|PHPhotoLibrary|PHAsset\w*|UIImageWriteToSavedPhotosAlbum|UIPasteboard|UIActivityViewController|ShareLink|pngData|jpegData|heicData|CGImageDestination\w*|print|debugPrint|dump|NSLog|os_log|Logger|signpost)\b/;
  const FACES = /\b(Vision|VN\w+|CIDetector|CoreImage|CoreML|MLModel|ARKit|ARFace\w*|AVCaptureMetadataOutput|faceBounds)\b/;

  it.each(['Selfie.swift', 'Rules/SelfieRead.swift', 'Rules/PhotoPixels.swift'])('%s names nothing that sends it, saves it or finds a face', (name) => {
    expect(code(name)).not.toMatch(WAYS_OUT);
    expect(code(name)).not.toMatch(FACES);
  });

  it('brings in only what it needs', () => {
    const imports = (name: string): readonly string[] => [...swift(name).matchAll(/^import (\w+)$/gm)].map((m) => m[1]!);
    expect(imports('Rules/SelfieRead.swift')).toEqual(['Foundation']);
    expect(imports('Rules/PhotoPixels.swift')).toEqual(['CoreGraphics']);
    expect(imports('Selfie.swift')).toEqual(['AVFoundation', 'ImageIO', 'PhotosUI', 'SwiftUI', 'UIKit']);
  });

  it('gives the maker a look, and nothing else', () => {
    expect(code('Selfie.swift')).toContain('let onPick: (String) -> Void');
    expect(code('Maker.swift')).not.toMatch(/UIImage\?|PhotosPicker|UIImagePickerController|SelfieReading/);
  });

  it('is asked for in words that say so, and is not in the picture iOS keeps of the screen', () => {
    expect(file('../../../ios/Info.plist')).toContain('The character photo stays on your phone.');
    // A photo of a chore is sent to the household (docs/HOUSEHOLD.md §4), so the promise names the one it is about.
    expect(file('../../../ios/Info.plist')).toMatch(/<string>Scan a drop code, take a photo to start your character, or show your roommates a finished chore\./);
    expect(code('Selfie.swift')).toContain('.opacity(phase == .active ? 1 : 0)');
  });

  // It was read once, so a player back from Settings was still told the camera was off.
  it('asks about the camera again when the player comes back', () => {
    expect(code('Selfie.swift')).toMatch(/onChange\(of: phase\) \{ _, now in if now == \.active \{ refused = Self\.said\(no: AVCaptureDevice\.authorizationStatus\(for: \.video\)\) \} \}/);
  });

  // Core Graphics draws from the bottom up. Which part of a photo is read, and which way up, is worked out on
  // GitHub's Mac (apps/ios/Checks/PhotoChecks.swift); this holds that check and the screen to the one function.
  it('reads the part in the oval through the function the checks run', () => {
    expect(code('Selfie.swift')).toContain('fit.pixels(of: image)');
    expect(code('Selfie.swift')).not.toContain('CGContext(');
    expect(file('../../../ios/Checks/PhotoChecks.swift')).toContain('fit.pixels(of: photo)');
    expect(file('../../../ios/Checks/main.swift')).toMatch(/^photoChecks\(\)$/m);
  });

  // iOS draws a slider's track for a dark screen; the first pictures showed the zoom as a lone knob on pink.
  it('draws the track of the zoom itself', () => {
    expect(code('Selfie.swift')).toMatch(/Slider\([^\n]+\n\s+\.tint\(Look\.ink\)\n\s*\n?\s*\.background \{ Capsule\(\)\.fill\(Look\.ink/);
  });
});

describe('the whole screen', () => {
  // The first picture of it had the tab bar over the sheet: hiding the bar from inside the tab does nothing.
  it('has no tab bar, and the tab itself says so', () => {
    expect(code('Rules/MainTab.swift')).toMatch(/static let whole: Set<String> = \[[^\]]*"\/character"/);
    expect(code('Router.swift')).toContain('MainTab.bare(tab, top: trails[tab]?.last, drawn: drawn(tab), asked: bared[tab] ?? [])');
    expect(code('Shell.swift')).toContain('.toolbar(router.isBare(router.tab) ? .hidden : .visible, for: .tabBar)');
    expect(code('Maker.swift')).not.toContain('for: .tabBar');
  });
});

describe('while a character is being saved', () => {
  // Blocking touches alone left VoiceOver free to pick again, and the pick was lost when the maker closed.
  it('nothing can be picked or saved again, by touch or by VoiceOver', () => {
    const maker = code('Maker.swift');
    expect(maker).not.toMatch(/allowsHitTesting\(!\s*busy\)/);
    expect(maker).toMatch(/panel\(group, part, who, look, [^\n]+\s+\.disabled\(busy\)/);
    expect(maker).toMatch(/Button\(finished \? "Done" : "Save"\)[^\n]+\n[^\n]+\n\s+\.disabled\(busy\)/);
    for (const step of ['private func go(', 'private func save(']) {
      expect(maker.slice(maker.indexOf(step)).split('\n')[1]).toContain('guard !busy else { return }');
    }
  });
});

describe('a save answered after the player left', () => {
  // The checks (apps/ios/Checks/MakerChecks.swift) hold what settling does; this holds the maker to it.
  it('keeps what was changed since, moves nobody, and is ready again under a page opened over it', () => {
    const maker = code('Maker.swift');
    expect(maker).toContain('let sent = steps.now');
    expect(maker).toContain('body: Saved(look: sent)');
    expect(maker).toContain('MakerDraft.settle(handle, sent)');
    expect(maker).toMatch(/\.onDisappear \{ gone = true \}/);
    expect(maker).toMatch(/guard !gone else \{\s+busy = false\s+cheering = false\s+return\s+\}\s+onDone\(\)/);
  });
});

describe('the pictures of the iPhone app', () => {
  it('ask for places the maker has', () => {
    const inside = [...(/'\/character': \[([^\]]*)\]/.exec(file('../../../../scripts/ios/pictures.mjs'))?.[1] ?? '').matchAll(/'(\w+)'/g)].map((m) => m[1]!);
    const steps = ['photo', 'fit', 'pick'];
    expect(inside).toEqual(expect.arrayContaining(steps));
    const places = new Set<string>([...GROUPS.map((group) => group.key), ...every.map((part) => part.field)]);
    expect(inside.filter((place) => !steps.includes(place) && !places.has(place))).toEqual([]);
    for (const step of steps.slice(1)) expect(swift('Selfie.swift')).toContain(`"${step}"`);
  });
});

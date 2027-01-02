// The styled character every player has (docs/CHARACTER.md): what can be picked, how a pick is stored and
// checked, and how the picture is put together. Pure, like the rest of this package.
export * from './look.js';
export * from './draw.js';
export * from './relief.js';
export { CLOTH, EYE, FRAMES, HAIR, INK, LIPS, METAL, PAINT, SKIN, TILES } from './palette.js';
// The drawing itself, for the iPhone app: its copy is written from these (docs/IOS.md §1b).
export { BIG, HATS, HEIGHTS, ROLES, ROOM, SLEEVES, SPRITES } from './parts.js';

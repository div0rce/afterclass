// Afterclass — who is on the red bus (docs/FRONTEND.md §9c-2). Everybody is a character like a player's own
// (docs/CHARACTER.md), made up, and dressed for the weather outside. A bus is drawn once for each time of day,
// weather and way it drives, and each of those has its own people on it, so the next ride is with somebody else.
import { character } from '../../packages/core/dist/index.js';
import { AIRS, LIGHTS } from './light.mjs';

const { OPTIONS, STARTERS, encode, figure, parse } = character;
const COLORS = ['hairColor', 'hatColor', 'topColor', 'neckColor', 'bottomColor', 'glassesColor'];

/** A look from the names the maker gives its options ("Top bun", "Maroon"). Skin is a number. */
export function look(words) {
  const picks = { ...parse(STARTERS[0]), cheeks: 0, brows: 0, mouth: 0, lips: 0, hat: 0, earrings: 0, build: 1, height: 1 };
  for (const [field, word] of Object.entries(words)) {
    const n = typeof word === 'number' ? word : OPTIONS[field].indexOf(word);
    if (n < 0 || n >= OPTIONS[field].length) throw new RangeError(`nobody has the ${field} "${word}"`);
    picks[field] = n;
  }
  return encode(picks);
}

/**
 * The regulars. `is` is who they are, `mild` what they wear on a dry day, `wet` in the rain and `cold` in snow.
 * They take the bus in this order, so two beside each other here sit near each other there: keep neighbors apart
 * in hair, color and what is on their head.
 */
const RIDERS = [
  { is: { skin: 9, hair: 'Long waves', hairColor: 4, eyes: 'Lashes', mouth: 'Smile' }, mild: { top: 'Cardigan', topColor: 'Lilac' }, wet: { top: 'Hoodie', topColor: 'Yellow' }, cold: { top: 'Turtleneck', topColor: 'Cream', hat: 'Beanie', hatColor: 'Pink' } },
  { is: { skin: 22, hair: 'Flat top', hairColor: 0, eyes: 'Dot', mouth: 'Grin', beard: 'Goatee' }, mild: { top: 'Jersey', topColor: 'Red', neck: 'Chain' }, wet: { top: 'Jacket', topColor: 'Orange' }, cold: { top: 'Jacket', topColor: 'Forest', neck: 'Scarf', neckColor: 'Orange' } },
  { is: { skin: 6, hair: 'Curtains', hairColor: 1, eyes: 'Narrow', mouth: 'Flat' }, mild: { top: 'Hoodie', topColor: 'Cream', hat: 'Headphones', hatColor: 'Black' }, wet: { top: 'Jacket', topColor: 'Teal', hat: 'Headphones', hatColor: 'Cream' }, cold: { top: 'Hoodie', topColor: 'Grey', hat: 'Headphones', hatColor: 'Red', neck: 'Scarf', neckColor: 'Blue' } },
  { is: { skin: 3, hair: 'High ponytail', hairColor: 8, eyes: 'Happy', mouth: 'Laugh' }, mild: { top: 'Varsity', topColor: 'Maroon' }, wet: { top: 'Jacket', topColor: 'Pink' }, cold: { top: 'Varsity', topColor: 'Purple', hat: 'Headband', hatColor: 'Cream' } },
  { is: { skin: 16, hair: 'Curly top', hairColor: 1, eyes: 'Sleepy', mouth: 'Smirk', beard: 'Stubble' }, mild: { top: 'Flannel', topColor: 'Green', glasses: 'Round' }, wet: { top: 'Hoodie', topColor: 'Blue', glasses: 'Round' }, cold: { top: 'Flannel', topColor: 'Red', hat: 'Beanie', hatColor: 'Yellow', glasses: 'Round' } },
  { is: { skin: 12, hat: 'Hijab', hatColor: 'Teal', eyes: 'Almond', mouth: 'Smile' }, mild: { top: 'Stripes', topColor: 'Cream' }, wet: { top: 'Jacket', topColor: 'Tan' }, cold: { top: 'Jacket', topColor: 'Maroon' } },
  { is: { skin: 4, hair: 'Quiff', hairColor: 9, eyes: 'Dot', mouth: 'Smile' }, mild: { top: 'T-shirt', topColor: 'Orange', hat: 'Cap, backwards', hatColor: 'Blue' }, wet: { top: 'Jacket', topColor: 'Yellow', hat: 'Cap', hatColor: 'Forest' }, cold: { top: 'Jacket', topColor: 'Blue', hat: 'Beanie', hatColor: 'Orange' } },
  { is: { skin: 26, hair: 'Box braids', hairColor: 0, eyes: 'Lashes', mouth: 'Full lips', lips: 3, earrings: 'Hoops' }, mild: { top: 'Crew neck', topColor: 'Yellow' }, wet: { top: 'Hoodie', topColor: 'Lilac' }, cold: { top: 'Jacket', topColor: 'Pink', neck: 'Scarf', neckColor: 'Cream' } },
  { is: { skin: 8, hair: 'Two buns', hairColor: 0, eyes: 'Dot', mouth: 'Cat' }, mild: { top: 'Hoodie', topColor: 'Sky' }, wet: { top: 'Jacket', topColor: 'Red', hat: 'None' }, cold: { top: 'Turtleneck', topColor: 'Red', neck: 'Headphones', neckColor: 'Cream' } },
  { is: { skin: 2, hair: 'Messy', hairColor: 6, eyes: 'Wide', mouth: 'Oh', freckles: 'A few' }, mild: { top: 'Jacket', topColor: 'Denim', glasses: 'Square' }, wet: { top: 'Hoodie', topColor: 'Green', glasses: 'Square' }, cold: { top: 'Hoodie', topColor: 'Forest', neck: 'Scarf', neckColor: 'Yellow', glasses: 'Square' } },
  { is: { skin: 19, hair: 'Long', hairColor: 1, eyes: 'Almond', mouth: 'Smirk', glasses: 'Thin' }, mild: { top: 'Tank top', topColor: 'Green' }, wet: { top: 'Jacket', topColor: 'Purple' }, cold: { top: 'Cardigan', topColor: 'Orange', hat: 'Beanie', hatColor: 'Teal' } },
  { is: { skin: 24, hair: 'Short locs', hairColor: 0, eyes: 'Hooded', mouth: 'Smile', beard: 'Short beard' }, mild: { top: 'Crew neck', topColor: 'Purple', neck: 'Headphones', neckColor: 'Cream' }, wet: { top: 'Jacket', topColor: 'Sky' }, cold: { top: 'Varsity', topColor: 'Yellow', hat: 'Beanie', hatColor: 'Maroon' } },
  { is: { skin: 5, hair: 'Bob with a fringe', hairColor: 2, eyes: 'Tall', mouth: 'Flat' }, mild: { top: 'Turtleneck', topColor: 'Black', hat: 'Bow', hatColor: 'Red' }, wet: { top: 'Jacket', topColor: 'Green', hat: 'Bucket hat', hatColor: 'Green' }, cold: { top: 'Jacket', topColor: 'Cream', hat: 'Beanie', hatColor: 'Sky' } },
];
/** Who is at the wheel: one for each time of day, in the bus company's own jacket and tie. */
const DRIVERS = {
  day: { skin: 7, hair: 'Sides only', hairColor: 11, beard: 'Moustache', hat: 'Cap', hatColor: 'Maroon', glasses: 'Shades', eyes: 'Dot', mouth: 'Smile', build: 'Broad', top: 'Jacket', topColor: 'Denim', neck: 'Tie', neckColor: 'Yellow' },
  dusk: { skin: 23, hair: 'Low ponytail', hairColor: 0, hat: 'None', eyes: 'Lashes', mouth: 'Grin', lips: 3, earrings: 'Hoops', build: 'Curvy', top: 'Jacket', topColor: 'Denim', neck: 'Tie', neckColor: 'Red' },
  night: { skin: 15, hair: 'Crop', hairColor: 1, beard: 'Full beard', hat: 'Cap', hatColor: 'Denim', eyes: 'Sleepy', mouth: 'Flat', glasses: 'Square', build: 'Broad', top: 'Turtleneck', topColor: 'Denim', neck: 'Lanyard', neckColor: 'Yellow' },
};

/** Where people are: how far back from the nose, how far off the middle toward the kerb, and the height of their seat, or of the floor they stand on. */
export const PLACES = [
  [-2.5, 0.55, 0.98, 'stand'], [-3.35, 0.86, 1.1, 'sit'], [-4.3, 0.82, 1.1, 'sit'], [-5.2, 0.86, 1.1, 'sit'], [-6.9, 0.5, 0.98, 'stand'],
  [-8.1, 0.84, 1.1, 'sit'], [-9.1, 0.84, 1.1, 'sit'], [-10.1, 0.84, 1.1, 'sit'],
];
/** What is worn in a weather. */
const WEAR = { clear: 'mild', cloud: 'mild', rain: 'wet', snow: 'cold', white: 'cold' };

/** The looks on one bus: the driver, then whoever is in each place. */
export function aboard(light, air, side) {
  const from = LIGHTS.indexOf(light) * 4 + AIRS.indexOf(air) * 5 + (side === 'left' ? 8 : 0);
  const driver = DRIVERS[light];
  return {
    driver: look({ ...driver, ...(WEAR[air] === 'cold' ? { neck: 'Scarf', neckColor: 'Red' } : {}) }),
    riders: PLACES.map((_, i) => {
      const { is, [WEAR[air]]: clothes } = RIDERS[(from + i) % RIDERS.length];
      return look({ ...is, ...clothes });
    }),
  };
}

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
/** A look as the cells of its picture, each red, green and blue, or null where nobody is. */
export function cellsOf(one, pose) {
  const { w, h, cells } = figure(parse(one), 'big', pose);
  return { w, h, at: cells.map((c) => c && rgb(c)) };
}

// @quad/core — what the papers in Eyes Down ask (docs/EYES_DOWN.md §3). Written for the game, from no
// real exam. A sum is made up fresh from the run's own dice; the rest come from the list below, which
// says for each question the one right answer and seven wrong ones. Hard on purpose, and true.
import { roll, type Dice } from '../runs/index.js';

/** What answers a question without knowing it: the calculator, the cheat sheet, or some of each. */
export type Needs = 'calc' | 'sheet' | 'both';

export interface Question {
  readonly ask: string;
  readonly needs: Needs;
  readonly choices: readonly string[];
  /** Which choice is right. */
  readonly right: number;
}

/** A question with its right answer first, before its choices are dealt. */
type Raw = readonly [ask: string, right: string, ...wrong: string[]];

export const FACTS: readonly Raw[] = [
  ['Which metal has the highest melting point?', 'Tungsten', 'Rhenium', 'Osmium', 'Tantalum', 'Iridium', 'Titanium', 'Platinum', 'Chromium'],
  ['How many bones are in one human hand?', '27', '24', '26', '28', '29', '31', '22', '33'],
  ['When did the Western Roman Empire fall?', '476', '410', '455', '480', '493', '527', '395', '337'],
  ['What is the capital of Burkina Faso?', 'Ouagadougou', 'Bamako', 'Niamey', 'Lomé', 'Accra', 'Conakry', 'Cotonou', 'Bangui'],
  ['Which enzyme unwinds DNA?', 'Helicase', 'Ligase', 'Primase', 'Polymerase', 'Nuclease', 'Kinase', 'Lipase', 'Amylase'],
  ['What is the derivative of arctan x?', '1/(1+x²)', '1/(1−x²)', '−1/(1+x²)', 'sec²x', '1/√(1−x²)', 'x/(1+x²)', '−csc²x', '2x/(1+x²)'],
  ['What is the atomic number of molybdenum?', '42', '40', '41', '43', '44', '46', '48', '74'],
  ['Who wrote The Wealth of Nations?', 'Adam Smith', 'David Ricardo', 'J. S. Mill', 'John Locke', 'T. Malthus', 'David Hume', 'Karl Marx', 'J. M. Keynes'],
  ['Which cranial nerve is number ten?', 'Vagus', 'Facial', 'Optic', 'Trochlear', 'Abducens', 'Accessory', 'Olfactory', 'Trigeminal'],
  ['What is the pH of 0.001 M HCl?', '3', '1', '2', '4', '5', '7', '11', '13'],
  ["Which peace ended the Thirty Years' War?", 'Westphalia', 'Utrecht', 'Versailles', 'Tordesillas', 'Ghent', 'Augsburg', 'Vienna', 'Trianon'],
  ['What are the eigenvalues of [2 1; 1 2]?', '1 and 3', '2 and 2', '0 and 4', '1 and 4', '−1 and 3', '2 and 3', '1 and 2', '0 and 3'],
  ['How slow is quicksort at its worst?', 'O(n²)', 'O(n)', 'O(log n)', 'O(n log n)', 'O(n³)', 'O(2ⁿ)', 'O(1)', 'O(n!)'],
  ['Which port does HTTPS use?', '443', '80', '22', '25', '53', '110', '143', '8080'],
  ["What is Neptune's largest moon?", 'Triton', 'Titan', 'Oberon', 'Titania', 'Charon', 'Nereid', 'Proteus', 'Callisto'],
  ['Where in a mitochondrion is the Krebs cycle?', 'Matrix', 'Cristae', 'Outer wall', 'Porins', 'Stroma', 'Grana', 'Lumen', 'Cytosol'],
  ['Who wrote Being and Time?', 'Heidegger', 'Sartre', 'Husserl', 'Hegel', 'Kant', 'Nietzsche', 'Camus', 'Arendt'],
  ['How many lines does a villanelle have?', '19', '12', '14', '16', '17', '18', '20', '21'],
  ['What is the SI unit of magnetic flux?', 'Weber', 'Tesla', 'Henry', 'Gauss', 'Farad', 'Siemens', 'Coulomb', 'Lumen'],
  ['Which planet has the shortest day?', 'Jupiter', 'Saturn', 'Mercury', 'Mars', 'Neptune', 'Uranus', 'Earth', 'Venus'],
  ['Where is your scaphoid bone?', 'Wrist', 'Ankle', 'Foot', 'Skull', 'Knee', 'Spine', 'Shoulder', 'Hip'],
  ['Which amendment limits a president to two terms?', '22nd', '12th', '20th', '21st', '23rd', '25th', '26th', '27th'],
  ['Who painted Las Meninas?', 'Velázquez', 'Goya', 'El Greco', 'Murillo', 'Picasso', 'Zurbarán', 'Rubens', 'Titian'],
  ['What is the integral of ln x?', 'x ln x − x', '1/x', 'x ln x', 'ln x − x', 'x ln x + x', '(ln x)²/2', 'eˣ', 'x/ln x'],
  ['What is the currency of Hungary?', 'Forint', 'Zloty', 'Koruna', 'Leu', 'Lev', 'Euro', 'Krone', 'Dinar'],
  ['What does a sphygmomanometer measure?', 'Blood pressure', 'Lung volume', 'Pulse', 'Temperature', 'Bone density', 'Blood sugar', 'Reflexes', 'Eye pressure'],
  ['What is the half-life of carbon-14, in years?', '5,730', '1,250', '3,200', '4,510', '6,870', '8,020', '12,400', '24,100'],
  ['Which acid is in an ant sting?', 'Formic', 'Acetic', 'Citric', 'Lactic', 'Oxalic', 'Tartaric', 'Malic', 'Butyric'],
  ['Which river runs through Baghdad?', 'Tigris', 'Euphrates', 'Jordan', 'Nile', 'Indus', 'Orontes', 'Karun', 'Oxus'],
  ['Finish it: GDP = C + I + G + …', 'NX', 'M', 'T', 'S', 'P', 'Y', 'r', 'W'],
  ['Which major key has four sharps?', 'E', 'A', 'D', 'B', 'F', 'G', 'C', 'F♯'],
  ['Which noble gas is in period 4?', 'Krypton', 'Argon', 'Xenon', 'Neon', 'Radon', 'Helium', 'Bromine', 'Selenium'],
  ['How many chromosomes does a fruit fly have?', '8', '4', '6', '10', '12', '14', '16', '23'],
  ['Who won the Battle of Gaugamela?', 'Alexander', 'Darius III', 'Xerxes', 'Leonidas', 'Philip II', 'Hannibal', 'Pericles', 'Ptolemy I'],
  ['Which play has Caliban in it?', 'The Tempest', 'Othello', 'Macbeth', 'King Lear', 'Cymbeline', 'Coriolanus', 'Pericles', 'Twelfth Night'],
  ["What is Planck's constant, in J·s?", '6.63×10⁻³⁴', '6.02×10²³', '1.38×10⁻²³', '1.60×10⁻¹⁹', '9.11×10⁻³¹', '6.67×10⁻¹¹', '8.85×10⁻¹²', '3.00×10⁸'],
  ['Which cells make insulin?', 'Beta', 'Alpha', 'Delta', 'Mast', 'Goblet', 'Parietal', 'Chief', 'Helper T'],
  ['Which vitamin is cobalamin?', 'B12', 'B1', 'B2', 'B3', 'B5', 'B6', 'B7', 'B9'],
  ['What do the angles of a nonagon add up to?', '1,260°', '900°', '1,080°', '1,440°', '1,620°', '1,170°', '1,350°', '1,800°'],
  ['What is 0! + 1! + 2! + 3!?', '10', '9', '8', '7', '6', '12', '11', '5'],
  ['Which language family is Finnish in?', 'Uralic', 'Germanic', 'Slavic', 'Baltic', 'Turkic', 'Romance', 'Celtic', 'Iranian'],
  ['Who discovered the neutron?', 'Chadwick', 'Rutherford', 'Bohr', 'Thomson', 'Fermi', 'Curie', 'Millikan', 'Pauli'],
  ['What is the capital of Kazakhstan?', 'Astana', 'Almaty', 'Tashkent', 'Bishkek', 'Dushanbe', 'Ashgabat', 'Baku', 'Shymkent'],
  ['What rock does limestone turn into?', 'Marble', 'Slate', 'Quartzite', 'Gneiss', 'Schist', 'Granite', 'Basalt', 'Shale'],
  ['Which hormone peaks just after you wake up?', 'Cortisol', 'Melatonin', 'Insulin', 'Ghrelin', 'Leptin', 'Oxytocin', 'Prolactin', 'Glucagon'],
  ['What is the determinant of [3 8; 4 6]?', '−14', '14', '50', '−50', '−12', '26', '−18', '2'],
  ['Which sea has no coast?', 'Sargasso', 'Caspian', 'Aral', 'Coral', 'Ross', 'Tasman', 'Laptev', 'Timor'],
  ['When was the Magna Carta sealed?', '1215', '1066', '1189', '1204', '1225', '1265', '1295', '1314'],
];

const said = (n: number): string => (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+$)/g, ',');

/** Wrong answers near a right one. Most end in the same digit, so the last digit alone gives nothing away. */
function near(right: number): string[] {
  const out: string[] = [];
  for (const d of [10, -10, 20, -20, 100, 1, 30, -2, -30, 40, 50]) if (right + d > 0 && out.length < 7) out.push(said(right + d));
  return out;
}

/** A sum for the calculator. */
function sum(s: Dice): Raw {
  const kind = roll(s, 3);
  if (kind === 0) {
    const a = 23 + roll(s, 70);
    const b = 34 + roll(s, 60);
    return [`${a} × ${b}`, said(a * b), ...near(a * b)];
  }
  if (kind === 1) {
    const a = 17 + roll(s, 70);
    const b = 12 + roll(s, 80);
    const c = 103 + roll(s, 800);
    return [`${a} × ${b} + ${c}`, said(a * b + c), ...near(a * b + c)];
  }
  const a = 41 + roll(s, 56);
  const b = 13 + roll(s, 26);
  return [`${a}² − ${b}²`, said(a * a - b * b), ...near(a * a - b * b)];
}

/** A problem that wants a formula and then the arithmetic. */
function problem(s: Dice): Raw {
  const kind = roll(s, 4);
  if (kind === 0) {
    const m = 2 * (4 + roll(s, 20));
    const v = 7 + roll(s, 18);
    const e = (m / 2) * v * v;
    return [`Kinetic energy of ${m} kg at ${v} m/s, in joules?`, said(e), ...near(e)];
  }
  if (kind === 1) {
    const n = 37 + roll(s, 60);
    const t = (n * (n + 1)) / 2;
    return [`Add every whole number from 1 to ${n}.`, said(t), ...near(t)];
  }
  if (kind === 2) {
    const a = 11 + roll(s, 30);
    const b = a + 2 * (3 + roll(s, 9));
    const h = 7 + roll(s, 20);
    const area = ((a + b) / 2) * h;
    return [`Area of a trapezoid: sides ${a} and ${b}, height ${h}?`, said(area), ...near(area)];
  }
  const t = 4 + roll(s, 15);
  return [`Dropped for ${t} seconds at 10 m/s². How far, in meters?`, said(5 * t * t), ...near(5 * t * t)];
}

/** Deal a question's choices: the right one and as many wrong ones as there is room for, in any order. */
function deal(s: Dice, [ask, right, ...wrong]: Raw, needs: Needs, size: number): Question {
  const rest = [...wrong];
  const choices: string[] = [];
  while (choices.length < size - 1 && rest.length > 0) choices.push(rest.splice(roll(s, rest.length), 1)[0] as string);
  const at = roll(s, choices.length + 1);
  choices.splice(at, 0, right);
  return { ask, needs, choices, right: at };
}

/** The facts in an order of the run's own, so no run asks one twice. */
export function shuffled(s: Dice): number[] {
  const left = FACTS.map((_, i) => i);
  const out: number[] = [];
  while (left.length > 0) out.push(left.splice(roll(s, left.length), 1)[0] as number);
  return out;
}

/** A paper: one question for each of `needs`, in that order. Facts are taken off the front of `facts`. */
export function paper(s: Dice, needs: readonly Needs[], size: number, facts: number[]): Question[] {
  return needs.map((need) => {
    const raw = need === 'calc' ? sum(s) : need === 'both' ? problem(s) : (FACTS[facts.shift() ?? 0] as Raw);
    return deal(s, raw, need, size);
  });
}

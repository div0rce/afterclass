// Afterclass — the light on the street (docs/FRONTEND.md §9c-2): what the sun, the sky, the road and the glass
// look like at each time of day in each weather. The street and the red bus are painted with it (scripts/ride-art.mjs),
// and so is anything else that stands on that street. Colors only, and where the light comes from.

/** The times of day that have a drawing of their own. Sunrise is drawn as sunset is. */
export const LIGHTS = ['day', 'dusk', 'night'];
/** What the weather is doing. `white` is snow lying under a clear sky. */
export const AIRS = ['clear', 'cloud', 'rain', 'snow', 'white'];
/** The trees: in leaf, turning, or bare. With snow about they are always bare. */
export const LEAVES = ['green', 'fall', 'bare'];
/** The leaves a street is drawn with in a weather. */
export const leavesIn = (air) => (air === 'snow' || air === 'white' ? ['bare'] : LEAVES);

// `steps` is a surface from its darkest side to its lit one. `puffs` is a cloud the same way.
const SKIES = {
  day: {
    clear: { sun: [0.35, 0.6, 0.72], steps: ['#807eb0', '#b2aece', '#e2dee6', '#fffcf4'], top: '#3fa4ee', low: '#a8defa', road: '#5d6070', walk: '#d9d0bf', puffs: ['#a9cdea', '#cfe5f6', '#eef7fd', '#ffffff'] },
    dull: { sun: [0.2, 0.45, 0.87], steps: ['#73798f', '#a3a9bd', '#c3c9d6', '#d3d9e2'], top: '#8296ad', low: '#c6d1da', road: '#555a69', walk: '#c2bfb8', puffs: ['#8a9bb0', '#a3b2c3', '#bac6d2', '#cfd8e0'] },
  },
  dusk: {
    clear: { sun: [0.62, 0.55, 0.42], steps: ['#5c4a8a', '#94709e', '#ecaa96', '#ffd6aa'], top: '#3a3f8f', low: '#ff9a6b', road: '#565672', walk: '#c9b6b4', puffs: ['#8a5f9c', '#d98796', '#ffbf9b', '#ffe3bd'] },
    dull: { sun: [0.3, 0.5, 0.8], steps: ['#56527e', '#7d76a0', '#a698b6', '#bfabbf'], top: '#4a4d7c', low: '#b08fa3', road: '#4d4e68', walk: '#aba3b0', puffs: ['#55537f', '#6d6790', '#877c9f', '#a292ab'] },
  },
  night: {
    clear: { sun: [0.42, 0.62, 0.66], steps: ['#545ca8', '#8088ce', '#b2b8ea', '#e2e4fa'], top: '#090d2b', low: '#27306f', road: '#4a4c66', walk: '#a7a9c9', puffs: ['#141a48', '#1c2460', '#29337a', '#3b4796'] },
    dull: { sun: [0.3, 0.5, 0.8], steps: ['#4b5388', '#6c74a6', '#8c94c0', '#a2aacf'], top: '#131731', low: '#333b62', road: '#42445c', walk: '#9295b0', puffs: ['#1c2140', '#262c4e', '#31385d', '#3f476e'] },
  },
};

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));

/** Everything that depends on the sky. Colors come as red, green and blue, 0 to 255. */
export function lightOf(light, air) {
  const dull = air === 'cloud' || air === 'rain' || air === 'snow';
  const of = SKIES[light][dull ? 'dull' : 'clear'];
  const long = Math.hypot(...of.sun);
  return {
    /** Toward the sun or the moon, one long. Under clouds nothing throws a shadow. */
    sun: of.sun.map((v) => v / long),
    shadows: !dull,
    steps: of.steps.map(rgb),
    top: rgb(of.top),
    low: rgb(of.low),
    road: rgb(of.road),
    walk: rgb(of.walk),
    puffs: of.puffs.map(rgb),
    dull,
    dark: light !== 'day',
    /** Headlamps, the cabin and the lamps along the walk are on: after sunset, and in the day under clouds. */
    lamps: light !== 'day' || dull,
    snow: air === 'snow' || air === 'white',
    /** How wet the road is, 0 to 1. */
    wet: air === 'rain' ? 1 : light === 'day' ? 0.4 : 1,
  };
}

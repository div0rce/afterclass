// @quad/config — Rutgers–New Brunswick's campus buses (tenant #1 data only), for the Rides tab (docs/BUSES.md §10).
// The routes and the order of their stops are the university's fall 2026 route pages
// (ipo.rutgers.edu/dots/weekday-routes-nb, read 2027-01-02). Three things are NOT the university's: where each stop
// and building is was put down by eye, without a map service; the roads are straight pieces through a few points;
// and how often a line comes is our plain reading of pages whose tables do not say which hours they mean. So this
// stands in until the published feed is allowed, and the feed's own stops, roads and times then replace all of it.
// The colors are ours too, kept apart from each other: the official ones come with the feed.
import { transit } from '@quad/core';

type At = transit.LatLon;
const stop = (id: string, name: string, zone: string, lat: number, lon: number): transit.Stop => ({ id, name, zone, at: [lat, lon] });
const CA = 'College Ave';
const BU = 'Busch';
const LI = 'Livingston';
const CD = 'Cook/Douglass';

const STOPS: readonly transit.Stop[] = [
  stop('casc', 'College Ave Student Center', CA, 40.50285, -74.45218),
  stop('yard', 'The Yard', CA, 40.49958, -74.44815),
  stop('sac-n', 'Student Activities Center (north)', CA, 40.50395, -74.44889),
  stop('sac-s', 'Student Activities Center (south)', CA, 40.50365, -74.44925),
  stop('stadium', 'Stadium West Lot', BU, 40.5143, -74.46584),
  stop('hill-n', 'Hill Center (north)', BU, 40.5219, -74.46327),
  stop('hill-s', 'Hill Center (south)', BU, 40.52174, -74.46277),
  stop('science', 'Science Buildings', BU, 40.52386, -74.46397),
  stop('allison', 'Allison Road Classrooms', BU, 40.52355, -74.46504),
  stop('bsc', 'Busch Student Center', BU, 40.52366, -74.45813),
  stop('werblin', 'Werblin Rec Center', BU, 40.51876, -74.4576),
  stop('rodkin', 'Rodkin Center', BU, 40.5172, -74.464),
  stop('lsc', 'Livingston Student Center', LI, 40.52369, -74.43659),
  stop('quads', 'The Quads', LI, 40.51996, -74.43364),
  stop('plaza', 'Livingston Plaza', LI, 40.5251, -74.43873),
  stop('arena', "Jersey Mike's Arena", LI, 40.52543, -74.4411),
  stop('redoak', 'Red Oak Lane', CD, 40.483, -74.43757),
  stop('lipman', 'Lipman Hall', CD, 40.4811, -74.43627),
  stop('biel', 'Biel Road', CD, 40.47988, -74.43253),
  stop('henderson', 'Henderson', CD, 40.48099, -74.42868),
  stop('gibbons', 'Gibbons', CD, 40.4852, -74.43196),
  stop('college', 'College Hall', CD, 40.48555, -74.43713),
  stop('socam-s', 'SoCam (southbound)', CA, 40.4927, -74.4426),
  stop('socam-n', 'SoCam (northbound)', CA, 40.49285, -74.4422),
];
const AT = new Map(STOPS.map((s) => [s.id, s.at]));

// Where the road between two parts of campus bends: over the river on Route 18, and along George Street.
const BRIDGE: readonly At[] = [[40.5055, -74.4448], [40.5085, -74.4432]];
const TO_BUSCH: readonly At[] = [...BRIDGE, [40.5125, -74.4472], [40.5128, -74.4575]];
const TO_LIVI: readonly At[] = [...BRIDGE, [40.5155, -74.4425], [40.521, -74.4425]];
const ACROSS: readonly At[] = [[40.5228, -74.4535], [40.5232, -74.4455]];
const HIGHWAY: readonly At[] = [[40.489, -74.4345], [40.4955, -74.4375], [40.5015, -74.4415], [40.5085, -74.4432]];
const GEORGE: readonly At[] = [[40.4965, -74.4452], [40.4985, -74.4463]];
const ZONE = new Map(STOPS.map((s) => [s.id, s.zone!]));
const back = (road: readonly At[]): readonly At[] => [...road].reverse();
const ROADS: Readonly<Record<string, readonly At[]>> = {
  [`${CA}>${BU}`]: TO_BUSCH, [`${BU}>${CA}`]: back(TO_BUSCH), [`${CA}>${LI}`]: TO_LIVI, [`${LI}>${CA}`]: back(TO_LIVI),
  [`${BU}>${LI}`]: ACROSS, [`${LI}>${BU}`]: back(ACROSS), [`${CD}>${BU}`]: [...HIGHWAY, [40.5125, -74.4472], [40.5128, -74.4575]], [`${BU}>${CD}`]: back([...HIGHWAY, [40.5125, -74.4472], [40.5128, -74.4575]]),
  [`${CD}>${LI}`]: [...HIGHWAY, [40.5155, -74.4425], [40.521, -74.4425]], [`${LI}>${CD}`]: back([...HIGHWAY, [40.5155, -74.4425], [40.521, -74.4425]]),
  [`${CD}>${CA}`]: GEORGE, [`${CA}>${CD}`]: [],
};

/** A bus's pace between stops on these roads, and the time it stands at each. */
const MPS = 8;
const STAND_S = 25;
const WEEKDAYS = [1, 2, 3, 4, 5];
const WEEKEND = [0, 6];
const h = (hour: number, minute = 0): number => hour * 60 + minute;
const runs = (days: readonly number[], ...spans: readonly (readonly [number, number, number])[]): transit.Service[] => spans.map(([from, to, every]) => ({ days, from, to, every }));

function line(name: string, color: string, stops: readonly string[], service: readonly transit.Service[]): transit.Line {
  const path: At[] = [];
  const secs: number[] = [];
  stops.forEach((id, i) => {
    const next = stops[(i + 1) % stops.length]!;
    const way = [AT.get(id)!, ...(ZONE.get(id) === ZONE.get(next) ? [] : ROADS[`${ZONE.get(id)}>${ZONE.get(next)}`]!), AT.get(next)!];
    path.push(...way.slice(0, -1));
    secs.push(Math.round(way.slice(1).reduce((n, p, k) => n + transit.meters(way[k]!, p), 0) * 1.2 / MPS + STAND_S));
  });
  return { id: name.toLowerCase().replace(/[^a-z0-9]/g, ''), name, color, ink: transit.readsOn(color), stops, loop: true, secs, path, service };
}

const LINES: readonly transit.Line[] = [
  line('A', '#e0402f', ['casc', 'yard', 'sac-n', 'stadium', 'hill-n', 'science', 'bsc', 'werblin'], runs(WEEKDAYS, [h(7), h(10, 30), 6], [h(10, 30), h(21), 10])),
  line('B', '#1f9d55', ['lsc', 'quads', 'hill-n', 'science', 'bsc', 'plaza'], runs(WEEKDAYS, [h(7), h(21, 30), 8])),
  line('BL', '#7a5cd6', ['arena', 'lsc', 'quads', 'bsc', 'rodkin', 'stadium', 'hill-n', 'science'], runs(WEEKDAYS, [h(7), h(21, 30), 15])),
  line('C', '#8a6a3b', ['stadium', 'hill-n', 'allison', 'hill-s'], runs(WEEKDAYS, [h(7, 30), h(22), 10])),
  line('EE', '#f2c230', ['casc', 'yard', 'socam-s', 'redoak', 'lipman', 'biel', 'henderson', 'gibbons', 'college', 'socam-n', 'sac-n'], runs(WEEKDAYS, [h(6), h(7), 18], [h(7), h(19), 7], [h(19), h(23), 12], [h(23), h(26, 30), 18])),
  line('F', '#ff7f32', ['redoak', 'lipman', 'college', 'sac-n', 'yard'], runs(WEEKDAYS, [h(7), h(21), 6])),
  line('H', '#1d5fd1', ['casc', 'yard', 'sac-n', 'werblin', 'bsc', 'allison', 'hill-s', 'stadium'], runs(WEEKDAYS, [h(6), h(7), 16], [h(7), h(19), 8], [h(19), h(26, 30), 16])),
  line('LX', '#12a5b8', ['casc', 'yard', 'sac-n', 'plaza', 'lsc', 'quads'], runs(WEEKDAYS, [h(6), h(7), 15], [h(7), h(19), 6], [h(19), h(26, 30), 15])),
  line('REXB', '#d6337c', ['redoak', 'lipman', 'college', 'hill-n', 'allison', 'hill-s'], runs(WEEKDAYS, [h(7), h(19), 12], [h(19), h(23), 18])),
  line('REXL', '#5b7f1a', ['redoak', 'lipman', 'college', 'plaza', 'lsc'], runs(WEEKDAYS, [h(7), h(19), 9], [h(19), h(23), 18])),
  line('WKND 1', '#344054', ['casc', 'yard', 'sac-n', 'science', 'bsc', 'plaza', 'lsc', 'quads', 'sac-s', 'socam-s', 'redoak', 'lipman', 'biel', 'henderson', 'gibbons', 'college', 'socam-n'], runs(WEEKEND, [h(0), h(7), 60], [h(7), h(24), 20])),
  line('WKND 2', '#a03fb8', ['casc', 'yard', 'socam-s', 'redoak', 'lipman', 'biel', 'henderson', 'gibbons', 'college', 'socam-n', 'sac-n', 'quads', 'lsc', 'plaza', 'bsc', 'allison', 'hill-s', 'stadium'], runs(WEEKEND, [h(0), h(7), 60], [h(7), h(24), 20])),
];

const place = (kind: transit.Place['kind'], zone: string) => (id: string, name: string, lat: number, lon: number, ...codes: string[]): transit.Place => ({ id, name, zone, kind, at: [lat, lon], ...(codes.length ? { codes } : {}) });
const ca = place('class', CA);
const bu = place('class', BU);
const li = place('class', LI);
const cd = place('class', CD);

// Buildings by the codes a schedule prints (dcs.rutgers.edu/classrooms/building-identification-codes, read 2027-01-02).
const CLASSES: readonly transit.Place[] = [
  ca('ab', 'Academic Building', 40.50215, -74.4511, 'AB', 'ABE', 'ABW'), ca('bishop', 'Bishop House', 40.5003, -74.4523, 'BH'), ca('campbell', 'Campbell Hall', 40.5035, -74.4497, 'CA'),
  ca('comm', 'Communication and Information', 40.5052, -74.4527, 'CI'), ca('education', 'Graduate School of Education', 40.4998, -74.4466, 'ED'), ca('freling', 'Frelinghuysen Hall', 40.5037, -74.4489, 'FH'),
  ca('honors', 'Honors College', 40.5016, -74.4505, 'HC'), ca('milledoler', 'Milledoler Hall', 40.4993, -74.4473, 'MI'), ca('murray', 'Murray Hall', 40.4989, -74.4467, 'MU'), ca('scott', 'Scott Hall', 40.4996, -74.4476, 'SC'),
  ca('vandyke', 'Van Dyck Hall', 40.4985, -74.4472, 'VD'), ca('voorhees', 'Voorhees Hall', 40.4988, -74.4455, 'VH'), ca('zimmerli', 'Zimmerli Art Museum', 40.4999, -74.4459, 'ZAM'),
  bu('arc', 'Allison Road Classroom Building', 40.5237, -74.4655, 'ARC'), bu('bme', 'Biomedical Engineering', 40.5245, -74.4625, 'BME'), bu('ccb', 'Chemistry Building', 40.5246, -74.4648, 'CCB'), bu('core', 'CoRE Building', 40.5213, -74.4613, 'COR'),
  bu('engineering', 'Engineering Building', 40.5221, -74.4605, 'EN'), bu('hill', 'Hill Center', 40.5218, -74.4636, 'HLL'), bu('pharmacy', 'Pharmacy Building', 40.5249, -74.4667, 'PH'), bu('weeks', 'Weeks Hall', 40.5219, -74.4592, 'RWH'),
  bu('serc', 'Science and Engineering Resource Center', 40.5229, -74.4629, 'SEC'), bu('wright', 'Wright Labs', 40.5244, -74.4641, 'WL'),
  li('beck', 'Beck Hall', 40.5233, -74.4379, 'BE'), li('lucy', 'Lucy Stone Hall', 40.5229, -74.4386, 'LSH'), li('cinema', 'Rutgers Cinema', 40.5248, -74.4374, 'RC'), li('tillett', 'Tillett Hall', 40.5225, -74.4366, 'TIL'),
  cd('arthistory', 'Art History Hall', 40.4852, -74.4358, 'ARH'), cd('biosci', 'Biological Sciences Building', 40.4843, -74.4363, 'BIO'), cd('blake', 'Blake Hall', 40.4809, -74.4375, 'BL'), cd('bartlett', 'Bartlett Hall', 40.4815, -74.4352, 'BT'),
  cd('cdl', 'Cook/Douglass Lecture Hall', 40.4818, -74.4371, 'CDL'), cd('davison', 'Davison Hall', 40.4838, -74.4354, 'DAV'), cd('foran', 'Foran Hall', 40.4793, -74.4362, 'FOR'), cd('foodsci', 'Food Science Building', 40.4789, -74.4355, 'FS', 'FNH'),
  cd('hickman', 'Hickman Hall', 40.4853, -74.4382, 'HCK'), cd('heldrich', 'Heldrich Science Building', 40.4848, -74.437, 'HSB'), cd('loree', 'Loree Building', 40.4842, -74.4376, 'LOR'), cd('ruthadams', 'Ruth Adams Building', 40.4856, -74.4365, 'RAB'),
  cd('thompson', 'Thompson Hall', 40.4812, -74.4367, 'TH'), cd('waller', 'Waller Hall', 40.4816, -74.4381, 'WAL'),
];
const spot = (zone: string, id: string, name: string, lat: number, lon: number): transit.Place => place('spot', zone)(id, name, lat, lon);
const SPOTS: readonly transit.Place[] = [
  spot(CA, 'at-casc', 'College Ave Student Center', 40.5026, -74.4517), spot(CA, 'at-yard', 'The Yard', 40.4999, -74.4484), spot(CA, 'alexander', 'Alexander Library', 40.5051, -74.4521), spot(CA, 'gym', 'College Ave Gym', 40.5033, -74.4512), spot(CA, 'at-sac', 'Student Activities Center', 40.5039, -74.4491),
  spot(BU, 'at-bsc', 'Busch Student Center', 40.5232, -74.4585), spot(BU, 'at-werblin', 'Werblin Rec Center', 40.5192, -74.4572), spot(BU, 'stadium', 'SHI Stadium', 40.5138, -74.4648), spot(BU, 'lsm', 'Library of Science and Medicine', 40.5262, -74.4661),
  spot(LI, 'at-lsc', 'Livingston Student Center', 40.524, -74.4368), spot(LI, 'at-arena', "Jersey Mike's Arena", 40.5256, -74.4411), spot(LI, 'at-plaza', 'Livingston Plaza', 40.5253, -74.4383),
  spot(CD, 'at-dsc', 'Douglass Student Center', 40.4848, -74.4366), spot(CD, 'at-csc', 'Cook Student Center', 40.4797, -74.4344), spot(CD, 'passion', 'Passion Puddle', 40.4823, -74.4364),
];
/** Where people live. A friend nearest to one of these is shown only as being on that part of campus. */
const HOMES: readonly transit.Place[] = ([
  [CA, 40.5011, -74.4497], [CA, 40.5046, -74.4484], [CA, 40.5028, -74.4473], [CA, 40.4972, -74.4451], [CA, 40.5067, -74.4536], [CA, 40.4927, -74.443], [BU, 40.5179, -74.4611], [BU, 40.5206, -74.4562], [BU, 40.5255, -74.4592], [BU, 40.5187, -74.4664],
  [LI, 40.5197, -74.4327], [LI, 40.5208, -74.4345], [LI, 40.5219, -74.4339], [LI, 40.5264, -74.4373], [CD, 40.4828, -74.4386], [CD, 40.4802, -74.4322], [CD, 40.4812, -74.4291], [CD, 40.4861, -74.4327], [CD, 40.4866, -74.4352], [CD, 40.4781, -74.4306],
] as const).map(([zone, lat, lon], i) => place('home', zone)(`home-${i + 1}`, zone, lat, lon));

export const RUTGERS: transit.Network = { stops: STOPS, lines: LINES, places: [...CLASSES, ...SPOTS, ...HOMES], rough: true };

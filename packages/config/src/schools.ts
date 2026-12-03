// @quad/config — the schools students can ask for, and the rules for the address they ask with.
//
// A school here is NOT a tenant. Tenants (campuses that can play) live in `tenants.ts` and nowhere
// else; this list only gives the "Add your school" search something to find and tells the API which
// email domains belong to which school. A school becomes playable only when a person adds it to
// `TENANTS` (docs/MULTI_TENANCY.md, "Launching an approved school").

export interface SchoolSeed {
  /** Stable key, used in links. It becomes the tenant slug if the school ever launches. */
  readonly slug: string;
  readonly name: string;
  /** Lowercase email domains. An address on one of these, or on a subdomain of one, belongs here. */
  readonly domains: readonly string[];
}

const school = (slug: string, name: string, ...domains: string[]): SchoolSeed => ({ slug, name, domains });

// Hand-written, and deliberately incomplete: a school is listed only when its email domain is
// certain. A school that is missing can still be requested by name; staff then verify its domain.
// University systems that share one mail domain across campuses are left out for that reason.
export const SCHOOLS: readonly SchoolSeed[] = [
  // New Jersey and nearby
  school('rutgers', 'Rutgers University', 'rutgers.edu'),
  school('princeton', 'Princeton University', 'princeton.edu'),
  school('njit', 'New Jersey Institute of Technology', 'njit.edu'),
  school('rowan', 'Rowan University', 'rowan.edu'),
  school('montclair', 'Montclair State University', 'montclair.edu'),
  school('tcnj', 'The College of New Jersey', 'tcnj.edu'),
  school('seton-hall', 'Seton Hall University', 'shu.edu'),
  school('stevens', 'Stevens Institute of Technology', 'stevens.edu'),
  school('kean', 'Kean University', 'kean.edu'),
  school('william-paterson', 'William Paterson University', 'wpunj.edu'),
  school('rider', 'Rider University', 'rider.edu'),
  school('monmouth', 'Monmouth University', 'monmouth.edu'),
  school('stockton', 'Stockton University', 'stockton.edu'),
  school('ramapo', 'Ramapo College of New Jersey', 'ramapo.edu'),
  school('fairleigh-dickinson', 'Fairleigh Dickinson University', 'fdu.edu'),
  school('saint-peters', "Saint Peter's University", 'saintpeters.edu'),
  school('njcu', 'New Jersey City University', 'njcu.edu'),
  school('penn-state', 'Pennsylvania State University', 'psu.edu'),
  school('temple', 'Temple University', 'temple.edu'),
  school('drexel', 'Drexel University', 'drexel.edu'),
  school('penn', 'University of Pennsylvania', 'upenn.edu'),
  school('villanova', 'Villanova University', 'villanova.edu'),
  school('lehigh', 'Lehigh University', 'lehigh.edu'),
  school('lafayette', 'Lafayette College', 'lafayette.edu'),
  school('bucknell', 'Bucknell University', 'bucknell.edu'),
  school('saint-josephs', "Saint Joseph's University", 'sju.edu'),
  school('west-chester', 'West Chester University', 'wcupa.edu'),
  school('pitt', 'University of Pittsburgh', 'pitt.edu'),
  school('carnegie-mellon', 'Carnegie Mellon University', 'cmu.edu'),
  school('nyu', 'New York University', 'nyu.edu'),
  school('columbia', 'Columbia University', 'columbia.edu'),
  school('barnard', 'Barnard College', 'barnard.edu'),
  school('fordham', 'Fordham University', 'fordham.edu'),
  school('hofstra', 'Hofstra University', 'hofstra.edu'),
  school('st-johns', "St. John's University", 'stjohns.edu'),
  school('pace', 'Pace University', 'pace.edu'),
  school('new-school', 'The New School', 'newschool.edu'),
  school('stony-brook', 'Stony Brook University', 'stonybrook.edu'),
  school('binghamton', 'Binghamton University', 'binghamton.edu'),
  school('buffalo', 'University at Buffalo', 'buffalo.edu'),
  school('albany', 'University at Albany', 'albany.edu'),
  school('cornell', 'Cornell University', 'cornell.edu'),
  school('syracuse', 'Syracuse University', 'syr.edu'),
  school('rochester', 'University of Rochester', 'rochester.edu'),
  school('rit', 'Rochester Institute of Technology', 'rit.edu'),
  school('rpi', 'Rensselaer Polytechnic Institute', 'rpi.edu'),
  school('maryland', 'University of Maryland', 'umd.edu'),
  school('umbc', 'University of Maryland, Baltimore County', 'umbc.edu'),
  school('towson', 'Towson University', 'towson.edu'),
  school('johns-hopkins', 'Johns Hopkins University', 'jhu.edu', 'jh.edu'),
  school('delaware', 'University of Delaware', 'udel.edu'),

  // New England
  school('harvard', 'Harvard University', 'harvard.edu'),
  school('yale', 'Yale University', 'yale.edu'),
  school('brown', 'Brown University', 'brown.edu'),
  school('dartmouth', 'Dartmouth College', 'dartmouth.edu'),
  school('mit', 'Massachusetts Institute of Technology', 'mit.edu'),
  school('tufts', 'Tufts University', 'tufts.edu'),
  school('boston-university', 'Boston University', 'bu.edu'),
  school('boston-college', 'Boston College', 'bc.edu'),
  school('northeastern', 'Northeastern University', 'northeastern.edu'),
  school('brandeis', 'Brandeis University', 'brandeis.edu'),
  school('wpi', 'Worcester Polytechnic Institute', 'wpi.edu'),
  school('umass', 'University of Massachusetts Amherst', 'umass.edu'),
  school('uconn', 'University of Connecticut', 'uconn.edu'),
  school('vermont', 'University of Vermont', 'uvm.edu'),
  school('new-hampshire', 'University of New Hampshire', 'unh.edu'),
  school('rhode-island', 'University of Rhode Island', 'uri.edu'),
  school('williams', 'Williams College', 'williams.edu'),
  school('amherst', 'Amherst College', 'amherst.edu'),
  school('wellesley', 'Wellesley College', 'wellesley.edu'),
  school('wesleyan', 'Wesleyan University', 'wesleyan.edu'),
  school('middlebury', 'Middlebury College', 'middlebury.edu'),
  school('bowdoin', 'Bowdoin College', 'bowdoin.edu'),

  // Mid-Atlantic and South
  school('georgetown', 'Georgetown University', 'georgetown.edu'),
  school('george-washington', 'George Washington University', 'gwu.edu'),
  school('american', 'American University', 'american.edu'),
  school('howard', 'Howard University', 'howard.edu'),
  school('virginia', 'University of Virginia', 'virginia.edu'),
  school('virginia-tech', 'Virginia Tech', 'vt.edu'),
  school('george-mason', 'George Mason University', 'gmu.edu'),
  school('vcu', 'Virginia Commonwealth University', 'vcu.edu'),
  school('james-madison', 'James Madison University', 'jmu.edu'),
  school('william-mary', 'College of William & Mary', 'wm.edu'),
  school('west-virginia', 'West Virginia University', 'wvu.edu'),
  school('unc', 'University of North Carolina at Chapel Hill', 'unc.edu'),
  school('nc-state', 'North Carolina State University', 'ncsu.edu'),
  school('duke', 'Duke University', 'duke.edu'),
  school('wake-forest', 'Wake Forest University', 'wfu.edu'),
  school('south-carolina', 'University of South Carolina', 'sc.edu'),
  school('clemson', 'Clemson University', 'clemson.edu'),
  school('georgia', 'University of Georgia', 'uga.edu'),
  school('georgia-tech', 'Georgia Institute of Technology', 'gatech.edu'),
  school('georgia-state', 'Georgia State University', 'gsu.edu'),
  school('emory', 'Emory University', 'emory.edu'),
  school('spelman', 'Spelman College', 'spelman.edu'),
  school('morehouse', 'Morehouse College', 'morehouse.edu'),
  school('florida', 'University of Florida', 'ufl.edu'),
  school('florida-state', 'Florida State University', 'fsu.edu'),
  school('ucf', 'University of Central Florida', 'ucf.edu'),
  school('usf', 'University of South Florida', 'usf.edu'),
  school('fiu', 'Florida International University', 'fiu.edu'),
  school('miami', 'University of Miami', 'miami.edu'),
  school('alabama', 'University of Alabama', 'ua.edu'),
  school('auburn', 'Auburn University', 'auburn.edu'),
  school('ole-miss', 'University of Mississippi', 'olemiss.edu'),
  school('mississippi-state', 'Mississippi State University', 'msstate.edu'),
  school('lsu', 'Louisiana State University', 'lsu.edu'),
  school('tulane', 'Tulane University', 'tulane.edu'),
  school('tennessee', 'University of Tennessee, Knoxville', 'utk.edu'),
  school('vanderbilt', 'Vanderbilt University', 'vanderbilt.edu'),
  school('kentucky', 'University of Kentucky', 'uky.edu'),
  school('louisville', 'University of Louisville', 'louisville.edu'),
  school('arkansas', 'University of Arkansas', 'uark.edu'),

  // Midwest
  school('michigan', 'University of Michigan', 'umich.edu'),
  school('michigan-state', 'Michigan State University', 'msu.edu'),
  school('ohio-state', 'The Ohio State University', 'osu.edu'),
  school('ohio-university', 'Ohio University', 'ohio.edu'),
  school('miami-ohio', 'Miami University', 'miamioh.edu'),
  school('cincinnati', 'University of Cincinnati', 'uc.edu'),
  school('kent-state', 'Kent State University', 'kent.edu'),
  school('case-western', 'Case Western Reserve University', 'case.edu'),
  school('oberlin', 'Oberlin College', 'oberlin.edu'),
  school('indiana', 'Indiana University', 'iu.edu', 'indiana.edu'),
  school('purdue', 'Purdue University', 'purdue.edu'),
  school('notre-dame', 'University of Notre Dame', 'nd.edu'),
  school('illinois', 'University of Illinois Urbana-Champaign', 'illinois.edu'),
  school('uic', 'University of Illinois Chicago', 'uic.edu'),
  school('northwestern', 'Northwestern University', 'northwestern.edu'),
  school('uchicago', 'University of Chicago', 'uchicago.edu'),
  school('depaul', 'DePaul University', 'depaul.edu'),
  school('loyola-chicago', 'Loyola University Chicago', 'luc.edu'),
  school('wisconsin', 'University of Wisconsin-Madison', 'wisc.edu'),
  school('marquette', 'Marquette University', 'marquette.edu'),
  school('minnesota', 'University of Minnesota', 'umn.edu'),
  school('iowa', 'University of Iowa', 'uiowa.edu'),
  school('iowa-state', 'Iowa State University', 'iastate.edu'),
  school('washu', 'Washington University in St. Louis', 'wustl.edu'),
  school('kansas', 'University of Kansas', 'ku.edu'),
  school('kansas-state', 'Kansas State University', 'ksu.edu'),
  school('nebraska', 'University of Nebraska-Lincoln', 'unl.edu'),

  // Texas and the Southwest
  school('texas', 'University of Texas at Austin', 'utexas.edu'),
  school('texas-am', 'Texas A&M University', 'tamu.edu'),
  school('texas-tech', 'Texas Tech University', 'ttu.edu'),
  school('houston', 'University of Houston', 'uh.edu'),
  school('ut-dallas', 'University of Texas at Dallas', 'utdallas.edu'),
  school('unt', 'University of North Texas', 'unt.edu'),
  school('rice', 'Rice University', 'rice.edu'),
  school('smu', 'Southern Methodist University', 'smu.edu'),
  school('tcu', 'Texas Christian University', 'tcu.edu'),
  school('baylor', 'Baylor University', 'baylor.edu'),
  school('oklahoma', 'University of Oklahoma', 'ou.edu'),
  school('oklahoma-state', 'Oklahoma State University', 'okstate.edu'),
  school('arizona', 'University of Arizona', 'arizona.edu'),
  school('arizona-state', 'Arizona State University', 'asu.edu'),
  school('new-mexico', 'University of New Mexico', 'unm.edu'),
  school('nevada-reno', 'University of Nevada, Reno', 'unr.edu'),

  // Mountain and West
  school('colorado', 'University of Colorado Boulder', 'colorado.edu'),
  school('colorado-state', 'Colorado State University', 'colostate.edu'),
  school('utah', 'University of Utah', 'utah.edu'),
  school('utah-state', 'Utah State University', 'usu.edu'),
  school('byu', 'Brigham Young University', 'byu.edu'),
  school('wyoming', 'University of Wyoming', 'uwyo.edu'),
  school('idaho', 'University of Idaho', 'uidaho.edu'),
  school('boise-state', 'Boise State University', 'boisestate.edu'),
  school('washington', 'University of Washington', 'uw.edu', 'washington.edu'),
  school('washington-state', 'Washington State University', 'wsu.edu'),
  school('gonzaga', 'Gonzaga University', 'gonzaga.edu'),
  school('oregon', 'University of Oregon', 'uoregon.edu'),
  school('oregon-state', 'Oregon State University', 'oregonstate.edu'),
  school('stanford', 'Stanford University', 'stanford.edu'),
  school('caltech', 'California Institute of Technology', 'caltech.edu'),
  school('usc', 'University of Southern California', 'usc.edu'),
  school('pepperdine', 'Pepperdine University', 'pepperdine.edu'),
  school('santa-clara', 'Santa Clara University', 'scu.edu'),
  school('pomona', 'Pomona College', 'pomona.edu'),
  school('berkeley', 'University of California, Berkeley', 'berkeley.edu'),
  school('ucla', 'University of California, Los Angeles', 'ucla.edu'),
  school('ucsd', 'University of California, San Diego', 'ucsd.edu'),
  school('uc-davis', 'University of California, Davis', 'ucdavis.edu'),
  school('uc-irvine', 'University of California, Irvine', 'uci.edu'),
  school('ucsb', 'University of California, Santa Barbara', 'ucsb.edu'),
  school('ucsc', 'University of California, Santa Cruz', 'ucsc.edu'),
  school('uc-riverside', 'University of California, Riverside', 'ucr.edu'),
  school('uc-merced', 'University of California, Merced', 'ucmerced.edu'),
  school('sdsu', 'San Diego State University', 'sdsu.edu'),
  school('sjsu', 'San Jose State University', 'sjsu.edu'),
  school('sfsu', 'San Francisco State University', 'sfsu.edu'),
  school('cal-poly', 'California Polytechnic State University', 'calpoly.edu'),
  school('csulb', 'California State University, Long Beach', 'csulb.edu'),
  school('csuf', 'California State University, Fullerton', 'fullerton.edu'),
];

/** Slugs a school can never take: they are pages under /schools. */
export const RESERVED_SCHOOL_SLUGS: readonly string[] = ['confirm', 'unsubscribe', 'interest'];

/**
 * A school's name reduced to what makes two spellings the same school: lowercase letters and digits,
 * accents and punctuation gone, no leading "the". "The Ohio State University!" and
 * "ohio state university" share a key.
 */
export function schoolKey(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the /, '');
}

/** A link-safe slug for a school someone typed in. */
export function schoolSlug(name: string): string {
  return schoolKey(name).replace(/ /g, '-');
}

const SCHOOL_NAME_PATTERN = /^[\p{L}\p{N} .,'’&()–-]{3,80}$/u;

/**
 * Whether a name someone typed can stand as a school's name: letters, digits and the punctuation
 * real names use. Links ("example.com"), markup, emoji and phone numbers are refused, because the
 * name is repeated in the confirmation mail and that mail must not carry anyone's message.
 */
export function isSchoolName(name: string): boolean {
  return (
    SCHOOL_NAME_PATTERN.test(name) &&
    !/[\p{L}\p{N}]{2,}\.\p{L}{2,}/u.test(name) &&
    (name.match(/\p{N}/gu)?.length ?? 0) <= 4 &&
    schoolKey(name).length >= 3
  );
}

/**
 * One address, one spelling: trimmed, lowercased, and without a "+tag", so the variants of one
 * mailbox cannot be counted twice. Null when it is not an email address.
 */
export function normalizeSchoolEmail(raw: string): string | null {
  const value = raw.trim().toLowerCase();
  if (value.length > 254) return null;
  const match = /^([a-z0-9._%'-]+)(?:\+[^@\s]*)?@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/.exec(value);
  return match ? `${match[1]}@${match[2]}` : null;
}

// ponytail: the providers students most often type by mistake, not a complete list. An address here
// gets a clearer message; any other non-university address is refused by the domain rules anyway.
const PUBLIC_MAIL_DOMAINS = new Set([
  'gmail.com', 'googlemail.com', 'yahoo.com', 'ymail.com', 'outlook.com', 'hotmail.com', 'live.com', 'msn.com',
  'icloud.com', 'me.com', 'mac.com', 'aol.com', 'proton.me', 'protonmail.com', 'pm.me', 'gmx.com', 'gmx.net',
  'mail.com', 'zoho.com', 'yandex.com', 'fastmail.com', 'hey.com', 'duck.com', 'tutanota.com', 'tuta.io', 'qq.com',
  '163.com', 'naver.com',
]);

export function isPublicMailDomain(domain: string): boolean {
  return PUBLIC_MAIL_DOMAINS.has(domain.toLowerCase());
}

/**
 * The institution's own domain inside an academic address: "cs.example.edu" gives "example.edu",
 * "mail.example.ac.uk" gives "example.ac.uk". Null when the domain is not under .edu, .edu.xx or
 * .ac.xx. Looking academic is not proof: staff verify a requested school's domain before it counts
 * for anything but a request.
 */
export function academicDomain(domain: string): string | null {
  const match = /(?:^|\.)([a-z0-9-]+\.(?:edu|edu\.[a-z]{2}|ac\.[a-z]{2}))$/.exec(domain.toLowerCase());
  return match?.[1] ?? null;
}

/** True when `domain` is one of `domains` or a subdomain of one. */
export function domainBelongs(domain: string, domains: readonly string[]): boolean {
  const d = domain.toLowerCase();
  return domains.some((own) => d === own || d.endsWith(`.${own}`));
}

/**
 * How well a school answers a search, lower is better, or null for no match. `query` is a
 * `schoolKey`. Students search by what they call the place ("nyu", "mit", "penn"), so the first
 * label of each email domain counts as a name too.
 */
export function schoolMatch(school: { readonly name: string; readonly slug: string; readonly domains: readonly string[] }, query: string): number | null {
  const key = schoolKey(school.name);
  if (key === query || school.slug === query) return 0;
  const labels = school.domains.map((d) => d.split('.')[0] ?? '');
  if (labels.includes(query)) return 0;
  if (key.startsWith(query)) return 1;
  if (key.includes(` ${query}`) || labels.some((l) => l.startsWith(query))) return 2;
  return key.includes(query) ? 3 : null;
}

import { describe, expect, it } from 'vitest';
import {
  academicDomain,
  domainBelongs,
  isPublicMailDomain,
  isSchoolName,
  normalizeSchoolEmail,
  RESERVED_SCHOOL_SLUGS,
  SCHOOLS,
  schoolKey,
  schoolMatch,
  schoolSlug,
} from './schools.js';

describe('the school list', () => {
  it('gives every school its own slug and name', () => {
    expect(new Set(SCHOOLS.map((s) => s.slug)).size).toBe(SCHOOLS.length);
    expect(new Set(SCHOOLS.map((s) => schoolKey(s.name))).size).toBe(SCHOOLS.length);
  });

  it('never lists a domain twice, in one school or across two', () => {
    const domains = SCHOOLS.flatMap((s) => s.domains);
    expect(new Set(domains).size).toBe(domains.length);
  });

  it('uses link-safe slugs and lowercase academic domains', () => {
    for (const s of SCHOOLS) {
      expect(s.slug, s.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(RESERVED_SCHOOL_SLUGS, s.slug).not.toContain(s.slug);
      expect(isSchoolName(s.name), s.slug).toBe(true);
      expect(s.domains.length, s.slug).toBeGreaterThan(0);
      for (const d of s.domains) expect(academicDomain(d), d).toBe(d);
    }
  });

  it('never lets one school claim an address of another', () => {
    for (const a of SCHOOLS) {
      for (const b of SCHOOLS) {
        if (a !== b) for (const d of a.domains) expect(domainBelongs(d, b.domains), `${d} under ${b.slug}`).toBe(false);
      }
    }
  });

  it('includes the schools around the first campus', () => {
    const slugs = new Set(SCHOOLS.map((s) => s.slug));
    for (const slug of ['princeton', 'njit', 'rowan', 'montclair', 'tcnj', 'seton-hall', 'stevens', 'kean', 'william-paterson', 'rider', 'monmouth', 'penn-state', 'temple', 'drexel', 'penn', 'nyu', 'columbia', 'maryland', 'delaware']) {
      expect(slugs.has(slug), slug).toBe(true);
    }
  });
});

describe('school names', () => {
  it('folds spelling differences into one key', () => {
    expect(schoolKey('The Ohio State University!')).toBe('ohio state university');
    expect(schoolKey('  ohio   STATE university ')).toBe('ohio state university');
    expect(schoolKey('Texas A&M University')).toBe('texas a and m university');
    expect(schoolKey('Université de Montréal')).toBe('universite de montreal');
    expect(schoolSlug("St. John's University")).toBe('st-john-s-university');
  });

  it('accepts real names and refuses links, markup, emoji and phone numbers', () => {
    for (const ok of ['Example State University', "Saint Mary’s College (Notre Dame)", 'Université de Montréal', 'Texas A&M', 'U.S. Example Academy', 'Université Example 8']) {
      expect(isSchoolName(ok), ok).toBe(true);
    }
    for (const bad of ['ab', '...', 'https://example.edu', 'Visit example.com now', '<b>Example</b>', 'Example 🎓 University', 'Call 555 0100 now', 'a'.repeat(81)]) {
      expect(isSchoolName(bad), bad).toBe(false);
    }
  });

  it('finds a school by name, by what students call it and by its mail domain', () => {
    const pick = (q: string) =>
      SCHOOLS.map((s) => ({ s, rank: schoolMatch(s, schoolKey(q)) }))
        .filter((m): m is { s: (typeof SCHOOLS)[number]; rank: number } => m.rank !== null)
        .sort((a, b) => a.rank - b.rank)
        .map((m) => m.s.slug);
    expect(pick('nyu')[0]).toBe('nyu');
    expect(pick('MIT')[0]).toBe('mit');
    expect(pick('penn').slice(0, 2)).toEqual(['penn', 'penn-state']);
    expect(pick('new jersey')).toEqual(expect.arrayContaining(['njit', 'tcnj', 'ramapo', 'njcu']));
    expect(pick('princeton university')).toEqual(['princeton']);
    expect(pick('zzzz')).toEqual([]);
  });
});

describe('school email addresses', () => {
  it('reduces the spellings of one mailbox to one address', () => {
    expect(normalizeSchoolEmail('  Student@Example.EDU ')).toBe('student@example.edu');
    expect(normalizeSchoolEmail('student+quad@example.edu')).toBe('student@example.edu');
    expect(normalizeSchoolEmail('Student+a+b@CS.Example.edu')).toBe('student@cs.example.edu');
    // Dots are part of the mailbox name at a university: these are two people.
    expect(normalizeSchoolEmail('j.doe@example.edu')).not.toBe(normalizeSchoolEmail('jdoe@example.edu'));
  });

  it('refuses what is not an address', () => {
    for (const bad of ['', 'student', 'student@', '@example.edu', 'student@example', '+tag@example.edu', 'a b@example.edu', 'student@@example.edu', `${'a'.repeat(250)}@example.edu`]) {
      expect(normalizeSchoolEmail(bad), bad).toBeNull();
    }
  });

  it('knows a personal mail provider from a university', () => {
    expect(isPublicMailDomain('gmail.com')).toBe(true);
    expect(isPublicMailDomain('Outlook.com')).toBe(true);
    expect(isPublicMailDomain('example.edu')).toBe(false);
  });

  it('finds the institution inside an academic domain, and only there', () => {
    expect(academicDomain('example.edu')).toBe('example.edu');
    expect(academicDomain('cs.mail.example.edu')).toBe('example.edu');
    expect(academicDomain('student.example.edu.au')).toBe('example.edu.au');
    expect(academicDomain('mail.example.ac.uk')).toBe('example.ac.uk');
    for (const not of ['example.com', 'edu', 'ac.uk', 'edu.au', 'example.edu.com', 'exampleedu', 'example.education']) {
      expect(academicDomain(not), not).toBeNull();
    }
  });

  it('matches a domain and its subdomains, never a look-alike', () => {
    expect(domainBelongs('example.edu', ['example.edu'])).toBe(true);
    expect(domainBelongs('students.example.edu', ['example.edu'])).toBe(true);
    expect(domainBelongs('notexample.edu', ['example.edu'])).toBe(false);
    expect(domainBelongs('example.edu.evil.test', ['example.edu'])).toBe(false);
  });
});

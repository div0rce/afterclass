import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CASH_PRIZES_CLEARED, cashPrizeClearance } from './legal.js';

const DET = 'docs/legal/attorney-determination.md';
const ADR = 'docs/adr/0099-cash-prizes.md';
const DET_TEXT = '---\ndate: 2027-01-15\nattorney: A. Counsel, Esq.\ndetermination: cash-prizes-permitted\nscope: free-entry skill contests, NJ students\n---\n\nText.\n';
const ADR_TEXT = `# ADR-0099\n\nAmends ADR-0011 §2.7 on the strength of \`${DET}\`.\n`;
const both = { attorneyDetermination: DET, amendingAdr: ADR };
const files = (f: Record<string, string>) => (p: string): string | null => f[p] ?? null;

describe('cash prize legal gate', () => {
  it('refuses when the manifest references nothing', () => {
    for (const manifest of [{ attorneyDetermination: null, amendingAdr: null }, {}, null, 'x']) {
      expect(cashPrizeClearance(manifest, files({ [DET]: DET_TEXT, [ADR]: ADR_TEXT })).cleared).toBe(false);
    }
  });

  it('refuses when only one of the two exists', () => {
    // Named in the manifest, but the other file is not committed.
    expect(cashPrizeClearance(both, files({ [DET]: DET_TEXT })).cleared).toBe(false);
    expect(cashPrizeClearance(both, files({ [ADR]: ADR_TEXT })).cleared).toBe(false);
    // Both committed, but the manifest names only one.
    const all = files({ [DET]: DET_TEXT, [ADR]: ADR_TEXT });
    expect(cashPrizeClearance({ attorneyDetermination: DET, amendingAdr: null }, all).cleared).toBe(false);
    expect(cashPrizeClearance({ attorneyDetermination: null, amendingAdr: ADR }, all).cleared).toBe(false);
  });

  it('refuses a determination that is undated, unsigned, negative or misplaced, or an ADR that does not cite it', () => {
    const gate = (det: string, adr = ADR_TEXT): boolean => cashPrizeClearance(both, files({ [DET]: det, [ADR]: adr })).cleared;
    expect(gate(DET_TEXT.replace('2027-01-15', '2027-02-30'))).toBe(false);
    expect(gate(DET_TEXT.replace('date: 2027-01-15\n', ''))).toBe(false);
    expect(gate(DET_TEXT.replace('A. Counsel, Esq.', ''))).toBe(false);
    expect(gate(DET_TEXT.replace('scope: free-entry skill contests, NJ students\n', ''))).toBe(false);
    expect(gate(DET_TEXT.replace('cash-prizes-permitted', 'not-permitted'))).toBe(false);
    expect(gate(DET_TEXT.replace(/^---\n/, ''))).toBe(false);
    expect(gate(DET_TEXT, ADR_TEXT.replace(DET, 'the attorney letter'))).toBe(false);
    expect(gate(DET_TEXT, ADR_TEXT.replace('§2.7', '§2.3'))).toBe(false);
    expect(gate(DET_TEXT, ADR_TEXT.replace('§2.7', '§2.71'))).toBe(false);
    expect(gate(DET_TEXT, ADR_TEXT.replace('§2.7', '§2.7.1'))).toBe(false);
    expect(gate(DET_TEXT, ADR_TEXT.replace('ADR-0011', 'ADR-00110'))).toBe(false);
    const elsewhere = 'notes/det.md';
    expect(cashPrizeClearance({ attorneyDetermination: elsewhere, amendingAdr: ADR }, files({ [elsewhere]: DET_TEXT, [ADR]: ADR_TEXT.replace(DET, elsewhere) })).cleared).toBe(false);
  });

  it('refuses one file standing in for both through a relative path', () => {
    const sneaky = 'docs/legal/../adr/0099-cash-prizes.md';
    const both = `${DET_TEXT}\nAmends ADR-0011 §2.7, see \`${sneaky}\`.\n`;
    const read = files({ [sneaky]: both, [ADR]: both });
    expect(cashPrizeClearance({ attorneyDetermination: sneaky, amendingAdr: ADR }, read).cleared).toBe(false);
  });

  it('refuses out-of-range dates without throwing', () => {
    for (const d of ['2027-13-01', '2027-01-32', '2027-00-10']) {
      expect(cashPrizeClearance(both, files({ [DET]: DET_TEXT.replace('2027-01-15', d), [ADR]: ADR_TEXT })).cleared).toBe(false);
    }
  });

  it('reads front matter written from the README template, comments included', () => {
    const gate = (det: string): boolean => cashPrizeClearance(both, files({ [DET]: det, [ADR]: ADR_TEXT })).cleared;
    const templated = DET_TEXT.replace('date: 2027-01-15', 'date: 2027-01-15          # the date counsel signed it')
      .replace('scope: free-entry skill contests, NJ students', 'scope: "free-entry # skill contests" # what it covers');
    expect(gate(templated)).toBe(true);
    expect(gate(DET_TEXT.replace('A. Counsel, Esq.', '# TODO obtain signature'))).toBe(false);
    expect(gate(DET_TEXT.replace('scope: free-entry skill contests, NJ students', 'scope: # TODO agree scope'))).toBe(false);
  });

  it('clears only with a dated permitting determination and an amending ADR that cites it', () => {
    expect(cashPrizeClearance(both, files({ [DET]: DET_TEXT, [ADR]: ADR_TEXT }))).toEqual({ cleared: true, missing: [] });
    expect(cashPrizeClearance(both, files({ [DET]: DET_TEXT, [ADR]: ADR_TEXT.replace('§2.7 on', '§2.7. On') })).cleared).toBe(true);
  });

  it('matches the paperwork committed in this repo', () => {
    const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
    const read = (p: string): string | null => (existsSync(path.join(root, p)) ? readFileSync(path.join(root, p), 'utf8') : null);
    const manifest: unknown = JSON.parse(read('docs/legal/manifest.json') ?? 'null');
    expect(CASH_PRIZES_CLEARED).toBe(cashPrizeClearance(manifest, read).cleared);
  });
});

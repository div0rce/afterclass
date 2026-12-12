// @quad/config — the legal gate for cash prizes (docs/legal/README.md). Pure: the caller hands in the
// committed manifest (docs/legal/manifest.json) and a reader for repo files; nothing here touches disk.

/** docs/legal/manifest.json. Both paths are null until the paperwork is committed. */
export interface LegalManifest {
  /** Repo path of the dated attorney determination, e.g. "docs/legal/attorney-determination.md". */
  readonly attorneyDetermination: string | null;
  /** Repo path of the ADR that amends ADR-0011 §2.7 and cites the determination by path. */
  readonly amendingAdr: string | null;
}

/** The only `determination:` value that clears the gate. Any other answer from counsel keeps it shut. */
export const DETERMINATION_PERMITS = 'cash-prizes-permitted';

/**
 * Whether cash prizes have cleared the legal gate in this build. A literal, read by the API: the
 * config tests fail unless it equals `cashPrizeClearance` over the committed files, so it cannot be
 * flipped without the determination and the amending ADR, and it cannot stay shut silently once
 * both land. Clearing is necessary, not sufficient: there is still no payout code path and the
 * database CHECK `events_no_money` holds every prize at 0 (docs/EVENTS.md §1).
 */
export const CASH_PRIZES_CLEARED = false;

const FRONT_MATTER_KEYS = ['date', 'attorney', 'determination', 'scope'] as const;

function frontMatter(text: string): Record<string, string> | null {
  const m = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(text);
  if (!m) return null;
  const out: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([a-z]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    const raw = kv[2]!.trim();
    // A quoted value keeps everything inside the quotes; an unquoted one ends at a ` #` comment.
    const quoted = /^(["'])(.*)\1\s*(?:#.*)?$/.exec(raw);
    out[kv[1]!] = quoted ? quoted[2]!.trim() : raw.replace(/(^|\s)#.*$/, '').trim();
  }
  return out;
}

function realDate(s: string | undefined): boolean {
  if (!s || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const t = Date.parse(`${s}T00:00:00Z`);
  return !Number.isNaN(t) && new Date(t).toISOString().startsWith(s);
}

/** A plain repo path inside `dir`: no `..`, `.`, empty or backslash segments, so `docs/legal/../adr/x.md` cannot stand in for both documents. */
function under(p: unknown, dir: string): string | null {
  if (typeof p !== 'string' || !p.startsWith(dir) || p.includes('\\')) return null;
  return p.split('/').every((seg) => seg !== '' && seg !== '.' && seg !== '..') ? p : null;
}

/**
 * Cash prizes are cleared only when BOTH hold: the manifest names a dated attorney determination
 * under docs/legal/ whose front matter has a real `date`, an `attorney`, a `scope` and
 * `determination: cash-prizes-permitted`; and it names an ADR under docs/adr/ that amends
 * ADR-0011 §2.7 and cites the determination by its path. `missing` says what is not there yet.
 */
export function cashPrizeClearance(manifest: unknown, read: (repoPath: string) => string | null): { cleared: boolean; missing: string[] } {
  const missing: string[] = [];
  const m = (manifest ?? {}) as Partial<Record<keyof LegalManifest, unknown>>;
  const det = under(m.attorneyDetermination, 'docs/legal/');
  const adr = under(m.amendingAdr, 'docs/adr/');

  const detText = det ? read(det) : null;
  const fm = detText ? frontMatter(detText) : null;
  if (!fm) {
    missing.push('attorney determination');
  } else {
    if (!realDate(fm['date'])) missing.push('determination date');
    for (const key of FRONT_MATTER_KEYS.slice(1)) if (!fm[key]) missing.push(`determination ${key}`);
    if (fm['determination'] && fm['determination'] !== DETERMINATION_PERMITS) missing.push(`determination: ${DETERMINATION_PERMITS}`);
  }

  const adrText = adr ? read(adr) : null;
  if (!adrText) {
    missing.push('amending ADR');
  } else {
    if (!/\bADR-0011\b/.test(adrText) || !/§\s*2\.7(?!\.?\d)/.test(adrText)) missing.push('ADR amends ADR-0011 §2.7');
    if (!det || !adrText.includes(det)) missing.push('ADR cites the determination path');
  }
  return { cleared: missing.length === 0, missing };
}

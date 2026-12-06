// apps/ops-mcp — the experiment register (docs/EXPERIMENTS.md "Register") as rows. The file is the
// source of truth; this only reads its table.

export interface Experiment {
  readonly id: string;
  readonly hypothesis: string;
  readonly metric: string;
  readonly method: string;
  readonly read: string;
  readonly status: string;
  readonly grade: string;
}

const COLUMNS = ['id', 'hypothesis', 'metric', 'method', 'read', 'status', 'grade'] as const;

const cells = (line: string): string[] => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/** The register table's rows. Throws when the table is missing or its columns changed, rather than guess. */
export function parseExperiments(markdown: string): Experiment[] {
  const section = markdown.split(/^## /m).find((s) => s.startsWith('Register'));
  const lines = (section ?? '').split('\n').filter((l) => l.trim().startsWith('|'));
  const header = lines[0] ? cells(lines[0]).map((c) => c.split(/[ ,]/)[0]!.toLowerCase()) : [];
  if (header.join() !== COLUMNS.join()) throw new Error('docs/EXPERIMENTS.md: the Register table is missing or its columns changed');
  return lines.slice(2).map((line) => {
    const row = cells(line);
    return Object.fromEntries(COLUMNS.map((c, i) => [c, row[i] ?? ''])) as unknown as Experiment;
  });
}

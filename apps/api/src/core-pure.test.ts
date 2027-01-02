// @quad/core decides things (a card, a score, a winner), so the same inputs must always give the same
// answer, on any machine and in any time zone. These are Cherry's engine checks (div0rce/cherry,
// scripts/check-engine-date, check-server-entropy, check-ordering and check-engine-prisma), held here
// over the whole package: no clock, no chance, no outside world, and nothing that follows the
// machine's own language or time zone. Read from the syntax tree, so words in comments never count.
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import type * as TS from 'typescript';
import { describe, expect, it } from 'vitest';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
// TypeScript is the repository's own tool, not a dependency of the API.
const ts = createRequire(path.join(root, 'package.json'))('typescript') as typeof TS;
const src = path.join(root, 'packages/core/src');
/** Rules that need an engine live beside the core and are held to the same. What each may import is named here. */
const BESIDE = [{ at: 'packages/sandwich/src', may: ['@quad/core', 'planck'] }];

/** Methods that read the machine's own time zone. Their UTC twins and Intl with a zone do not. */
const LOCAL_TIME = new Set([
  'getFullYear', 'getMonth', 'getDate', 'getDay', 'getHours', 'getMinutes', 'getSeconds', 'getMilliseconds', 'getTimezoneOffset',
  'setFullYear', 'setMonth', 'setDate', 'setHours', 'setMinutes', 'setSeconds', 'setMilliseconds', 'toDateString', 'toTimeString',
]);
const LOCALE = new Set(['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']);
const OUTSIDE = new Set(['process', 'fetch', 'setTimeout', 'setInterval', 'setImmediate', 'performance', 'crypto', 'require', 'globalThis']);

function impurities(file: string, text: string, may: readonly string[] = []): string[] {
  const tree = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const say = (node: TS.Node, what: string): void => {
    found.push(`${file}:${tree.getLineAndCharacterOfPosition(node.getStart()).line + 1} ${what}`);
  };
  const names = (node: TS.Node | undefined, key: string): boolean =>
    node !== undefined && ts.isObjectLiteralExpression(node) && node.properties.some((p) => p.name?.getText() === key);
  const visit = (node: TS.Node): void => {
    if ((ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier) && !node.moduleSpecifier.text.startsWith('.') && !may.includes(node.moduleSpecifier.text)) {
      say(node, `imports ${node.moduleSpecifier.text}: the core stands alone`);
    }
    if (ts.isNewExpression(node) && node.expression.getText() === 'Date' && (node.arguments?.length ?? 0) === 0) say(node, 'reads the clock: pass the time in');
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      if (callee.kind === ts.SyntaxKind.ImportKeyword) say(node, 'imports at run time');
      if (callee.getText() === 'Date') say(node, 'reads the clock: pass the time in');
      if (ts.isPropertyAccessExpression(callee)) {
        const method = callee.name.text;
        if (method === 'localeCompare') say(node, 'orders by the machine\'s language: compare with < instead');
        if (LOCAL_TIME.has(method)) say(node, `${method}() follows the machine's time zone`);
        if (LOCALE.has(method) && !(node.arguments[0] && ts.isStringLiteral(node.arguments[0]))) say(node, `${method}() needs a named locale`);
        if ((method === 'toLocaleDateString' || method === 'toLocaleTimeString') && !names(node.arguments[1], 'timeZone')) say(node, `${method}() needs a timeZone`);
      }
    }
    if (ts.isNewExpression(node) && node.expression.getText() === 'Intl.DateTimeFormat' && !names(node.arguments?.[1], 'timeZone')) say(node, 'Intl.DateTimeFormat needs a timeZone');
    if (ts.isPropertyAccessExpression(node)) {
      if (node.getText() === 'Date.now') say(node, 'reads the clock: pass the time in');
      if (node.getText() === 'Math.random') say(node, 'takes a chance: pass a seed in');
    }
    // A bare name from the outside world. A property or a field of the same name is not one.
    if (ts.isIdentifier(node) && OUTSIDE.has(node.text)) {
      const p = node.parent;
      const isName = (ts.isPropertyAccessExpression(p) && p.name === node) || ((ts.isPropertyAssignment(p) || ts.isPropertySignature(p) || ts.isPropertyDeclaration(p)) && p.name === node) || ts.isLiteralTypeNode(p);
      if (!isName) say(node, `reaches outside: ${node.text}`);
    }
    ts.forEachChild(node, visit);
  };
  visit(tree);
  return found;
}

describe('the shared rules are pure', () => {
  it('reads no clock, takes no chance and reaches nothing outside itself, in any file', () => {
    const files = readdirSync(src, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts') && !f.endsWith('.d.ts'));
    expect(files.length).toBeGreaterThan(40);
    expect(files.flatMap((f) => impurities(f, readFileSync(path.join(src, f), 'utf8')))).toEqual([]);
  });

  it.each(BESIDE)('and neither do the rules in $at', ({ at, may }) => {
    const files = readdirSync(path.join(root, at), { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    expect(files.flatMap((f) => impurities(f, readFileSync(path.join(root, at, f), 'utf8'), may))).toEqual([]);
  });

  it.each([
    ['new Date()', 'reads the clock'],
    ['Date()', 'reads the clock'],
    ['Date.now()', 'reads the clock'],
    ['const now = Date.now;', 'reads the clock'],
    ['Math.random()', 'takes a chance'],
    ['performance.now()', 'reaches outside'],
    ['process.env.X', 'reaches outside'],
    ["import fs from 'node:fs'", 'stands alone'],
    ["export * from '@prisma/client'", 'stands alone'],
    ["await import('./x.js')", 'at run time'],
    ['a.localeCompare(b)', 'language'],
    ['d.getHours()', 'time zone'],
    ['n.toLocaleString()', 'named locale'],
    ["d.toLocaleDateString('en-US')", 'timeZone'],
    ["new Intl.DateTimeFormat('en-US', { hour: 'numeric' })", 'timeZone'],
  ])('catches %s', (code, why) => {
    expect(impurities('x.ts', code).join('\n')).toContain(why);
  });

  it.each([
    'new Date(at)', 'Date.UTC(2027, 0, 1)', 'd.getUTCHours()', "n.toLocaleString('en-US')", '// Date.now() and Math.random()',
    "const why = 'Math.random()'", "new Intl.DateTimeFormat('en-US', { timeZone, hour: 'numeric' })", 'x.process', '({ process: 1 })',
  ])('lets %s through', (code) => {
    expect(impurities('x.ts', code)).toEqual([]);
  });
});

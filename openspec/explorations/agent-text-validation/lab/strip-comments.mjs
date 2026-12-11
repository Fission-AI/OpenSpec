// strip-comments.mjs <dir>: remove comments from every .ts file under <dir>,
// keeping compiler and linter directives. Used to build arm N.
import ts from 'typescript';
import fs from 'node:fs';
import path from 'node:path';

const KEEP = /@ts-|eslint-|#!/;

function strip(text, file) {
  const sf = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const ranges = new Map();
  const add = (r) => { if (r) for (const c of r) if (!KEEP.test(text.slice(c.pos, c.end))) ranges.set(c.pos, c.end); };
  const visit = (node) => {
    add(ts.getLeadingCommentRanges(text, node.getFullStart()));
    add(ts.getTrailingCommentRanges(text, node.getEnd()));
    node.getChildren(sf).forEach(visit);
  };
  visit(sf);
  const sorted = [...ranges.entries()].sort((a, b) => b[0] - a[0]);
  let out = text;
  for (const [pos, end] of sorted) out = out.slice(0, pos) + out.slice(end);
  // Drop lines the removal left blank, and collapse runs of blank lines.
  return out.split('\n').map((l) => l.replace(/[ \t]+$/, '')).join('\n').replace(/\n{3,}/g, '\n\n');
}

function walk(dir) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (p.endsWith('.ts')) fs.writeFileSync(p, strip(fs.readFileSync(p, 'utf8'), p));
  }
}
walk(process.argv[2]);

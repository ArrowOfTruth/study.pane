// The pages to write a class's notes on, made ahead of time for every class in
// the calendar, so Written can always be opened, on every device (the user,
// 2026.12.26). They're the same, to the letter, as the ones the Android app
// makes when you open a class's notes before these have come (Note.kt): the
// same file twice is no conflict.
import fs from 'node:fs';
import path from 'node:path';
import type {Course} from '../shared/rules/list.ts';
import {codeOf} from '../shared/rules/sure.ts';
import * as notes from '../shared/rules/notebook.ts';

type Named = Pick<Course, 'code' | 'name'>;

const PAGES = 40;
const W = 612;
const H = 792; // letter size, in points

/**
 * Pages with a line of text at the top and a thin line under it, and nothing
 * else. They share what's drawn on them, so the file is small.
 */
function blank(head: string) {
  const said = head
    .replaceAll(/[^ -~]/g, ' ')
    .replaceAll(/[\\()]/g, String.raw`\$&`);
  const its: string[] = [];
  const draw = `BT /F 13 Tf 0.31 0.32 0.29 rg 40 ${H - 40} Td (${said}) Tj ET 0.79 0.77 0.71 RG 0.8 w 40 ${H - 50} m ${W - 40} ${H - 50} l S`;
  its.push(
    '<</Type/Catalog/Pages 2 0 R>>',
    `<</Type/Pages/Count ${PAGES}/Kids[${Array.from({length: PAGES}, (_, n) => `${n + 5} 0 R`).join(' ')}]/MediaBox[0 0 ${W} ${H}]/Resources<</Font<</F 3 0 R>>>>>>`,
    '<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>',
    `<</Length ${draw.length}>>stream\n${draw}\nendstream`,
  );
  for (let n = 0; n < PAGES; n++) {
    its.push('<</Type/Page/Parent 2 0 R/Contents 4 0 R>>');
  }
  let out = '%PDF-1.7\n';
  let at = '0000000000 65535 f \n';
  for (const [n, x] of its.entries()) {
    at += `${String(out.length).padStart(10, '0')} 00000 n \n`;
    out += `${n + 1} 0 obj\n${x}\nendobj\n`;
  }
  return Buffer.from(
    `${out}xref\n0 ${its.length + 1}\n${at}trailer\n<</Size ${its.length + 1}/Root 1 0 R>>\nstartxref\n${out.length}\n%%EOF\n`,
    'latin1',
  );
}

/**
 * Whether nothing was ever written on a file of notes: it's the pages with its
 * own first line, and not one letter more.
 */
function empty(b: Buffer) {
  if (b.length >= 20_000) return false;
  const said = /\(((?:[^\\()]|\\.)*)\) Tj ET/.exec(b.toString('latin1'))?.[1];
  return said !== undefined && blank(said.replaceAll(/\\(.)/g, '$1')).equals(b);
}

/**
 * Every PDF of notes in a course's folder: its place there,
 * "product/notes/lec/2027.01.19/kite.101.lec.2027.01.19.notes.pdf".
 */
function all(dir: string) {
  const its = (d: string) => {
    try {
      return fs.readdirSync(d).toSorted();
    } catch {
      return [];
    }
  };
  const top = 'product/notes';
  return ['lec', 'lab'].flatMap(s =>
    its(path.join(dir, top, s)).flatMap(d =>
      its(path.join(dir, top, s, d))
        .filter(f => f.endsWith('.notes.pdf'))
        .map(f => `${top}/${s}/${d}/${f}`),
    ),
  );
}

// a file's place, size, and time -> whether it's written on
const known = new Map<string, boolean>();
/** The ones with something on them. */
function written(dir: string) {
  return all(dir).filter(at => {
    const f = path.join(dir, at);
    try {
      const s = fs.statSync(f);
      const k = `${f}|${s.size}|${s.mtimeMs}`;
      const is = known.get(k) ?? !empty(fs.readFileSync(f));
      known.set(k, is);
      return is;
    } catch {
      return true;
    } // whatever can't be told counts as written on
  });
}

/**
 * Make a class's pages, unless there's anything in their place. Never writes
 * over one.
 */
function make(dir: string, c: Named, key: string) {
  const to = path.join(dir, `${notes.place(c.code, key)}.pdf`);
  if (fs.existsSync(to)) return;
  fs.mkdirSync(path.dirname(to), {recursive: true});
  try {
    fs.writeFileSync(to, blank(notes.head(c, key)), {flag: 'wx'});
  } catch (e) {
    if (codeOf(e) !== 'EEXIST') throw e;
  }
}

/**
 * The pages for every class of a course, in its folder for notes. The empty
 * ones of a class that moved, or was taken off the calendar, go away: only a
 * file that's exactly what's made here for that day,
 *  and only when nothing is typed in that class either. typed: whether
 *  something is. A calendar that can't be read, or has no classes, changes
 *  nothing.
 */
function ready(
  dir: string,
  c: Named & Pick<Course, 'dates'>,
  typed: (key: string) => boolean,
) {
  const keys = new Set(
    (c.dates?.days ?? [])
      .filter(d => !d.off)
      .flatMap(d =>
        (['lec', 'lab'] as const)
          .filter(s => d[s] && !d[s].test)
          .map(s => `${s}/${d.day}`),
      ),
  );
  if (!keys.size) return;
  for (const k of keys) {
    make(dir, c, k);
  }
  for (const at of all(dir)) {
    const [, , side, day = ''] = at.split('/');
    const key = `${side}/${day.replaceAll('.', '-')}`;
    const f = path.join(dir, at);
    if (
      keys.has(key) ||
      !notes.KEY.test(key) ||
      at !== `${notes.place(c.code, key)}.pdf` ||
      typed(key) ||
      !fs.readFileSync(f).equals(blank(notes.head(c, key)))
    ) {
      continue;
    }
    fs.rmSync(f);
    if (!fs.readdirSync(path.dirname(f)).length) fs.rmdirSync(path.dirname(f));
  }
}

export {blank, empty, all, written, make, ready};

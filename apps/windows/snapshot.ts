// What there is to do, put together from the course folders (courses.ts) and
// your progress (progress.ts), and the copy of it that the Android app shows:
// cloud.sync/tablet/snapshot.json, which the app gets from OneDrive.
//   node apps/windows/snapshot.ts
//     writes the app's copy again, if anything in it changed
// The pane writes it while it's open. Everything that builds a wksht, study
// guide, or map runs this too (deps.py), and so does cstm-git-commit-and-sync,
// so a new file reaches the tablet without the pane being opened (2026.12.23).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as rules from '../shared/rules/rules.ts';
import * as captions from './captions.ts';
import {answers, scan} from './courses.ts';
import {Progress} from './progress.ts';
import {HOME, YOURS} from './where.ts';
import type {
  Course,
  FoundCourse,
  FoundItem,
  Link,
  List,
  ShownItem,
  ShownLink,
} from '../shared/rules/list.ts';
import type {SheetPage} from '../shared/rules/rules.ts';
import {sure} from '../shared/rules/sure.ts';

/** A vid without what only the computer needs to know. */
const toShow = ({
  words,
  from,
  stem,
  ...its
}: Extract<FoundItem, {type: 'vid'}>) => its;

/**
 * Everything a page shows, from a scan and your progress. Files go as true or
 * false, never as paths, except for the Android app (`paths`). A button's file
 * goes by its name alone, which a flashcard's slide is looked for by.
 */
function view(
  root: string,
  {courses, problems: missing}: List<FoundCourse>,
  progress: Progress,
  paths = false,
): List {
  const at = (f: string | null) =>
    paths ? f && path.relative(root, f).split(path.sep).join('/') : !!f;
  // a button
  const shown = ({
    kind,
    label,
    by,
    file,
    side,
    short,
  }: Link<string>): ShownLink => ({
    ...(kind && {kind}),
    label,
    by,
    ...(side && {side, ...(short && {short})}),
    ...(paths ? {file: at(file)} : file && {name: path.basename(file)}),
  });

  const problems: string[] = [];
  const out = courses.map((c): Course => {
    const saved = progress.get(c.code);
    for (const p of saved.problems) {
      problems.push(
        `Some of your progress for ${c.name} can't be read: ${p}. Nothing will be written over it.`,
      );
    }
    // the pages of a wksht, by its file
    const pages = new Map<string, SheetPage[]>();
    const timed = (file: string) => {
      const its = pages.get(file) ?? answers(root, file).pages;
      pages.set(file, its);
      return its;
    };
    // of: the wksht of a section's book
    const state = (i: FoundItem, of: string | null): ShownItem => {
      const s = saved.of(i.id, i.was);
      // where its part of the wksht starts
      const part = i.type === 'reading' &&
        of && {
          part:
            rules.partOf(timed(of), i.section) || (timed(of).length ? 0 : 1),
        };
      // to play vids and read beside a wksht there
      const more = paths && {
        ...((i.type === 'vidwksht' || i.type === 'wksht') &&
          i.file && {turns: rules.turns(timed(i.file), i.type === 'wksht')}),
        ...(i.type === 'reading' &&
          of && {
            turn: rules.turnTo(
              timed(of),
              rules.startOf(timed(of), i.section, i.first),
              true,
            ),
          }),
      };
      const its = i.type === 'vid' ? toShow(i) : i;
      const words = i.type === 'vid' && i.words;
      return {
        ...its,
        ...(paths &&
          words && {
            captions: `study.pane/cloud.sync/tablet/captions/${captions.name(words)}`,
          }),
        file: at(i.file),
        ...(i.type === 'wksht' && {answers: at(i.answers)}),
        done: s.done || null,
        set: s.set.done || 0,
        at: s.at || 0,
        atSet: s.set.at || 0,
        ...part,
        share: rules.share(s),
        ...(i.type === 'vid' &&
          s.watched?.length && {
            watched: s.watched,
            ...(s.length !== undefined && {length: s.length}),
          }),
        planned: s.planned || null,
        plannedSet: s.set.planned || 0,
        ...more,
      };
    };
    // these are only for adding files (adding.ts)
    const {by, speakers, ...its} = c;
    return {
      ...its,
      links: c.links.map(x => shown(x)),
      groups: c.groups.map(g => ({
        ...g,
        links: g.links.map(x => shown(x)),
        units: g.units.map(u => ({
          ...u,
          items: u.items.map(i =>
            state(
              i,
              i.type === 'reading'
                ? (u.items
                    .filter(w => w.type === 'wksht')
                    .find(w => w.book === i.book && w.file)?.file ?? null)
                : null,
            ),
          ),
          links: u.links.map(x => shown(x)),
        })),
      })),
    };
  });
  for (const f of progress.conflicts(courses.map(c => c.code))) {
    problems.push(
      /\.copy\.\d+\.json$/.test(f)
        ? `There's a second copy of your progress that couldn't be joined with the other: ${f}. The pane isn't reading it.`
        : `OneDrive made a second copy of your progress: ${f}. The pane isn't reading it.`,
    );
  }
  return {courses: out, problems: [...missing, ...problems]};
}

/**
 * Write the Android app's copy, from a scan of its own, so a file made while
 * the pane is open is in it. False if nothing in it changed.
 */
function write(
  root: string,
  file: string,
  progress: Progress,
  problems: readonly string[] = [],
) {
  const all = scan(root);
  const v = view(root, all, progress, true);
  captions.write(
    all.courses
      .flatMap(c => c.groups)
      .flatMap(g => g.units)
      .flatMap(u => u.items)
      .flatMap(i => (i.type === 'vid' && i.words ? [i.words] : [])),
    path.join(path.dirname(file), 'captions'),
  );
  const text = JSON.stringify({
    courses: v.courses,
    problems: [...v.problems, ...problems],
  }).slice(1);
  const start = `{"format":${rules.SNAPSHOT},"saved":`;
  let old = '';
  try {
    old = fs.readFileSync(file, 'utf8');
  } catch {
    /* the first one */
  }
  if (old.startsWith(start) && old.endsWith(`,${text}\n`)) return false;
  fs.mkdirSync(path.dirname(file), {recursive: true});
  const tmp = `${file}.${process.pid}.tmp`;
  const whole = `${start}${JSON.stringify(new Date().toISOString())},${text}\n`;
  fs.writeFileSync(tmp, whole);
  // OneDrive can hold the file for a moment
  try {
    fs.renameSync(tmp, file);
  } catch {
    fs.rmSync(tmp, {force: true});
    fs.writeFileSync(file, whole);
  }
  return true;
}

export {view, write};

if (import.meta.main) {
  const root = sure(HOME, "the courses' folder");
  const sync = sure(YOURS);
  const progress = new Progress(
    path.join(sync, 'progress'),
    os.hostname(),
    path.resolve(sync, '..', 'progress'),
    true,
  );
  console.log(
    write(root, path.join(sync, 'tablet', 'snapshot.json'), progress)
      ? "The tablet's list: updated."
      : "The tablet's list: nothing in it changed.",
  );
}

// The Android app's files, and what waits to be written, in memory: for what its
// pages keep (apps/android/page/kept.ts).
import vm from 'node:vm';
import type {YoursDevice} from '../../apps/android/page/device.ts';
import type {keptHere} from '../../apps/android/page/kept.ts';
import type {DeviceFile} from '../../apps/shared/rules/list.ts';
import type {NotesFile} from '../../apps/shared/rules/notebook.ts';
import {readOwn} from '../../apps/shared/rules/sure.ts';
import {C, bundle, ran} from './unit.kit.ts';

/** The class whose note it is. */
export const DAY = 'lec/2027-01-19';

/** The app's files and what it holds, and whether it can write. */
export function app() {
  const its = {
    files: {} as Record<string, string>,
    waiting: {} as Record<string, string>,
    sent: [] as string[],
    full: false,
    // what's written is there, and is called failed all the same
    unsure: false,
    others: [] as DeviceFile[],
    /** The notes that were said to have both texts. */
    both: [] as string[],
  };
  const device: Omit<YoursDevice, 'stampOf'> = {
    name: () => 'tab',
    mine: course => its.files[course] ?? '',
    keep: (course, text) => {
      if (!its.full) its.files[course] = text;
      return !its.full && !its.unsure;
    },
    send: course => {
      its.sent.push(course);
    },
    held: kind => its.waiting[kind] ?? '',
    hold: (kind, changes) => {
      its.waiting[kind] = changes;
    },
    both: (course, key) => {
      its.both.push(`${course} ${key}`);
    },
    files: (course, ext) =>
      JSON.stringify([
        ...(its.files[course + ext]
          ? [{device: 'tab', text: its.files[course + ext]}]
          : []),
        ...its.others,
      ]),
    say: () => {},
  };
  // one page of the app's. A new one has nothing of the one before
  const page = () => {
    const code = bundle(
      [
        ...['rules', 'cards', 'notebook', 'palette'].map(
          n => `import './apps/shared/rules/${n}.ts';`,
        ),
        "export * from './apps/android/page/kept.ts';",
      ].join(''),
    );
    return ran<{keptHere: typeof keptHere}>(
      vm.createContext({device}),
      `${code};its`,
    ).keptHere;
  };
  /** What this device's file has of the note. */
  const written = () => {
    const text = its.files[`${C}.notes`];
    return text ? readOwn<NotesFile>(text).notes[DAY]?.html : undefined;
  };
  return Object.assign(its, {page, written});
}

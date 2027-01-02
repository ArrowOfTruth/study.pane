// What's yours, one line for each kind of it: your progress (rules.ts), your
// answers to the flashcards (cards.ts), your notes (notebook.ts), and the
// calendar's colors (palette.ts). Each of those puts its own kind in here.
// Everything that reads, saves, and syncs goes by this list: progress.ts on a
// computer, and apps/android/page/kept.ts in the Android app. So a new kind is
// an entry here, in the file it belongs to, and nothing else.
//   Each device writes only its own files, so two of them can never overwrite
//   each other. A kind has:
//   what               what to call it, in a message: "Some of your notes ..."
//   ext                the end of its file's name, before .json: '.notes' for
//                      devices/<device>/<course>.notes.json
//   blank(course)      a file with nothing in it yet
//   parse(text)        what's in a file. It throws when the file can't be read,
//                      or a newer version wrote it, so it's never written over
//   text(d)            the file again. Without it, plain JSON
//   fits(change)       whether a change is one. What isn't, is never kept
//   add(waits, change) what waits to be written, with one more change. waits is
//                      undefined at first. It can ask for the device, as join
//   join(d, waits, me) put what waits in this device's file. me: the device.
//                      Doing it twice is the same as once
//   left(d, parts)     of what waits in several parts, in the order they came, what
//                      still has to be put in the file. Without it, all of it
//   late(parts, d, {was, since, me})  what waits in several parts, and was
//                      found only now, as it can be joined from here on: nobody
//                      here saw it yet. d: what shows now. What that or was has of
//                      it, was seen. since: what it can't have seen itself, so
//                      that stays. Without it, the parts as they are
//   given(late, change, me)  what of that the page had been given that made this
//                      change, as has() says it
//   times(d, alone)    what came late is in d and not in alone. The rest gets the
//                      time it has in alone: that's the one a page was given
//   part(d, waits, me, others)  what a page is given when the file can't be read: d
//                      is only what waits. others: the other devices' files
//   low(change, part, me)  the change, which says what its page had really seen of
//                      the file, if it was given that
//   apart(d, part)     with all of it in d, its time is another than any that such a
//                      page was given, so the two are told from each other
//   has(d, key)        what the file has of one of the things that wait, for was
//   both(d, other, me) put another version of this same device's file in it: it
//                      was changed in two folders at once. Nothing you did in
//                      either is lost. Twice is the same as once here too
//   safe               the file on this computer that has what waits, in case
//                      it stops. Without it, there's none: it's saved every few
//                      seconds
//   whole              for a kind that isn't about one course: the name that
//                      stands in for one, in its file's name too
//   mark(d)            what tells one state of this device's file from another

/** What a file had of something: for each text, when it was typed, and its sum. */
export type Was = Readonly<
  Record<string, ReadonlyArray<readonly [at: number, sum: number]>>
>;
/**
 * What pages were given of something while the file couldn't be read, so only what
 * waited. at: its time then. saw: up to when the file was seen all the same, by
 * what waited or by another device. its: each text, as when it was typed and its
 * sum.
 */
export type Parts = Readonly<
  Record<
    string,
    ReadonlyArray<{
      readonly at: number;
      readonly saw: number;
      readonly its: ReadonlyArray<readonly [typed: number, sum: number]>;
    }>
  >
>;
/** A kind of what's yours: D is what its file has, C a change, W what waits. */
export interface Kind<D, C, W> {
  readonly what: string;
  readonly ext: string;
  readonly safe?: string;
  readonly whole?: string;
  readonly blank: (course?: string) => D;
  readonly parse: (text: string) => D;
  readonly text?: (d: D) => string;
  readonly fits: (change: unknown) => change is C;
  readonly add: (waits: W | undefined, change: C, me?: string) => W;
  readonly join: (d: D, waits: W, me: string) => void;
  readonly left?: (d: D, parts: readonly W[]) => readonly W[];
  readonly has?: (d: D, key: string) => Was[string];
  readonly late?: (
    parts: readonly W[],
    d: D,
    its: {
      readonly was: Was;
      readonly since: Was;
      readonly me: string;
    },
  ) => W[];
  readonly times?: (d: D, alone: D) => void;
  readonly part?: (
    d: D,
    waits: readonly W[],
    me: string,
    others: readonly D[],
  ) => Parts;
  readonly low?: (change: C, part: Parts, me: string) => C;
  readonly apart?: (d: D, part: Parts) => void;
  readonly given?: (late: W, change: C, me: string) => Was;
  readonly both: (d: D, other: D, me: string) => void;
  readonly mark: (d: D) => unknown;
}

/** Any of them, for what goes by the whole list and not by what's in one. */
export type AnyKind = Kind<unknown, unknown, unknown>;

export const YOURS: Record<string, AnyKind> = {};

/** Put a kind on the list. What goes by the list gives each only its own. */
export function addKind<D, C, W>(name: string, kind: Kind<D, C, W>) {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- its own
  YOURS[name] = kind as unknown as AnyKind;
}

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
//                      undefined at first
//   join(d, waits, me) put what waits in this device's file. me: the device.
//                      Doing it twice is the same as once
//   both(d, other, me) put another version of this same device's file in it: it
//                      was changed in two folders at once. Nothing you did in
//                      either is lost. Twice is the same as once here too
//   safe               the file on this computer that has what waits, in case
//                      it stops. Without it, there's none: it's saved every few
//                      seconds
//   whole              for a kind that isn't about one course: the name that
//                      stands in for one, in its file's name too
//   mark(d)            what tells one state of this device's file from another

export const YOURS = {};

// The folder of one run of the tests (windows.ts). Everything the run makes is
// in it, so that one thing is left to clear: pane.tests/windows.<letters>/ in
// the computer's folder for temporary files. temporary.py does the same for
// what's in Python, and takes away what a run that was stopped left there.
//   1/, 2/     each round's tests, with a folder for each
//   temp/      what the tests and the programs they start make
//   failed/    what's kept of each try that failed: all that stays
//   made.by    which copy of the code made it (clear.py)
//   in.use     open while the run goes on. Windows gives no folder another
//              name while a file in it is open, so no other run clears it
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';

/** The one folder for every run, in the folder for temporary files. */
const ALL = 'pane.tests';

/** Delete a folder. A link in it goes, and what it leads to stays. */
const remove = (at: string) => {
  try {
    // a program that's ending can hold a file for a moment
    fs.rmSync(at, {
      recursive: true,
      force: true,
      maxRetries: 8,
      retryDelay: 250,
    });
  } catch (error) {
    // the next run takes it away, once it's a day old
    console.log(`Not all of ${at} could be deleted: ${String(error)}`);
  }
};

/** Whether the made-up courses are in this folder, or a copy of them. */
const hasCourses = (at: string) =>
  fs
    .readdirSync(at, {withFileTypes: true})
    .some(
      e =>
        e.isDirectory() &&
        fs.existsSync(path.join(at, e.name, 'agent/course/course.json')),
    );

/** A run's own folder, in the folder for temporary files. */
class RunFolder {
  /** The folder itself. */
  readonly at: string;
  /** For what the tests and their programs make. */
  readonly temp: string;
  /** What's kept of each try that failed. */
  readonly failed: string;
  readonly #open: number;
  #rounds = 0;

  constructor(temporary: string, copy: string) {
    const all = path.join(temporary, ALL);
    fs.mkdirSync(all, {recursive: true});
    this.at = fs.mkdtempSync(path.join(all, 'windows.'));
    fs.writeFileSync(path.join(this.at, 'made.by'), copy);
    this.#open = fs.openSync(path.join(this.at, 'in.use'), 'w');
    fs.writeSync(this.#open, String(process.pid));
    this.temp = path.join(this.at, 'temp');
    fs.mkdirSync(this.temp);
    this.failed = path.join(this.at, 'failed');
  }

  /** Make a folder for the next round of tests: none finds what one before left. */
  round(): string {
    const its = path.join(this.at, String(++this.#rounds));
    fs.mkdirSync(its);
    return its;
  }

  /** The run is over: only what's kept of failed tries stays, if there is any. */
  end(): void {
    fs.closeSync(this.#open);
    if (!fs.existsSync(this.failed)) {
      remove(this.at);
      return;
    }
    for (const name of fs.readdirSync(this.at)) {
      if (!['failed', 'made.by'].includes(name)) {
        remove(path.join(this.at, name));
      }
    }
  }
}

export {ALL, RunFolder, hasCourses, remove};

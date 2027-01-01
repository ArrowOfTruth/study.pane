// Keeps the global hotkeys: in a process of its own (hotkeys.process.ts), which
// is there only while there are any. So a press counts once, however long it's
// held and however busy the pane is, and the pane is told how long it was.
//   When that process can't start, such as when a virus scanner keeps its library
// away, or ends by itself, they go on by Electron's own way until the pane is
// closed. One that's held can count twice then. hotkeys.trouble.txt, beside the
// pane's settings, says when and why.
import {app, globalShortcut, utilityProcess} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {hasFields, isNumber, wordsOf} from '../shared/rules/sure.ts';
import {forWindows} from './presses.ts';
import {whole} from './whole.ts';
import type {UtilityProcess} from 'electron';
import type {Hotkey} from './presses.ts';

const PROCESS = path.join(import.meta.dirname, 'hotkeys.process.ts');
const NAME = 'Study Pane hotkeys';
const START = 10_000; // ms it has to start. It takes about 200
const END = 2000; // and to end
const KEPT = 20; // lines of what went wrong

/** Wait for it, but only so many ms. */
const atMost = async (its: Promise<void>, ms: number) => {
  let timer: NodeJS.Timeout | undefined;
  await Promise.race([
    its,
    new Promise<void>(resolve => {
      timer = setTimeout(resolve, ms);
    }),
  ]);
  clearTimeout(timer);
};

/** Write down why they go by Electron's own way now. */
const note = (why: string) => {
  const file = path.join(app.getPath('userData'), 'hotkeys.trouble.txt');
  try {
    const had = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
    const line = `${new Date().toISOString()} ${why.replaceAll(/\s+/g, ' ').slice(0, 500)}`;
    const lines = [...had.split('\n').filter(Boolean), line];
    whole(file, `${lines.slice(-KEPT).join('\n')}\n`);
  } catch {
    /* they work all the same */
  }
};

/**
 * Whether it can be a hotkey, and no other program has it. Only taking it for a
 * moment tells.
 */
export const isFree = (key: string) => {
  if (!forWindows(key)) return false;
  try {
    const isIt = globalShortcut.register(key, () => {});
    if (isIt) globalShortcut.unregister(key);
    return isIt;
  } catch {
    return false; // Electron has no such key
  }
};

interface Told {
  /** One was pressed, or goes on being held (isHeld). */
  readonly struck: (action: string, isHeld: boolean) => void;
  /**
   * A press is over, and was so many ms long. null: Windows didn't say. Nothing
   * goes by it yet.
   */
  readonly over?: (action: string, ms: number | null) => void;
}

export class Hotkeys {
  readonly #told: Told;
  #keys: readonly Hotkey[] = [];
  /** Goes up with each change, so that what's from before it isn't heard. */
  #turn = 0;
  #child: UtilityProcess | null = null;
  #isStarting = false;
  /** The keys that Windows gave it. */
  readonly #got = new Set<string>();
  #started: Promise<void> = Promise.resolve();
  #ended: Promise<void> = Promise.resolve();
  #isPlain = false;
  constructor(told: Told) {
    this.#told = told;
  }

  /** Have just these, and give the others back to Windows. */
  take(keys: readonly Hotkey[]) {
    const isSame = JSON.stringify(keys) === JSON.stringify(this.#keys);
    const hasAll = keys.every(([, key]) => this.#got.has(key));
    if (isSame && (this.#isStarting || (this.#child && hasAll))) return;
    this.#stop();
    this.#keys = keys;
    if (!keys.length) return;
    if (this.#isPlain) {
      this.#plainly();
      return;
    }
    this.#isStarting = true;
    this.#started = this.#start();
  }

  /** Once the last change is done. */
  async settled() {
    await this.#started;
    if (!this.#child) await atMost(this.#ended, END);
  }

  /** Whether the pane has this key from Windows. */
  has(key: string) {
    return this.#got.has(key) || globalShortcut.isRegistered(key);
  }

  #stop() {
    this.#turn++;
    this.#isStarting = false;
    this.#got.clear();
    globalShortcut.unregisterAll();
    this.#child?.kill();
    this.#child = null;
  }

  async #start() {
    const turn = this.#turn;
    // the one before it still has its keys until it's gone
    await atMost(this.#ended, END);
    if (turn !== this.#turn) return;
    let child: UtilityProcess;
    try {
      const given = [String(process.pid), JSON.stringify(this.#keys)];
      child = utilityProcess.fork(PROCESS, given, {
        serviceName: NAME,
        stdio: ['ignore', 'ignore', 'pipe'],
      });
    } catch (e) {
      await this.#fail(wordsOf(e));
      return;
    }
    this.#child = child;
    let says = '';
    let code: number | null = null;
    const saidAll = new Promise<void>(resolve => {
      if (!child.stderr) resolve();
      child.stderr?.on('data', (d: Buffer) => {
        says = (says + d.toString()).slice(-2000);
      });
      child.stderr?.once('end', resolve);
    });
    /** Go on without it, and say why. */
    const without = async () => {
      if (code !== null) await atMost(saidAll, END);
      if (turn !== this.#turn) return;
      const why =
        code === null
          ? `it didn't start in ${START / 1000} s`
          : `it ended by itself, with ${code}`;
      await this.#fail(`${why}. ${says}`);
    };
    child.once('spawn', () => {
      if (turn !== this.#turn) child.kill(); // it was too early for it before
    });
    this.#ended = new Promise(resolve => {
      child.once('exit', c => {
        code = c;
        resolve();
        if (turn === this.#turn && !this.#isStarting) void without();
      });
    });
    const ready = new Promise<void>(resolve => {
      child.on('message', (m: unknown) => {
        if (turn !== this.#turn || !hasFields(m)) return;
        if (Array.isArray(m['got'])) {
          for (const key of m['got']) this.#got.add(String(key));
          this.#isStarting = false;
          resolve();
        } else {
          this.#heard(m);
        }
      });
    });
    await atMost(Promise.race([ready, this.#ended]), START);
    if (turn === this.#turn && this.#isStarting) await without();
  }

  #heard(m: Readonly<Record<string, unknown>>) {
    const action = String(m['action']);
    if (m['is'] === 'up') {
      this.#told.over?.(action, isNumber(m['ms']) ? m['ms'] : null);
    } else {
      this.#told.struck(action, m['is'] === 'again');
    }
  }

  async #fail(why: string) {
    this.#stop();
    this.#isPlain = true;
    const turn = this.#turn;
    note(why);
    await atMost(this.#ended, END);
    if (turn === this.#turn) this.#plainly();
  }

  /** By Electron's own way, which only says that one was pressed. */
  #plainly() {
    const struck: Record<string, number> = {};
    for (const [action, key] of this.#keys) {
      try {
        globalShortcut.register(key, () => {
          const now = Date.now();
          const isHeld = now - (struck[action] ?? 0) < 200;
          struck[action] = now;
          this.#told.struck(action, isHeld);
        });
      } catch {
        /* Electron has no such key */
      }
    }
  }
}

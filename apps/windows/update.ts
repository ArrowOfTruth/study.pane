// Newer versions of the pane, where it was installed (tools/build/installer/).
// They come from GitHub, as the Android app's do (Update.kt): the pane looks
// first thing as it opens and once an hour, and Settings can look right away.
// One is installed once you say so, with the pane closed. Beside an installed
// pane's apps/windows/ is a version.json. Without it nothing is looked for:
// that's a folder someone works on.
import {spawn} from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {Said, readOwn} from '../shared/rules/sure.ts';
import {moved, settled, wholeLater} from './whole.ts';

/** A version of the pane, as version.json has it. pane: what it's made from. */
export interface Version {
  readonly version: string;
  readonly pane?: string;
  readonly size: number;
  readonly sha256: string;
}
// version.json says what's there: its version, size, and SHA-256. The variable
// is for tests
const REPO = 'https://github.com/ArrowOfTruth/study.pane';
const LATEST =
  process.env['STUDY_PANE_LATEST'] || `${REPO}/releases/latest/download`;
const SETUP = 'study.pane.setup.exe';
const MOST = 400e6;

/** What this one says of itself. */
const OWN =
  process.env['STUDY_PANE_VERSION'] ||
  path.join(import.meta.dirname, '../..', 'version.json');
const read = (f: string) => {
  try {
    return readOwn<Version>(fs.readFileSync(f, 'utf8'));
  } catch {
    return null;
  }
};
/** This pane's version, or what it is without one: run from its code. */
const mineNow = () => read(OWN)?.version ?? 'from its code';
/**
 * Whether a is a later version than b, and not the same pane released again
 * with only the Android app changed.
 */
function later(
  a: Pick<Version, 'pane' | 'version'> | null | undefined,
  b: Pick<Version, 'pane' | 'version'>,
) {
  if (!a?.version || a.pane === b.pane) return false;
  const parts = (v: string) => v.split('.').map(Number);
  const [x, y] = [parts(a.version), parts(b.version)];
  const n = x.findIndex((v, i) => v !== y[i]);
  return n !== -1 && Number(x[n]) > (y[n] ?? 0);
}
const sha = (f: string) =>
  crypto.createHash('sha256').update(fs.readFileSync(f)).digest('hex');

class Update {
  readonly at: string;
  readonly mine: Version | null;
  readonly setup: string;
  /** How much of a newer one has come so far, from 0 to 1. */
  got = 0;
  /** The newer version that's here. */
  newer: Version | null;
  going: Promise<void> | null = null;
  /** How long GitHub may say nothing, in ms. */
  wait = 30_000;

  /**
   * at: the folder a newer one is kept in until it's installed. mine: what this
   * one says of itself.
   */
  constructor(at: string, mine = OWN) {
    this.at = at;
    this.mine = read(mine);
    this.setup = path.join(at, SETUP);
    const had = this.mine && read(path.join(at, 'version.json'));
    this.newer =
      had && later(had, this.mine) && fs.existsSync(this.setup) ? had : null;
    if (this.mine && !this.newer) this.clear(); // it was installed
  }

  /**
   * Its installer opens the pane before it's quite over itself, and Windows
   * deletes no program that runs. What's left does no harm, and goes at a later
   * look, or the next time the pane starts.
   */
  clear() {
    this.newer = null;
    try {
      fs.rmSync(this.at, {recursive: true, force: true});
    } catch {
      /* the next time */
    }
  }

  /**
   * Look now, and get the newer version if there is one. found: hears of it at
   * once, and it comes meanwhile. Throws, in words to show, when that didn't
   * work.
   */
  async look(found?: (v: Version) => void) {
    if (!this.mine) return;
    this.going ??= this.get(this.mine, found).finally(() => {
      this.going = null;
    });
    await this.going;
  }

  async get(mine: Version, found?: (v: Version) => void) {
    const o = await this.ask('version.json')
      .then(async its => {
        const all: Uint8Array[] = [];
        for await (const b of its) {
          all.push(b);
        }
        return readOwn<{windows: Version}>(Buffer.concat(all).toString());
      })
      .catch((e: unknown) => {
        if (e instanceof Said) throw e;
        throw new Error("GitHub's answer couldn't be read.");
      });
    if (!later(o.windows, this.newer ?? mine)) {
      if (!this.newer) this.clear();
      return;
    }
    const {version, size, sha256} = o.windows;
    const part = `${this.setup}.part`;
    const h = crypto.createHash('sha256');
    this.got = 0;
    found?.(o.windows);
    fs.mkdirSync(this.at, {recursive: true});
    let n = 0;
    const to = await fs.promises.open(part, 'w');
    try {
      for await (const b of await this.ask(SETUP)) {
        n += b.length;
        if (n > Math.min(size, MOST)) break;
        h.update(b);
        await to.write(b);
        this.got = n / size;
      }
    } catch (e) {
      if (e instanceof Said) throw e;
      throw new Said("GitHub can't be reached now. Try again later.");
    } finally {
      await to.close();
    }
    if (n !== size || h.digest('hex') !== sha256) {
      fs.rmSync(part, {force: true});
      throw new Error(
        'The new version came through damaged. Try again in a moment.',
      );
    }
    // never an old line beside a new file
    fs.rmSync(path.join(this.at, 'version.json'), {force: true});
    await settled(part);
    moved(part, this.setup);
    const {pane} = o.windows;
    this.newer = {version, ...(pane && {pane}), size, sha256};
    const line = JSON.stringify(this.newer);
    await wholeLater(path.join(this.at, 'version.json'), () => line);
  }

  /**
   * What GitHub gives, as it comes. It may take as long as it needs, but not
   * without a word: no answer, or nothing more of it, for as long as wait.
   */
  async ask(name: string) {
    const line = new AbortController();
    let quiet: NodeJS.Timeout | undefined;
    const again = () => {
      clearTimeout(quiet);
      quiet = setTimeout(() => line.abort(), this.wait);
    };
    let r: Response;
    again();
    try {
      r = await fetch(`${LATEST}/${name}`, {
        cache: 'no-store',
        signal: line.signal,
      });
    } catch {
      throw new Said("GitHub can't be reached now. Try again later.");
    } finally {
      clearTimeout(quiet);
    }
    if (!r.ok) {
      throw new Said(`GitHub has no newer version to give now (${r.status}).`);
    }
    return (async function* its() {
      const from = r.body?.getReader();
      if (!from) return;
      try {
        for (;;) {
          again();
          const {done, value} = await from.read();
          clearTimeout(quiet);
          if (done) return;
          yield value;
        }
      } finally {
        clearTimeout(quiet);
        line.abort();
      }
    })();
  }

  /**
   * Whether what's here is still exactly what came. If it isn't, it's gone, and
   * the next look gets it again.
   */
  whole() {
    try {
      if (this.newer && sha(this.setup) === this.newer.sha256) return true;
    } catch {
      /* it's gone */
    }
    this.clear();
    return false;
  }

  /**
   * Start its installer, which opens the pane again after it. Only as the pane
   * closes: it replaces the program.
   */
  install() {
    spawn(this.setup, ['--updated', '/S', '--force-run'], {
      detached: true,
      stdio: 'ignore',
    }).unref();
  }
}

export {REPO, Update, later, mineNow};

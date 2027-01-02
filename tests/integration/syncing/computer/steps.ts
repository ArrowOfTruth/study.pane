// Finds every step of a program by itself, and ends its process at one of them.
// A step is a call that changes something: a file, a folder, or what OneDrive
// has. It's found at the calls themselves, all of node:fs and fetch, and the
// syncing knows nothing of it. So a step that's added later is found too, also
// one with a call that nobody thought of here, and nothing in the pane can set
// this off.
//   The process is ended as Task Manager does it. That's no power cut: what was
// written and not waited for is still there afterward.
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import path from 'node:path';
import {hasFields} from '../../../../apps/shared/rules/sure.ts';

/**
 * What only looks, or waits for the disk. All else in node:fs counts as a
 * step: a name that's missing here is tried for nothing, and never left out.
 */
const LOOKS = new Set(
  'access close createReadStream exists fdatasync fstat fsync glob lstat openAsBlob opendir read readFile readdir readlink readv realpath stat statfs unwatchFile watch watchFile'.split(
    ' ',
  ),
);
/** The same, of a file that's open (fs.promises.open). */
const ITS_LOOKS = new Set(
  'close createReadStream datasync getAsyncId read readFile readLines readableWebStream readv stat sync'.split(
    ' ',
  ),
);
/** What puts something in a file, and can be ended with half of it there. */
const WRITES = new Set(['appendFile', 'copyFile', 'write', 'writeFile']);
/** What only leads from one part of the syncing to the next. */
const THROUGH = new Set(
  'run pass heard each async patient get ask call go'.split(' '),
);

type Call = (...a: unknown[]) => unknown;
const isCall = (x: unknown): x is Call => typeof x === 'function';
const isText = (x: unknown): x is string => typeof x === 'string';
const plain = (name: string) => name.replace(/Sync$/, '');

/**
 * Don't wait for the disk, here and in what's ended: that takes half of the
 * time, and only says something about a power cut.
 */
async function neverWaits() {
  fs.fsyncSync = () => {};
  const file = await fs.promises.open(import.meta.filename);
  Object.assign(Object.getPrototypeOf(file), {sync: async () => {}});
  await file.close();
}

/** Says where the program is now, and hears whether it's to end there. */
type Told = (moment: string) => boolean;

/** No more of it runs: no finally, and nothing that's still waiting. */
function end(): never {
  process.kill(process.pid, 'SIGKILL');
  for (;;) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0);
}

/** Which of the pane's functions are at it, from the outermost to the last. */
function who() {
  const its: string[] = [];
  for (const line of (new Error('here').stack ?? '').split('\n')) {
    const name = /at (?:async )?(?:\w+\.)?(\w+) .*apps[\\/]windows/.exec(line);
    if (name?.[1]) its.unshift(name[1]);
  }
  const last = its.at(-1) ?? '';
  const said = its.filter((x, i) => !THROUGH.has(x) && x !== its[i - 1]);
  return said.length ? said.join(' > ') : last;
}

/**
 * From here on, each moment that the process could be ended at is told: before
 * each step, halfway through one that writes, and once OneDrive has done what
 * it was asked and nobody has read its answer. top: the folder that has all of
 * this try's files.
 */
function steps(top: string, told: Told) {
  /** How deep it is in a step: some of Node's own are made of others. */
  let inside = 0;
  const place = (at: string) =>
    path
      .relative(top, at)
      .replaceAll('\\', '/')
      .replace(/[\da-f-]{36}\.part$/, '<part>')
      .replace(/\.study\.pane\.\d+\.\d+\.tmp$/, '.<tmp>')
      .replace(/older\/[^/]+?(\.onedrive)?\//, 'older/<time>$1/');

  const wrapped = (kind: string, name: string, its: Call, file = '') =>
    function step(this: unknown, ...a: unknown[]) {
      const does = (given = a) => {
        inside++;
        try {
          return its.apply(this, given);
        } finally {
          inside--;
        }
      };
      if (inside) return does();
      const files = a.filter(x => isText(x) && path.isAbsolute(x)).map(String);
      const on = file ? [file] : files;
      const what = `${who()}: ${kind}${name} ${on.map(x => place(x)).join(' to ')}`;
      if (told(`before ${what}`)) end();
      if (!WRITES.has(plain(name))) return does();
      const isCopy = plain(name) === 'copyFile';
      const isAdded = !!file || plain(name) === 'appendFile';
      const all = isCopy ? fs.readFileSync(String(a[0])) : a[file ? 0 : 1];
      const isLong =
        (isText(all) || all instanceof Uint8Array) && all.length > 1;
      if (isLong && told(`halfway through ${what}`)) {
        inside++;
        const part = all.slice(0, all.length >> 1);
        const to = file || a[isCopy ? 1 : 0];
        if (typeof to === 'number') fs.writeSync(to, Buffer.from(part));
        else fs.writeFileSync(String(to), part, {flag: isAdded ? 'a' : 'w'});
        end();
      }
      return does();
    };

  /** Opening a file makes one, or empties it, but for these two ways. */
  const opens = (kind: string, name: string, its: Call) => {
    const step = wrapped(kind, name, its);
    return function open(this: unknown, ...a: unknown[]) {
      const isOld = a[1] === undefined || a[1] === 'r' || a[1] === 'r+';
      const opened = (isOld ? its : step).apply(this, a);
      if (!(opened instanceof Promise)) return opened;
      return opened.then((handle: unknown) => {
        if (!hasFields(handle)) throw new TypeError('no file was opened');
        const names = Object.getOwnPropertyNames(Object.getPrototypeOf(handle));
        for (const one of names) {
          const call = handle[one];
          if (one === 'constructor' || ITS_LOOKS.has(one) || !isCall(call)) {
            continue;
          }
          handle[one] = wrapped('file.', one, call, String(a[0]));
        }
        return handle;
      });
    };
  };
  const wrap = (kind: string, holder: object) => {
    for (const [name, its] of Object.entries(holder)) {
      if (!isCall(its) || /^[A-Z_]/.test(name) || LOOKS.has(plain(name))) {
        continue;
      }
      const isOpen = plain(name) === 'open';
      const step = isOpen ? opens(kind, name, its) : wrapped(kind, name, its);
      Object.assign(holder, {[name]: step});
    }
  };
  wrap('', fs);
  wrap('promises.', fs.promises);
  syncBuiltinESMExports(); // also for who takes them one by one

  const asks = globalThis.fetch;
  globalThis.fetch = async (to, how) => {
    const url = new URL(to instanceof Request ? to.url : to);
    const at = decodeURIComponent(url.pathname).replace(
      /[\da-f-]{36}$/,
      '<upload>',
    );
    const what = `${who()}: ${how?.method ?? 'GET'} ${at}`;
    if (told(`before ${what}`)) end();
    const answer = await asks(to, how);
    if (told(`answered, and not read: ${what}`)) end();
    return answer;
  };
}
export {neverWaits, steps};

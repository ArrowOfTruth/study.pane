// Writes down which lines and branches of the pane run while a test uses it, in
// the form that NODE_V8_COVERAGE has too (tests/helpers/covered.py puts them together).
// inside.the.pane.ts loads it, and only when the tests are measured.
//
// The computer's part is Node's to measure. A window is asked through Chrome's
// own debugging line: before it closes, before it loads something else, and at
// the end. The PDF viewer in it has a line of its own.
import {BrowserWindow, app} from 'electron';
import type {WebContents, WebFrameMain} from 'electron';
import fs from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import v8 from 'node:v8';
import {sure} from '../../apps/shared/rules/sure.ts';

/** What ran of one script, as V8 and Chrome say it. */
interface Script {
  readonly url: string;
  readonly functions: Array<{
    readonly ranges: Array<{startOffset: number; endOffset: number}>;
  }>;
}
/** A file of ours, as it runs: its types blanked out, each place where it was. */
interface Source {
  readonly url: string;
  readonly text: string;
}
/** A function that was sent to a window, and the file it stands in. */
interface Sent {
  readonly its: string;
  readonly file: Source;
}

const TO = process.env['NODE_V8_COVERAGE'];
const WINDOWS = path.resolve(import.meta.dirname, '../../apps/windows');
const LONGEST = 3000; // milliseconds to wait for a window's numbers
const sent: Sent[] = []; // functions that the pane has a window run
let parts = 0;

const sources = fs
  .readdirSync(WINDOWS)
  .filter(name => name.endsWith('.ts'))
  .map(name => ({
    url: pathToFileURL(path.join(WINDOWS, name)).href,
    // what's sent is what runs, so it's found in the text without its types
    text: stripTypeScriptTypes(
      fs.readFileSync(path.join(WINDOWS, name), 'utf8'),
    ),
  }));
if (!sources.length) throw new Error(`no code of ours found in ${WINDOWS}`);

/** The function in "(function)(what it's given)", and the file it stands in. */
function found(text: string) {
  for (
    let end = text.lastIndexOf(')(');
    end > 0;
    end = text.lastIndexOf(')(', end - 1)
  ) {
    const its = text.slice(1, end);
    const file = sources.find(source => source.text.includes(its));
    if (file) return {its, file};
  }
  return null;
}

/** A function that was sent as text, as the lines of ours that it is. */
function ours(script: Script) {
  if (script.url.startsWith('file:')) return script;
  // what runs before a page goes by its path
  if (path.isAbsolute(script.url)) {
    return {...script, url: pathToFileURL(script.url).href};
  }
  const at = sent[Number(/^sent:(\d+)$/.exec(script.url)?.[1] ?? -1)];
  if (!at) return null;
  const {its, file} = at;
  const by = file.text.indexOf(its) - 1;
  const functions = script.functions
    .map(f => ({
      ...f,
      ranges: f.ranges.map(range => ({
        ...range,
        startOffset: range.startOffset + by,
        endOffset: range.endOffset + by,
      })),
    }))
    // but for the brackets around it
    .filter(({ranges}) => {
      const whole = sure(ranges[0]);
      return whole.startOffset > by && whole.endOffset <= by + 1 + its.length;
    });
  return {...script, url: file.url, functions};
}

function write(result: Script[]) {
  const its = result.map(script => ours(script)).filter(Boolean);
  if (!its.length) return;
  parts += 1;
  fs.writeFileSync(
    path.join(
      sure(TO),
      `coverage-${process.pid}-${Date.now()}-${parts}.page.json`,
    ),
    JSON.stringify({result: its}),
  );
}

// each window's: the parts of it that are measured
const lines = new Map<WebContents, Set<string | undefined>>();

/** Ask a window for its numbers. They come in the order they're asked for. */
async function take(contents: WebContents) {
  const its = lines.get(contents);
  if (!its || contents.isDestroyed()) return;
  await Promise.all(
    [...its].map(async id => {
      try {
        // oxlint-disable-next-line typescript/no-unsafe-assignment -- Chrome's answer, as its protocol has it
        const {result}: {result: Script[]} =
          await contents.debugger.sendCommand(
            'Profiler.takePreciseCoverage',
            {},
            id,
          );
        write(result);
      } catch {
        its.delete(id); // it's gone
      }
    }),
  );
}

// oxlint-disable-next-line typescript/promise-function-async -- the race itself is waited for
const patient = (what: Promise<unknown>) =>
  Promise.race([
    what,
    new Promise<void>(resolve => {
      setTimeout(resolve, LONGEST);
    }),
  ]);

app.on('web-contents-created', (_event, contents) => {
  const line = contents.debugger;
  line.attach('1.3');
  // the tests that use it themselves share it
  line.attach = () => {};
  line.detach = () => {};
  const its = new Set<string | undefined>();
  lines.set(contents, its);
  const start = (id?: string) => {
    its.add(id);
    // oxlint-disable-next-line typescript/promise-function-async -- nothing waits for it
    const say = (what: string, how: object) =>
      line.sendCommand(what, how, id).catch(() => its.delete(id));
    void say('Profiler.enable', {});
    void say('Profiler.startPreciseCoverage', {
      callCount: true,
      detailed: true,
    });
    void say('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
    });
    void say('Runtime.runIfWaitingForDebugger', {});
  };
  line.on('message', (_e, method, params: {sessionId: string}) => {
    if (method === 'Target.attachedToTarget') start(params.sessionId);
    if (method === 'Target.detachedFromTarget') its.delete(params.sessionId);
  });
  start();
  // What ran of a page is gone once it's loaded again, which can be before the
  // answer is here. So it's only loaded again after that
  const again = contents.reload.bind(contents);
  contents.reload = () => {
    void patient(take(contents)).then(() => {
      if (!contents.isDestroyed()) again();
    });
  };
  contents.on('will-navigate', e => {
    if (e.url === contents.getURL()) {
      e.preventDefault();
      contents.reload();
    } else {
      void take(contents);
    }
  });
  for (const name of ['loadFile', 'loadURL'] as const) {
    const now = contents[name];
    Object.assign(contents, {
      [name]: function loaded(...a: unknown[]) {
        void take(contents);
        const got: unknown = Reflect.apply(now, contents, a);
        return got;
      },
    });
  }
});

for (const name of ['close', 'destroy'] as const) {
  const now = BrowserWindow.prototype[name];
  Object.assign(BrowserWindow.prototype, {
    [name]: function closed(this: BrowserWindow, ...a: unknown[]) {
      if (!this.isDestroyed()) void take(this.webContents);
      const got: unknown = Reflect.apply(now, this, a);
      return got;
    },
  });
}
const exit = app.exit.bind(app);
Object.assign(app, {
  exit: async (code?: number) => {
    // oxlint-disable-next-line typescript/promise-function-async -- all of them at once
    await patient(Promise.all([...lines.keys()].map(one => take(one))));
    v8.takeCoverage();
    exit(code);
  },
});
app.on('will-quit', () => v8.takeCoverage());

/** Name what's sent to a window, so that its numbers can be told apart. */
function naming<A extends unknown[], R>(
  run: (this: unknown, text: string, ...a: A) => R,
) {
  return function named(this: unknown, text: string, ...a: A): R {
    const its = text.startsWith('(') && found(text);
    if (!its) return run.call(this, text, ...a);
    sent.push(its);
    return run.call(
      this,
      `${text}\n//# sourceURL=sent:${sent.length - 1}`,
      ...a,
    );
  };
}

app.on('web-contents-created', (_event, contents) => {
  // oxlint-disable-next-line typescript/unbound-method -- named() calls it with its page
  contents.executeJavaScript = naming(contents.executeJavaScript);
  contents.on('frame-created', (_e, {frame}) => {
    // oxlint-disable-next-line typescript/no-unsafe-assignment -- what every frame shares has what a frame has
    const kind: (WebFrameMain & {measured?: boolean}) | null | undefined =
      frame && Object.getPrototypeOf(frame);
    if (!kind || kind.measured) return;
    kind.measured = true;
    // oxlint-disable-next-line typescript/unbound-method -- named() calls it with its frame
    kind.executeJavaScript = naming(kind.executeJavaScript);
  });
});

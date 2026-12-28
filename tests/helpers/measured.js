// Writes down which lines and branches of the pane run while a test uses it, in
// the form that NODE_V8_COVERAGE has too (tests/helpers/covered.py puts them together).
// inside.the.pane.js loads it, and only when the tests are measured.
//
// The computer's part is Node's to measure. A window is asked through Chrome's
// own debugging line: before it closes, before it loads something else, and at
// the end. The PDF viewer in it has a line of its own.
import {BrowserWindow, app} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import v8 from 'node:v8';

const TO = process.env.NODE_V8_COVERAGE;
const WINDOWS = path.resolve(import.meta.dirname, '../../apps/windows');
const LONGEST = 3000; // milliseconds to wait for a window's numbers
const sent = []; // functions that the pane has a window run
let parts = 0;

const sources = fs
  .readdirSync(WINDOWS)
  .filter(name => name.endsWith('.js'))
  .map(name => ({
    url: pathToFileURL(path.join(WINDOWS, name)).href,
    text: fs.readFileSync(path.join(WINDOWS, name), 'utf8'),
  }));

/** The function in "(function)(what it's given)", and the file it stands in. */
function found(text) {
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
function ours(script) {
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
    .filter(
      ({ranges: [whole]}) =>
        whole.startOffset > by && whole.endOffset <= by + 1 + its.length,
    );
  return {...script, url: file.url, functions};
}

function write(result) {
  const its = result.map(script => ours(script)).filter(Boolean);
  if (!its.length) return;
  parts += 1;
  fs.writeFileSync(
    path.join(TO, `coverage-${process.pid}-${Date.now()}-${parts}.page.json`),
    JSON.stringify({result: its}),
  );
}

const lines = new Map(); // each window's: the parts of it that are measured

/** Ask a window for its numbers. They come in the order they're asked for. */
async function take(contents) {
  const its = lines.get(contents);
  if (!its || contents.isDestroyed()) return;
  await Promise.all(
    [...its].map(async id => {
      try {
        const {result} = await contents.debugger.sendCommand(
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

const patient = what =>
  Promise.race([
    what,
    new Promise(resolve => {
      setTimeout(resolve, LONGEST);
    }),
  ]);

app.on('web-contents-created', (event, contents) => {
  const line = contents.debugger;
  line.attach('1.3');
  // the tests that use it themselves share it
  line.attach = () => {};
  line.detach = () => {};
  const its = new Set();
  lines.set(contents, its);
  const start = id => {
    its.add(id);
    const say = (what, how) =>
      line.sendCommand(what, how, id).catch(() => its.delete(id));
    say('Profiler.enable', {});
    say('Profiler.startPreciseCoverage', {callCount: true, detailed: true});
    say('Target.setAutoAttach', {
      autoAttach: true,
      waitForDebuggerOnStart: false,
      flatten: true,
    });
    say('Runtime.runIfWaitingForDebugger', {});
  };
  line.on('message', (e, method, params) => {
    if (method === 'Target.attachedToTarget') start(params.sessionId);
    if (method === 'Target.detachedFromTarget') its.delete(params.sessionId);
  });
  start();
  contents.on('will-navigate', () => take(contents));
  for (const name of ['reload', 'loadFile', 'loadURL']) {
    const now = contents[name];
    contents[name] = function loaded(...a) {
      take(contents);
      return now.apply(contents, a);
    };
  }
});

for (const name of ['close', 'destroy']) {
  const now = BrowserWindow.prototype[name];
  BrowserWindow.prototype[name] = function closed(...a) {
    if (!this.isDestroyed()) take(this.webContents);
    return now.apply(this, a);
  };
}
const exit = app.exit.bind(app);
app.exit = async code => {
  await patient(Promise.all([...lines.keys()].map(one => take(one))));
  v8.takeCoverage();
  exit(code);
};
app.on('will-quit', () => v8.takeCoverage());

/** Name what's sent to a window, so that its numbers can be told apart. */
function naming(run) {
  return function named(text, ...a) {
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

app.on('web-contents-created', (event, contents) => {
  contents.executeJavaScript = naming(contents.executeJavaScript);
  contents.on('frame-created', (e, {frame}) => {
    const kind = frame && Object.getPrototypeOf(frame);
    if (!kind || kind.measured) return;
    kind.measured = true;
    kind.executeJavaScript = naming(kind.executeJavaScript);
  });
});

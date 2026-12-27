/**
 * Writes down which lines and branches of the app's web pages run, while a test uses the app on a
 * virtual tablet. tablet.py starts it when the tests are measured, with the app that's made for
 * that (build_app.py --measured).
 *
 *     node measure.pages.ts <adb> <device> <package> <folder>
 *
 * Android starts a process for each run of the app. Each has a debugging line of its own, and waits
 * at its start until this has taken it, so that no page runs unseen. What ran is asked for again and
 * again, because the tests end the app without warning.
 */
import {execFile} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {promisify} from 'node:util';

const EVERY = 300;
const [adb = '', device = '', app = '', folder = ''] = process.argv.slice(2);
const run = promisify(execFile);

/** One script's numbers, in the form that NODE_V8_COVERAGE has too. */
interface Script {
  url: string;
}

/** What the debugging line answers. */
interface Answer {
  id?: number;
  sessionId?: string;
  method?: string;
  error?: {message: string};
  result?: {result?: Script[]};
  params?: {sessionId?: string};
}

/** Runs a command of adb's. Gives nothing if it fails: the tablet can be busy or gone. */
async function ask(...what: string[]): Promise<string> {
  try {
    return (await run(adb, ['-s', device, ...what])).stdout;
  } catch {
    return '';
  }
}

/** Follows every page of one process of the app, until it ends. */
async function follow(pid: string): Promise<void> {
  const line = `localabstract:webview_devtools_remote_${pid}`;
  const port = (await ask('forward', 'tcp:0', line)).trim();
  const said: unknown = await (
    await fetch(`http://127.0.0.1:${port}/json/version`)
  ).json();
  const {webSocketDebuggerUrl: address} = said as {
    webSocketDebuggerUrl: string;
  };
  const socket = new WebSocket(address);
  const pages = new Set<string>();
  const asked = new Map<number, string>();
  let count = 0;
  let parts = 0;
  const send = (method: string, params: object, sessionId?: string): void => {
    count += 1;
    if (method === 'Profiler.takePreciseCoverage') {
      asked.set(count, sessionId ?? '');
    }
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({id: count, method, params, sessionId}));
    }
  };
  const watch = {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
  };
  const over = new Promise<void>(done => {
    socket.addEventListener('close', () => done());
    socket.addEventListener('error', () => done());
  });
  socket.addEventListener('message', event => {
    const answer = JSON.parse(String(event.data)) as Answer;
    const page = answer.params?.sessionId;
    if (answer.method === 'Target.attachedToTarget' && page) {
      pages.add(page);
      send('Profiler.enable', {}, page);
      send(
        'Profiler.startPreciseCoverage',
        {callCount: true, detailed: true},
        page,
      );
      send('Runtime.runIfWaitingForDebugger', {}, page);
    } else if (answer.method === 'Target.detachedFromTarget' && page) {
      pages.delete(page);
    } else if (answer.id && asked.delete(answer.id)) {
      const ours = (answer.result?.result ?? []).filter(script =>
        script.url.startsWith('file:///android_asset/'),
      );
      if (ours.length) {
        parts += 1;
        const name = `coverage-${device}-${pid}-${Date.now()}-${parts}.json`;
        writeFileSync(join(folder, name), JSON.stringify({result: ours}));
      }
    }
  });
  await new Promise(done => socket.addEventListener('open', done));
  send('Target.setAutoAttach', watch);
  await ask('shell', `touch /data/data/${app}/files/measured/here.${pid}`);
  let open = true;
  void over.then(() => {
    open = false;
  });
  while (open) {
    await sleep(EVERY);
    for (const page of pages) {
      send('Profiler.takePreciseCoverage', {}, page);
    }
  }
  await ask('forward', '--remove', `tcp:${port}`);
}

mkdirSync(folder, {recursive: true});
const known = new Set<string>();
for (;;) {
  const names = await ask('shell', 'cat /proc/net/unix');
  for (const [, pid = ''] of names.matchAll(/webview_devtools_remote_(\d+)/g)) {
    if (!known.has(pid)) {
      known.add(pid);
      follow(pid).catch((error: unknown) => {
        known.delete(pid);
        console.error(`the pages of ${pid} aren't measured: ${String(error)}`);
      });
    }
  }
  await sleep(50);
}

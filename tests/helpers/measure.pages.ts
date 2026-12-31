// Writes down which lines and branches of the app's web pages run, while a test
// uses the app on a virtual tablet. tablet.py starts it when the tests are
// measured, with the app that's made for that (build_app.py --measured).
//
//     node measure.pages.ts <adb> <device> <package> <folder>
//
// Android starts a process for each run of the app. Each has a debugging line
// of its own, and waits at its start until this has taken it, so that no page
// runs unseen. What ran is asked for again and again, because the tests end the
// app without warning.
//
// It ends when its input is closed. The system does that when the run that
// started it ends, however it ends.
import {execFile} from 'node:child_process';
import {mkdirSync, writeFileSync} from 'node:fs';
import path from 'node:path';
import {setTimeout as sleep} from 'node:timers/promises';
import {promisify} from 'node:util';
import {sure} from '../../apps/shared/rules/sure.ts';

/** What ran of one script, as Chrome says it. */
interface Script {
  readonly url: string;
  readonly functions: Array<{readonly ranges: Array<{count: number}>}>;
}
/** A message on the debugging line: an answer, or news. */
interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly params?: {readonly sessionId?: string};
  readonly result?: {readonly result?: Script[]};
}

const EVERY = 300;
const [adb, device, app, folder] = process.argv.slice(2);
// oxlint-disable-next-line typescript/strict-void-return -- it gives back its process too, which promisify knows
const run = promisify(execFile);

/** Run a command of adb's. Nothing if it fails: the tablet can be busy. */
async function ask(...what: string[]) {
  try {
    return (await run(sure(adb), ['-s', sure(device), ...what])).stdout;
  } catch {
    return '';
  }
}

/** Follow every page of one process of the app, until it ends. */
async function follow(pid: string) {
  const line = `localabstract:webview_devtools_remote_${pid}`;
  const port = (await ask('forward', 'tcp:0', line)).trim();
  // oxlint-disable-next-line typescript/no-unsafe-assignment -- Chrome's answer, as its protocol has it
  const said: {webSocketDebuggerUrl: string} = await (
    await fetch(`http://127.0.0.1:${port}/json/version`)
  ).json();
  const socket = new WebSocket(said.webSocketDebuggerUrl);
  const pages = new Set<string | undefined>();
  const asked = new Set<number | undefined>();
  let count = 0;
  let parts = 0;
  const send = (method: string, params: object, sessionId?: string) => {
    count += 1;
    if (method === 'Profiler.takePreciseCoverage') asked.add(count);
    if (socket.readyState === WebSocket.OPEN) {
      socket.send(JSON.stringify({id: count, method, params, sessionId}));
    }
  };
  const how = {callCount: true, detailed: true};
  const hear = (answer: Message) => {
    const page = answer.params?.sessionId;
    if (answer.method === 'Target.attachedToTarget') {
      pages.add(page);
      send('Profiler.enable', {}, page);
      send('Profiler.startPreciseCoverage', how, page);
      send('Runtime.runIfWaitingForDebugger', {}, page);
    } else if (answer.method === 'Target.detachedFromTarget') {
      pages.delete(page);
    } else if (asked.delete(answer.id)) {
      // most of the time little has run since it was last asked
      const result = (answer.result?.result ?? [])
        .filter(script => script.url.startsWith('file:///android_asset/'))
        .map(({functions, ...script}) => ({
          ...script,
          functions: functions.filter(f => sure(f.ranges[0]).count),
        }))
        .filter(script => script.functions.length);
      if (!result.length) return;
      parts += 1;
      const name = `coverage-${device}-${pid}-${Date.now()}-${parts}.json`;
      writeFileSync(path.join(sure(folder), name), JSON.stringify({result}));
    }
  };
  const over = new AbortController();
  for (const end of ['close', 'error']) {
    socket.addEventListener(end, () => over.abort());
  }
  socket.addEventListener('message', event => {
    // oxlint-disable-next-line typescript/no-unsafe-argument -- Chrome's message, as its protocol has it
    hear(JSON.parse(event.data));
  });
  await new Promise<Event>(resolve => {
    socket.addEventListener('open', resolve);
  });
  send('Target.setAutoAttach', {
    autoAttach: true,
    waitForDebuggerOnStart: true,
    flatten: true,
  });
  await ask('shell', `touch /data/data/${app}/files/measured/here.${pid}`);
  while (!over.signal.aborted) {
    await sleep(EVERY);
    for (const page of pages) send('Profiler.takePreciseCoverage', {}, page);
  }
  await ask('forward', '--remove', `tcp:${port}`);
}

const known = new Set<string>();

/** The same, and try again if it couldn't be reached. */
async function measure(pid: string) {
  known.add(pid);
  try {
    await follow(pid);
  } catch (error) {
    known.delete(pid);
    console.error(`the pages of ${pid} aren't measured: ${String(error)}`);
  }
}

process.stdin.on('close', () => process.exit()).resume();
mkdirSync(sure(folder), {recursive: true});
for (;;) {
  const names = await ask('shell', 'cat /proc/net/unix');
  for (const found of names.matchAll(/webview_devtools_remote_(\d+)/g)) {
    const pid = sure(found[1]);
    if (!known.has(pid)) void measure(pid);
  }
  await sleep(50);
}

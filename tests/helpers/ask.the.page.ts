// Asks the web pages of the app that run on a virtual tablet, over Chrome's own
// debugging line, which Android opens there for every app.
//
//     node ask.the.page.ts <adb> <device> <process> [webview]
//
// It's given what to ask as JSON on its standard input: a list of [method,
// params, event], as Chrome's protocol has them. With an event, the next one
// waits until the page has told of it. It answers with a list too: of each
// page, its address and what came of each question. A page that closes meanwhile
// isn't in it, unless there was no other. With webview, WebView itself is asked,
// and not its pages.
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {sure} from '../../apps/shared/rules/sure.ts';

/** A message on the debugging line: an answer, or news. */
interface Message {
  readonly id?: number;
  readonly method?: string;
  readonly result?: unknown;
  readonly error?: unknown;
}
/** What can be asked, and where. WebView itself has no address of its own. */
interface Page {
  readonly url?: string;
  readonly webSocketDebuggerUrl: string;
}
type Question = readonly [method: string, params?: object, event?: string];

const LONGEST = 20_000;
const [adb, device, pid, whom] = process.argv.slice(2);
const run = (...what: string[]) =>
  execFileSync(sure(adb), ['-s', sure(device), ...what], {
    encoding: 'utf8',
    timeout: LONGEST,
  });

/** A page that closed before it answered. */
class Gone extends Error {}

/** What one page answers. */
async function asked(address: string, questions: Question[]) {
  const socket = new WebSocket(address);
  const waits = new Map<number | string, (m: Message) => void>();
  socket.addEventListener('message', event => {
    // oxlint-disable-next-line typescript/no-unsafe-assignment, typescript/no-unsafe-argument -- Chrome's message, as its protocol has it
    const m: Message = JSON.parse(event.data);
    waits.get(m.id ?? m.method ?? '')?.(m);
  });
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve);
    socket.addEventListener('error', () => {
      reject(new Gone('the page has no debugging line'));
    });
  });
  const gone = new Promise<never>((_resolve, reject) => {
    socket.addEventListener('close', () => {
      reject(new Gone('the page closed before it answered'));
    });
  });
  gone.catch(() => {}); // it's closed here in the end, too
  const hears = async (what: number | string) =>
    new Promise<Message>(resolve => {
      waits.set(what, resolve);
    });
  const answers = [];
  for (const [i, [method, params, event]] of questions.entries()) {
    const news = event === undefined ? null : hears(event);
    const answer = hears(i + 1);
    socket.send(JSON.stringify({id: i + 1, method, params: params ?? {}}));
    const {result, error} = await Promise.race([answer, gone]);
    await Promise.race([news, gone]);
    answers.push(result ?? error);
  }
  socket.close();
  return answers;
}

const late = setTimeout(() => {
  console.error('the page says nothing');
  process.exit(1);
}, LONGEST);
const line = `localabstract:webview_devtools_remote_${pid}`;
const port = run('forward', 'tcp:0', line).trim();
try {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as they're described above
  const questions = JSON.parse(readFileSync(0, 'utf8')) as Question[];
  // oxlint-disable-next-line typescript/no-unsafe-assignment -- Chrome's answer, as its protocol has it
  const its: Page | Page[] = await (
    await fetch(
      `http://127.0.0.1:${port}/json/${whom === 'webview' ? 'version' : 'list'}`,
    )
  ).json();
  const pages = Array.isArray(its) ? its : [its];
  const says = [];
  let without: Gone | null = null;
  for (const {url, webSocketDebuggerUrl} of pages) {
    try {
      const answers = await asked(webSocketDebuggerUrl, questions);
      says.push({url, answers});
    } catch (e) {
      if (!(e instanceof Gone)) throw e;
      without = e;
    }
  }
  if (without && !says.length) throw without;
  process.stdout.write(JSON.stringify(says));
} finally {
  run('forward', '--remove', `tcp:${port}`);
}
clearTimeout(late);

// What the pane does when Microsoft, or the line to it, says something else
// than what was hoped for (apps/windows/syncing/onedrive.ts and live.ts). Every
// answer is made up here, one after the other.
import test from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  Changed,
  Missing,
  Over,
  Quiet,
  Trouble,
} from '../../../apps/windows/syncing/cloud.ts';
import type {Item} from '../../../apps/windows/syncing/cloud.ts';
import {Live} from '../../../apps/windows/syncing/live.ts';
import type {Address} from '../../../apps/windows/syncing/live.ts';
import {BACK, Drive} from '../../../apps/windows/syncing/onedrive.ts';
import {
  assert,
  folder,
  fs,
  path,
  standIn,
  wrong,
} from '../../helpers/unit.kit.ts';

const AT = 'http://127.0.0.1:9';
const PASS = {access_token: 'a', refresh_token: 'r', expires_in: 3600};
const json = (o: unknown, status = 200, headers: Record<string, string> = {}) =>
  Response.json(o, {status, headers});

/** What the drive gets back: an answer, a failure, or what makes an answer. */
type Says =
  Response | Error | ((how: RequestInit) => Response | Promise<Response>);
/** A drive that's signed in, and gets these answers in this order. */
function drive(...says: Says[]) {
  const asked: Array<[how: string, where: string]> = [];
  const kept: {
    its: string | null;
    get: () => string | null;
    set: (x: string) => void;
    drop: () => void;
  } = {
    its: 'r',
    get: () => kept.its,
    set: x => {
      kept.its = x;
    },
    drop: () => {
      kept.its = null;
    },
  };
  const its = new Drive({
    kept,
    test: {login: AT, files: AT},
    wait: 50,
    // oxlint-disable-next-line typescript/require-await -- fetch answers with a promise
    async fetch(url, how) {
      asked.push([how.method ?? 'GET', url.replace(AT, '')]);
      const next = says.shift();
      if (next instanceof Error) throw next;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- when none are left, nothing comes back, and the drive fails on that
      return (typeof next === 'function' ? next(how) : next) as Response;
    },
  });
  its.pass = 'a';
  its.until = Date.now() + 1e6;
  return {its, kept, asked};
}
const says = async (
  what: Promise<unknown>,
  words: RegExp,
  kind: new (...a: never[]) => Error = Trouble,
) => {
  await assert.rejects(what, (e: unknown) => {
    assert.ok(e instanceof kind, String(e));
    assert.match(e.message, words);
    return true;
  });
};

void test('it asks Microsoft itself, and a stand-in only on this computer', () => {
  const its = new Drive({
    fetch,
    kept: standIn<Drive['kept']>({get: () => null}),
  });
  assert.match(its.signIn(), /^https:\/\/login\.microsoftonline\.com\//);
  assert.equal(its.signedIn, false);
  assert.throws(
    () =>
      new Drive(
        standIn<ConstructorParameters<typeof Drive>[0]>({
          test: {login: 'https://x.example', files: AT},
        }),
      ),
    /only on this computer/,
  );
});

void test('a sign-in that was refused, or that came from somewhere else', async () => {
  const back = async (q: Record<string, string>, ...answers: Says[]) => {
    const {its} = drive(...answers);
    const state = sure(new URL(its.signIn()).searchParams.get('state'));
    return its.finish(`${BACK}?${new URLSearchParams({state, ...q})}`);
  };
  assert.equal(await drive().its.finish('no address'), false);
  await says(back({error: 'access_denied'}), /didn't let the pane in/);
  await says(
    back({error: 'x', error_description: 'It broke.\r\nTrace ID: 1'}),
    /didn't sign you in: It broke\.$/,
  );
  await says(back({error: 'x'}), /didn't sign you in: x$/);
  await says(back({code: 'c'}, json({}, 503)), /sign-in is busy/);
  await says(back({code: 'c'}, json({}, 400)), /didn't sign you in: $/);
  await says(back({code: 'c'}, json({})), /no sign-in in it/);
  assert.equal(await back({code: 'c'}, json({access_token: 'a'})), true);
});

void test('a pass that is refused is asked for once more, and without a sign-in nothing is asked', async () => {
  const {its, asked, kept} = drive(
    json({}, 401),
    json(PASS),
    json({id: 'i', name: 'n'}),
  );
  const i = await its.item('i');
  assert.deepEqual(i, {
    id: 'i',
    name: 'n',
    size: 0,
    tag: '',
    folder: false,
    file: false,
    hash: '',
    time: 0,
  });
  assert.deepEqual(
    asked.map(([, url]) => url.split('?')[0]),
    ['/me/drive/items/i', '/token', '/me/drive/items/i'],
  );
  kept.its = null;
  its.pass = null;
  await says(its.item('i'), /^Sign in first\.$/);
});

void test('each thing that OneDrive can say no with', async () => {
  const no = async (...a: Says[]) => drive(...a).its.at('a/b.pdf');
  await says(no(json({}, 404)), /isn't in your OneDrive/, Missing);
  await says(no(json({}, 409)), /changed in OneDrive/, Changed);
  await says(no(json({}, 412)), /changed in OneDrive/, Changed);
  await says(no(json({}, 410)), /out of date/, Over);
  await says(no(json({}, 507)), /OneDrive is full/);
  await says(no(json({}, 500)), /problem of its own just now \(500\)/);
  await says(no(json({}, 400)), /said no \(400\)/);
  await says(
    no(json({error: {code: 'c', message: 'It broke.\nmore'}}, 400)),
    /said no \(400, It broke\.\)/,
  );
  await says(no(json({error: {code: 'c'}}, 400)), /said no \(400, c\)/);
  await says(no(json({}, 503)), /asked the pane to wait\. It's/);
  await says(
    no(json({}, 429, {'retry-after': 'soon'})),
    /asked the pane to wait\. It's/,
  );
  await says(no(new Error('gone')), /can't be reached/);
  await says(
    no(
      standIn<Response>({
        // oxlint-disable-next-line typescript/require-await -- an answer's text comes as a promise, and this one fails
        text: async () => {
          throw new Error('gone');
        },
      }),
    ),
    /can't be reached/,
  );
  await says(no(new Response('<html>')), /sign in to it first/);
  await says(no(new Response('<html>', {status: 400})), /said no \(400\)/);
});

void test('an answer that makes no sense changes nothing', async () => {
  const {its} = drive(json({}), json({value: [], '@odata.nextLink': 'x'}));
  await says(its.list('i'), /no list in it/, TypeError);
  await says(its.list('i'), /pointed somewhere else/, Error);
  await says(drive(json({})).its.live(), /where the file goes/, Error);
  const more = Array.from({length: 20}, () =>
    json({'@odata.nextLink': `${AT}/more`}),
  );
  await says(drive(...more).its.since('', new Set()), /out of date/, Over);
  const changed = new Set<string>();
  const mark = await drive(
    json({
      value: [{id: 'a', parentReference: {id: 'b'}}, {id: 'c'}],
      '@odata.deltaLink': 'mark',
    }),
  ).its.since('', changed);
  assert.deepEqual([mark, ...changed], ['mark', 'a', 'b', 'c']);
});

void test('where a file with a name is, when some of what is found has gone', async () => {
  const found = {
    value: [
      {id: '1', name: 'other.json'},
      {id: '2', name: 'x.json'},
      {id: '3', name: 'x.json'},
      {id: '4', name: 'x.json'},
    ],
  };
  const its = await drive(
    json(found),
    json({}, 404),
    json({}),
    json({parentReference: {path: '/drive/root:/a%20b'}}),
  ).its.named('x.json');
  assert.deepEqual(its, ['a b/x.json']);
  await says(
    drive(json(found), json({}, 500)).its.named('x.json'),
    /problem of its own/,
  );
  assert.deepEqual(await drive(json({})).its.named('x.json'), []);
});

void test('a file that comes down: refused, stopped, or gone quiet', async t => {
  const to = path.join(folder(t), 'f');
  const go = new Response(null, {status: 302, headers: {location: `${AT}/f`}});
  await says(drive(go, json({}, 503)).its.download('i', to), /to wait/);
  await says(
    drive(go, new Response('text')).its.download('i', to, () => true),
    /was stopped/,
  );
  const silent = new Response(new ReadableStream({}));
  await says(drive(go, silent).its.download('i', to), /can't be reached/);
  await drive(go, new Response('text')).its.download('i', to);
  assert.equal(fs.readFileSync(to, 'utf8'), 'text');
});

void test('a file that OneDrive takes the question for, and never answers, is given up in time', async t => {
  const to = path.join(folder(t), 'f');
  const go = new Response(null, {status: 302, headers: {location: `${AT}/f`}});
  let line: AbortSignal | null | undefined;
  const never = async (how: RequestInit) => {
    line = how.signal;
    return new Promise<Response>(() => {});
  };
  await says(
    drive(go, never).its.download('i', to),
    /can't be reached/,
    Quiet, // so the others go on
  );
  assert.ok(sure(line).aborted, 'the line is let go');
});

void test('a file that comes slowly is never cut off, however long it takes', async t => {
  const to = path.join(folder(t), 'f');
  const go = new Response(null, {status: 302, headers: {location: `${AT}/f`}});
  t.mock.timers.enable({apis: ['setTimeout']});
  let n = 0;
  // each piece comes at the last moment, 100 times as long as the limit in all
  const slow = new ReadableStream<Uint8Array>(
    {
      pull(c) {
        t.mock.timers.tick(49);
        if (n++ < 100) c.enqueue(Buffer.from('x'));
        else c.close();
      },
    },
    {highWaterMark: 0},
  );
  await drive(go, () => {
    t.mock.timers.tick(49); // and so does its answer
    return new Response(slow);
  }).its.download('i', to);
  assert.equal(fs.readFileSync(to, 'utf8'), 'x'.repeat(100));
});

void test('a file that goes up: stopped, refused, or changed there meanwhile', async t => {
  const from = path.join(folder(t), 'f');
  fs.writeFileSync(from, 'text');
  const was = standIn<Item>({id: 'i', tag: 't'});
  const up = (
    stop: boolean,
    ...a: Says[]
  ): [Promise<Item>, Array<[how: string, where: string]>] => {
    const d = drive(json({uploadUrl: `${AT}/up`}), ...a);
    return [d.its.upload('a/f', was, from, 4, 1.7e12, () => stop), d.asked];
  };
  let [its, asked] = up(true, json({}));
  await says(its, /was stopped/);
  assert.deepEqual(asked.at(-1), ['DELETE', '/up']);
  [its] = up(false, json({}, 409));
  await says(its, /changed in OneDrive/, Changed);
  [its] = up(false, json({}, 412));
  await says(its, /changed in OneDrive/, Changed);
  [its, asked] = up(false, json({}, 507), new Error('gone'));
  await says(its, /OneDrive is full/);
  assert.deepEqual(asked.at(-1), ['DELETE', '/up']);
  [its, asked] = up(false, json({id: 'i'}, 201), json({id: 'i', eTag: 'n'}));
  assert.equal((await its).tag, 'n', 'it had no check value yet');
  await says(
    drive().its.upload('a/f', standIn<Item>({id: 'i'}), from, 4, 0),
    /which version is there/,
    Error,
  );
});

void test('nothing is taken away that is a folder, or without knowing its version', async () => {
  for (const x of [
    null,
    standIn<Item>({id: 'i', tag: 't', folder: true}),
    standIn<Item>({id: 'i'}),
  ]) {
    await says(drive().its.remove(x), /nothing was removed/, Error);
  }
});

void test('a folder that is not there is made, unless another device just did, and never at the top', async () => {
  const none = () => json({}, 404);
  const up = () => json({id: 'up'});
  const made = () => json({id: 'made'});
  assert.equal(
    await drive(none, up, json({}, 409), made).its.folder('a/b'),
    'made',
  );
  assert.equal(await drive(none, up, json({}), made).its.folder('a/b'), 'made');
  await says(drive(none).its.folder('a'), /isn't in your OneDrive/, Missing);
  await says(drive(json({}, 500)).its.folder('a'), /problem of its own/);
  await says(
    drive(none, up, json({}, 507)).its.folder('a/b'),
    /OneDrive is full/,
  );
});

/** A line that a test speaks on. */
class Line {
  static all: Line[] = [];
  readonly url: string;
  readonly sent: string[] = [];
  /** What Live hangs on a line. */
  onerror: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onmessage: ((e: {data: string}) => void) | null = null;
  closed?: boolean;
  /** A test sets it: then it can't be closed. */
  bad?: boolean;
  constructor(url: string) {
    this.url = url;
    Line.all.push(this);
  }
  send(s: string) {
    this.sent.push(s);
  }
  close() {
    this.closed = true;
    if (this.bad) throw new Error('gone');
  }
  say(s: string) {
    sure(this.onmessage)({data: s});
  }
}

void test('the live line answers when it is asked, and is opened again when OneDrive closes it', async t => {
  Line.all.length = 0;
  const on: boolean[] = [];
  let news = 0;
  let where = `https://x.example/?t=1`;
  const its = new Live({
    // oxlint-disable-next-line typescript/require-await -- an address comes as a promise
    address: async () => ({
      notificationUrl: where,
      expirationDateTime: new Date(Date.now() + 1e7).toISOString(),
    }),
    news: () => {
      news += 1;
    },
    state: x => {
      on.push(x);
    },
    Socket: Line,
    first: 1,
  });
  t.after(() => its.end());
  const line = async (n: number) => {
    while (Line.all.length < n) {
      await new Promise(resolve => {
        setTimeout(resolve, 1);
      });
    }
    return sure(Line.all[n - 1]);
  };
  its.start();
  its.start(); // it's open already
  let w = await line(1);
  assert.equal(
    w.url,
    'wss://x.example/socket.io/?t=1&EIO=4&transport=websocket',
  );
  w.say('0{"pingInterval":1,"pingTimeout":1}');
  assert.deepEqual(w.sent, ['40']);
  w.say('40{}');
  w.say('42["x"]');
  w.say('2probe');
  assert.equal(w.sent.at(-1), '3probe');
  assert.deepEqual([news, ...on], [2, true]);
  where = 'http://x.example/some/where';
  w.bad = true;
  w.say('41');
  w = await line(2);
  assert.deepEqual(on, [true, false]);
  assert.equal(
    w.url,
    'ws://x.example/socket.io/?EIO=4&transport=websocket',
    'what it is told to listen to comes after',
  );
  w.say('0no JSON');
  assert.deepEqual(w.sent, ['40', '40/some/where,']);
  w.say('44/some/where,{}');
  w = await line(3);
  sure(w.onerror)();
  w = await line(4);
  sure(w.onclose)();
  w = await line(5);
  its.end();
  assert.equal(w.closed, true);
  assert.equal(its.close, null);
});

void test('the live line waits longer once OneDrive says no, and stops at once when it is over', async () => {
  let asked = 0;
  const its = new Live({
    // oxlint-disable-next-line typescript/require-await -- an address comes as a promise, and this one fails
    async address() {
      asked += 1;
      throw new Trouble('no');
    },
    news() {},
    first: 1,
  });
  its.start();
  await new Promise(resolve => {
    setTimeout(resolve, 50);
  });
  assert.equal(asked, 1);
  const {going} = its;
  its.end();
  await going;
  let end: (() => void) | undefined;
  const late = new Live({
    address: async () =>
      new Promise<Address>(resolve => {
        end = () => resolve({notificationUrl: 'https://x.example/'});
      }),
    news() {},
    Socket: wrong<typeof Line>(null), // it's never opened
    first: 1,
  });
  late.start();
  const over = late.going;
  late.end();
  sure(end)();
  await over;
});

void test('signing out is done in the same step, and says so when it fails', () => {
  let isLocked = true;
  const kept = {
    its: 'r' as string | null,
    get: () => kept.its,
    set: () => {},
    drop: () => {
      if (isLocked) throw new Error('EBUSY');
      kept.its = null;
    },
  };
  const d = new Drive({fetch, kept, test: {login: AT, files: AT}});
  assert.throws(() => {
    d.signOut();
  }, /EBUSY/);
  assert.ok(d.signedIn);
  isLocked = false;
  d.signOut();
  assert.ok(!d.signedIn);
});

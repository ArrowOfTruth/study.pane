// The global hotkeys, in a process of their own. Electron only says that one was
// pressed: not when, for how long, or whether it's still the same press. Windows
// does, and koffi is how to ask it. hotkeys.ts starts this with the keys, only
// while there are any, and ends it. It ends by itself when the pane is gone.
//   It asks Windows about a hotkey only while that very one is down, and never
// about any other key. In between it sleeps: Windows wakes it.
//   Everything here is done in one thread, since Windows tells only the thread
// that asked for a hotkey. So nothing can be sent to this process once it runs:
// other keys are another process.
import koffi from 'koffi';
import {readOwn} from '../shared/rules/sure.ts';
import {Presses, REPEATS, forWindows} from './presses.ts';
import type {Hotkey} from './presses.ts';

const LOOK = 5; // ms between two looks at a key that's down. Windows takes up to 16
const NO_REPEAT = 0x40_00; // MOD_NOREPEAT. Windows can forget it (presses.ts)
const PRESSED = 0x03_12; // WM_HOTKEY
const ENDED = 0; // WAIT_OBJECT_0: the pane is gone
const FAILED = 0xff_ff_ff_ff; // WAIT_FAILED, and INFINITE is the same number
const FOREVER = FAILED;
const ANY_MESSAGE = 0x04_ff; // QS_ALLINPUT
const ALSO_SEEN = 4; // MWMO_INPUTAVAILABLE: also one that came before the wait
const TO_WAIT_FOR = 0x10_00_00; // SYNCHRONIZE

/** What's used of a message of Windows. */
interface Message {
  readonly message: number;
  readonly wParam: number;
  readonly time: number;
}
koffi.struct('MSG', {
  hwnd: 'intptr',
  message: 'uint32',
  wParam: 'uintptr',
  lParam: 'intptr',
  time: 'uint32',
  x: 'int32',
  y: 'int32',
  more: 'uint32',
});
const user = koffi.load('user32.dll');
const kernel = koffi.load('kernel32.dll');
/** A function of Windows, as its own pages describe it. */
// oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- whoever asks for one says what it is
const from = <F>(library: typeof user, says: string) =>
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the line in C beside it says what it is
  library.func(says) as unknown as F;
const register = from<
  (window: number, id: number, held: number, key: number) => number
>(
  user,
  'int __stdcall RegisterHotKey(intptr window, int id, uint32 held, uint32 key)',
);
const next = from<
  (m: object, window: number, a: number, b: number, take: number) => number
>(
  user,
  'int __stdcall PeekMessageW(_Out_ MSG *m, intptr window, uint32 a, uint32 b, uint32 take)',
);
const wait = from<
  (n: number, on: unknown[], ms: number, wake: number, how: number) => number
>(
  user,
  'uint32 __stdcall MsgWaitForMultipleObjectsEx(uint32 n, intptr *on, uint32 ms, uint32 wake, uint32 how)',
);
const stateOf = from<(key: number) => number>(
  user,
  'int16 __stdcall GetAsyncKeyState(int key)',
);
const letInFront = from<(id: number) => number>(
  user,
  'int __stdcall AllowSetForegroundWindow(uint32 id)',
);
const open = from<(may: number, inherit: number, id: number) => number>(
  kernel,
  'intptr __stdcall OpenProcess(uint32 may, int inherit, uint32 id)',
);
const clock = from<() => number>(kernel, 'uint32 __stdcall GetTickCount()');

const pane = Number(process.argv[2]);
const keys = readOwn<Hotkey[]>(process.argv[3] ?? '[]');
const its = open(TO_WAIT_FOR, 0, pane);
if (!its) throw new Error('Windows does not let it wait for the pane');

// the number Windows knows a hotkey by is its place in the list
const numbers = new Map<string, number>();
const got = keys.filter(([action, key], id) => {
  const k = forWindows(key);
  if (!k) return false;
  const held = k.held | (REPEATS.has(action) ? 0 : NO_REPEAT);
  numbers.set(action, k.number);
  return register(0, id, held, k.number) !== 0; // 0: another program has it
});
const tell = (what: object) => {
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- it goes to the pane, and to no page
  process.parentPort.postMessage(what);
};
tell({got: got.map(([, key]) => key)});

const presses = new Presses(tell);
for (;;) {
  const {held} = presses;
  const why = wait(
    1,
    [its],
    held.length ? LOOK : FOREVER,
    ANY_MESSAGE,
    ALSO_SEEN,
  );
  if (why === ENDED) process.exit(0);
  if (why === FAILED) throw new Error('Windows does not say when a key comes');
  // all that came, in its order, before a key is looked at
  const m: Partial<Message> = {};
  while (next(m, 0, 0, 0, 1)) {
    const action = m.message === PRESSED && keys[m.wParam ?? -1]?.[0];
    if (action) {
      // what it opens may come in front: Windows lets only who got the press
      letInFront(pane);
      presses.struck(action, m.time ?? clock());
    }
  }
  for (const action of presses.held) {
    const isDown = stateOf(numbers.get(action) ?? 0) < 0; // its highest bit
    presses.looked(action, isDown, clock());
  }
}

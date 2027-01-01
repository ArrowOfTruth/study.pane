// What a window test (tests/functional/windows/, and so on) is, and what it's handed as t.
// inside.the.pane.ts runs it inside the pane, and makes everything that's here.
// Only types: nothing of this is there while a test runs.
import type {ChildProcess} from 'node:child_process';
import type {
  BrowserWindow,
  MessageBoxOptions,
  WebContents,
  app,
  dialog,
} from 'electron';
import type {ProgressFile} from '../../apps/shared/rules/rules.ts';
import type {Kind} from '../../apps/windows/window.ts';

/** Anything but what counts as no: what until() waits for. */
export type Something<T> = Exclude<T, false | 0 | 0n | '' | null | undefined>;

/** What a window test is handed. */
export interface Given {
  /** The made-up courses' folder. */
  readonly AT: string;
  /** Electron's own app, which is the pane's. */
  readonly app: typeof app;
  /** Electron's dialogs. A question (showMessageBox) is answered by itself. */
  readonly dialog: typeof dialog;
  /** One line of the result: whether it's so, what that is, and what was seen. */
  readonly say: (ok: unknown, what: string, seen?: unknown) => void;
  /** Wait this many ms: only for what has to stay the same that long. */
  readonly wait: (ms: number) => Promise<void>;
  /** Wait until no window changes anymore. false: none came to rest in time. */
  readonly calm: (most?: number) => Promise<boolean>;
  /** Look again and again until there's something. null: there never was. */
  readonly until: <T>(
    look: () => T,
    ms?: number,
  ) => Promise<Something<Awaited<T>> | null>;
  /** Every window that's open. */
  readonly wins: () => BrowserWindow[];
  /** The open windows of one kind. */
  readonly byKind: (kind: Kind) => BrowserWindow[];
  /** Run code in a window's page. The test says what it expects back. */
  readonly js: <T = unknown>(w: BrowserWindow, code: string) => Promise<T>;
  /** The page's clock says it's then (day: 2027-02-02). No day: the real one. */
  readonly clock: (
    w: BrowserWindow,
    day?: string,
    hour?: number,
    minute?: number,
  ) => Promise<unknown>;
  /** Save a picture of the window beside the log, as <name>.png. */
  readonly shot: (w: BrowserWindow, name: string) => Promise<void>;
  /** This device's progress file of a course, or null when there's none. */
  readonly J: (course: string) => ProgressFile | null;
  /** The folder of the progress, for this test alone. */
  readonly D: string;
  /** The questions the pane has asked in a box, the oldest first. */
  readonly asked: () => MessageBoxOptions[];
  /** Forget those. */
  readonly clearAsked: () => void;
  /** The buttons to press on the next questions, in order. After them: 1. */
  readonly answer: (...buttons: number[]) => void;
  /** How often the pane was started again while it ran. */
  readonly second: () => number;
  /**
   * Do this each time before a page gets what it asks for by this name: a
   * moment that's held open. what: the first thing it says with it. Without
   * f: no longer.
   */
  readonly first: (
    asks: string,
    f?: (asker: WebContents, what: unknown) => unknown,
  ) => void;
  /** Start it again, as a second start of the pane. */
  readonly spawn: () => ChildProcess;
  /** adding.ts's own: the files that its stand-in for the file picker gives. */
  pick?: string[];
}

/** What such a file exports. */
export interface WindowTest {
  /** Runs before the pane starts. */
  readonly before?: (t: Given) => void;
  /** The test itself, once the pane is ready. */
  readonly run: (t: Given) => Promise<void>;
  /** What the pages' consoles may say here: it's meant to be refused. */
  readonly refused?: RegExp;
  /** The name of a process that the test ends itself. Any other is a fault. */
  readonly gone?: string;
}

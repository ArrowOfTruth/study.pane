// What a page can ask the pane for, as types: on a computer it's made in
// apps/windows/page/preload.ts and answered in apps/windows/main.ts, and in the Android
// app apps/android/page/tablet.ts, in.vid.ts, in.settings.ts, and typed.ts stand in
// for it. So all of them give the same, and a page can ask for nothing else.
import type {MapSide, WholeMap} from '../rules/chart.ts';
import type {DeckList, Mark} from '../rules/deck.ts';
import type {Keys} from '../rules/keys.ts';
import type {DeviceFile, List, Piece, Side} from '../rules/list.ts';
import type {Version} from '../rules/notebook.ts';
import type {SheetPage} from '../rules/rules.ts';

/** What a page may offer here, beyond a list to mark done. */
export interface Can {
  readonly vids: boolean;
  readonly pen: boolean;
  /** It's in a window, which can be full screen. */
  readonly window: boolean;
  readonly apart: boolean;
  readonly add: boolean;
  /** A save that fails is said in a message at the bottom. */
  readonly says: boolean;
}
/** How syncing goes, for the Sync button. */
export interface SyncState {
  /** When what's shown was read or written: in ms, or as a date's text. */
  readonly asOf: number | string | null | undefined;
  readonly state: 'asks' | 'busy' | 'off' | 'ok' | 'trouble' | 'waits';
  /** How many files wait to go to OneDrive, where that's known. */
  readonly n?: number;
  /** How many files changed in two places, and wait for your choice. */
  readonly asks?: number;
  readonly how: string;
  readonly more: string;
}
/** Where to open an item. */
export interface HowToOpen {
  /** A page of its PDF. */
  readonly page?: number | undefined;
  /** What stands out there. null: there's nothing to show, and it says so. */
  readonly marks?: Mark[] | null | undefined;
  /** Not a section of a book, but its part of the wksht, or of the answers. */
  readonly part?: 'wksht' | 'answers';
  /** A second of a vid. */
  readonly at?: number;
}
/** What's yours of one kind, from every device, and what goes with it. */
export interface Yours {
  readonly stamp: string;
  /** By course, or by the kind's one name for all of them. */
  readonly files: Record<string, DeviceFile[]>;
  readonly problems: string[];
  /** With the flashcards: all of them. */
  readonly list?: DeckList;
  /** With the notes: what's written with the pen, by course. */
  readonly written?: Record<string, string[]>;
}
/** Something of a file, or why it can't be shown yet. */
export type OrWrong<T> =
  | (T & {readonly wrong?: undefined; readonly damaged?: undefined})
  | {readonly wrong: string; readonly damaged?: true};

/** A caption. The 1: a paragraph starts here. */
export type Caption =
  | [from: number, to: number, said: string]
  | [from: number, to: number, said: string, starts: 1];

/** A vid, for its own page. */
export interface VidInfo {
  /** The saved copy's address. Without one it plays from OneDrive. */
  readonly src?: string | undefined;
  readonly title: string;
  readonly unit: string;
  readonly unitPath?: string;
  readonly course?: string;
  readonly by: string;
  readonly done: string | boolean | null;
  readonly at: number;
  readonly watched: Piece[];
  readonly captions: Caption[];
  /** What its chapter's buttons are called. */
  readonly links: string[];
  /** Buttons of the app's own. */
  readonly more?: Array<[text: string, act: () => unknown]>;
  readonly bookKey?: string | null;
  /** Whether it has a wksht, and whether that one has times. */
  readonly wksht?: 'timed' | 'untimed' | null | undefined;
}
/** How far you got in a vid. */
export interface Watching {
  readonly at: number;
  readonly length: number;
  readonly pieces: Piece[];
}

/** A page of a wksht's answers, for a part of a vid or of a book. */
export interface AnswerPage extends SheetPage {
  readonly at: Piece;
  readonly label: string;
  /** Which of its part's pages it is, from 1. */
  readonly n: number;
  readonly after?: boolean;
}
/** A page with a slide. */
export interface SlidePage {
  readonly page: number;
  readonly at: Piece;
  readonly label: string;
}
/** A wksht's answers and slides. */
export interface AnswersInfo {
  readonly src: string;
  readonly slidesSrc: string | null;
  readonly title: string;
  readonly by: string;
  readonly of: 'book' | 'vid';
  readonly at: number;
  readonly clear: boolean;
  /** The wksht was made again since its times were. */
  readonly old: boolean;
  readonly pages: AnswerPage[];
  readonly slides: SlidePage[];
}

/** To another place in the book that's open. */
export interface GoTo {
  readonly key: string;
  readonly page: number;
  readonly marks?: Mark[] | null | undefined;
  readonly turned?: boolean | undefined;
}
/** The chapter that's on, by its names, and what's kept with it. */
export interface At {
  readonly course?: string;
  readonly side?: Side | '';
  readonly unit?: string | undefined;
  /** The chapter shown last, for each course and side. */
  readonly last?: Record<string, string>;
  /** Whether each exam or practical is unfolded, once you folded it. */
  open?: Record<string, boolean>;
  /** The parts of a chapter that are folded. */
  shut?: Record<string, number>;
}
/** Where you are in a part of the panel, and in what goes with it. */
export interface Where {
  readonly tab?: string;
  readonly parts?: Record<string, unknown>;
  readonly at?: At;
}
/** The part whose window closed, and where you were in it. */
export interface CameBack {
  readonly id: string;
  readonly where?: Where | null;
}

/** What a file seems to be. stem: the name its vid's files have. */
export interface Guess {
  readonly what: string;
  readonly where: string;
  readonly sure: boolean;
  readonly stem?: string | null;
}
/** What became of a file to add. */
export type Added =
  | {readonly id: number; readonly ok?: undefined; readonly wrong: string}
  | {
      readonly id: number;
      readonly ok: true;
      readonly at: string;
      readonly there?: boolean;
      readonly wrong?: undefined;
    };
/** A list of places, for each course. */
export interface PlaceList {
  readonly course: string;
  readonly by: string;
  readonly all: Array<[value: string, label: string]>;
}
/** The places of each kind: a chapter, a side, a class. */
export type Places = Partial<Record<string, PlaceList[]>>;
/** A thing a file can be. at: what kind of place it goes to. */
export interface ChoiceOfKind {
  readonly id: string;
  readonly label: string;
  readonly at: string;
  readonly says: string;
  readonly tag: 'source' | 'own' | '';
}
/** A file to add, as its line shows it. */
export interface FileRow {
  readonly id: number;
  readonly name: string;
  readonly from: string;
  readonly choices: ChoiceOfKind[];
  readonly what?: string;
  readonly where?: string;
  readonly on?: boolean;
  readonly looked?: boolean;
  readonly there?: boolean;
  readonly wrong?: string;
}
/** Files to add, and where they can go. */
export interface ToAddTo {
  readonly places: Places;
  readonly rows: FileRow[];
}
/** What can be asked about adding files, and what it gives. */
export interface Adding {
  choose: () => ToAddTo;
  dropped: (ids: number[]) => ToAddTo;
  waiting: () => ToAddTo;
  guess: (
    id: number,
  ) => Partial<Guess> & {readonly there?: boolean; readonly wrong?: string};
  one: (at: string, ids?: number[]) => Added | ToAddTo | null;
  put: (
    rows: ReadonlyArray<{id: number; what: string; where: string}>,
  ) => Added[];
  clear: (ids: number[]) => void;
}

/** The files that are on this computer only if you want them. */
export type Wanted = 'books' | 'vids';
/** A file that changed in two places: its fingerprints, and the times. */
export interface BothChanged {
  readonly path: string;
  readonly title: string;
  readonly here: string;
  readonly there: string;
  readonly mine: number;
  readonly theirs: number;
}
/** How the computer's syncing stands, for the first start and Settings. */
export interface Syncs {
  readonly step: 'on' | 'filling';
  readonly asks: BothChanged[];
  readonly off: Wanted[];
  /** The first start: nothing else is there yet. */
  readonly first?: boolean;
  readonly paused: boolean;
  readonly signedIn: boolean;
  readonly closed: boolean;
  readonly mine: string;
  readonly late: {
    readonly at: number;
    readonly ms: number;
    readonly by?: string | undefined;
  } | null;
  readonly share: number | null;
  readonly size: number;
  readonly running: boolean;
  /** Something written here isn't in OneDrive yet, as far as is known. */
  readonly changed: boolean;
  /** How many files wait because a program has them open. */
  readonly waits: number;
  readonly doing: string;
  readonly trouble: string;
  /** What couldn't be brought over after a move, in words, or ''. */
  readonly left: string;
  readonly last: number;
  /**
   * The nightly copies of what you wrote (backup.ts): when the last one was
   * made, in ms, how much room all take, and how many files and how many
   * folders it still misses.
   * null: none yet. 'nowhere': there's no place for them. Not there: this pane
   * makes none.
   */
  readonly copies?:
    | {
        readonly made: number;
        readonly size: number;
        readonly missed?: number;
        readonly folders?: number;
      }
    | 'nowhere'
    | null;
}
/** In a copy for working on the code, which syncs nothing. */
export interface SyncsNot extends Pick<Syncs, 'asks' | 'off'> {
  readonly step: 'none';
}
/** What you can choose about it, and what goes with each. */
export type SyncingAsk =
  | [what: 'copies' | 'move' | 'older' | 'open' | 'signIn' | 'signOut' | 'want']
  | [what: 'closed' | 'pause', on: boolean]
  | [what: 'compare', path: string, here: string, there: string]
  | [
      what: 'choose',
      path: string,
      pick: 'both' | 'mine' | 'theirs',
      here: string,
      there: string,
    ];

/** Which version this is, and whether a newer one is here. */
export interface VersionInfo {
  readonly version: string;
  readonly newer: string | null | undefined;
  readonly said: string;
}

/** Everything a page shows. adds: how many files wait to be put in a course. */
export interface Shown extends List {
  readonly adds?: number;
}

/** What a page can ask for. */
export interface Pane {
  readonly can: Can;
  /** No keys and no mouse, as in the Android app. */
  readonly touch?: boolean;
  view: (again?: boolean) => Promise<Shown>;
  status: () => SyncState;
  /**
   * Hear that status() has something else to say. Not in the app, which draws
   * the button itself then (window.synced).
   */
  onStatus?: (f: () => void) => void;
  /** Gives what the button says after it. */
  sync: (now?: boolean) => Promise<string>;
  /** Gives what to say aloud of it, if anything. */
  signIn?: () => unknown;
  /** Ask about a file that changed in two places. */
  choose: () => unknown;
  mark: (key: string, done: boolean) => unknown;
  /** Put a section or a vid on a day ("2027-02-04"), or on none. */
  plan: (key: string, day: string | null) => Promise<void>;
  open: (key: string, how?: HowToOpen) => unknown;
  map: (course: string, unit: string) => Promise<OrWrong<WholeMap> | null>;
  courseMap: (course: string) => Promise<OrWrong<MapSide[]> | null>;
  guide: (
    course: string,
    unit: string,
  ) => Promise<OrWrong<{readonly html: string}> | null>;
  /** One kind of what's yours, or null when nothing changed since `stamp`. */
  yours: (kind: string, stamp: string) => Promise<Yours | null>;
  /** Keep a change at once. Gives what went wrong, or ''. */
  keep: (kind: string, course: string, change: unknown) => Promise<string>;
  /** You stopped for now: put it where the other devices get it. */
  stopped: (kind: string) => Promise<string>;
  /**
   * A typed note as this device has it by now, where it can be open in two
   * places at once: in the app.
   */
  typedHere: (course: string, key: string) => Version | undefined;
  /** The address of a flashcard's picture. */
  picture: (name: string) => Promise<string>;
  /** The part of a class's notes that's written with the pen. */
  write: (course: string, path: string, head?: string) => unknown;
  /** The address of a small picture of it, or ''. */
  note: (course: string, path: string) => Promise<string>;
  link: (
    course: string,
    at: string | null,
    n: number,
    beside?: boolean,
    page?: number,
  ) => unknown;
  vid: (key: string) => Promise<VidInfo | null>;
  watched: (key: string, report: Watching) => Promise<void>;
  /** Only in the app: where a vid is in OneDrive. */
  source?: () => Promise<{
    readonly at?: string | null;
    readonly wrong?: string | null;
  }>;
  /** Only in the app: a window has its own X. */
  leave?: () => unknown;
  fullscreen: () => unknown;
  onFull: (f: (on: boolean) => void) => void;
  onMouse: (f: () => void) => void;
  spread: (page: number, load: number, two: boolean) => Promise<boolean>;
  page: (page: number, load: number) => Promise<boolean>;
  marks: (
    load: number,
    page: number,
    marks: Mark[],
    colors: string[],
  ) => Promise<unknown>;
  onGo: (f: (to: GoTo) => void) => void;
  full: () => unknown;
  quit: () => unknown;
  answers: (key: string) => Promise<AnswersInfo | null>;
  openAnswers: (key: string, quietly?: boolean) => unknown;
  jump: (key: string, t: number) => unknown;
  flip: (key: string) => unknown;
  time: (key: string, t: number) => unknown;
  /** Gives the place in the book, for the answers. */
  place: (page: number, section: string, turned?: boolean) => Promise<number>;
  sheet: (on: boolean) => Promise<void>;
  unblur: (key: string) => Promise<'changed' | 'opened' | null>;
  onClear: (f: (on: boolean) => void) => void;
  pageNow: (load: number) => Promise<number>;
  keys: () => Promise<Keys>;
  setKeys: (keys: Keys) => Promise<Keys>;
  takenKeys: () => Promise<string[]>;
  catching: (on: boolean) => void;
  also: (all: string[]) => void;
  pop: (id: string, where?: Where) => Promise<void>;
  back: (id: string) => Promise<void>;
  tell: (id: string, what: string, args: unknown[], at?: At) => unknown;
  at: (at: At) => void;
  mine: () => Promise<Where | null>;
  began: () => void;
  onApart: (f: (all: string[], back?: CameBack | null) => void) => void;
  onCall: (f: (what: string, args: unknown[], at?: At) => void) => void;
  onAt: (f: (at: At) => void) => void;
  following: (on?: boolean) => Promise<boolean>;
  here: (text: string) => void;
  was: () => Promise<string>;
  whole: (on: boolean) => void;
  settings: () => unknown;
  github: () => unknown;
  update: (go?: boolean) => Promise<VersionInfo | null>;
  asOf: () => Promise<number>;
  onTime: (f: (t: number) => void) => void;
  hasWindow: (key: string) => Promise<boolean>;
  onWindow: (f: (on: boolean) => void) => void;
  onAnswersClosed: (f: () => void) => void;
  adding: <K extends keyof Adding>(
    what: K,
    ...a: Parameters<Adding[K]>
  ) => Promise<ReturnType<Adding[K]> | null>;
  onDrop: (f: (ids: number[], at?: string) => void) => void;
  /** How the computer's own syncing stands. */
  syncs: () => Promise<Syncs | SyncsNot>;
  /** Something you chose about it. Gives what to say, or ''. */
  syncing: (...a: SyncingAsk) => Promise<string>;
  onSyncing: (f: () => void) => void;
  onChange: (f: () => void) => void;
}

/** The same, as the names the computer's two parts use between them. */
export interface Calls extends Pick<
  Pane,
  | 'answers'
  | 'asOf'
  | 'courseMap'
  | 'flip'
  | 'following'
  | 'fullscreen'
  | 'github'
  | 'guide'
  | 'jump'
  | 'keep'
  | 'keys'
  | 'link'
  | 'map'
  | 'mark'
  | 'note'
  | 'open'
  | 'picture'
  | 'place'
  | 'plan'
  | 'quit'
  | 'settings'
  | 'sheet'
  | 'stopped'
  | 'sync'
  | 'syncing'
  | 'syncs'
  | 'time'
  | 'unblur'
  | 'update'
  | 'vid'
  | 'view'
  | 'watched'
  | 'write'
  | 'yours'
> {
  'add.these': (paths: string[]) => Promise<number[]>;
  'answers.open': Pane['openAnswers'];
  'answers.window': Pane['hasWindow'];
  'keys.set': Pane['setKeys'];
  'keys.taken': Pane['takenKeys'];
  'part.mine': Pane['mine'];
  'part.open': Pane['pop'];
  'part.shut': Pane['back'];
  'part.tell': Pane['tell'];
  'pdf.full': Pane['full'];
  'pdf.marks': Pane['marks'];
  'pdf.now': Pane['pageNow'];
  'pdf.page': Pane['page'];
  'pdf.spread': Pane['spread'];
  /** When the pane was last changed. */
  version: () => Promise<number>;
}

declare global {
  var pane: Pane;
}

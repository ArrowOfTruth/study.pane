// What crosses between the Android app's Kotlin side and its pages, as types:
// what each page can ask of `device` (the @JavascriptInterface functions in
// apps/android/kotlin/), and what Kotlin calls on a page. Kotlin takes and
// gives only text, numbers, and yes or no, so what is JSON crosses as text: it's
// read with readOwn and the type here. Each page declares the `device` it has.
// The vid's page has one of its own, where some names mean something else.
import type {
  Course,
  List,
  Piece,
  ShownItem,
  ShownLink,
  Turn,
  Unit,
} from '../../shared/rules/list.ts';
import type {Caption, Pane} from '../../shared/page/pane.ts';

/**
 * What every screen but the vid's has (Yours.kt): all there is beside the
 * written notes (Typed.kt), and the start of the main screen's and Settings'.
 */
export interface YoursDevice {
  /** A course's files of one kind from every device, as JSON: DeviceFile[]. */
  readonly files: (course: string, ext: string) => string;
  /** Text that changes when any file of that kind does. */
  readonly stampOf: (ext: string) => string;
  /** This device's name, as its folder has it. */
  readonly name: () => string;
  /** This device's own file: '' when there is none, null when it can't be read. */
  readonly mine: (course: string) => string | null;
  /** Writes that file. Whether it worked. */
  readonly keep: (course: string, text: string) => boolean;
  /** Has that file go to OneDrive. */
  readonly send: (course: string) => void;
  /** Says something at the bottom of the screen. */
  readonly say: (text: string) => void;
  /** What of a kind couldn't be written yet, as JSON, or ''. */
  readonly held: (kind: string) => string;
  /** Has that wait, for every page, until it's written. '': nothing does. */
  readonly hold: (kind: string, changes: string) => void;
  /**
   * Hears that a note was typed in two places at once, and has both texts. at:
   * when, in ms. Only that it happened goes in the device's log.
   */
  readonly both: (course: string, key: string, at: number) => void;
}

/** The main screen's, and a part's own screen (MainActivity.kt). */
export interface TabletDevice extends YoursDevice {
  /** How high Android's own bars are, as JSON: [above, below]. */
  readonly edges: () => string;
  /** As JSON: SyncStatus. */
  readonly sync: () => string;
  /** The files that can be had from OneDrive, as JSON: string[]. */
  readonly far: () => string;
  readonly syncNow: () => void;
  readonly whole: (on: boolean) => void;
  readonly tablet: () => boolean;
  /** The parts that have a screen, as JSON: string[]. */
  readonly parts: () => string;
  /** where: JSON of a Where, or 'null'. */
  readonly pop: (id: string, where: string) => void;
  readonly shut: (id: string) => void;
  /** what: the three things called() takes, as JSON without the brackets. */
  readonly tell: (id: string, what: string) => void;
  /** at: JSON of an At. */
  readonly at: (at: string) => void;
  /** Where you were in this screen's part, as JSON: a Where, or null. */
  readonly place: () => string;
  readonly began: () => void;
  /** at: JSON of a Where. */
  readonly where: (at: string) => void;
  /** The same, once the part's page has saved everything. */
  readonly left: (at: string) => void;
  readonly openBeside: (path: string) => void;
  /** Opens Settings, at syncing. */
  readonly drive: () => void;
  /** Asks about a wksht that changed in two places. */
  readonly choose: (again: boolean) => void;
  /** The list from the computer, as JSON: a Snapshot. '' when it isn't there. */
  readonly snapshot: () => string;
  /** Text that changes with that list, or when a newer app is here. */
  readonly stamp: () => string;
  /** A map's, a study guide's, or the flashcard list's text, or ''. */
  readonly text: (path: string) => string;
  /** A flashcard's picture, as an address that has all of it, or ''. */
  readonly picture: (path: string) => string;
  /** Text that changes with the list of flashcards, or ''. */
  readonly cardStamp: () => string;
  /** What's written with the pen in a course, as JSON: string[] of places. */
  readonly written: (folder: string) => string;
  /** Opens a class's note to write in, with head at the top of its pages. */
  readonly pen: (path: string, head: string) => void;
  /** A small picture of its first page, as an address, or ''. */
  readonly note: (path: string) => string;
  readonly has: (path: string) => boolean;
  readonly open: (path: string) => void;
  /** Opens a book at a page. marks: JSON of a Mark[], '', or null. */
  readonly read: (
    path: string,
    page: number,
    key: string,
    title: string,
    done: boolean,
    marks: string | null,
  ) => void;
  /** Keeps the vids and wkshts, as JSON: by their key, a Kept each. */
  readonly vids: (all: string) => void;
  /** Plays a vid from a second of it, or from where you were (-1). */
  readonly vid: (key: string, at: number) => void;
  /** The places not written down yet, as JSON: by key, JSON of a VidSpot. */
  readonly spots: () => string;
  readonly spotted: (key: string, was: string) => void;
  readonly wksht: (
    path: string,
    key: string,
    done: boolean,
    vid: boolean,
    page: number,
  ) => void;
  /** Where a wksht's answers are, or would be. */
  readonly answers: (wksht: string) => string;
  readonly web: (url: string) => void;
  readonly settings: () => void;
  /** Marks not written down yet, as JSON: by key, "1 <ms>" or "0 <ms>". */
  readonly marks: () => string;
  readonly marked: (key: string, was: string) => void;
  /** Keeps where you are. */
  readonly here: (at: string) => void;
  /** Where you were, if you should be there again, or ''. */
  readonly was: () => string;
  /** The version waiting to be installed, or ''. */
  readonly update: () => string;
  readonly offer: () => void;
  readonly install: () => void;
}

/** The calendar's colors in Settings (Colors.kt). */
export interface ColorsDevice extends YoursDevice {
  /** The list from the computer, as JSON: a Snapshot, or ''. */
  readonly snapshot: () => string;
  /** Text that changes with that list, or 'none'. */
  readonly stamp: () => string;
  /** Hears how tall the page is, in its own pixels. */
  readonly tall: (high: number) => void;
}

/** The vid's page (VidActivity.kt). It has nothing of the ones above. */
export interface VidDevice {
  /** Its own vid, as JSON: a VidHere, or ''. */
  readonly vid: () => string;
  /** Looks for it in OneDrive. The answer comes to window.far. */
  readonly far: () => void;
  /** How far you got. pieces: JSON of a Piece[]. */
  readonly told: (at: number, length: number, pieces: string) => void;
  /** Marks this vid completed, or not. */
  readonly mark: (done: boolean) => void;
  /** As JSON: KeptLooks. */
  readonly kept: () => string;
  /** Keeps those. */
  readonly keep: (
    size: number,
    on: number,
    speed: number,
    words: boolean,
  ) => void;
  /** Opens this vid's wksht, with the vid beside it. */
  readonly wksht: () => void;
  /** Opens another file that goes with it. of: its key, or ''. */
  readonly open: (
    path: string,
    page: number,
    of: string,
    title: string,
    done: boolean,
  ) => void;
  readonly leave: () => void;
}

/** An item of the app's copy: its file is a place there, or false: not here. */
export type AppItem = ShownItem & {
  file: string | false | null;
  /** What's made from a vid has that vid's id, and a section its number. */
  readonly of?: string;
  readonly section?: string;
};
/** A button of it, the same way. */
export type AppLink = ShownLink & {
  file?: string | false | null;
  gone?: boolean;
};
/** A chapter of it. */
export type AppUnit = Unit<AppItem, AppLink>;
/** A section or vid of it that has its file here. */
export type Here<T extends AppItem['type']> = Extract<AppItem, {type: T}> & {
  file: string;
};
/** The list from the computer (apps/windows/snapshot.ts). */
export interface Snapshot extends List<Course<AppItem, AppLink>> {
  readonly format: number;
  /** When it was written: "2026-12-28T15:04:05.000Z". */
  readonly saved: string;
}

/** How syncing goes (Sync.status). */
export interface SyncStatus {
  readonly on: boolean;
  readonly ready: boolean;
  readonly running: boolean;
  readonly doing: string;
  /** When everything was last synced, in ms, or 0. */
  readonly last: number;
  readonly trouble: string;
  /** How many files wait to go to OneDrive, and questions for you. */
  readonly waiting: number;
  readonly asks: number;
}

/**
 * How far you got in a vid, and isn't written down yet (Playing.kt). A book's
 * has only `at`, its page, and `when` (Place.kt).
 */
export interface VidSpot {
  readonly at: number;
  readonly when: number;
  readonly length: number;
  readonly pieces: Piece[];
}

/** What the main screen keeps of a vid, by its key, with device.vids. */
export interface KeptVid {
  readonly file: string;
  readonly title: string;
  readonly unit: string;
  readonly by: string;
  readonly done: boolean;
  readonly at: number;
  readonly watched: Piece[];
  /** Where its captions' file is, or ''. */
  readonly captions: string;
  readonly turns: Turn[];
  readonly wksht: string;
  readonly map: string;
  readonly book?: {
    readonly file: string;
    readonly key: string;
    readonly title: string;
    readonly page: number;
    readonly done: boolean;
  };
}
/** And of a book's wksht, which only Kotlin reads. */
export interface KeptWksht {
  readonly file: string;
  readonly title: string;
  readonly done: boolean;
  readonly turns: Turn[];
  readonly wksht: string;
  readonly sections: Array<{
    readonly key: string;
    readonly title: string;
    readonly first: number;
    readonly last: number;
    readonly turn: number;
    readonly done: boolean;
  }>;
}
/** A section's own key only leads to its wksht's. */
export type Kept = KeptVid | KeptWksht | {readonly of: string};

/**
 * A KeptVid as the vid's page gets it: with what only this device knows. When
 * that can't all be read, it's only as it was kept, so `wksht` is its place.
 */
export type VidHere = Omit<KeptVid, 'wksht'> & {
  readonly src?: string;
  /** JSON of a VidSpot, or ''. */
  readonly spot?: string;
  readonly wksht: string | boolean;
  /** Where its wksht's answers are, or ''. */
  readonly answers?: string;
  readonly said?: Caption[];
};
/** How the vid's page was left, as the small window keeps it too. */
export interface KeptLooks {
  readonly size: number;
  readonly on: number;
  readonly speed: number;
  readonly words: boolean;
}

declare global {
  // What Kotlin calls on a page, where the page has it
  interface Window {
    // on the main screen and a part's (MainActivity.kt, PartActivity.kt)
    edges?: () => void;
    synced?: () => void;
    refresh?: (now?: boolean) => void;
    apartNow?: Parameters<Pane['onApart']>[0];
    called?: Parameters<Pane['onCall']>[0];
    atNow?: Parameters<Pane['onAt']>[0];
    // on those, and the typed notes': a note was typed on in another place here
    typed?: () => unknown;
    // on those, the vid's, and Settings' colors
    leaving?: () => unknown;
    goBack?: () => boolean;
    again?: () => unknown;
    // on the vid's (VidActivity.kt), with its address or what's wrong
    far?: (at: string | null, wrong: string | null) => void;
  }
}

// What there is to do, as types: what apps/windows/courses.ts reads from the course
// folders, what a page shows (apps/windows/snapshot.ts), and the Android app's copy
// of it. Where a file is, is a path on the computer, true or false on a page,
// and a path from the courses' folder in the app's copy.

/** Lecture or lab. */
export type Side = 'lec' | 'lab';

/** What an item has once your progress is put with it. */
export interface Progressed {
  readonly id: string;
  /** When you completed it, or null. */
  done: string | null;
  /** When that last changed, in ms. */
  set: number;
  /** Where you stopped: seconds into a vid, or a page of a PDF. */
  at: number;
  atSet: number;
  /** How much of a vid was played, 0 to 1. */
  share: number;
  /** The day you put it on, or null. */
  planned: string | null;
  plannedSet: number;
}

/** A section of a book. */
export interface Reading {
  readonly type: 'reading';
  readonly section: string;
  readonly title: string;
  /** The pages, as the book calls them. */
  readonly printed: string;
  /** The pages, as its PDF counts them. */
  readonly first: number;
  readonly last: number;
  readonly book: string;
  readonly bookName: string;
  readonly optional: boolean;
  /** Which PDF it's in: two sections of one have the same. */
  readonly doc: string;
}

/** A book's wksht. */
export interface Wksht<File> {
  readonly type: 'wksht';
  readonly title: string;
  readonly book: string;
  readonly bookName: string;
  readonly optional: boolean;
  readonly answers: File;
}

/** A vid. */
export interface Vid {
  readonly type: 'vid';
  readonly title: string;
  readonly url: string;
  readonly minutes: number | null;
  /** Who made it, if they aren't the course's own. */
  readonly by: string;
}

/** What's made from a vid: its wksht, or another file. */
export interface OfVid {
  readonly type: 'vidwksht' | 'vidfile';
  /** The vid's own id. */
  readonly of: string;
  readonly label: string;
  readonly title: string;
  readonly by: string;
}

/** What every item has, before your progress. */
interface Item<File> {
  readonly id: string;
  /** The id it had until 2026.12.22. */
  readonly was?: string | null;
  readonly file: File;
}

/** An item as it's read from the folders. */
export type FoundItem = Item<string | null> &
  (
    | Reading
    | Wksht<string | null>
    | (Vid & {
        readonly from: string;
        readonly stem: string | null;
        /** The file with each word's time. */
        readonly words: string | null;
      })
    | OfVid
  );

/** What only the Android app's copy says, to play and read beside a wksht. */
interface ForApp {
  readonly turns?: Turn[];
  readonly turn?: number;
  readonly captions?: string;
}

/** An item as a page shows it. */
export type ShownItem = Item<string | boolean | null> &
  Progressed &
  ForApp &
  (
    | (Reading & {readonly part?: number})
    | Wksht<string | boolean | null>
    | (Vid & {readonly watched?: Piece[]; readonly length?: number})
    | OfVid
  );

/** A section, as a page shows it. */
export type ShownReading = Extract<ShownItem, {type: 'reading'}>;
/** A vid, as a page shows it. */
export type ShownVid = Extract<ShownItem, {type: 'vid'}>;

/** From this second or page of the book on, this page of the wksht. */
export type Turn = [from: number, page: number];
/** A piece of a vid that was played, in seconds. */
export type Piece = [from: number, to: number];

/** A button for a file. */
export interface Link<File> {
  readonly kind?: string;
  readonly label: string;
  readonly by: string;
  readonly file: File;
  readonly side?: Side;
  readonly short?: string;
}
/** A button, as a page shows it: a page of the computer isn't told the file. */
export type ShownLink = Omit<Link<string>, 'file'> & {
  readonly file?: string | boolean | null;
  /** The file's name alone, on the computer. */
  readonly name?: string;
  /** The file isn't on this device, and can't come. */
  readonly gone?: boolean;
};

/** A chapter or an exercise. */
export interface Unit<I = ShownItem, L = ShownLink> {
  /** Its folder's name, and its own: "kite.101/lec/ch.03". */
  readonly path: string;
  readonly scope: string;
  readonly kind: Side;
  readonly label: string;
  readonly title: string;
  /** Why it isn't tested, or ''. */
  readonly notTested: string;
  readonly items: I[];
  readonly links: L[];
  readonly notMade: string[];
  readonly waiting: string[];
  note?: string;
  /** Which part of its concept map goes with each section. */
  fits?: Record<string, Fit>;
}

/** An exam or a practical, with its chapters. */
export interface Group<I = ShownItem, L = ShownLink> {
  readonly id: string;
  readonly label: string;
  readonly side: Side;
  readonly units: Array<Unit<I, L>>;
  readonly links: L[];
}

/** What a class covers, or which test it is. */
export interface Covered {
  readonly units: string[];
  readonly title: string;
  readonly quiz?: string;
  readonly test?: string;
  readonly id?: string;
}
/** When and where a class is. */
export interface Meets {
  readonly time: string;
  readonly room: string;
}
/** A day of the schedule: its classes, or a holiday that ends on `to`. */
export interface Day {
  readonly day: string;
  readonly to?: string;
  readonly off?: string;
  lec?: Covered;
  lab?: Covered;
}
/** A course's days. */
export interface Dates {
  readonly by: string;
  readonly tentative: boolean;
  readonly days: Day[];
  lec?: Meets;
  lab?: Meets;
}

/** A course. */
export interface Course<I = ShownItem, L = ShownLink> {
  readonly code: string;
  readonly folder: string;
  readonly name: string;
  readonly title: string;
  readonly color?: number;
  readonly groups: Array<Group<I, L>>;
  readonly links: L[];
  readonly dates: Dates | null;
}
/** A course as it's read from its folder. */
export interface FoundCourse extends Course<FoundItem, Link<string>> {
  /** The professor. */
  readonly by: string;
  /** Who made what you found yourself, by the name in the folders. */
  readonly speakers: Record<string, {readonly name?: string}>;
}

/** Everything a page shows, or everything that was read. */
export interface List<C = Course> {
  readonly courses: C[];
  readonly problems: string[];
}

/** The part of a concept map that goes with a section (maps.ts). */
export interface Fit {
  readonly panel: number;
  readonly title: string;
  /** Its boxes, or its rows. */
  readonly main: number[];
  /** What leads to them, and on from them. */
  lit?: number[];
  arrows?: number[];
  /** Up to four boxes in a row: its name, what it says, whether it's it. */
  chain?: Array<[name: string, says: string, its: boolean]>;
  /** What the book says about it. */
  words?: Fact;
}
/** One of the book's own questions, and its answer. */
export interface Fact {
  readonly id: string;
  readonly q: string;
  readonly a: string;
  /** The printed page it's on, or 0. */
  readonly page: number;
}

/** One device's file of something, by the device's name. */
export interface DeviceFile {
  readonly device: string;
  readonly text: string;
}

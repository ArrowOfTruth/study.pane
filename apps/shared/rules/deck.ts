// The flashcards, as types: the list that course.data/cards.py makes, and one
// of them with what you know of it (cards.ts).
import type {Course, Group, ShownReading, Unit} from './list.ts';

/** A box on a page: left, top, right, bottom, as parts of it. */
export type Mark = [left: number, top: number, right: number, bottom: number];

/** A flashcard, as it's in the list. cards.py says more about each part. */
export interface Card {
  readonly id: string;
  /** Its topic, from 0. */
  readonly t: number;
  readonly q: string;
  readonly a: string;
  readonly s?: string;
  /** The choices, and which one is right, from 0. */
  readonly o?: string[];
  readonly r?: number;
  readonly n?: string;
  /** The pictures on its front and its back. */
  readonly f?: string[];
  readonly b?: string[];
  readonly like?: number;
  /** Where the book says it: a page of its PDF, and the boxes on that. */
  readonly at?: [page: number, marks: Mark[]];
  /** When a vid says it, and which of the slides has it. */
  readonly v?: [vid: string, second: number, words: string];
  readonly p?: [name: string, page: number, title: string];
}

/** A chapter's topics, each with its sections, and its flashcards. */
export interface Deck {
  readonly topics: Array<[name: string, where: string]>;
  readonly cards: Card[];
}
/** Every course's, by the course and the chapter's folder. */
export interface DeckList {
  readonly courses: Record<string, Record<string, Deck>>;
}

/** What a card is to you after an answer. */
export interface Known {
  /** The days until your chance of recalling it is down to 90%. */
  readonly S: number;
  /** How hard it is for you, 1 to 10. */
  readonly D: number;
  /** The first answer and the last one, in ms. */
  readonly first: number;
  readonly last: number;
  readonly misses: number;
  readonly times: number;
  /** It comes back in this many minutes, or 0. */
  readonly step?: number;
  readonly soon: boolean;
  /** Not after more days than this, or 0. */
  readonly most?: number;
}

/** A card with its place, its exam, and what you know of it. */
export interface Dealt {
  readonly key: string;
  readonly id: string;
  readonly c: Course;
  readonly g: Group;
  readonly u: Unit;
  readonly card: Card;
  readonly s: Known | null;
  readonly topic: string;
  /** The sections its topic is about, and whether all are completed. */
  readonly about: readonly ShownReading[];
  readonly read: boolean;
  /** Its exam's day, and how many days there are until it. */
  readonly exam: string | null;
  readonly n: number | null;
  readonly chance: number;
  readonly rests: boolean;
  readonly aside: boolean;
}

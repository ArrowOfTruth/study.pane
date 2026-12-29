// A concept map and a course map, as types: what's on the pages that
// build_concept_map.py and build_course_map.py make (maps.ts reads them).
import type {Fact} from './list.ts';

/** A box, with the numbers of the facts behind it. */
export interface Box {
  readonly t: string;
  readonly s?: string;
  /** The same, line by line. */
  readonly sl: string[];
  readonly x: number;
  readonly y: number;
  readonly facts: string[];
}
/** An arrow from box a to box b. inh: it holds back. l: what it says. */
export interface Arrow {
  a: number;
  b: number;
  readonly facts: string[];
  readonly inh?: boolean;
  readonly l?: string;
}
/** An arrow as the page has it: with names, and the line it's drawn with. */
export interface DrawnArrow extends Arrow {
  readonly d: string;
  readonly from_t: string;
  readonly to_t: string;
}
interface About {
  readonly title: string;
  /** The numbers of the topics it's about. */
  readonly topics: string;
  readonly note?: string;
}
/** Boxes and arrows. */
export interface Panel extends About {
  readonly type: 'panel';
  readonly boxes: Box[];
  arrows: Arrow[];
}
/** A row of a table. */
export interface Row {
  readonly cells: string[];
  readonly facts: string[];
}
/** A table. */
export interface Table extends About {
  readonly type: 'table';
  readonly cols: string[];
  readonly rows: Row[];
}
/** One of the book's questions. src: where it's asked, and answered. */
export interface FactSaid {
  readonly id: string;
  readonly src: string;
  readonly q: string;
  readonly a: string;
}
/** A chapter's concept map. */
export interface ConceptMap {
  readonly panels: Array<Panel | Table>;
  readonly facts: Record<string, FactSaid>;
}
/** The same, as the main screen draws it. */
export interface WholeMap {
  readonly panels: Array<Panel | Table>;
  readonly facts: Record<string, Fact>;
}

/** A topic on a course map. */
export interface MapTopic {
  readonly n: string;
  readonly name: string;
  /** Its section, and what's in it. */
  readonly sec: string;
  readonly covers: string;
  /** How many flashcards it has. */
  readonly cards: number;
}
/** The topics from `a` to `b` are one part of a chapter. */
interface MapPart {
  readonly name?: string;
  readonly a: number;
  readonly b: number;
}
/** A chapter on a course map. c: its number. pre: what's before that. */
export interface MapChapter {
  readonly c: string | number;
  readonly title: string;
  readonly pre?: string;
  readonly topics: MapTopic[];
  readonly parts?: MapPart[];
  readonly cards: number;
}
/** Lecture or lab on a course map: a column for each exam. h: its name. */
export interface MapSide {
  readonly name: string;
  readonly cols: Array<{readonly h: string; readonly chs: MapChapter[]}>;
}

/** What a section needs, to find its part of a map. */
export interface Section {
  readonly section: string;
  readonly title: string;
  readonly printed: string;
}
/** A row of a readme's Topics table. */
export interface Topic {
  readonly n: number;
  readonly name: string;
  readonly where: string;
}

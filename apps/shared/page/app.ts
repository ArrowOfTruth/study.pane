// What the files of a page share. Each file loads only files that come before
// it, never one that loads it too, so they always start in the same order.

import {sure} from '../rules/sure.ts';
import type {adding} from './adding.ts';
import type {apart} from './apart.ts';
import type {calendar} from './calendar.ts';
import type {colors} from './colors.ts';
import type {Course, ShownReading, Side, Unit} from '../rules/list.ts';
import type {Keys} from '../rules/keys.ts';
import type * as main from './main.ts';
import type {concept} from './map.ts';
import type {notes} from './notes.ts';
import type {At, Shown} from './pane.ts';
import type * as panel from './panel.ts';
import type {shape} from './shape.ts';
import type {study} from './study.ts';
import type {tools} from './tools.ts';

/** What's on: a course, a chapter of it, and a section you picked. */
export interface To {
  readonly c: Course;
  readonly u?: Unit | null | undefined;
  readonly s?: Side | '' | undefined;
  readonly section?: ShownReading | null | undefined;
}
/** The same, with the part of the panel that shows (tab). */
export interface It extends To {
  readonly key: string;
  /** The section's name, or ''. */
  readonly place: string;
  tab: string;
}
/** The main screen, as the pane keeps it. */
interface State {
  /** The list, as pane.view gave it. asked: it did, by now. */
  data: Shown & {readonly asked?: number};
  /**
   * On this device: the course, side, and chapter shown last, the last one of
   * every other side, and what is folded out.
   */
  at: At;
  /** The chapter that shows. */
  now: Unit | null;
  /** What's on. */
  it: It | null;
  /** The part you picked. */
  looks: string;
  /** What the panel has drawn, so it isn't drawn again. */
  shows: string;
  /** Whether the panel has the whole window. */
  big: boolean;
  /** What the panel had, before a part that is always alone. */
  before: string;
  /** And puts the keyboard back where it was then (panel.ts). */
  from: (() => void) | null;
  /** The keys as you've set them. */
  hot: Keys;
}
/** The main screen as it is now. */
export const state: State = {
  data: {courses: [], problems: []},
  at: {},
  now: null,
  it: null,
  looks: 'calendar',
  shows: '',
  big: false,
  before: 'calendar',
  from: null,
  hot: {},
};
/** What's on, for what only shows when something is. */
export const on = (): It => sure(state.it, 'the chapter');

/** What each file puts in `app`. */
interface App
  extends
    Pick<typeof panel, 'act' | 'backOut' | 'fit' | 'frame'>,
    Pick<
      typeof main,
      | 'draw'
      | 'foldAll'
      | 'leave'
      | 'open'
      | 'openPage'
      | 'openSpot'
      | 'redraw'
      | 'show'
    > {
  readonly adding: typeof adding;
  readonly apart: typeof apart;
  readonly calendar: typeof calendar;
  readonly colors: typeof colors;
  readonly concept: typeof concept;
  readonly notes: typeof notes;
  readonly shape: typeof shape;
  readonly study: typeof study;
  readonly tools: typeof tools;
  // the vid's page's own (vid.ts), for the Android app (apps/android/page/in.vid.ts)
  readonly pauseAndReport: () => Promise<void>;
  readonly spot: () => number;
  readonly v: HTMLVideoElement;
}
/**
 * What a file further on does, for one before it: each puts its own in here as
 * it starts.
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it fills as they start
export const app = {} as App;

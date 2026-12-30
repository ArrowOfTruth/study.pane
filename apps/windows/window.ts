// What the pane remembers about each of its windows, and the insides of
// Electron's own PDF viewer that it uses (main.ts), as types. The viewer isn't
// meant to be used from outside: any of it can be gone with a new Electron.
import type {FoundItem, Link, Unit} from '../shared/rules/list.ts';
import type {SheetPage} from '../shared/rules/rules.ts';
import type {Where} from '../shared/page/pane.ts';

/** What a window is for. */
export type Kind =
  'answers' | 'main' | 'map' | 'pages' | 'part' | 'settings' | 'setup' | 'vid';

/** Where a window was, and whether it filled the screen. */
export interface Place {
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly max?: boolean;
  readonly full?: boolean;
}

/** A chapter or an exercise, as it's read from its folder. */
export type FoundUnit = Unit<FoundItem, Link<string>>;
/** An item that has a file. */
export type WithFile<I extends FoundItem = FoundItem> = I & {
  readonly file: string;
};
/** Where an item is. */
export interface Found {
  readonly course: string;
  readonly unit: FoundUnit;
  readonly item: FoundItem;
}

/** A page's size. */
interface Size {
  readonly width: number;
  readonly height: number;
}
/** What the PDF engine does. */
interface Engine {
  readonly selectAll: () => void;
  readonly getSelectedText: () => Promise<{readonly selectedText?: string}>;
  readonly setPresentationMode: (on: boolean) => void;
}
/** The part of the viewer that has the pages. */
interface Viewport {
  viewportChangedCallback_?: ((...a: unknown[]) => void) | null;
  arrowUpDownHandler_?: (e: KeyboardEvent, typing: boolean) => void;
  goToPage: (page: number) => void;
  readonly fittingType: string;
  readonly savedZoom_: number | null;
  readonly gestureDetector_: Pick<Engine, 'setPresentationMode'>;
  readonly fitToPage: (to: {readonly page: number}) => void;
  readonly goToPageAndXy: (page: number, x: number, y: number) => void;
  readonly goToNextPage: () => void;
  readonly goToPreviousPage: () => void;
  readonly getMostVisiblePage: () => number;
  readonly getPageScreenRect: (
    page: number,
  ) => Size & {readonly x: number; readonly y: number};
  readonly getZoom: () => number;
  readonly saveZoomState: () => void;
  readonly restoreZoomState: () => void;
  readonly twoUpViewEnabled: () => boolean;
}
/** The viewer's own element. */
interface PdfViewer extends HTMLElement {
  readonly loadState_: string;
  readonly showErrorDialog?: boolean;
  readonly originalUrl?: string;
  readonly documentDimensions: {readonly pageDimensions: Size[]};
  readonly viewport: Viewport;
  readonly pluginController_?: Engine;
  readonly pluginController?: Engine;
  readonly forceFit: (how: string) => void;
}

declare global {
  interface HTMLElementTagNameMap {
    'pdf-viewer': PdfViewer;
  }
  interface Window {
    /** The page the viewer was sent to, from 0. */
    wanted?: number;
    /** Present was pressed, and the window fills the screen. */
    present?: () => void;
    /** It was pressed before anything waited for it. */
    isAsked?: boolean;
    presented?: () => void;
    /** The window is out of the full screen again. */
    left?: () => void;
    /** The boxes over a page. */
    spots?: {readonly away: () => void} | null;
  }
  // oxlint-disable-next-line typescript/no-namespace -- Electron's own is one
  namespace Electron {
    interface BrowserWindow {
      kind?: Kind;
      /** Its key among the open windows, and where its place is kept. */
      key?: string;
      place?: string;
      /** The part of the panel it's for. */
      part?: string;
      /** It fills the screen by the PDF viewer's own Present. */
      presents?: boolean;
      /** The PDF in it. */
      file?: string;
      /** A vid's: which one, and its wksht. */
      item?: {readonly course: string; readonly id: string};
      wksht?:
        | {
            readonly path: string;
            readonly title: string;
            readonly pages: SheetPage[];
          }
        | undefined;
      /** The key of what the answers and the tablet go along with. */
      leads?: string;
      /** The second of the vid, or the page of the book, it's at. */
      time?: number;
      /** Opened from a vid, to look something up. */
      aside?: boolean;
      /** The vid, or the book, it belongs to. */
      vid?: string | undefined;
      /** Whether its answers are over it, and can be read. */
      sheet?: boolean;
      clear?: boolean;
      hasAnswers?: boolean;
      /** The keys that work with what shows in it now. */
      also?: string[];
      /** You're typing in it, or it waits for a new key. */
      typing?: boolean;
      catching?: boolean;
      /** It opened without taking the keyboard. */
      quietly?: boolean;
      /** It closes with its vid. */
      withVid?: boolean;
      /** It's where it goes, was made large, or is still to fill the screen. */
      settled?: boolean;
      wasMax?: boolean;
      toFull?: boolean;
      /** Whether you were asked about finishing its vid, or are now. */
      asked?: boolean;
      asking?: boolean;
      destroyOnClose?: boolean;
      /** Where you were in its part, when it opened and when it closed. */
      was?: Where | null | undefined;
      left?: Where;
      /** What was asked of it before it could be. */
      calls?: Call[] | null;
    }
  }
}
/** Something asked of a part's window: what, with what, and where you were. */
export type Call = [what: string, args: unknown[], at: unknown];

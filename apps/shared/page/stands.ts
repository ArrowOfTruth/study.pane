// How syncing stands, for the Sync button (tools.ts): which state it's in, and
// that in words. Each device tells what it knows (apps/windows/page/preload.ts,
// apps/android/page/tablet.ts), and the words are the same on all of them.
// Android's own Settings has them too (Going.kt).
import type {SyncState} from './pane.ts';

const files = (n: number) => `${n} ${n === 1 ? 'file waits' : 'files wait'}`;
/** The line about files that changed in two places, or '' without any. */
export const choices = (n: number) => (n ? `${files(n)} for your choice.` : '');

/** What a device knows of its syncing. */
interface Known {
  readonly asOf: SyncState['asOf'];
  readonly signedIn: boolean;
  /** What it does right now, or ''. */
  readonly doing: string;
  /** What went wrong the last time, or ''. */
  readonly trouble: string;
  /** How many files wait for your choice. */
  readonly asks: number;
  /** How many go to OneDrive as soon as they can. The computer can't say. */
  readonly waiting?: number;
  /** What to say when it's none of those: in short, and in the menu. */
  readonly well: Pick<SyncState, 'how' | 'more'>;
  /** What else the menu has to say. */
  readonly also?: string;
}

/**
 * What comes first is what the button is about: signed out, at work, a fault,
 * your choice, and what still has to go.
 */
export function stands(k: Known): SyncState {
  const {asOf, signedIn, doing, trouble, asks, waiting = 0} = k;
  const choice = choices(asks);
  const goes = waiting ? `${files(waiting)} to go to OneDrive.` : '';
  const as = (
    state: SyncState['state'],
    how: string,
    more: readonly string[] = [how],
  ): SyncState => ({
    asOf,
    state,
    n: waiting,
    asks,
    how,
    more: [more.filter(Boolean).join('\n'), k.also].filter(Boolean).join(' '),
  });
  if (!signedIn) {
    return as('off', "You're signed out of OneDrive, so nothing syncs.");
  }
  if (doing) return as('busy', doing, [doing, choice]);
  if (trouble) {
    const why = `Not synced: ${trouble}`;
    // with a choice, each has a line of its own
    return as(
      'trouble',
      why,
      choice ? [why, choice, goes] : [`${why} ${goes}`.trim()],
    );
  }
  if (choice) return as('asks', choice, [choice, goes]);
  if (goes) return as('waits', goes);
  return as('ok', k.well.how, [k.well.more]);
}

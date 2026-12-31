// Pictures of Settings, Syncing, in the very states of its drawings, at their
// sizes. What it does is in syncing.ts.
import {drawn, NEW} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {when} from '../../../apps/shared/rules/rules.ts';
import type {Syncs} from '../../../apps/shared/page/pane.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const FAILED =
  "Microsoft didn't sign you in: AADSTS90033: A transient error has occurred. Please try again.";

export const run: WindowTest['run'] = async t => {
  const {app, until, byKind, js} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await js(m, 'pane.settings()');
  const w = sure(
    await until(() => byKind('settings')[0]),
    'the settings window',
  );
  await until(async () =>
    js<boolean>(w, "!!document.querySelector('#syncing')"),
  );
  const set: Syncs = {...NEW, step: 'on', first: false};
  const hour = 3_600_000;
  const both = (): Syncs => ({
    ...set,
    signedIn: true,
    last: Date.now() - 2000,
    late: {at: Date.now() - 2000, ms: 4000},
    asks: [
      {
        path: 'kite.101/x.pdf',
        title: 'Ch 18: Txtbk wksht',
        here: 'a',
        there: 'b',
        mine: Date.now() - hour,
        theirs: Date.now() - 2 * hour,
      },
    ],
  });
  const yesterday = (h: number, minute: number) => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.setHours(h, minute, 0, 0);
  };
  const damaged = {
    state: (): Syncs => ({
      ...both(),
      asks: [
        {
          path: 'kite.101/x.pdf',
          title: 'Ch 18: Txtbk wksht',
          here: 'a',
          there: 'b',
          mine: Date.now() - hour,
          theirs: yesterday(21, 14),
          damaged: {side: 'here', fault: 'empty'},
        },
        {
          path: 'kite.101/map.html',
          title: 'Ch 19: Concept map',
          here: 'c',
          there: 'd',
          mine: yesterday(18, 2),
          theirs: Date.now() - hour,
          damaged: {side: 'there', fault: 'unread'},
        },
        {
          path: 'kite.101/syllabus.pdf',
          title: 'syllabus.pdf',
          here: 'e',
          there: '',
          mine: Date.now() - hour,
          theirs: 0,
          damaged: {side: 'here', fault: 'unread'},
        },
      ],
    }),
    says: [
      '3 files wait for your choice.\nChoose below. Everything else is up to date',
      'Damaged',
      `This computer's is empty. OneDrive's is whole, from ${when(yesterday(21, 14))}`,
      `OneDrive's can't be read. This computer's is whole, from ${when(yesterday(18, 2))}`,
      "This computer's can't be read, and OneDrive has none",
    ],
  };
  const waits = {
    state: both,
    says: [
      '1 file waits for your choice.\nChoose below. Everything else is up to date',
      'Both changed',
      'Ch 18: Txtbk wksht',
    ],
  };
  await drawn(t, w, [
    {
      name: 'syncing.up.to.date',
      state: () => ({
        ...set,
        signedIn: true,
        last: Date.now() - 2000,
        late: {at: Date.now() - 2000, ms: 4000},
      }),
      wide: 760,
      high: 560,
      head: 47,
      says: ['Everything is up to date', 'Signed in to OneDrive'],
    },
    {
      name: 'syncing.failed',
      state: () => ({...set, trouble: FAILED}),
      wide: 780,
      high: 590,
      head: 105,
      says: ["You're signed out, so nothing syncs", FAILED],
    },
    {
      ...waits,
      name: 'syncing.both.changed',
      wide: 760,
      high: 676,
      head: 31,
    },
    {
      ...waits,
      name: 'syncing.both.changed.text.twice.as.large',
      wide: 1120,
      high: 1460,
      head: 29.5,
      zoom: 2,
    },
    {...damaged, name: 'syncing.damaged', wide: 760, high: 830, head: 31},
    {
      ...damaged,
      name: 'syncing.damaged.text.twice.as.large',
      wide: 1120,
      high: 1800,
      head: 29.5,
      zoom: 2,
    },
    // what comes before it: signed out, a fault, and what still syncs
    {
      name: 'syncing.both.changed.signed.out',
      state: () => ({...both(), signedIn: false}),
      wide: 760,
      high: 676,
      says: ["You're signed out, so nothing syncs", 'Both changed'],
    },
    {
      name: 'syncing.both.changed.failed',
      state: () => ({...both(), trouble: 'It broke'}),
      wide: 760,
      high: 676,
      says: ["It couldn't sync\nIt broke", 'Both changed'],
    },
    {
      name: 'syncing.both.changed.goes.on',
      state: () => ({...both(), changed: true}),
      wide: 760,
      high: 676,
      says: ['Syncing\nLast change came in', 'Both changed'],
    },
  ]);
  app.exit(0);
};

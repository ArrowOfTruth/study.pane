// Pictures of Settings, Syncing, in the very states of its drawings, at their
// sizes. What it does is in syncing.ts.
import {drawn, NEW} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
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
  ]);
  app.exit(0);
};

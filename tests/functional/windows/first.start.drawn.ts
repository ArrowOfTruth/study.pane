// Pictures of the first start in the very states of its drawings, at their
// sizes: before signing in, while the courses come, and a sign-in that didn't
// work. What the first start does is in setup.ts.
import path from 'node:path';
import {drawn, NEW} from '../../helpers/drawn.states.ts';
import {sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

const REFUSED = "You didn't let the pane in, so nothing changed.";
const FAILED =
  "Microsoft didn't sign you in: AADSTS90033: A transient error has occurred. Please try again.";

export const run: WindowTest['run'] = async t => {
  const {app, until, byKind} = t;
  const w = sure(await until(() => byKind('setup')[0]), 'the setup window');
  await until(async () =>
    t.js<boolean>(w, '!!document.querySelector(\'[data-k="s.in"]\')'),
  );
  const out = ['Sign in to OneDrive', 'Your courses come to this computer'];
  await drawn(t, w, [
    {
      name: 'first.start.signed.out',
      state: () => NEW,
      wide: 760,
      high: 350,
      says: [...out, NEW.mine],
    },
    {
      name: 'first.start.courses.come',
      state: () => ({
        ...NEW,
        signedIn: true,
        running: true,
        share: 6.4 / 19.5,
        doing:
          '6.4 GB of 19.5 GB. The pane opens by itself once every file is here',
      }),
      wide: 760,
      high: 430,
      says: ['Signed in to OneDrive', '6.4 GB of 19.5 GB', 'Pause', 'Choose'],
    },
    {
      name: 'first.start.refused',
      state: () => ({...NEW, trouble: REFUSED}),
      wide: 780,
      high: 330,
      says: [...out, REFUSED],
    },
    {
      name: 'first.start.failed',
      state: () => ({...NEW, trouble: FAILED}),
      wide: 780,
      high: 345,
      says: [...out, FAILED],
    },
  ]);
  app.exit(0);
};

export const before: WindowTest['before'] = () => {
  const local = sure(process.env['STUDY_PANE_LOCAL']);
  delete process.env['STUDY_PANE_COURSES'];
  process.env['STUDY_PANE_OWN'] = path.join(local, 'own');
  process.env['OneDriveConsumer'] = path.join(local, 'no.program.of.onedrives');
  // nothing is at this address: nobody signs in
  process.env['STUDY_PANE_ONEDRIVE'] = JSON.stringify({
    login: 'http://127.0.0.1:1',
    files: 'http://127.0.0.1:1',
  });
};

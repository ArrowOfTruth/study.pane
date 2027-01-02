// The pane ends in the middle of saving, as when the power goes: really ended,
// again and again, at any moment. What it said was kept is there, and no file
// is half of one.
import test from 'node:test';
import cp from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  C,
  PANE,
  Progress,
  assert,
  folder,
  fs,
  path,
} from '../../helpers/unit.kit.ts';

const WRITER = `import { Progress } from '${pathToFileURL(path.join(PANE, 'apps/windows/progress.ts')).href}'; const [dir, here] = process.argv.slice(1);
const p = new Progress(dir, 'one'); for (const k of Object.values(p.kept)) k.keepIn(here);
for (let n = 1; ; n++) {
  p.change('${C}', 'vid:' + n, { done: new Date().toISOString() });
  p.kept.notes.keep('${C}', { key: 'lec/2027-01-19', last: 0, note: { html: '<div>' + 'line '.repeat(2000) + n + '</div>', at: n, saw: {} } }).then(wrong => { if (!wrong) process.stdout.write('typed ' + n + '\\n'); });
  // you go on while the disk takes it: some of it is never waited for here
  if (n % 3 === 0) p.save().then(wrong => { if (!wrong.length) process.stdout.write('saved ' + n + '\\n'); });
  await new Promise(r => setTimeout(r, n % 7));
}`;

void test(
  'ended at any moment while it saves: everything it said was saved is there, and what was typed too',
  {timeout: 60_000},
  async t => {
    const once = async (k: number) => {
      const top = folder(t);
      const dir = path.join(top, 'progress');
      const here = path.join(top, 'local');
      fs.mkdirSync(here, {recursive: true});
      const p = cp.spawn(
        process.execPath,
        ['--input-type=module', '-e', WRITER, dir, here],
        {
          stdio: ['ignore', 'pipe', 'pipe'],
        },
      );
      let said = '';
      let wrong = '';
      p.stdout.on('data', d => {
        said += d;
      });
      p.stderr.on('data', d => {
        wrong += d;
      });
      // oxlint-disable-next-line eslint/no-unmodified-loop-condition -- what it says sets them
      while (!said.includes('saved') && !wrong && p.exitCode === null) {
        await new Promise(resolve => {
          setTimeout(resolve, 5);
        });
      }
      await new Promise(resolve => {
        setTimeout(resolve, 20 + 37 * k);
      });
      const over = new Promise(resolve => {
        p.on('close', resolve);
      });
      p.kill('SIGKILL'); // Windows ends it at once, as Task Manager would
      await over;
      assert.equal(wrong, '');
      const last = (w: string) =>
        Math.max(
          0,
          ...[...said.matchAll(new RegExp(`${w} (\\d+)\\n`, 'g'))].map(m =>
            Number(m[1]),
          ),
        );
      const saved = last('saved');
      const typed = last('typed');
      assert.ok(saved >= 3, 'it was ended before it saved anything');
      const now = new Progress(dir, 'one');
      const its = now.get(C);
      for (const kept of Object.values(now.kept)) {
        kept.keepIn(here);
      }
      assert.deepEqual(its.problems, []);
      for (let n = 1; n <= saved; n++) {
        assert.ok(its.of(`vid:${n}`).done, `${n} of ${saved} is gone`);
      }
      const note = now.kept.notes.own(C).notes['lec/2027-01-19'];
      assert.ok(
        note && Number(sure(/(\d+)<\/div>/.exec(note.html)?.[1])) >= typed,
        `typed up to ${typed}, and there is only ${String(note?.html.slice(-20))}`,
      );
      assert.deepEqual(await now.save(), [], 'and it goes on from there');
      return saved;
    };
    await Promise.all(Array.from({length: 6}, async (_, k) => once(k)));
  },
);

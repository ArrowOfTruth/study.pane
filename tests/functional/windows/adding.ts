// adding files: many at once, one where it's missing, dropped on the pane, and
// what the tablet was given
import assert from 'node:assert/strict';
import {dialog} from 'electron';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {HOME} from '../../../apps/windows/where.ts';
import type {Shown} from '../../../apps/shared/page/pane.ts';
import type {OpenDialogOptions} from 'electron';
import {signedIn} from '../../helpers/drawn.states.ts';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

// one line of the list of files being added
interface Row {
  name: string;
  on: boolean;
  what: string;
  where?: string | undefined;
  kind: string;
  makes: string;
  unsure: boolean;
}

export const run: WindowTest['run'] = async t => {
  const {say, calm, until, byKind, js, shot} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  await signedIn(t, m);
  await js(m, "show('kite.101','lec','kite.101/lec/ch.18')");
  await calm();
  const K = async (k: string) => {
    for (const type of ['keyDown', 'keyUp'] as const) {
      m.webContents.sendInputEvent({type, keyCode: k});
    }
    await calm();
  };
  const from = fs.mkdtempSync(path.join(os.tmpdir(), 'pane.adding.'));
  const put = (n: string, b: string | Buffer) => {
    const f = path.join(from, n);
    fs.mkdirSync(path.dirname(f), {recursive: true});
    fs.writeFileSync(f, b);
    return f;
  };
  const picks: OpenDialogOptions[] = [];
  // oxlint-disable-next-line typescript/unbound-method -- only kept, to put it back
  const ask = dialog.showOpenDialog;
  Object.assign(dialog, {
    // oxlint-disable-next-line typescript/require-await -- the pane waits for it, as for the real one
    showOpenDialog: async (_w: unknown, o: OpenDialogOptions) => {
      picks.push(o);
      return {filePaths: t.pick ?? []};
    },
  });
  const mine: string[] = [];
  const rows = async () =>
    js<Row[]>(
      m,
      "[...document.querySelectorAll('.adds .fr:not(.heads)')].map(r=>({name:r.querySelector('.name2').firstChild.textContent,on:r.querySelector('input').checked,what:r.querySelectorAll('select')[0].selectedOptions[0]?.textContent,where:r.querySelectorAll('select')[1]?.selectedOptions[0]?.textContent,kind:r.querySelector('.kind2').textContent,makes:r.querySelector('.makes').textContent,unsure:r.classList.contains('unsure')}))",
    );
  const looked = async () =>
    until(async () => {
      const r = await rows();
      return r.length > 0 && r.every(x => x.makes !== 'Looking at it') && r;
    }, 20_000);
  try {
    // the screen, and many at once
    await K('AF');
    say(
      await js<boolean>(
        m,
        "it.tab==='adding'&&big&&!!document.querySelector('.drop1')&&document.querySelector('.adds h2').textContent==='Add files'",
      ),
      'AF opens Add files, on the whole window',
    );
    await K('Escape');
    say(
      await js<boolean>(m, "!big&&it.tab==='calendar'"),
      'Esc goes back to what the panel had',
      await js<string>(m, 'it.tab'),
    );
    await js(m, "tools.open('cards')");
    await js(m, "menus.open('menu')");
    await calm();
    say(
      await js<boolean>(
        m,
        "(all=>all.indexOf('Add files')===all.indexOf('Sync')-1&&all.indexOf('Syllabus')===all.indexOf('Add files')-1)([...document.querySelectorAll('.tool .name')].map(e=>e.textContent))",
      ),
      'the menu has it between Syllabus and Sync',
    );
    await js(m, "document.querySelector('.tool[data-k=add]').click()");
    await calm();
    say(await js<boolean>(m, "it.tab==='adding'&&big"), 'and opens it');
    await js(m, "document.querySelector('#fit [data-k=close]').click()");
    say(
      await js<boolean>(m, "!big&&it.tab==='cards'"),
      'closing it goes back too',
    );
    await K('AF');
    const pdf = fs.readFileSync(
      path.join(
        sure(HOME),
        'kite.101/product/wkshts/lec/ch.18',
        sure(
          fs
            .readdirSync(
              path.join(sure(HOME), 'kite.101/product/wkshts/lec/ch.18'),
            )
            .find(f => f.endsWith('hale.wksht.pdf')),
        ),
      ),
    );
    t.pick = [
      put('KITE 101 Ch 18 slides FINAL v2.pptx', 'one'),
      put('KITE 101 exercise 27 scan.pdf', pdf),
      put('KITE 101 Lark kites 3 chapter 18 (720p).mkv', 'v'),
      put('IMG_2291.jpg', 'j'),
      put('KITE 101 ch 18 my outline.pdf', pdf),
    ];
    await js(m, "document.querySelector('[data-k=choose]').click()");
    let r: Row[] | null = await looked();
    await calm();
    await shot(m, 'adding');
    assert.ok(r, 'the list of files');
    const of = (n: string) =>
      sure(
        sure(r).find(x => x.name.includes(n)),
        n,
      );
    say(
      r.length === 5 &&
        of('slides').what.endsWith("'s slides") &&
        !of('slides').what.startsWith('The') &&
        of('slides').where === 'KITE 101, Ch 18' &&
        of('slides').on &&
        of('slides').kind === 'Source',
      'the slides: whose, where, and a source',
      of('slides'),
    );
    say(
      of('scan').what === 'Lab handout' &&
        of('scan').makes.includes('lab wksht') &&
        of('Lark').what === 'Extracurricular: Dr. Lark' &&
        of('Lark').makes.includes('Transcript'),
      'the handout and the vid',
      [of('scan'), of('Lark')],
    );
    say(
      of('outline').kind === 'Your notes' &&
        of('outline').makes.startsWith('Nothing') &&
        /^KITE 101, L(EC|AB), /.test(String(of('outline').where)),
      'your own notes',
      of('outline'),
    );
    say(
      of('IMG').unsure &&
        !of('IMG').on &&
        of('IMG').what === 'Not sure' &&
        (await js<string>(
          m,
          "document.querySelector('[data-k=put]').textContent",
        )) === 'Add 4 files',
      'what nobody can tell stays out, until you say',
      of('IMG'),
    );
    const all = () =>
      fs.readdirSync(path.join(sure(HOME), 'kite.101'), {recursive: true})
        .length;
    const n0 = all();
    await js(m, "document.querySelector('[data-k=clear]').click()");
    await calm();
    say(
      !(await rows()).length && all() === n0,
      'nothing was copied, and the list is empty again',
    );
    // picking what it is, and where
    t.pick = [put('IMG_2291.jpg', 'j')];
    await js(m, "document.querySelector('[data-k=choose]').click()");
    await looked();
    const pick = async (n: number, re: RegExp) => {
      await js(
        m,
        `(s=>{s.value=[...s.options].find(o=>${re}.test(o.textContent)).value;s.dispatchEvent(new Event('change'))})(document.querySelectorAll('.adds .fr:not(.heads) select')[${n}])`,
      );
      await calm();
    };
    await pick(0, /^Handout/);
    r = await rows();
    say(
      r[0]?.unsure && !r[0].on && r[0].where === 'Pick where',
      'a kind alone is not enough',
      r,
    );
    await pick(1, /^KITE 101, Ex 27$/);
    r = await rows();
    say(
      !r[0]?.unsure && r[0]?.on && r[0].what === 'Lab handout',
      'with its place, it is ready',
      r,
    );
    await js(m, "document.querySelector('[data-k=put]').click()");
    const made = path.join(
      sure(HOME),
      'kite.101/source/wkshts/lab/ex.27/professor/kite.101.ex.27.professor.handout.jpg',
    );
    mine.push(made);
    say(
      !!(await until(() => fs.existsSync(made), 5000)) &&
        fs.existsSync(sure(t.pick[0])),
      'Add copies it under its own name, and yours stays',
    );
    await until(async () => !(await rows()).length);
    const said = await js<string>(
      m,
      "document.querySelector('.adds .sign').textContent",
    );
    say(
      said.startsWith('1 file added. What gets made is on the list for Claude'),
      'and it says so',
      said,
    );
    const list = path.resolve(
      sure(process.env['STUDY_PANE_PROGRESS']),
      '..',
      'added',
    );
    const its = () =>
      fs
        .readdirSync(list)
        .filter(f => f.endsWith('.json'))
        .flatMap(
          f =>
            readOwn<{files: Array<{file: string; was: string}>}>(
              fs.readFileSync(path.join(list, f), 'utf8'),
            ).files,
        );
    say(
      its().length === 1 &&
        its()[0]?.file.endsWith('handout.jpg') &&
        its()[0]?.was === 'IMG_2291.jpg',
      'the list says what was added',
      its(),
    );
    await js(m, "document.querySelector('[data-k=choose]').click()");
    await looked();
    await pick(0, /andout/);
    await pick(1, /^KITE 101, Ex 27$/);
    await js(m, "document.querySelector('[data-k=put]').click()");
    await until(async () => !(await rows()).length);
    say(
      fs.readdirSync(path.dirname(made)).length === 1,
      'the same file again changes nothing',
      fs.readdirSync(path.dirname(made)),
    );
    await K('Escape');
    // where it's missing
    await js(m, 'enlarge(false)');
    const V = await js<Shown>(m, 'pane.view(false)');
    const C = sure(
      V.courses.find(
        c =>
          c.dates &&
          c.dates.days.some(d =>
            (['lec'] satisfies Array<'lec'>).some(
              s =>
                d[s] &&
                (d[s].units || []).some(u =>
                  c.groups
                    .flatMap(g => g.units)
                    .some(
                      x =>
                        x.path.endsWith(u) &&
                        !x.links.some(l => l.kind === 'lecture'),
                    ),
                ),
            ),
          ),
      ),
    );
    const day = sure(
      sure(C.dates).days.find(
        d =>
          d.lec &&
          (d.lec.units || []).some(u =>
            C.groups
              .flatMap(g => g.units)
              .some(
                x =>
                  x.path.endsWith(u) &&
                  !x.links.some(l => l.kind === 'lecture'),
              ),
          ),
      ),
    ).day;
    await js(m, "tools.open('calendar')");
    await js(m, `calendar.at('${day}')`);
    await calm();
    const miss = async () =>
      js<string[]>(
        m,
        "[...document.querySelectorAll('.missrow')].map(e=>e.dataset.add)",
      );
    const at = (await miss())[0];
    say(
      !!at && at.endsWith('|slides'),
      'a line that says the slides are missing has Add',
      at,
    );
    assert.ok(at, 'the line that is missing its slides');
    await js(
      m,
      "document.querySelector('.missrow').scrollIntoView({block:'center'})",
    );
    await calm();
    await shot(m, 'missing');
    t.pick = [put('whatever.pptx', 'slides')];
    await js(m, "document.querySelector('.missrow .addone').click()");
    say(
      !!(await until(async () => !(await miss()).includes(at), 5000)),
      'picking one fills it in at once',
    );
    say(
      sure(picks.at(-1)?.filters?.[0]).extensions.includes('pptx') &&
        !sure(picks.at(-1)?.filters?.[0]).extensions.includes('mkv'),
      'only what it can be is offered',
      picks.at(-1),
    );
    const [folder = '', side = '', u = ''] = sure(at.split('|')[0]).split('/');
    const dir = path.join(
      sure(HOME),
      folder,
      'source/slides',
      side,
      u,
      'professor',
    );
    mine.push(...fs.readdirSync(dir).map(f => path.join(dir, f)));
    say(
      (await js<boolean>(m, "!big&&it.tab==='calendar'")) &&
        fs.readdirSync(dir)[0] ===
          `${folder}.${u}.professor.${side === 'lec' ? 'lecture' : 'class.notes'}.pptx`,
      'and you stay where you were',
      fs.readdirSync(dir),
    );
    // dropped on the pane: a hidden window can't be dragged to, so real files
    // come from a file box, and are dropped as an event
    put('in/KITE 101 Ch 18 slides.pptx', 'a');
    const b = m.webContents.debugger;
    try {
      b.attach('1.3');
    } catch {
      /* it is already */
    }
    const drop = async (where: string, ...files: string[]) => {
      await js(
        m,
        "document.body.insertAdjacentHTML('beforeend','<input type=file multiple id=box hidden>')",
      );
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as Chrome's protocol gives it
      const {root} = (await b.sendCommand('DOM.getDocument')) as {
        root: {nodeId: number};
      };
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- as Chrome's protocol gives it
      const {nodeId} = (await b.sendCommand('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: '#box',
      })) as {nodeId: number};
      await b.sendCommand('DOM.setFileInputFiles', {nodeId, files});
      return js<boolean>(
        m,
        `(()=>{const d=new DataTransfer(),box=document.getElementById('box');for(const f of box.files)d.items.add(f);box.remove();const o=()=>new DragEvent('dragover',{dataTransfer:d,bubbles:true,cancelable:true}),e=document.querySelector('${where}'),took=!e.dispatchEvent(o());e.dispatchEvent(new DragEvent('drop',{dataTransfer:d,bubbles:true,cancelable:true}));return took})()`,
      );
    };
    say(
      await drop('main', path.join(from, 'in/KITE 101 Ch 18 slides.pptx')),
      'files can be dropped on the pane',
    );
    r = await looked();
    say(
      r &&
        r.length === 1 &&
        r[0]?.where === 'KITE 101, Ch 18' &&
        (await js<boolean>(m, "big&&it.tab==='adding'")),
      'dropped anywhere, it is in Add files',
      r,
    );
    await js(m, "document.querySelector('[data-k=clear]').click()");
    await K('Escape');
    // what the tablet was given
    const given = path.join(list, 'files/tablet.1/KITE 101 syllabus.pdf');
    fs.mkdirSync(path.dirname(given), {recursive: true});
    fs.writeFileSync(given, pdf);
    await js(m, 'load(true)');
    await calm();
    say((await js<number>(m, 'data.adds')) === 1, 'one waits');
    await K('AF');
    r = await looked();
    assert.ok(r, 'the list of files');
    say(
      r.length === 1 &&
        r[0]?.what === 'Syllabus' &&
        (await js<boolean>(
          m,
          "/From your tablet or phone/.test(document.querySelector('.name2').textContent)",
        )),
      'what the tablet was given is there',
      r,
    );
    m.setContentSize(620, 800);
    await calm();
    say(
      await js<boolean>(
        m,
        "document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.adds .fr *')].every(e=>e.getBoundingClientRect().right<=innerWidth)",
      ),
      'it fits a small window',
    );
    await shot(m, 'adding.small');
  } finally {
    dialog.showOpenDialog = ask;
    for (const f of mine) {
      fs.rmSync(f, {force: true});
    }
    fs.rmSync(from, {recursive: true, force: true});
  }
  t.app.exit(0);
};

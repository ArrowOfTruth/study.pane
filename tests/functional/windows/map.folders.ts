// A page opens, and is taken for what it is, from a folder with a % in its
// name: a map in the courses' folder, as a link leads to it, and a page of the
// pane's own. a%25b lies beside a%b, so that one opened for the other shows.
import {BrowserWindow} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {isOwnPage, pageAddress} from '../../../apps/windows/own.page.ts';
import type {WindowTest} from '../../helpers/window.kit.ts';

// a%b first: it's there when a%25b is asked for
const FOLDERS = ['a%b', 'a%41b', 'a%25b', '100%', 'a ~1 #2 é'];

const write = (dir: string, says: string) => {
  fs.mkdirSync(dir, {recursive: true});
  const file = path.join(dir, 'page.html');
  fs.writeFileSync(file, `<meta charset="utf-8"><body>${says}</body>`);
  return file;
};

export const run: WindowTest['run'] = async t => {
  const {say, until, byKind, js, AT} = t;
  const m = sure(await until(() => byKind('main')[0]), 'the main window');
  await until(async () => js<boolean>(m, "!!document.querySelector('.row')"));
  for (const name of FOLDERS) {
    const file = write(path.join(AT, 'kite.101', name), `map in ${name}`);
    // a link on the page, as one in a map leads to another
    await js(
      m,
      `{const a=document.createElement('a');a.href=${JSON.stringify(pathToFileURL(file).href)};document.body.append(a);a.click();a.remove()};1`,
    );
    const w = await until(
      () => byKind('map').find(x => x.key === `map|${file}`),
      8000,
    );
    const says =
      w &&
      (await until(
        async () =>
          js<string>(w, 'document.body?.textContent ?? ""').catch(() => ''),
        8000,
      ));
    say(
      says?.startsWith(`map in ${name}`),
      `a map in a folder ${name} opens`,
      says,
    );
    w?.destroy();

    const pages = path.join(AT, 'pages', name);
    const its = write(pages, `page in ${name}`);
    const own = new BrowserWindow({show: false});
    const got = await own
      .loadURL(pageAddress(its, {part: 'x y'}))
      .then(async () => [
        await js<string>(own, 'document.body.textContent'),
        await js<string>(own, 'location.search'),
        isOwnPage(own.webContents.getURL(), pages),
      ])
      .catch(String);
    say(
      JSON.stringify(got) ===
        JSON.stringify([`page in ${name}`, '?part=x%20y', true]),
      `a page of the pane's own in a folder ${name} opens, and is its own`,
      got,
    );
    own.destroy();
  }
  // a link leads to a map only from inside the courses' folder, not to one in a
  // folder beside it whose name begins the same
  const beside = write(`${AT}.beside`, 'outside');
  await js(
    m,
    `{const a=document.createElement('a');a.href=${JSON.stringify(pathToFileURL(beside).href)};document.body.append(a);a.click();a.remove()};1`,
  );
  await t.calm();
  say(
    !byKind('map').some(x => x.key === `map|${beside}`),
    "a link to a folder beside the courses' folder opens nothing",
  );
  fs.rmSync(`${AT}.beside`, {recursive: true, force: true});
  t.app.exit(0);
};

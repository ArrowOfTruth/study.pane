// What keeps the pane and the app safe, as it's written in the code: what a
// page may load, what other apps may open, and what may leave the device.
import {pathToFileURL} from 'node:url';
import test from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
import {
  fileOf,
  isInside,
  isOwnPage,
  pageAddress,
} from '../../../apps/windows/own.page.ts';
import {PANE, assert, fs, path, read} from '../../helpers/unit.kit.ts';

/**
 * A folder's files with one of these endings. Finding none fails, or what's
 * asked of each of them would pass with nothing read.
 */
const files = (dir: string, ...ends: string[]) => {
  const found = fs
    .readdirSync(path.join(PANE, dir), {recursive: true, encoding: 'utf8'})
    .filter(f => ends.some(e => f.endsWith(e)))
    .map(f => `${dir}/${f.replaceAll('\\', '/')}`);
  assert.ok(found.length, `no ${ends.join(' or ')} file in ${dir}/ to look at`);
  return found;
};

void test('every page of ours loads only what comes with it: nothing from the internet, and no script written into a page', () => {
  const pages = [
    ...files('apps/shared/page', '.html'),
    ...files('apps/windows/page', '.html'),
    ...files('apps/android/page', '.html'),
  ];
  assert.ok(pages.length >= 8);
  for (const f of pages) {
    const html = read(f);
    const rule = /Content-Security-Policy"\s+content="([^"]+)"/.exec(html)?.[1];
    assert.ok(rule, `${f} has no rule for what it may load`);
    assert.match(rule, /default-src 'none'/, f);
    assert.match(
      rule,
      /script-src file:(;|$)/,
      `${f}: scripts only from the pane's own files`,
    );
    assert.doesNotMatch(rule, /https?:|\*|unsafe-eval/, f);
    assert.doesNotMatch(
      html,
      /\son(click|load|error)=|<script(?![^>]*\bsrc=)[^>]*>|src="(https?:)?\/\//i,
      `${f} has a script or an address in it`,
    );
  }
});

void test('every window of the pane is shut off from the computer: a page never gets Node', () => {
  const main = read('apps/windows/main.ts');
  const made = main.split('new BrowserWindow(').slice(1);
  assert.ok(made.length >= 2);
  for (const m of made) {
    assert.match(
      m.slice(0, 700),
      /sandbox: true,\s+contextIsolation: true,\s+nodeIntegration: false/,
      'a window without them',
    );
  }
  for (const f of [
    ...files('apps/windows', '.ts'),
    ...files('apps/shared', '.ts'),
  ]) {
    assert.doesNotMatch(
      read(f),
      /nodeIntegration: true|contextIsolation: false|sandbox: false|webSecurity: false|\beval\(|new Function\(/,
      f,
    );
  }
  assert.match(main, /setWindowOpenHandler\([^}]*\}[^}]*action: 'deny'/);
});

void test("the Android app: other apps can open only its three front doors, nothing is copied by Android's backup, and everything it asks the internet for is encrypted", () => {
  const m = read(sure(files('apps/android', 'AndroidManifest.xml')[0]));
  const open = [
    ...m.matchAll(
      /<(activity|service|provider|receiver)\b[^>]*android:name="([^"]+)"[^>]*>/g,
    ),
  ]
    .filter(([all]) => all.includes('exported="true"'))
    .map(([, , n]) => sure(n));
  assert.deepEqual(open.filter(n => !/Start|Boot/.test(n)).toSorted(), [
    '.DriveActivity',
    '.MainActivity',
    '.ShareActivity',
  ]);
  const share = read(sure(files('apps/android', 'ShareActivity.kt')[0]));
  assert.ok(
    share.includes(
      'it.scheme == "content" && it.authority != "$packageName.files"',
    ) && share.includes('fun clean('),
    'what is shared: only what the other app lets it read, never a file of its own, and never a way out of its folder',
  );
  assert.match(m, /android:allowBackup="false"/);
  assert.doesNotMatch(
    m,
    /READ_CONTACTS|ACCESS_FINE|ACCESS_COARSE|CAMERA|RECORD_AUDIO|MANAGE_EXTERNAL|READ_EXTERNAL|READ_MEDIA/,
    'it asks for more than it needs',
  );
  const net = read('apps/android/res/xml/network.xml');
  assert.match(net, /<base-config cleartextTrafficPermitted="false"/);
  assert.deepEqual(
    [...net.matchAll(/<domain[^>]*>([^<]+)</g)].map(x => x[1]),
    ['127.0.0.1'],
    'only the stand-in for Microsoft, on the device itself',
  );
  for (const f of files('apps/android/kotlin', '.kt')) {
    assert.doesNotMatch(
      read(f).replace(String.raw`http://127\.0\.0\.1`, ''),
      /"http:\/\//,
      `${f} asks for something without encryption`,
    );
  }
});

void test('no key, password, or sign-in is written in the code', () => {
  // each folder, and what its code is written in: each of those has to be there
  const code = {
    'apps/windows': ['.ts'],
    'apps/shared': ['.ts'],
    'apps/android': ['.ts', '.kt'],
    'tests/helpers': ['.ts', '.py', '.kt'],
    'tests/smoke': ['.ts'],
    'tools/build': ['.py'],
    'tools/code.standards': ['.py'],
    'tools/common': ['.py'],
    'tools/environments': ['.py'],
    'tools/release': ['.py'],
    'course.data': ['.py'],
  };
  for (const f of Object.entries(code).flatMap(([d, written]) => {
    for (const e of written) {
      files(d, e);
    }
    return files(d, '.js', '.ts', '.py', '.java', '.kt');
  })) {
    assert.doesNotMatch(
      read(f),
      /client_secret["'\s]*[:=]\s*["'][^"']|BEGIN (RSA |EC )?PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30}|refresh_token["'\s]*[:=]\s*["'][A-Za-z0-9._-]{20}/,
      f,
    );
  }
});

// where a pane could be installed: signs that an address may write in more than
// one way, and letters outside ASCII. Nothing is there: only addresses are read
const HARD = path.resolve('a ~1 #2 %41 %', '[x]^{y}', 'é ü 日', 'built');

/** The address as Chromium writes it: it leaves these signs as they are. */
const asChromium = (f: string) =>
  pathToFileURL(f).href.replaceAll(/%(?:7E|5B|5D|7C)/g, decodeURIComponent);

void test("a page of the pane's own is one, however its address writes the folder it's in", () => {
  const page = path.join(HARD, 'main.html');
  for (const url of [
    pathToFileURL(page).href,
    asChromium(page),
    `${asChromium(page)}?part=x%20y#h`,
    asChromium(path.join(HARD, 'main page.html')),
  ]) {
    assert.ok(isOwnPage(url, HARD), url);
  }
});

void test("no other page is taken for the pane's own", () => {
  const pages = asChromium(HARD);
  const beside = (...names: string[]) => asChromium(path.join(HARD, ...names));
  for (const url of [
    beside('..', 'other.html'),
    beside('..', 'built2', 'main.html'),
    beside('..', 'built.html'),
    `${pages}/../other.html`,
    `${pages}/%2e%2e/other.html`,
    `${pages}/..%2Fother.html`,
    // not written as an address writes it: it leads to no file
    `${pages}/100%.html`,
    // an address with a host: another computer's file
    beside('main.html').replace('file://', 'file://example.org'),
    beside('main.html').replace('file://', 'https://example.org'),
    beside('main.html').replace('file:', 'chrome-extension:'),
    'https://example.org/main.html',
    'about:blank',
    'data:text/html,main.html',
    '',
  ]) {
    assert.ok(!isOwnPage(url, HARD), url);
  }
});

// the pane runs on Windows, where a \\ parts folders. On Linux, where this runs
// too, it's a letter of a file's name, so the addresses are read as on Windows
void test("no address with a %5C leads out of the folder of the pane's pages", () => {
  const pages = String.raw`C:\pane\built`;
  const own = 'file:///C:/pane/built';
  assert.ok(isOwnPage(`${own}/main.html`, pages, true));
  for (const url of [
    `${own}/..%5Cother.html`,
    `${own}/..%5C..%5Cother.html`,
    `${own}/%2E%2E%5Cother.html`,
    `${own}/..%2Fother.html`,
  ]) {
    assert.ok(!isOwnPage(url, pages, true), url);
  }
});

void test('a % in the name of a folder is written as one, in the address a page is loaded by', () => {
  for (const name of ['a%41b', 'a%25b', 'a%b', '100%']) {
    const pages = path.resolve(name, 'built');
    const page = path.join(pages, 'main.html');
    const map = path.resolve(name, 'kite.101', 'concept.map.html');
    const url = pageAddress(page, {part: 'x y&z'});
    assert.ok(isOwnPage(url, pages), url);
    assert.equal(new URL(url).searchParams.get('part'), 'x y&z');
    assert.equal(fileOf(pageAddress(map)), map);
  }
  // a%25b beside a%b: neither is taken for the other
  const its = path.resolve('a%25b');
  const beside = path.resolve('a%b');
  assert.ok(!isOwnPage(pageAddress(path.join(its, 'main.html')), beside));
  assert.ok(!isOwnPage(pageAddress(path.join(beside, 'main.html')), its));
});

void test('an address that leads to no file is refused, and never throws', () => {
  for (const url of [
    'file:///C:/100%/main.html',
    'file:///C:/a/%2F.html',
    'https://example.org/main.html',
    'main.html',
    '',
  ]) {
    assert.equal(fileOf(url), null, url);
  }
});

void test("every page is loaded by an address that's made from its file, never by loadFile", () => {
  for (const f of files('apps/windows', '.ts')) {
    assert.doesNotMatch(read(f), /\.loadFile\(/, f);
  }
});

void test('a file is in a folder only under it, never in one beside it that begins the same', () => {
  const folder = path.resolve('courses');
  for (const f of [
    path.join(folder, 'map.html'),
    path.join(folder, 'kite.101', 'product', 'map.html'),
  ]) {
    assert.ok(isInside(f, folder), f);
  }
  for (const f of [
    folder,
    `${folder}.html`,
    path.join(`${folder}2`, 'map.html'),
    path.join(`${folder} copy`, 'map.html'),
    path.resolve('map.html'),
  ]) {
    assert.ok(!isInside(f, folder), f);
  }
});

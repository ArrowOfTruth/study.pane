// What keeps the pane and the app safe, as it's written in the code: what a
// page may load, what other apps may open, and what may leave the device.
import test from 'node:test';
import {sure} from '../../../apps/shared/rules/sure.ts';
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

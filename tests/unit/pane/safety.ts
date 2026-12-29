// What keeps the pane and the app safe, as it's written in the code: what a
// page may load, what other apps may open, and what may leave the device.
import test from 'node:test';
import {PANE, assert, fs, path, read} from '../../helpers/unit.kit.ts';

const files = (dir, ends) =>
  fs
    .readdirSync(path.join(PANE, dir), {recursive: true})
    .filter(f => f.endsWith(ends))
    .map(f => `${dir}/${f.replaceAll('\\', '/')}`);

test('every page of ours loads only what comes with it: nothing from the internet, and no script written into a page', () => {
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

test('every window of the pane is shut off from the computer: a page never gets Node', () => {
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

test("the Android app: other apps can open only its three front doors, nothing is copied by Android's backup, and everything it asks the internet for is encrypted", () => {
  const m = read(files('apps/android', 'AndroidManifest.xml')[0]);
  const open = [
    ...m.matchAll(
      /<(activity|service|provider|receiver)\b[^>]*android:name="([^"]+)"[^>]*>/g,
    ),
  ]
    .filter(([all]) => /exported="true"/.test(all))
    .map(([, , n]) => n);
  assert.deepEqual(open.filter(n => !/Start|Boot/.test(n)).toSorted(), [
    '.DriveActivity',
    '.MainActivity',
    '.ShareActivity',
  ]);
  const share = read(files('apps/android', 'ShareActivity.kt')[0]);
  assert.ok(
    share.includes(
      'it.scheme == "content" && it.authority != "$packageName.files"',
    ) && /fun clean\(/.test(share),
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

test('no key, password, or sign-in is written in the code', () => {
  for (const f of [
    'apps/windows',
    'apps/shared',
    'apps/android',
    'tests/helpers',
    'tests/smoke',
    'tools/build',
    'tools/code.standards',
    'tools/common',
    'tools/environments',
    'tools/release',
    'course.data',
  ].flatMap(d => ['.js', '.ts', '.py', '.java', '.kt'].flatMap(e => files(d, e)))) {
    assert.doesNotMatch(
      read(f),
      /client_secret["'\s]*[:=]\s*["'][^"']|BEGIN (RSA |EC )?PRIVATE KEY|gh[pousr]_[A-Za-z0-9]{30}|refresh_token["'\s]*[:=]\s*["'][A-Za-z0-9._-]{20}/,
      f,
    );
  }
});

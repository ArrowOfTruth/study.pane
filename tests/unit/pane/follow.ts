// The device follows the vid on the computer (follow.ts).
import test from 'node:test';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import type {NetworkInterfaceInfo} from 'node:os';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type * as Following from '../../../apps/windows/follow.ts';
import {networks} from '../../../apps/windows/follow.ts';
import {
  C,
  V,
  assert,
  folder,
  fs,
  path,
  standIn,
} from '../../helpers/unit.kit.ts';

void test('the tablet is told on home and school networks only, by the address that reaches everyone there', () => {
  const i = (address: string, netmask: string, internal = false) =>
    standIn<NetworkInterfaceInfo>({
      family: 'IPv4',
      address,
      netmask,
      internal,
    });
  assert.deepEqual(
    networks({
      wifi: [
        i('192.168.1.20', '255.255.255.0'),
        standIn<NetworkInterfaceInfo>({family: 'IPv6', address: 'fe80::1'}),
      ],
      big: [i('10.4.7.9', '255.255.240.0')],
      lo: [i('127.0.0.1', '255.0.0.0', true)],
      out: [i('8.8.4.4', '255.255.255.0')],
    }),
    [
      {from: '192.168.1.20', all: '192.168.1.255'},
      {from: '10.4.7.9', all: '10.4.15.255'},
    ],
  );
});

void test('what the tablet hears is encrypted, new each second, says so when the vid closes, and then stops', async t => {
  const dir = folder(t);
  const got: Array<Partial<Following.Open>> = [];
  const ear = dgram.createSocket('udp4');
  await new Promise<void>(resolve => {
    ear.bind(0, '127.0.0.1', resolve);
  });
  process.env['STUDY_PANE_FOLLOW'] = `127.0.0.1:${ear.address().port}`;
  // a new one, which reads that address
  const another: unknown =
    // @ts-expect-error -- another copy of it, by the query, which TypeScript can't follow
    await import('../../../apps/windows/follow.ts?another');
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it's follow.ts again
  const {Follow} = another as typeof Following;
  let open: Following.Open | null = standIn<Following.Open>({
    key: `${C}|${V}`,
    path: 'a.wksht.pdf',
    page: 3,
    done: false,
  });
  const f = new Follow(path.join(dir, 'link'), () => open);
  t.after(() => {
    f.stop();
    ear.close();
    delete process.env['STUDY_PANE_FOLLOW'];
  });
  ear.on('message', b => {
    const key = Buffer.from(
      readOwn<{key: string}>(
        fs.readFileSync(path.join(dir, 'link', 'key.json'), 'utf8'),
      ).key,
      'hex',
    );
    const d = crypto.createDecipheriv('aes-256-gcm', key, b.subarray(0, 12));
    assert.ok(!b.includes('wksht'));
    d.setAuthTag(b.subarray(-16));
    got.push(
      readOwn<Following.Open>(
        d.update(b.subarray(12, -16), undefined, 'utf8') + d.final('utf8'),
      ),
    );
  });
  // its seconds pass only when they're told to, so what comes can be counted
  t.mock.timers.enable({apis: ['setInterval']});
  const until = async (so: () => boolean) => {
    for (let i = 0; i < 100 && !so(); i++) {
      await new Promise(resolve => {
        setTimeout(resolve, 50);
      });
    }
    assert.ok(so());
  };
  f.start();
  await until(() => got.length === 1);
  assert.equal(sure(got[0]).page, 3);
  open = {...open, page: 4};
  f.moved('4');
  f.moved('4');
  await until(() => got.length === 2);
  t.mock.timers.tick(1000);
  await until(() => got.length === 3);
  // told at once and only once, and then each second
  assert.deepEqual(
    got.map(m => m.page),
    [3, 4, 4],
  );
  const secret = fs.readFileSync(path.join(dir, 'link', 'key.json'), 'utf8');
  open = null;
  f.start();
  await until(() => got.some(m => !m.key));
  for (let i = 0; i < 5; i++) {
    f.tell();
  }
  assert.equal(f.timer, null);
  new Follow(path.join(dir, 'link'), () => null).key();
  // the same key for good
  assert.equal(
    fs.readFileSync(path.join(dir, 'link', 'key.json'), 'utf8'),
    secret,
  );
});

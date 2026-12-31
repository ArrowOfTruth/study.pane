// The device follows the vid on the computer (follow.ts).
import test from 'node:test';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import type {NetworkInterfaceInfo} from 'node:os';
import {readOwn, sure} from '../../../apps/shared/rules/sure.ts';
import type * as Following from '../../../apps/windows/follow.ts';
import {
  Follow as Teller,
  networks,
  PORT,
} from '../../../apps/windows/follow.ts';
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
  await until(() => got.some(m => m.page === 4));
  assert.ok(got.length <= 3);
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

/** Waits until this is so. */
const soon = async (so: () => boolean) => {
  for (let i = 0; i < 100 && !so(); i++) {
    await new Promise(resolve => {
      setTimeout(resolve, 20);
    });
  }
  assert.ok(so(), 'it never came to that');
};

void test('the tablet is also told where it last was, which it leaves in the synced folder: home and school addresses only, and half a file is passed over', t => {
  t.mock.timers.enable({apis: ['Date'], now: 1_000_000});
  const link = path.join(folder(t), 'link');
  const f = new Teller(link, () => null);
  assert.deepEqual(f.devices(), []); // no folder yet
  fs.mkdirSync(link);
  const leaves = (name: string, text: string) => {
    fs.writeFileSync(path.join(link, name), text);
  };
  leaves('at.tablet.json', '{"at": ["192.168.1.30", "8.8.8.8", 5]}');
  leaves('at.phone.json', '{"at": ["10.0.0.7"]');
  leaves('other.json', '{"at": ["192.168.1.31"]}');
  assert.deepEqual(f.devices(), []); // it looked just now
  t.mock.timers.tick(15_000);
  assert.deepEqual(f.devices(), ['192.168.1.30']);
  leaves('at.phone.json', '{"at": ["10.0.0.7"]}');
  t.mock.timers.tick(15_000);
  assert.deepEqual(f.devices().toSorted(), ['10.0.0.7', '192.168.1.30']);
});

void test('each message goes to everyone on each of your networks, and to where the tablet was', t => {
  const link = path.join(folder(t), 'link');
  fs.mkdirSync(link);
  fs.writeFileSync(
    path.join(link, 'at.tablet.json'),
    '{"at": ["192.168.1.30"]}',
  );
  t.mock.method(os, 'networkInterfaces', () => ({
    wifi: [
      standIn<NetworkInterfaceInfo>({
        family: 'IPv4',
        address: '192.168.1.20',
        netmask: '255.255.255.0',
        internal: false,
      }),
    ],
  }));
  const f = new Teller(link, () =>
    standIn<Following.Open>({key: `${C}|${V}`, page: 1}),
  );
  const sent = t.mock.method(f, 'send', () => {});
  f.tell();
  assert.deepEqual(
    sent.mock.calls.map(c => c.arguments.slice(1)),
    [
      ['192.168.1.20', '192.168.1.255'],
      ['192.168.1.20', '192.168.1.30'],
    ],
  );
});

void test('a network that has gone is let go of, and tried again with the next message', async t => {
  const f = new Teller(path.join(folder(t), 'link'), () => null);
  t.after(() => {
    f.stop();
  });
  const gone = '203.0.113.7'; // an address this computer doesn't have
  f.send(Buffer.from('x'), gone, '127.0.0.1', PORT);
  assert.ok(f.sockets.has(gone));
  await soon(() => !f.sockets.has(gone));
  f.send(Buffer.from('x'), gone, '127.0.0.1', PORT);
  assert.ok(f.sockets.has(gone));
  await soon(() => !f.sockets.has(gone));
});

void test("nothing that goes wrong as it tells the tablet, or as it stops, gets in a vid's way", async t => {
  const f = new Teller(path.join(folder(t), 'link'), () => {
    throw new Error('the pane is closing');
  });
  f.tell();
  const way = f.open('127.0.0.1');
  await way.ready;
  way.socket.close();
  f.stop();
  assert.equal(f.sockets.size, 0);
});

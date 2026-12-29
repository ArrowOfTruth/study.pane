// nothing on the main screen, in Settings, or in a vid's window zooms: not with
// two fingers, not with Ctrl and the wheel, and not with Ctrl and + or -. A
// PDF's pages still do (books.ts)
export const run = async t => {
  const {say, calm, until, byKind, js} = t;
  const C = 'kite.101';
  const m = await until(() => byKind('main')[0]);
  await until(() => js(m, "!!document.querySelector('.row')"));
  const none = async (w, name) => {
    const c = w.webContents;
    const d = c.debugger;
    if (!d.isAttached()) d.attach();
    const [W, H] = w.getContentSize();
    const x = Math.round(W / 2);
    const y = Math.round(H / 2);
    const at = () =>
      js(w, '[visualViewport.scale,devicePixelRatio,innerWidth]');
    const was = await at();
    await d.sendCommand('Emulation.setFocusEmulationEnabled', {enabled: true});
    const fingers = (type, ...xs) =>
      d.sendCommand('Input.dispatchTouchEvent', {
        type,
        touchPoints: xs.map((px, id) => ({x: px, y, id})),
      });
    await fingers('touchStart', x - 20, x + 20);
    for (const n of [60, 110, 160]) {
      await fingers('touchMove', x - n, x + n);
    }
    await fingers('touchEnd');
    await calm();
    {
      const n = await at();
      say(n.join(',') === was.join(','), `${name}: two fingers don't zoom`, [
        was,
        n,
      ]);
    }
    c.sendInputEvent({
      type: 'mouseWheel',
      x,
      y,
      deltaX: 0,
      deltaY: 240,
      modifiers: ['control'],
    });
    await calm();
    for (const keyCode of ['=', '+', '-']) {
      for (const type of ['keyDown', 'keyUp']) {
        c.sendInputEvent({type, keyCode, modifiers: ['control']});
      }
    }
    await calm();
    const n = await at();
    say(
      n.join(',') === was.join(',') && c.getZoomLevel() === 0,
      `${name}: Ctrl with the wheel, +, or - doesn't either`,
      [was, n, c.getZoomLevel()],
    );
    d.detach();
  };
  await none(m, 'the main screen');
  await js(m, "act('concept')");
  await calm();
  await none(m, 'with a map beside it');
  await js(m, 'pane.settings()');
  const s = await until(() => byKind('settings')[0]);
  await until(() =>
    js(s, "!!document.querySelector('[data-k=play]')").catch(() => 0),
  );
  await none(s, 'Settings');
  const its = (await js(m, 'pane.view(false)')).courses
    .find(c => c.code === C)
    .groups.flatMap(g => g.units)
    .find(u => u.scope === 'ch.18')
    .items.filter(i => i.type === 'vid');
  await js(m, "localStorage.setItem('answers','closed')");
  await js(
    m,
    `pane.open(${JSON.stringify(`${C}|${its.find(i => /part 1/i.test(i.title)).id}`)})`,
  );
  const v = await until(() => byKind('vid')[0]);
  await until(
    () => js(v, "document.querySelector('video').readyState>2"),
    20_000,
  );
  await none(v, "a vid's window");
  t.app.exit(0);
};

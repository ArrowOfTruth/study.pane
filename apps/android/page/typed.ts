// The typed notes of one class by themselves, beside the ones you write
// (Typed.kt)
import './no.keys.ts';
import {keptHere} from './kept.ts';
import {editor} from '../../shared/page/editor.ts';
import * as notebook from '../../shared/rules/notebook.ts';
import type {Open} from '../../shared/page/editor.ts';
import type {Pane} from '../../shared/page/pane.ts';

/** All this page asks of `pane` (editor.ts): the rest of it isn't here. */
type TypedPane = Pick<Pane, 'keep' | 'stopped' | 'typedHere'>;

/* oxlint-disable typescript/require-await -- pane answers with a promise, as on the computer, and a throw is a refused one */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it stands in for pane with what its page asks
window.pane = {
  keep: async (...a) => keptHere.say(...a),
  stopped: async kind => keptHere.stopped(kind),
  typedHere: (...a) => keptHere.note(...a),
} satisfies TypedPane as Pane;
/* oxlint-enable typescript/require-await */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the address has both (Typed.kt)
const [course, key] = decodeURIComponent(location.hash.slice(1)).split('|') as [
  string,
  string,
];
const read = () => {
  const n = notebook.gather(keptHere.files('notes', course)).notes[key];
  if (n?.both) keptHere.both(course, key, n.at); // on two devices
  return n;
};
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- only the editor is on this page, and it reads no more of a note than this (editor.ts)
editor.begin({
  c: {code: course},
  key,
  html: '',
  at: 0,
  saw: {},
  ...read(),
} as Open);
document.body.append(editor.typing());
window.leaving = () => editor.done();
window.typed = () => {
  editor.takes(read());
};

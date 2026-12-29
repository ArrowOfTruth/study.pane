// The typed notes of one class by themselves, beside the ones you write
// (Typed.kt)
import './no.keys.ts';
import {keptHere} from './kept.ts';
import {editor} from '../../shared/page/editor.ts';
import * as notebook from '../../shared/rules/notebook.ts';

window.pane = {
  keep: async (...a) => keptHere.say(...a),
  stopped: async kind => keptHere.stopped(kind),
};
const [course, key] = decodeURIComponent(location.hash.slice(1)).split('|');
const was = notebook.gather(keptHere.files('notes', course)).notes[key];
editor.begin({c: {code: course}, key, html: '', at: 0, saw: {}, ...was});
document.body.append(editor.typing());
window.leaving = () => editor.done();

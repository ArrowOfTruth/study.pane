// The typed notes of one class by themselves, beside the ones you write (Typed.java)
'use strict';
const pane = { keep: async (...a) => keptHere.say(...a), stopped: async kind => keptHere.stopped(kind) };
const [course, key] = decodeURIComponent(location.hash.slice(1)).split('|'), was = notes.gather(keptHere.files('notes', course)).notes[key];
notes.begin({ c: { code: course }, key, html: '', at: 0, saw: {}, ...was });
document.body.append(notes.typing());
window.leaving = () => notes.done();

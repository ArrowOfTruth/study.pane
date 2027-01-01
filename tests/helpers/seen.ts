// What's seen of a part of the page, by its text: without the words that only a
// screen reader says (the class "aloud"), such as the ones on a day of the month.

/** A function for the page's own code: the text of an element, without those. */
export const SEEN = `(e=>{const c=e.cloneNode(true);c.querySelectorAll('.aloud').forEach(x=>x.remove());return c.textContent})`;

// Whether what you're in takes letters: then a letter is a letter, and not a
// key (preload.ts and typing.ts).
export const isBox = (at: EventTarget | null) =>
  at instanceof Element &&
  at.matches(
    'textarea, [contenteditable], input:not([type=checkbox], [type=radio], [type=button], [type=range])',
  );

// A file that's damaged: a crash or a full disk can leave one with nothing in
// it, or with only zeros. One that's cut off still shows as far as it goes.

/** Whether there's nothing in it but zeros, spaces, and empty lines. */
export const isDamaged = (text: string) => !/[^\0\s]/.test(text);

/** What stands in its place. what: such as "study guide". */
export const unread = (what: string) => `This ${what} can't be read.`;

/** Why it can't be shown, when it's damaged, or nothing. */
export const damage = (text: string, what: string) =>
  isDamaged(text) ? {wrong: unread(what), damaged: true as const} : null;

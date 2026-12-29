// What can't be missing, said once: TypeScript asks for it at every place that
// takes something out of a list, or off a page.

/** Give it back when it's there, and stop with a reason when it isn't. */
export function sure<T>(it: T | null | undefined, what = 'it'): T {
  if (it == null) throw new Error(`${what} isn't there`);
  return it;
}

/** What went wrong, in words: anything can be thrown. */
export const wordsOf = (e: unknown): string =>
  e instanceof Error ? e.message : String(e);

/** A thing with fields of any kind, as JSON has it. */
export type Fields = Record<string, unknown>;

/** Whether it has fields: no list, and no null. */
export const hasFields = (x: unknown): x is Fields =>
  typeof x === 'object' && x !== null && !Array.isArray(x);

/** Whether it's a number, and one that can be counted with. */
export const isNumber = (x: unknown): x is number =>
  typeof x === 'number' && Number.isFinite(x);

/**
 * JSON that this project's own tools wrote, as what they write there. What
 * comes from anywhere else is looked at instead (hasFields).
 */
// oxlint-disable-next-line typescript/no-unsafe-type-assertion, typescript/no-unnecessary-type-parameters -- our own
export const readOwn = <T>(json: string) => JSON.parse(json) as T;

/** The code of a system's error, like 'ENOENT', or ''. */
export const codeOf = (e: unknown) =>
  hasFields(e) && typeof e['code'] === 'string' ? e['code'] : '';

/** What went wrong, in words to show as they are. */
export class Said extends Error {
  readonly said = true;
}

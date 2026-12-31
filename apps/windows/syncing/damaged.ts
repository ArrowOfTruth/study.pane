// Whether a file can be whole, looked at before it goes to OneDrive, and before
// OneDrive's takes the place of the one here (cloud.ts). A crash, a full disk,
// or a program that's stopped by force can leave one empty, cut short, or with
// nothing but zeros in it, and syncing would take that one everywhere. The
// Android app has the same rules (Damage.kt).
//   It only sees what's plain: a file with nothing in it, or only zeros, and a
// PDF or a JSON file that nothing can read. Whether what's in it is right,
// nobody can tell.
import fs from 'node:fs';

/** What's wrong with one: nothing in it, or it can't be read. */
export type Fault = 'empty' | 'unread';
/** Which of the two is damaged, and how. */
export interface Damage {
  readonly side: 'here' | 'there';
  readonly fault: Fault;
}

const PIECE = 65_536; // bytes
const EDGE = 1024; // bytes: a PDF says at both ends what it is
const LARGEST = 100_000_000; // bytes: no JSON file of ours comes near it

/** Whether both ends of a PDF are there. One that's cut short has no end. */
async function isPdf(f: string, size: number) {
  const its = await fs.promises.open(f);
  try {
    const at = async (from: number) => {
      const {buffer, bytesRead} = await its.read(
        Buffer.alloc(EDGE),
        0,
        EDGE,
        from,
      );
      return buffer.toString('latin1', 0, bytesRead);
    };
    const [first, last] = [await at(0), await at(Math.max(0, size - EDGE))];
    return first.includes('%PDF-') && last.includes('%%EOF');
  } finally {
    await its.close();
  }
}
async function isJson(f: string) {
  const text = await fs.promises.readFile(f, 'utf8');
  try {
    JSON.parse(text.replace(/^\uFEFF/, '')); // some programs begin with it
    return true;
  } catch {
    return false;
  }
}

/** Whether there's anything but zeros in it. Mostly the first piece says so. */
async function hasMore(f: string) {
  const its = await fs.promises.open(f);
  try {
    const piece = Buffer.alloc(PIECE);
    for (;;) {
      const {bytesRead} = await its.read(piece, 0, PIECE);
      if (!bytesRead) return false;
      if (piece.subarray(0, bytesRead).some(Boolean)) return true;
    }
  } finally {
    await its.close();
  }
}

/** What's wrong with a file, or nothing. p: its place, for what kind it is. */
async function faultOf(f: string, p: string): Promise<Fault | null> {
  const {size} = await fs.promises.stat(f);
  if (!size) return 'empty';
  const isWhole = /\.pdf$/i.test(p)
    ? await isPdf(f, size)
    : /\.json$/i.test(p) && size <= LARGEST
      ? await isJson(f)
      : await hasMore(f);
  return isWhole ? null : 'unread';
}

export {faultOf};

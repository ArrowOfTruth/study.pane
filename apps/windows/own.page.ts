// Whether an address is that of one of the pane's own pages. Only such a page
// is answered (ours, in main.ts), so this keeps every other page out.
import path from 'node:path';
import {fileURLToPath} from 'node:url';

/**
 * Whether the page at this address is in the folder of the pane's pages. The
 * file it leads to is compared, not the address as it's written, since one
 * file's address can be written in more than one way: Chromium leaves a ~ as it
 * is, and Node writes %7E. An address that leads to no file on this computer,
 * such as one with a host or a %2F, is no page of the pane's.
 */
export const isOwnPage = (url: string, pages: string) => {
  try {
    return fileURLToPath(url).startsWith(path.join(pages, path.sep));
  } catch {
    return false;
  }
};

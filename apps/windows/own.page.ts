// The addresses of the pages the pane opens, and back. Only a page of the
// pane's own is answered (ours, in main.ts), so isOwnPage keeps every other
// page out.
import path from 'node:path';
import * as querystring from 'node:querystring';
import {fileURLToPath, pathToFileURL} from 'node:url';

/**
 * The address to load a page file by, with its query. Every sign in the path is
 * written as an address needs it. Electron's loadFile leaves a % as it is, so
 * from a folder with one in its name it finds no page, or another folder's.
 */
export const pageAddress = (file: string, query?: Record<string, string>) => {
  const address = pathToFileURL(file);
  if (query) address.search = querystring.stringify(query);
  return address.href;
};

/** The file on this computer that an address leads to, or null if none. */
export const fileOf = (url: string, windows?: boolean) => {
  try {
    return fileURLToPath(url, {windows});
  } catch {
    // such as one with a %2F, or a % that begins no sign. One with a host is
    // another computer's file: on Windows that's given, and isn't in a folder
    // of this one
    return null;
  }
};

/**
 * Whether the page at this address is in the folder of the pane's pages. The
 * file it leads to is compared, not the address as it's written, since one
 * file's address can be written in more than one way: Chromium leaves a ~ as it
 * is, and Node writes %7E.
 *
 * windows: how the address and the folder are read, by default as this computer
 * does. A test gives it, so that what Windows refuses is tried everywhere.
 */
export const isOwnPage = (url: string, pages: string, windows?: boolean) => {
  const its = windows === undefined ? path : windows ? path.win32 : path.posix;
  return !!fileOf(url, windows)?.startsWith(its.join(pages, its.sep));
};

/**
 * Whether a file is in this folder, however deep. A folder beside it whose name
 * begins the same isn't it.
 */
export const isInside = (file: string, folder: string) =>
  file.startsWith(path.join(folder, path.sep));

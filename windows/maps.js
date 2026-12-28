// A chapter's concept map from its file. What's in one, and what of it goes
// with a section, is in shared/rules/maps.js.
'use strict';
const fs = require('fs');
const {read} = require('../shared/rules/maps.js');
// file -> { stamp, map }: a map is read again only when it was built again
const kept = new Map();

function load(file) {
  let stamp;
  try {
    const s = fs.statSync(file);
    stamp = `${s.mtimeMs} ${s.size}`;
  } catch {
    return null;
  }
  if (kept.get(file)?.stamp !== stamp) {
    let text = '';
    try {
      text = fs.readFileSync(file, 'utf8');
    } catch {
      /* the next time */
    }
    kept.set(file, {stamp, map: read(text)});
  }
  return kept.get(file).map;
}
module.exports = {load};

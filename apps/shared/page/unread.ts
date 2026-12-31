// A study guide or a map as a page by itself has nothing of the pane's in it,
// so a damaged file would only be an empty page. This says so in its place. It
// runs once the page is there: on the computer before anything is added to it
// (typing.ts), and on the tablet and phone from MapActivity.kt.
import {isDamaged, unread} from '../rules/damaged.ts';

const LOOKS = `:root{color-scheme:light}
body{margin:0;min-height:100vh;display:grid;background:#e3dfd4;color:#23241f;font:14px/1.4 'Segoe UI Variable Text','Segoe UI',Roboto,system-ui,sans-serif}
main{margin:auto;display:grid;justify-items:center;gap:12px;text-align:center;max-width:340px;padding:20px}
p{margin:0}
main button{font:inherit;font-weight:500;color:inherit;border:1px solid transparent;border-radius:99px;min-height:30px;padding:3px 13px;background:color-mix(in srgb,#fff 62%,transparent)}
@media (pointer:coarse){body{font-size:15px}main button{min-height:42px}}`;

/** What it is, by its file's name: such as x.ch.18.study.guide.html. */
const whatIs = () => {
  const its = /\.(study\.guide|concept\.map|course\.map)\.html$/.exec(
    location.pathname,
  );
  return its?.[1]?.replace('.', ' ') ?? 'page';
};

/** Say that this page's file is damaged, if it is. Try again loads it anew. */
export function sayUnread() {
  const {body, head, documentElement: root} = document;
  const holds = head.childElementCount + body.childElementCount;
  if (holds || !isDamaged(root.textContent)) return;
  const style = document.createElement('style');
  const main = document.createElement('main');
  const says = document.createElement('p');
  const again = document.createElement('button');
  root.lang = 'en';
  style.textContent = LOOKS;
  says.textContent = unread(whatIs());
  again.type = 'button';
  again.textContent = 'Try again';
  again.onclick = () => {
    location.reload();
  };
  head.append(style);
  main.append(says, again);
  body.replaceChildren(main);
}

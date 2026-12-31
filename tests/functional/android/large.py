"""Text that's set larger on the device: every word stays whole on the app's pages.

Part of tablet.py, which runs it. The app's other screens are in Larger.kt, which runs inside it.
"""

import json
from typing import Any

from device import PHONE, shot, tablet
from drawn import asked, before_class, form, six_courses
from kit import settle

CHAPTER = "(menus.close(),show('kite.101','lec','kite.101/lec/ch.18'),1)"
PANEL = "(document.body.classList.contains('big')&&enlarge(false),1)"


def calendar(how: str) -> str:
    """Return what opens the calendar in this way, at a week with a lot in it."""
    return f"(tools.open('calendar'),calendar.show('{how}'),calendar.at('2027-02-02'),1)"


def click(what: str) -> str:
    """Return what presses the first of these."""
    return f'(document.querySelector({json.dumps(what)})?.click(),1)'


STUDY = """([...document.querySelectorAll('#fit button')]
.find(b=>b.innerText.trim().startsWith('Study '))?.click(),1)"""
PART = """(s=>{s.value='5';s.dispatchEvent(new Event('change',{bubbles:true}));return 1})
(document.querySelector('#fit select'))"""
# each page that had words cut, broken, or on each other, and how to get there
PAGES = {
    'chapter': (CHAPTER, calendar('month'), PANEL),
    'chapters': (CHAPTER, '(side(true),draw(),1)'),
    'month': (CHAPTER, calendar('month')),
    'week': (CHAPTER, calendar('week')),
    'put.on.a.day': (CHAPTER, calendar('month'), click('[data-k^=a2027]')),
    'flashcards': (CHAPTER, "(tools.open('cards'),1)"),
    'answer': (CHAPTER, "(tools.open('cards'),1)", STUDY, click('[data-k=show]')),
    'concept.map': (CHAPTER, "(tools.open('concept.map'),1)", PART),
}
CLOSE = '(menus.close(),document.body.classList.contains("big")&&enlarge(false),side(false),1)'

# What's wrong with the words that show. Left out: a list to choose from, which cuts its longest
# names itself, a map's table, which slides, and what's behind a day's "3 more"
WRONG = r"""(()=>{
const root=document.querySelector('dialog[open]')??document.body,out=new Set(),all=[];
const say=(what,n)=>out.add(what+': '+n.data.trim().slice(0,40));
const over=e=>{for(let x=e;x;x=x.parentElement)
  if(/fixed|sticky/.test(getComputedStyle(x).position))return x};
const clip=(e,r)=>{const b={l:r.left,t:r.top+r.height*.2,r:r.right,b:r.bottom-r.height*.2};
  let wide=0,high=0,slides=false;
  for(let x=e;x&&x!==document.documentElement;x=x.parentElement){
    const s=getComputedStyle(x),q=x.getBoundingClientRect();
    if(s.display==='contents')continue;
    if(s.overflowX!=='visible'){wide=Math.max(wide,b.r-q.right,q.left-b.l);
      b.l=Math.max(b.l,q.left);b.r=Math.min(b.r,q.right)}
    if(s.overflowY!=='visible'){
      if(/auto|scroll/.test(s.overflowY))slides=true;
      if(!slides)high=Math.max(high,b.b-q.bottom,q.top-b.t);
      b.t=Math.max(b.t,q.top);b.b=Math.min(b.b,q.bottom)}
    if(s.position==='fixed')break}
  return {...b,cut:Math.max(wide,high,b.r-innerWidth,-b.l)>1.5}};
const walk=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);
for(let n;(n=walk.nextNode());){const e=n.parentElement;
  if(!n.data.trim()||e.closest('script,style,select,.aloud,[hidden],.stage2 table')
    ||!e.checkVisibility({visibilityProperty:true,opacityProperty:true}))continue;
  const g=document.createRange();
  for(const m of n.data.matchAll(/[\p{L}\p{N}']{2,}/gu)){
    g.setStart(n,m.index);g.setEnd(n,m.index+m[0].length);
    if(new Set([...g.getClientRects()].filter(r=>r.width>.5).map(r=>Math.round(r.top))).size>1)
      say('broken',n)}
  g.selectNodeContents(n);
  for(const r of g.getClientRects()){if(r.width<.5)continue;
    const b=clip(e,r);
    if(b.cut&&!e.closest('.entries'))say('cut',n);
    if(b.r-b.l>1&&b.b-b.t>1)all.push({n,at:over(e),...b})}}
for(const [i,p] of all.entries())for(const q of all.slice(i+1))
  if(p.n!==q.n&&p.at===q.at&&Math.min(p.r,q.r)-Math.max(p.l,q.l)>2&&Math.min(p.b,q.b)-Math.max(p.t,q.t)>1.5)
    say('on "'+q.n.data.trim().slice(0,20)+'"',p.n);
const box=s=>[...document.querySelectorAll(s)].find(e=>e.offsetWidth)?.getBoundingClientRect();
const arc=box('.arc svg'),count=box('.arc span');
if(arc&&count&&count.top<arc.bottom-1)out.add('how much is completed is on its arc');
const list=box('#fit .picks select'),after=box('#fit .picks button:last-of-type');
for(const b of [list,after])if(b&&b.right>innerWidth-1)out.add('out of the panel');
return [...out]})()"""

# How it's laid out, which the usual size of text keeps
LAID = """(()=>{const all=s=>[...document.querySelectorAll(s)].filter(e=>e.offsetWidth);
const at=e=>e.getBoundingClientRect(),lines=s=>new Set(all(s).map(e=>Math.round(at(e).top))).size;
const arc=all('.arc')[0],strip=all('.rail')[0];
return [arc?at(arc.querySelector('span')).top<at(arc.querySelector('svg')).bottom:null,
  lines('.tabs > *'),strip?Math.round(at(strip).width):0,lines('.grades > *'),
  document.body.dataset.text]})()"""


def opened(page: str) -> None:
    """Open one of the pages, from the chapter's own."""
    for does in (CLOSE, *PAGES[page]):
        asked(f'[{does}]')
        settle(1)


def words_whole() -> None:
    """Leave every word whole on the pages when the text is set larger on the device.

    None is cut, broken in the middle, on another one, or off the screen: on a phone, and on a
    tablet that lies and that stands.
    """
    stands = tablet.h, tablet.w, 240
    wrong: dict[str, Any] = {}
    with six_courses():
        for name, its, scale in (
            ('phone.2.0', PHONE, '2.0'),
            ('phone.1.3', PHONE, '1.3'),
            ('tablet.2.0', None, '2.0'),
            ('tablet.stands.2.0', stands, '2.0'),
        ):
            with form(its, scale):
                before_class()
                for page in PAGES:
                    opened(page)
                    shot(f'{name}.{page}')
                    if found := asked(WRONG):
                        wrong[f'{name}.{page}'] = found
    assert not wrong, json.dumps(wrong, indent=1, ensure_ascii=False)


def words_as_usual() -> None:
    """Leave the pages as they are with the text as it comes.

    How much of a chapter is completed is on its arc, the tabs and the grades have one line, and
    the strip of chapters is as narrow as ever.
    """
    with six_courses():
        for name, its, tabs, strip in (('phone', PHONE, 1, 0), ('tablet', None, 0, 74)):
            with form(its, '1.0'):
                before_class()
                opened('chapter')
                shot(f'{name}.chapter')
                assert asked(LAID) == [True, tabs, strip, 0, 'normal'], (name, asked(LAID))
                opened('answer')
                shot(f'{name}.answer')
                assert asked(LAID)[3] == 1, (name, asked(LAID))

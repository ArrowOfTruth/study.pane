"""A long wksht is as quick as a short one. Part of tablet.py, which runs it."""

import time

from device import ROOT, WKSHT, push, tablet
from kit import LINE, ink, leave, look, opened, page, paper, pen, stamps


def long() -> None:
    """Check an 80-page wksht.

    What's written just before leaving is saved, page by page, and leaving is quick.
    """
    push(paper(80), f'{ROOT}/{WKSHT}')
    opened()
    for n in range(3):
        pen(*[('p=0.5', (300, y), (900, y)) for y in range(300, 1000, 100)])
        page(n + 2)
    pen(('p=0.5', *LINE))
    start = time.time()
    d = leave()
    took = time.time() - start
    assert (
        len(d) == 80
        and stamps(d) == 22
        and [bool(ink(look(d[n]), (0, 300, tablet.w, 1100))) for n in range(5)]
        == [True] * 4 + [False]
    ), stamps(d)
    assert took < 6, f'leaving took {took:.1f} s'

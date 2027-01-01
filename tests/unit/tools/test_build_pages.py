"""Tests of tools/build/build_pages.py: what two that build at once do to each other's pages.

What it makes, with the real esbuild, is what its own test command checks.
"""

import threading
from pathlib import Path

import build_pages
from standins import Case, at_once


class Building(Case):
    """Putting the pages in place."""

    def test_two_at_once_build_one_after_the_other(self) -> None:
        """Two installers begin at once. Windows refuses a file that the other one writes."""
        at_work, most = [0], [0]

        def make(new: Path, kind: str) -> None:
            at_work[0] += 1
            most[0] = max(most[0], at_work[0])
            threading.Event().wait(0.3)  # so the other one is there too
            (new / 'style.css').write_text(kind)
            at_work[0] -= 1

        self.instead(build_pages, make=make)
        self.instead(build_pages.standards, get_npm=lambda: None)
        built = self.folder / 'built'
        at_once(lambda: build_pages.build(built))
        self.assertEqual(most, [1])
        self.assertEqual((built / 'windows/style.css').read_text(), 'windows')

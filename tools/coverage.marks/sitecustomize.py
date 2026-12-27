"""Which lines of the scripts ran, for tools/coverage.py: Python starts this by itself where it's on its path. Each line is told once, so it costs next to nothing."""

import os
import sys

if os.environ.get('PANE_COVER') and hasattr(sys, 'monitoring'):
    import atexit

    _top, _had, _m = os.environ['PANE_COVER_TOP'].replace('\\', '/').lower(), set(), sys.monitoring

    def _line(code, n):
        f = code.co_filename.replace('\\', '/')
        if f.lower().startswith(_top):
            _had.add((f[len(_top) + 1 :], n))
        return _m.DISABLE

    _m.use_tool_id(_m.COVERAGE_ID, 'pane')
    _m.register_callback(_m.COVERAGE_ID, _m.events.LINE, _line)
    _m.set_events(_m.COVERAGE_ID, _m.events.LINE)

    @atexit.register
    def _over():
        with open(
            os.path.join(os.environ['PANE_COVER'], f'python.{os.getpid()}.txt'),
            'a',
            encoding='utf-8',
        ) as f:
            f.writelines(f'{a}\t{n}\n' for a, n in sorted(_had))

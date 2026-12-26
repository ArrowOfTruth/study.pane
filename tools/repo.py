"""What the tools here share: this repo, and Git in it."""
import hashlib
import os
import subprocess
import sys
import tempfile
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'course.tools'))
from where import AWAY, DEV, HOME, LIVE, PANE, PROGRAM, SYNC  # noqa: E402,F401

REPO = 'ArrowOfTruth/study.pane'
TRIAL = AWAY / 'pane.trial'  # what working on the code leaves: the record of the tests, the app they ran on, and what the pane shows meanwhile


def git(*a, env=None, check=True):
    p = subprocess.run(['git', '-C', str(PANE), *a], capture_output=True, env={**os.environ, **(env or {})})
    if check and p.returncode:
        sys.exit(f"git {' '.join(a[:2])}: {p.stderr.decode('utf-8', 'replace').strip()}")
    return p.stdout.decode('utf-8', 'replace').strip()


def digest(f):
    """A file's hash. Line endings don't count: git can change them."""
    b = Path(f).read_bytes()
    return hashlib.sha256(b if b'\0' in b else b.replace(b'\r\n', b'\n')).hexdigest()


def files():
    """Every file that's in the repo, or would be after a commit."""
    names = git('-c', 'core.quotepath=off', 'ls-files', '-z', '-co', '--exclude-standard').split('\0')
    return sorted({n for n in names if n and (PANE / n).is_file()})


def commit(branch, message, more):
    """Commit everything as it is now to a branch of its own, on top of main, without touching main or what's staged. more: { file: text } that only goes there."""
    with tempfile.TemporaryDirectory() as t:
        env = {'GIT_INDEX_FILE': str(Path(t) / 'index')}
        git('read-tree', 'HEAD', env=env)
        git('add', '-A', env=env)
        for n, text in more.items():
            f = Path(t) / 'more'
            f.write_text(text, encoding='utf-8', newline='\n')
            git('update-index', '--add', '--cacheinfo', f"100644,{git('hash-object', '-w', str(f))},{n}", env=env)
        tree = git('write-tree', env=env)
    new = git('commit-tree', tree, '-p', git('rev-parse', 'HEAD'), '-m', message)
    git('update-ref', f'refs/heads/{branch}', new)
    return new

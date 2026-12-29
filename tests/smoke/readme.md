# tests/smoke/

Does it install and open at all? These are quick, and run before the slow ones.

Anything more detailed doesn't go here. It goes in [`functional/`](../functional/readme.md).

Examples:

- [`windows/install.update.uninstall.ts`](windows/install.update.uninstall.ts). It installs an older pane, which updates itself to this one, keeps everything, and is uninstalled: first this very code as an older version, and then the released one. So it runs only on GitHub's computers.
- [`android/install_update_uninstall.py`](android/install_update_uninstall.py), started by `python tests/run.py smoke android`. A new install opens, the last released version is updated and keeps what was written in it, and it's uninstalled. It runs on a virtual tablet, so here too. On GitHub the tablet's other tests don't start when it fails.

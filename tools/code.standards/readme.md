# tools/code.standards/

Linting, formatting, and type checking, by published standards. The settings of each tool are in `settings/`.

Tests that run the app don't go here. They go in [`tests/`](../../tests/readme.md).

To check all the code:

```
python tools/code.standards/standards.py check
```

To report what the tests reach, once they've run measured ([`covered.py`](../../tests/helpers/covered.py)): by folder, with the lines changed in the last 7 days, or since `--since <commit>`, that no test reaches. It's only a report, and never an error.

```
python tools/code.standards/standards.py coverage
```

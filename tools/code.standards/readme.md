# tools/code.standards/

Linting, formatting, and type checking, by published standards. The settings of each tool are in `settings/`.

Tests that run the app don't go here. They go in [`tests/`](../../tests/readme.md).

To check all the code:

```
python tools/code.standards/standards.py check
```

To judge what the tests reach, once they've run measured ([`covered.py`](../../tests/helpers/covered.py)):

```
python tools/code.standards/standards.py coverage --since <commit>
```

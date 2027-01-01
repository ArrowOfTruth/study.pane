# tools/common/

The little that several tools share, such as where this computer keeps things.

Whatever gets something from the internet does it with `downloads.py`, in a workflow too. That gives it a limit on time, and another try when it's held up.

What only one tool uses doesn't go here. It stays with that tool.

Only `downloads.py` is started by itself, by the workflows. Their tests:

```
python tests/run.py unit tools repo downloads
```

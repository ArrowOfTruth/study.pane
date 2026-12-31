# tools/build/

Turns the code into the two apps and their packages, with the newest of everything they're built with, once it has been out for 3 days.

Testing on GitHub and the readme's pictures don't go here. They go in [`release/`](../release/readme.md).

To see what changed since the last release in what's installed on a device, our own code and the parts others made:

```
python tools/build/installed.py
```

To put the pages of both apps together:

```
python tools/build/build_pages.py
```

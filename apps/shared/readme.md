# apps/shared/

The screens and rules that both apps use, so they look and work the same on every device. The list of the kinds of files a course can have, `kinds.json`, is here too.

Code for only one device doesn't go here. It goes in [`windows/`](../windows/readme.md) or [`android/`](../android/readme.md).

To put the pages of both apps together:

```
python tools/build/build_pages.py
```

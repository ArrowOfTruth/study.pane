# tests/integration/

Several real parts together, such as syncing between devices with a stand-in for OneDrive.

Whether a feature gives the right result doesn't go here. That's [`functional/`](../functional/readme.md).

Example: [`syncing/syncing.ts`](syncing/syncing.ts).

```
python tests/run.py integration syncing
```

## Ended at every step

[`syncing/every.step.ts`](syncing/every.step.ts) ends the computer's syncing at each step in turn, starts it again, and looks that nothing is lost, cut off, there twice, or taken for the same when it isn't. [`EveryStep.kt`](syncing/shared/study/pane/sync/EveryStep.kt) does the same with the app's own classes, and `ends_at_requests` is a sample of it on a virtual tablet.

- **Nobody lists the steps.** They're found at the calls themselves: [`steps.ts`](syncing/computer/steps.ts) puts itself around all of `node:fs` and `fetch`, and [`Stepped.kt`](syncing/shared/study/pane/sync/Stepped.kt) around the calls in the app's classes, as they're loaded. A call that isn't known to only look counts as a step. So one that's added later is tried by itself, and the released pane and app have nothing of this in them.
- **It shows a process that ends, and no power cut.** What the disk was waited for is tried in `unit/pane/whole.ts` and the app's `StoreTest`.
- **What's known and not corrected yet** is in `KNOWN` in both. It's said in the output, and doesn't fail. Once it's corrected the test fails until its line there is taken out.

```
python tests/run.py integration syncing every.step       the computer's
python tests/run.py integration syncing app.every.step   the app's
```

To see it fail, take a step's safety out in a copy of the code: `PANE_CODE=<the copy>` has the computer's run on that.

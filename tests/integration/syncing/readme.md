# tests/integration/syncing/

How the computer and the tablet sync, with a OneDrive in memory: [`syncing.ts`](syncing.ts) and [`cloud.ts`](cloud.ts) for the computer, `device/` and `shared/` for several devices that run the app's own code.

```
python tests/run.py integration syncing
```

[`every.step.ts`](every.step.ts) and [`EveryStep.kt`](shared/study/pane/sync/EveryStep.kt) end each of the two at every step and start it again: "Ended at every step" in [`../readme.md`](../readme.md).

## One table for both

[`shared/decide.cases.json`](shared/decide.cases.json) says what has to be done with a file in every case: the one here, what both had the last time they were the same, and the one in OneDrive, each there or not and the same or not, and whose file it is. The computer's `decide()` ([`cloud.ts`](../../../apps/windows/syncing/cloud.ts)) and the tablet's `Rules.decide` ([`Rules.kt`](../../../apps/android/kotlin/study/pane/app/Rules.kt)) each have a unit test that asks it every row that's theirs: [`sync.cases.ts`](../../unit/pane/sync.cases.ts), which also says that no case is missing or there twice, and [`SyncCasesTest.kt`](../../unit/android/study/pane/app/SyncCasesTest.kt). **A rule that's changed is changed in the table**, and so on both sides, or marked with why not.

A row holds for both, unless it says `only` for one side, and `why`. These are all of those:

| Case (here, both had, OneDrive) | Computer | Tablet | |
|---|---|---|---|
| Any file that isn't yours on the tablet | has no such file | follows OneDrive | Meant: the computer is where files are made and filed |
| `- a a`: gone here | `remove`, in OneDrive too | `down`, it comes again | Meant: only the computer takes away in OneDrive |
| `a b -`, yours: changed here, gone there | `up`, puts it back | `ask`: Keep it, or Delete it here | Meant, and neither loses anything |
| `a - b`, its own file: on both, and never the same before | `ask` | `up` | Meant: the one on the computer can be a new one with next to nothing in it |

## What `decide()` doesn't settle

These rules are around it, and the table doesn't hold either side to them.

**Only on the computer** (`Cloud.pass`):
- With no file or no course left here, nothing is changed in OneDrive.
- A file that's being written while it's read waits. Temporary and half-written ones never sync.
- A book or vid that's to be in OneDrive only isn't fetched, and goes from here once OneDrive has it.
- After `ask`: what the pane makes for the tablet goes by which is newer, and for the rest you choose.
- A file that was only renamed here is renamed in OneDrive.
- Its own file, and OneDrive has another one than the last that both had: the two are compared first ([`own.ts`](../../../apps/windows/syncing/own.ts) in the pane, which also says which files are its own). An older one of its own is replaced. What another computer with the same name did, or this one before it was put back to an image, is put together with what's here. Of a note typed in on both sides, one text can give way. So a copy stays of every version that's replaced, OneDrive's too. If nobody can tell, such as with one that's cut off or from a newer version, you choose.
- While a new folder is filled for the first time, what isn't there never counts as removed, and no file counts as its own yet.

**Only on the tablet** (`Rules.kind` and `Pass`):
- Only some files come at all. A book or vid you don't want anymore goes from the tablet.
- Until the tablet has synced once, nothing there is yours.
- After `ask`: notes written here go up over blank pages without a question. The computer has no such rule, so it can ask about blank pages it made itself.
- The wksht that's open isn't replaced while the pen is at work, and one with writing on it is kept as a copy when it's replaced or taken away.

**On both,** nothing is changed when there's nothing at all in OneDrive, and a file that was written since it was looked at is neither replaced nor taken away.

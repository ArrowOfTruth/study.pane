# Changelog

What changed in each version of Study Pane, for whoever uses it. A version is called by the date and time (UTC) it was made. The form is [Keep a Changelog 1.1.0](https://keepachangelog.com/en/1.1.0/).

A program writes this from the commits (`tools/release/changelog.py`), so don't change it by hand. A version gets its name only after its last commit: on the branch `release`, what's under Unreleased is in the version that's out.

## [Unreleased]

Reason: it corrects what could be lost: what you did on a computer could go from every device when its file was gone from OneDrive; a held note could be lost; what you typed or answered last could be lost.

### Added

- syncing: Show what you did on both, when two computers have the same name

### Fixed

- android: Put the keyboard away when a color's code is typed and taken
- android: Keep the keyboard away after you left a split screen while typing
- windows: Keep a typed note's text that its page couldn't be shown
- backup: Say how many folders the nightly copy couldn't read
- android: Break a replaced wksht's long name after a dot
- android: Keep OneDrive's whole over two versions of a wksht
- page: Keep the word Days whole over what is still left
- syncing: Don't fetch a file again and again when OneDrive's list of files is late
- windows: Keep what a program writes in a file that the pane waits to replace
- windows: See another program's second write within one tick of the clock
- syncing: Keep a copy for 30 days of what your progress or notes on this computer replace in OneDrive
- notes: A held note stays, whenever the page is opened or the clock is set
- backup: Keep saying how many files the nightly copy misses while tonight's fails
- backup: Say in Settings when there's no place for the nightly copy
- windows: A link on a map opens only files in your courses' folder
- windows: Open pages and concept maps also from a folder with a % in its name
- windows: The main screen also works when the pane's folder has a ~, [, or ] in its name
- syncing: Never lose what you did on this computer when its file is gone from OneDrive
- syncing: Don't ask which to keep of what you did on this computer itself
- notes: Keep an older text from coming back once the pane's own file can be read
- Keep what you did last when another program holds the pane's own file at the start
- android: Keep every word whole in Settings, where you pick a color, and over two versions of a wksht with larger text
- page: Keep every word whole on the lists, the calendar, the flashcards, and the concept map with larger text

## [2027.01.02.0833] - 2027-01-02

Reason: it corrects what could be lost: words of a sentence could go from a note that was open in two places; with two copies of a device's file, a text typed in a note could go; what you typed in a note could be lost when it was open in two places; a mark made on a wksht could be lost when the file it waited in was damaged; what you wrote since the last save was lost when the app ended before the next one; the copy of OneDrive's version could be lost in a crash after yours went up; a file could go to OneDrive's recycle bin after a crash; this device's progress could be replaced in OneDrive by an almost empty one; a wksht, class notes, or progress that's deleted or damaged on one device goes on every device, with no other copy; what you wrote could be lost when Android ended the app; what was saved seconds before Windows crashes or the power fails; a line that the app said was saved, when the tablet or phone crashes soon after; your progress, and what comes from OneDrive, when the tablet or phone crashes; your progress, and what comes from OneDrive, when the computer crashes.

### Added

- Say in Settings how many files the nightly copy misses
- Keep a copy of what you wrote each night on the computer

### Fixed

- android: A word isn't there twice when a note is open in two places and can't be saved
- android: Put both back when two marks look just the same
- android: Go on when there's no memory for the journal
- android: Let go of a mark that the library puts nowhere
- android: Keep a stroke once when you leave with the pen down
- android: Put nothing on the page while you write
- android: Load the ink library's classes before anyone can write
- notes: A file that another program holds for good is tried again quietly
- notes: Have a note's lines once when it couldn't be written for a while
- notes: Show a note once after the pane ended while it was being saved
- notes: Leave the cursor where it is when a note changes in the other place
- notes: A note isn't there twice after another program held its file
- notes: Cut no words out of a sentence when a note is open in two places
- notes: Keep out what you took out of a note that was open in two places
- android: Draw the pages once more after one was read late
- android: Cut each pencil stroke into shapes only once
- android: Show what was put back, also when a page is read late
- android: Keep a stroke from the moment the pen is lifted
- progress: The version before can read all of what's kept on this computer
- backup: The nightly copy has what shows as saved, or says that it doesn't
- What you choose at the first start is kept, though you close it right away
- syncing: Signing out says so when it couldn't be done
- android: Keep what you typed in a note that's open in two places at once
- android: Keep what you draw during a save when the wksht closes
- android: Keep a mark from a wksht when the progress it waited in is damaged
- Windows starts the pane, or not, in the same step as Settings shows it
- android: Save each stroke once, also after a save that failed halfway
- The windows go on while the disk takes what you did
- progress: Count a sitting once, also when it's put in the file twice
- android: Keep what you write, however the app ends before it's saved
- Count a held hotkey once while another program takes one
- android: Keep each text in a note once, wherever the app ends
- android: Let go of what was written, also when the disk refuses at first
- A global hotkey that you hold down counts once
- Have OneDrive's version safe on the computer before yours takes its place
- Keep the old courses folder until the disk has all that came from it
- Leave what's just being written alone on every kind of disk
- Never take a file for removed after the computer crashed while it was open
- Find a newer version again after a crash right after it came
- Save your progress also when a sync just took its empty folder away
- Have OneDrive's version safe on the tablet before yours takes its place
- Keep this device's progress when the tablet crashes soon after its first sync
- android: Keep what you wrote on a full tablet when the app is closed
- pages: Draw the page again even when a swiped list never stops
- pages: Draw the page again only once a swiped list has come to rest
- android: Keep a save whose name the disk doesn't take
- windows: Keep what was just saved when Windows crashes right after it
- android: Keep what you wrote through a crash right after it's saved
- android: Wait for the disk before a file is moved into its place
- windows: Put every file in its place whole, also after a crash
- course.data: Put every file in its place whole, also after a crash

## [2027.01.01.1404] - 2027-01-01

Reason: the pane itself changed.

### Changed, and works another way now

- Ask for a yes at each release, and no longer before main

### Fixed

- The days before and after the month are easier to read in the calendar
- A screen reader says how many more things there are on a day
- android: Say the truth on the compare screen when a choice comes too late
- Say so when a choice about a changed file comes too late
- android: Show every button of a question, also with large text
- Say so when a map inside the pane is damaged
- android: Ask about a newer version and about changed files one at a time
- Say so when a study guide's or a map's file is damaged
- app: Let a screen beside another close only once Android is done with it

## [2026.12.31.1816] - 2026-12-31

Reason: it corrects what could be lost: what you write right before Android makes the app's screen again, when that save fails; what you write right before Android makes the app's screen again, or during a save.

### Fixed

- android: Ask about a failed save only on a wksht's screen that's still there
- android: Draw nothing on a wksht's screen that's gone
- pages: Draw the page again only once the finger of a swipe is up
- android: Take the book along when you turn the worksheet right after opening it, and the other way around
- calendar: Let an exam's flashcards button go on to a second line
- flashcards: Say wherever they show that their list can't be read
- android: Go on trying when a save fails after its screen was made again
- windows: Save and read the folder before the Sync button signs you in
- syncing: Never wait on for a file that OneDrive goes quiet on
- updates: Give up on GitHub once it says nothing for 30 seconds
- pens: No other stroke is erased after two saves in a row that failed
- cards: Move only the list when you swipe over what there is to study
- pens: A stroke made during a save ends where you lifted the pen
- android: Keep what you've just written when Android makes the screen again
- pens: Keep the order you drew in when pen and pencil come together
- pens: Never put a mark along words on the page a second time, as ink
- android: Ask about files that changed in two places one at a time
- flashcards: Say so when the list of flashcards can't be read
- vid: Go by when a click was made, so half a double-click never presses the bar
- Keep "Start notes" and the exam's line on the screen with large text
- windows: Show on the Sync button when something didn't sync
- windows: Say in Settings how many files wait for your choice
- android: Say that a file which changed in two places waits for your choice
- pens: A stroke is never given up silently when you leave
- pens: The pen that was lent for a stroke comes back, also if it never ends
- android: All the rest is saved when one stroke isn't found again
- android: A wksht that's opened again waits for its own save
- android: The PDF's program starts again, however long that takes
- pens: A stroke made during a save keeps its pen and its place
- pens: What you write after a highlight isn't lost, together with this
- android: What you write is saved when the PDF's own program ends

## [2026.12.31.0127] - 2026-12-31

Reason: it corrects what could be lost: what you write right after you turn the tablet, or while the app's window changes size.

### Added

- syncing: Trust that removed files were meant to go, however many

### Fixed

- reading: Keep the answers readable when you open them over a book or a vid
- pens: A stroke also gets to its page right after a wksht opens
- pens: The app doesn't stand still for 3 seconds when the screen is split
- pens: What you write after the tablet was turned gets to its page
- reading: Bring a PDF's bar back however soon you leave Present
- syncing: Say in Settings when a file waits for your choice
- syncing: Take nothing away in OneDrive when no course is left here
- vid: Name each of the vid's buttons with what's on it
- android: Resize the window beside a wksht with a tap, not only by dragging
- android: Tell a screen reader what's a button, and which is picked
- pens: What you write after a highlight isn't lost anymore
- Move the line over the panel with a press, not only by dragging it
- Put a chapter's name away with Esc
- guide: Take the keyboard along to a study guide's topic
- menus: Give what opens over the page a name
- map: Say which chapter you're on, on the course map
- Tell a screen reader how Sync, Add files, and a map's search went
- map: Say what leads to what on a concept map, and what's picked

## [2026.12.30.0835] - 2026-12-30

Reason: the pane itself changed.

### Changed, and works another way now

- syncing: Courses come to a computer only by the pane's own syncing. A computer where it isn't on yet asks you to sign in to OneDrive once, and gets its courses by itself

### Changed

- Electron, from 45.8.2 to 45.8.3
- The Android app's libraries: org.jetbrains.kotlin:kotlin-stdlib, from 2.1.20 to 2.5.0

### Fixed

- reading: A wksht goes to the page you asked for last, and doesn't jump away
- android: Take the color under your finger while the keyboard is up
- pens: A Samsung pen with its button held erases right after a save too
- pens: A stroke ends where you press the pen's button, on a busy tablet too
- reading: Keep a PDF there when you press Present
- syncing: Say "Everything is up to date" only once it is
- android: Put the keyboard away when you pick a color you used last
- page: Let Try again read a map again that couldn't be shown
- syncing: Open a book from OneDrive also while the pane syncs
- syncing: Never leave a file's place empty while something is read
- syncing: Ask which copy to keep only when both can have changed
- syncing: Keep both when a file is written while the folder moves
- syncing: Never lose what you write as a file is replaced or removed
- syncing: Send what you write right after a newer copy came
- page: Start a part's own window also when your courses change meanwhile
- page: Put a note's button under its words on a phone
- cards: Show a topic's name whole with larger text
- page: Show names whole when the device's text is larger
- page: Keep a heading free of its buttons on a phone
- page: Make the edges of the checkboxes and the search box easy to see
- android: Keep "Fit page height" when the vid or book beside it turns the page
- android: Always open on the chapter on a tablet, and not now and then on the list
- pdf: Close a window with a PDF also when its viewer doesn't answer anymore
- android: Keep "Fit page height" when the room for the page changes
- android: Fit the page when class notes open with the typed ones beside them
- android: Keep a move with the lasso also on a page you haven't written on yet
- android: Try a save that failed in the back again by itself
- android: Keep what the lasso moved while a save goes on
- android: Leave what's written after the eraser passed, also when it had to wait
- android: Save a highlight on words that you leave the wksht right after
- android: A stroke stays when the pen's button is pressed in the middle of it
- android: Let the pencil write when pressure sensitivity is off
- Keep trying to save answers, checkmarks, and colors that can't be written
- android: Show the play picture when a vid stops because Wi-Fi went
- Keep trying to save a typed note, and say Saved only once it is
- Give the concept map's title and list of parts their own lines on a phone
- Never leave the keyboard under the bar at the bottom of a narrow window
- Name the play button Play or Pause, by what it would do
- Keep the keyboard's place after Sync, Add files, and a typed note
- Tell a screen reader a flashcard's answer and the next question
- Tell a screen reader when a save failed
- android: Open the browser from a map only for a link you press
- safety: Open the browser only for a link you press, and grant no page more than it needs
- maps: Keep the maps' own windows apart from the internet and from every other file
- courses: Open only the kinds of files that the pane knows
- study-guide: Show a study guide in a frame that runs no script
- syncing: Finish also when a course in OneDrive has a folder named .git
- Show a flashcard's slide among its places on the computer
- Give a slide's ninth answer page and later ones a letter
- Say why a sign-in to OneDrive didn't work
- Put back what you wrote when Android ends the app at the very moment it saves
- List the version of a wksht that was kept last as the newest
- Keep what's saved while your courses move to another folder on the computer
- Keep writing whose save failed, also when the app is ended before the next try
- Add a file that another app shares also at the moment a sync ends
- Say that something still waits to sync also when you wrote it as the last save went up
- Keep a replaced wksht for 30 days from the last time it was replaced
- Save new class notes also at the moment a sync ends
- Never lose what you write on new class notes when their very first save fails
- accessibility: Name the parts of each window for a screen reader

## [2026.12.27.1938] - 2026-12-27

Reason: the pane itself changed.

### Added

- sync: The computer syncs with OneDrive by itself, once you turn it on in Settings

### Fixed

- vids: A vid opened where you left off no longer stays black on Android
- ci: A tested commit is marked, so the protected main takes it

## [2026.12.27.1701] - 2026-12-27

Reason: the pane itself changed.

### Added

- Two-letter keys, parts in windows of their own, adding files, layouts by the screen's shape, and syncing over mobile data

## [2026.12.27.0028] - 2026-12-27

Reason: the pane itself changed.

### Added

- Changes reach the tablet and phone at once, and a newer copy of an open wksht loads by itself

## [2026.12.26.2335] - 2026-12-26

Reason: the pane itself changed.

### Added

- One vid player on every device, calendar colors in Settings, and a closer look at the pens

## [2026.12.26.1933] - 2026-12-26

Reason: the pane itself changed.

### Added

- A calendar in two colors by course, and nothing over a connection that charges

## [2026.12.26.1651] - 2026-12-26

Reason: the pane itself changed.

### Added

- A calendar in colors, captions and transcripts, a bar for 18 pens, and parts that fold

## [2026.12.26.0854] - 2026-12-26

Reason: the pane itself changed.

### Added

- Two menus at the upper left, the screen up to the top, and one look for the vid and PDF viewers

## [2026.12.26.0655] - 2026-12-26

Nothing that you would notice.

## [2026.12.26.0546] - 2026-12-26

Reason: the pane itself changed.

### Added

- Courses at the upper left, class notes by date, the whole course map, and always the newest of everything

### Fixed

- An Undo pressed while a save is finishing takes back what was there when it was pressed
- No Undo, Redo, or stroke gets lost while a large save goes on

## [2026.12.25.2324] - 2026-12-25

Reason: the pane itself changed.

### Added

- Packages from GitHub, updates only from there, and faster tests
- The study pane, for Windows and Android

[Unreleased]: https://github.com/ArrowOfTruth/study.pane/compare/v2027.01.02.0833...main
[2027.01.02.0833]: https://github.com/ArrowOfTruth/study.pane/compare/v2027.01.01.1404...v2027.01.02.0833
[2027.01.01.1404]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.31.1816...v2027.01.01.1404
[2026.12.31.1816]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.31.0127...v2026.12.31.1816
[2026.12.31.0127]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.30.0835...v2026.12.31.0127
[2026.12.30.0835]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.27.1938...v2026.12.30.0835
[2026.12.27.1938]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.27.1701...v2026.12.27.1938
[2026.12.27.1701]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.27.0028...v2026.12.27.1701
[2026.12.27.0028]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.26.2335...v2026.12.27.0028
[2026.12.26.2335]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.26.1933...v2026.12.26.2335
[2026.12.26.1933]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.26.1651...v2026.12.26.1933
[2026.12.26.1651]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.26.0854...v2026.12.26.1651
[2026.12.26.0854]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.26.0655...v2026.12.26.0854
[2026.12.26.0655]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.26.0546...v2026.12.26.0655
[2026.12.26.0546]: https://github.com/ArrowOfTruth/study.pane/compare/v2026.12.25.2324...v2026.12.26.0546
[2026.12.25.2324]: https://github.com/ArrowOfTruth/study.pane/tree/v2026.12.25.2324

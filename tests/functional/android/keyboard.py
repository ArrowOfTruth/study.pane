"""The keyboard comes up only when someone presses into a place to write.

On a split screen, Android itself notes whether the keyboard is wanted, and keeps that note when
the split screen is gone. If you left while the keyboard was up, the note stays "wanted": then the
keyboard comes up by itself each time a screen or a box closes over another one. Part of
tablet.py, which runs it.
"""

from device import APP, sh, shot, tablet, until
from kit import favorite, fill, fresh, opened, press, says, settle, tap, top
from two_places import side_by_side, touch
from waits import end

TIMES = 3  # how often a screen closes: with the note, Android asked at 20 of 22 closings


def is_up() -> bool:
    """Say whether the keyboard is on the screen."""
    return 'mInputShown=true' in sh('dumpsys input_method')


def typing() -> None:
    """Have a split screen, with the keyboard up for the note in its first half."""
    fresh()
    side_by_side()
    touch(right=False)
    until(is_up, 'the keyboard')


def not_asked_for(after: str) -> None:
    """Close Settings over a wksht, and check that nobody asks for the keyboard."""
    end()
    opened()
    for _ in range(TIMES):
        sh(f'am start -W -n {APP}/.DriveActivity')
        until(lambda: top() == 'DriveActivity', 'Settings')
        settle(1)
        sh('logcat -b all -c')
        press('back')
        until(lambda: top() == 'WkshtActivity', 'the wksht again')
        settle(2)
        its = sh('logcat -d -b all | grep "ImeTracker.*onRequestShow"').strip()
        assert not its, f'after {after}, the keyboard was asked for: {its}'


def keyboard_let_go() -> None:
    """Let go of the keyboard when you leave a split screen while typing, so it stays away after.

    Nothing else takes it away: turning the tablet, and coming back from the other half or from
    Settings.
    """
    typing()
    sh('input keyevent KEYCODE_HOME')
    until(lambda: APP not in sh('dumpsys window | grep mCurrentFocus'), 'the home screen')
    settle(2)
    not_asked_for('you left the app while typing')

    typing()
    touch(right=True)
    until(is_up, 'the keyboard in the other half')
    touch(right=False)
    until(is_up, 'the keyboard, back in the first')
    sh('settings put system accelerometer_rotation 0; settings put system user_rotation 1')
    try:
        until(lambda: shot().size == (tablet.h, tablet.w), 'the screen turned upright')
        settle(2)
        assert is_up(), 'turning the tablet took the keyboard away'
    finally:
        sh('settings put system user_rotation 0')
    until(lambda: shot().size == (tablet.w, tablet.h), 'the screen turned back')
    settle(2)
    assert is_up(), 'turning it back took the keyboard away'
    sh(f'am start -W -n {APP}/.DriveActivity')
    until(lambda: not is_up(), 'Settings, without the keyboard')
    settle(1)
    press('back')
    until(is_up, 'the keyboard again, where you were typing')


def keyboard_color_box() -> None:
    """Put the keyboard away with the color box, also when Android notes that it's wanted.

    The app ended while you typed on a split screen, as it does for an update, so nobody could take
    the note back. Another app can leave it behind too.
    """
    typing()
    end()
    opened()
    favorite(3, change=True)
    tap('Any color')
    tap('Hex')
    until(is_up, 'the keyboard')
    fill('0B8043')
    until(lambda: not is_up(), 'the keyboard gone')
    says('Change favorite pen')
    typing()  # and the note is taken back, for the tests after this one
    press('back')
    until(lambda: not is_up(), 'the keyboard gone from the split screen')

"""Have Windows end a program when this one ends, also when this one is stopped from outside.

What a program does at its own end isn't done when it's killed. So a virtual tablet went on for an
hour after its run, with 4 GB of memory and one of the computer's three places for a tablet
(2027.01.01). Windows can hold programs together in a job, which ends all of them as soon as
nobody holds the job open anymore. This program does, and Windows lets go of what a program holds
however it ends.

What they start isn't in it, and has to be given too if it should end. The emulator also starts
netsimd, the network of every virtual tablet on the computer, also of another run's.

Only for Windows. Elsewhere it does nothing: GitHub's computers are gone after the run anyway.
"""

import sys

if sys.platform == 'win32':
    import ctypes
    from ctypes import wintypes

    LIMITS = 9  # JobObjectExtendedLimitInformation
    ENDS_ALL, NOT_ITS_OWN = 0x2000, 0x1000  # KILL_ON_JOB_CLOSE, and SILENT_BREAKAWAY_OK
    MAY = 0x0101  # what a program has to allow to be put in one: PROCESS_SET_QUOTA and _TERMINATE

    class _Limits(ctypes.Structure):
        """JOBOBJECT_EXTENDED_LIMIT_INFORMATION: only its flags are used."""

        _fields_ = (
            ('times', ctypes.c_int64 * 2),
            ('flags', wintypes.DWORD),
            ('sizes', ctypes.c_size_t * 2),
            ('most', wintypes.DWORD),
            ('where', ctypes.c_size_t),
            ('order', wintypes.DWORD * 2),
            ('io', ctypes.c_uint64 * 6),
            ('memory', ctypes.c_size_t * 4),
        )

    _windows = ctypes.WinDLL('kernel32', use_last_error=True)
    _windows.CreateJobObjectW.restype = wintypes.HANDLE
    _windows.CreateJobObjectW.argtypes = (wintypes.LPVOID, wintypes.LPCWSTR)
    _windows.SetInformationJobObject.argtypes = (
        wintypes.HANDLE,
        ctypes.c_int,
        wintypes.LPVOID,
        wintypes.DWORD,
    )
    _windows.OpenProcess.restype = wintypes.HANDLE
    _windows.OpenProcess.argtypes = (wintypes.DWORD, wintypes.BOOL, wintypes.DWORD)
    _windows.AssignProcessToJobObject.argtypes = (wintypes.HANDLE, wintypes.HANDLE)
    _windows.CloseHandle.argtypes = (wintypes.HANDLE,)

    _jobs: list[int] = []  # the one job, never closed by hand: Windows does, when this ends

    def _job() -> int:
        """Return this program's job, made the first time."""
        if not _jobs:
            made = _windows.CreateJobObjectW(None, None)
            how = _Limits(flags=ENDS_ALL | NOT_ITS_OWN)
            if not made or not _windows.SetInformationJobObject(
                made, LIMITS, ctypes.byref(how), ctypes.sizeof(how)
            ):
                raise ctypes.WinError(ctypes.get_last_error())
            _jobs.append(made)
        return _jobs[0]

    def goes_too(process: int) -> None:
        """Have the program with this number end with this one."""
        at = _windows.OpenProcess(MAY, False, process)
        if not at:
            raise ctypes.WinError(ctypes.get_last_error())
        try:
            if not _windows.AssignProcessToJobObject(_job(), at):
                raise ctypes.WinError(ctypes.get_last_error())
        finally:
            _windows.CloseHandle(at)

else:

    def goes_too(process: int) -> None:
        """Do nothing here."""

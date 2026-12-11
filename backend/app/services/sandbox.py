"""Confine the compiler to what a build needs.

A sketch can ask the compiler to read any file (`#include "/path"`, or `.incbin` in inline assembly) and
echo it in errors or embed it in the firmware, including `.env.local` with the server's AI keys. On Linux the
compiler therefore runs under Landlock, which limits its filesystem and network access without root or extra
packages. Elsewhere, source checks reject the obvious forms; they are a weaker safeguard.

This file is also the launcher: `python -I sandbox.py <policy json> <program> [arguments...]` restricts
itself and then becomes the program. It must only use the standard library.
"""
from __future__ import annotations

import ctypes
import json
import os
import re
import stat
import sys

# Landlock system calls share these numbers on every architecture Linux added them to.
CREATE_RULESET, ADD_RULE, RESTRICT_SELF = 444, 445, 446
PR_SET_NO_NEW_PRIVS = 38
EXECUTE, WRITE_FILE, READ_FILE, READ_DIR = 1, 2, 4, 8
REMOVE_AND_MAKE = sum(1 << bit for bit in range(4, 13))
REFER, TRUNCATE, IOCTL_DEV = 1 << 13, 1 << 14, 1 << 15
FILE_RIGHTS = EXECUTE | WRITE_FILE | READ_FILE | TRUNCATE | IOCTL_DEV

SYSTEM_PATHS = ["/usr", "/lib", "/lib32", "/lib64", "/bin", "/sbin", "/etc/ld.so.cache", "/etc/ld.so.conf",
                "/etc/ld.so.conf.d", "/etc/localtime", "/proc", "/sys/devices/system/cpu", "/dev/urandom", "/dev/zero"]
KEPT_VARIABLES = {"PATH", "HOME", "LANG", "LANGUAGE", "LC_ALL", "LC_CTYPE", "TZ", "XDG_CACHE_HOME", "XDG_CONFIG_HOME",
                  "XDG_DATA_HOME", "SYSTEMROOT", "WINDIR", "USERPROFILE", "APPDATA", "LOCALAPPDATA", "TEMP", "TMP",
                  "COMSPEC", "PATHEXT"}


def _libc():
    libc = ctypes.CDLL(None, use_errno=True)
    libc.syscall.restype = ctypes.c_long
    return libc


def landlock_abi() -> int:
    """The kernel's Landlock version, or 0 when it is not available."""
    if sys.platform != "linux":
        return 0
    version = _libc().syscall(ctypes.c_long(CREATE_RULESET), None, ctypes.c_size_t(0), ctypes.c_uint(1))
    return max(0, version)


def mode() -> str:
    """'landlock' when the compiler can be confined here, otherwise 'source-checks'."""
    if os.environ.get("PROJECTCRAFT_COMPILER_SANDBOX", "").strip().lower() == "off":
        return "source-checks"
    return "landlock" if landlock_abi() else "source-checks"


def clean_environment(temp: str) -> dict[str, str]:
    """The compiler's environment: nothing the server was configured with, such as API keys."""
    kept = {name: value for name, value in os.environ.items() if name.upper() in KEPT_VARIABLES or name.startswith("ARDUINO_")}
    kept["TMPDIR"] = temp
    return kept


class _Ruleset(ctypes.Structure):
    _fields_ = [("handled_access_fs", ctypes.c_uint64), ("handled_access_net", ctypes.c_uint64)]


class _PathRule(ctypes.Structure):
    # Landlock's struct is packed. Python 3.14 warns unless a packed Structure names its layout; "ms" is the
    # layout ctypes has always used for _pack_ (12 bytes here), and older versions ignore _layout_.
    _layout_ = "ms"
    _pack_ = 1
    _fields_ = [("allowed_access", ctypes.c_uint64), ("parent_fd", ctypes.c_int32)]


def restrict(read: list[str], write: list[str]) -> None:
    """Irreversibly limit this process and its children to these paths, with no TCP connections."""
    abi = landlock_abi()
    if not abi:
        raise OSError("Landlock is not available")
    libc = _libc()
    everything = EXECUTE | WRITE_FILE | READ_FILE | READ_DIR | REMOVE_AND_MAKE
    everything |= (REFER if abi >= 2 else 0) | (TRUNCATE if abi >= 3 else 0) | (IOCTL_DEV if abi >= 5 else 0)
    attributes = _Ruleset(everything, 3 if abi >= 4 else 0)  # 3: TCP bind and connect, both denied.
    size = ctypes.sizeof(attributes) if abi >= 4 else ctypes.sizeof(ctypes.c_uint64)
    ruleset = libc.syscall(ctypes.c_long(CREATE_RULESET), ctypes.byref(attributes), ctypes.c_size_t(size), ctypes.c_uint(0))
    if ruleset < 0:
        raise OSError(ctypes.get_errno(), "Could not create the compiler sandbox")
    try:
        for paths, rights in ((read, EXECUTE | READ_FILE | READ_DIR), (write, everything)):
            for path in paths:
                try:
                    descriptor = os.open(path, os.O_PATH | os.O_CLOEXEC)
                except OSError:
                    continue  # Absent paths grant nothing.
                try:
                    allowed = rights if stat.S_ISDIR(os.fstat(descriptor).st_mode) else rights & FILE_RIGHTS
                    rule = _PathRule(allowed, descriptor)
                    if libc.syscall(ctypes.c_long(ADD_RULE), ctypes.c_int(ruleset), ctypes.c_int(1), ctypes.byref(rule), ctypes.c_uint(0)):
                        raise OSError(ctypes.get_errno(), f"Could not allow {path}")
                finally:
                    os.close(descriptor)
        if libc.prctl(PR_SET_NO_NEW_PRIVS, 1, 0, 0, 0):
            raise OSError(ctypes.get_errno(), "Could not set no_new_privs")
        if libc.syscall(ctypes.c_long(RESTRICT_SELF), ctypes.c_int(ruleset), ctypes.c_uint(0)):
            raise OSError(ctypes.get_errno(), "Could not apply the compiler sandbox")
    finally:
        os.close(ruleset)


def command(program: str, arguments: list[str], read: list[str], write: list[str]) -> list[str]:
    policy = json.dumps({"read": [*SYSTEM_PATHS, os.path.realpath(program), *read], "write": ["/dev/null", *write]})
    return [sys.executable, "-I", os.path.abspath(__file__), policy, os.path.realpath(program), *arguments]


# ── Fallback for systems without Landlock ─────────────────────────────────────

_ASSEMBLER_FILE = re.compile(r"\.(?:incbin|include)(?=[\s\\\"])")
_DIRECTIVE = re.compile(r"^[ \t]*(?:#|%:)[ \t]*(?:include|include_next|import|embed|pragma[ \t]+GCC[ \t]+dependency)\b[ \t]*(.*)$", re.M)


def unsafe_source(name: str, text: str) -> str | None:
    """Why a file could make the compiler read outside the project, or None."""
    joined = re.sub(r"\\[ \t]*\r?\n", "", text)
    joined = re.sub(r"/\*.*?\*/", " ", joined, flags=re.S)
    if _ASSEMBLER_FILE.search(re.sub(r'"\s*"', "", joined)):  # Adjacent literals are one string to the assembler.
        return f"{name}: assembler file directives (.incbin, .include) are not allowed on this system."
    for match in _DIRECTIVE.finditer(joined):
        target = match.group(1).strip()
        if not target.startswith(("<", '"')):
            return f"{name}: write include paths directly, as <header.h> or \"header.h\"."
        path = target[1:].split(">" if target[0] == "<" else '"')[0].replace("\\", "/")
        if path.startswith("/") or re.match(r"[A-Za-z]:", path) or ".." in path.split("/"):
            return f"{name}: includes must stay inside the project or an installed library."
    return None


if __name__ == "__main__":
    try:
        rules = json.loads(sys.argv[1])
        restrict(rules["read"], rules["write"])
    except Exception as error:  # Never run the compiler unconfined once confinement was chosen.
        print(f"Compiler sandbox could not start: {error}", file=sys.stderr)
        sys.exit(126)
    os.execv(sys.argv[2], sys.argv[2:])

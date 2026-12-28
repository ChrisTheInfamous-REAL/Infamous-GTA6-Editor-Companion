"""UTF-8 standard streams for the backend, whatever the Windows code page.

The app sends JSON options in UTF-8 on standard input. On a Windows set to
a non-UTF-8 code page (Chinese GBK, for example), Python read them with that
code page: a folder name in Chinese could turn into a stray backslash and
stop pairing with "JSONDecodeError: Invalid \\escape" (issue #108).
"""
import sys


def utf8_stdio():
    for stream, errors in ((sys.stdin, "strict"), (sys.stdout, "backslashreplace"), (sys.stderr, "backslashreplace")):
        reconfigure = getattr(stream, "reconfigure", None)
        if reconfigure is None:
            continue
        try:
            reconfigure(encoding="utf-8", errors=errors)
        except (ValueError, OSError):
            # A stream already read from keeps its encoding.
            pass

"""Presses Enter in the topmost window with a title. Without a window manager, no window gets the keyboard by itself."""

import sys
from ctypes import CDLL, CFUNCTYPE, POINTER, byref, c_char_p, c_int, c_uint, c_ulong, c_void_p
from time import sleep

ENTER = 0xFF0D
TO_PARENT = 2

x11, xtest = CDLL("libX11.so.6"), CDLL("libXtst.so.6")
x11.XOpenDisplay.restype = c_void_p
x11.XDefaultRootWindow.argtypes = [c_void_p]
x11.XDefaultRootWindow.restype = c_ulong
x11.XQueryTree.argtypes = [c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_ulong), POINTER(POINTER(c_ulong)), POINTER(c_uint)]
x11.XFetchName.argtypes = [c_void_p, c_ulong, POINTER(c_char_p)]
x11.XSetInputFocus.argtypes = [c_void_p, c_ulong, c_int, c_ulong]
x11.XKeysymToKeycode.argtypes = [c_void_p, c_ulong]
x11.XSync.argtypes = [c_void_p, c_int]
xtest.XTestFakeKeyEvent.argtypes = [c_void_p, c_uint, c_int, c_ulong]

# As in close-window.py.
ignore = CFUNCTYPE(c_int, c_void_p, c_void_p)(lambda display, error: 0)
x11.XSetErrorHandler(ignore)
display = x11.XOpenDisplay(None)
unused, windows, count = c_ulong(), POINTER(c_ulong)(), c_uint()
x11.XQueryTree(display, x11.XDefaultRootWindow(display), byref(unused), byref(unused), byref(windows), byref(count))
found = []
for window in windows[: count.value]:
    name = c_char_p()
    if x11.XFetchName(display, window, byref(name)) and name.value.decode() == sys.argv[1]:
        found.append(window)
if not found:
    raise SystemExit  # It closed a moment ago.
x11.XSetInputFocus(display, found[-1], TO_PARENT, 0)
x11.XSync(display, 0)
sleep(0.3)
key = x11.XKeysymToKeycode(display, ENTER) & 0xFF
for is_down in (1, 0):
    xtest.XTestFakeKeyEvent(display, key, is_down, 0)
x11.XSync(display, 0)

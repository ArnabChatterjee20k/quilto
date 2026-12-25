"""Waits until the window has only text in its middle, as while Quilto starts, before the page shows. A picture from
WebDriver has only the page, so this reads the screen."""

import sys
from ctypes import CDLL, CFUNCTYPE, POINTER, byref, c_char_p, c_int, c_uint, c_ulong, c_void_p
from time import monotonic, sleep

ALL_PLANES = 2**32 - 1
AS_PIXELS = 2
STEP = 3

x11 = CDLL("libX11.so.6")
x11.XOpenDisplay.restype = c_void_p
x11.XDefaultRootWindow.argtypes = [c_void_p]
x11.XDefaultRootWindow.restype = c_ulong
x11.XQueryTree.argtypes = [c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_ulong), POINTER(POINTER(c_ulong)), POINTER(c_uint)]
x11.XFetchName.argtypes = [c_void_p, c_ulong, POINTER(c_char_p)]
x11.XGetGeometry.argtypes = [c_void_p, c_ulong, POINTER(c_ulong)] + [POINTER(c_int)] * 2 + [POINTER(c_uint)] * 4
x11.XGetImage.argtypes = [c_void_p, c_ulong, c_int, c_int, c_uint, c_uint, c_ulong, c_int]
x11.XGetImage.restype = c_void_p
x11.XGetPixel.argtypes = [c_void_p, c_int, c_int]
x11.XGetPixel.restype = c_ulong
x11.XDestroyImage.argtypes = [c_void_p]

# A window can be gone before the next question about it. Without this, the program would end.
ignore = CFUNCTYPE(c_int, c_void_p, c_void_p)(lambda display, error: 0)
x11.XSetErrorHandler(ignore)
display = x11.XOpenDisplay(None)
root = x11.XDefaultRootWindow(display)


def place(window: int) -> list[int]:
    x, y, width, height, unused = c_int(), c_int(), c_uint(), c_uint(), c_uint()
    x11.XGetGeometry(display, window, byref(c_ulong()), byref(x), byref(y), byref(width), byref(height), byref(unused), byref(unused))
    return [x.value, y.value, width.value, height.value]


def has_only_text(window: int) -> bool:
    (x, y, width, height), (_, _, screen_width, screen_height) = place(window), place(root)
    if x < 0 or y < 0 or x + width > screen_width or y + height > screen_height:
        raise SystemExit("The window is larger than the screen.")
    image = x11.XGetImage(display, root, x, y, width, height, ALL_PLANES, AS_PIXELS)
    background = x11.XGetPixel(image, 1, 1)
    drawn = [(i / width, j / height) for j in range(0, height, STEP) for i in range(0, width, STEP) if x11.XGetPixel(image, i, j) != background]
    x11.XDestroyImage(image)
    return len(drawn) > 50 and all(0.3 < i < 0.7 and 0.4 < j < 0.6 for i, j in drawn)


end = monotonic() + float(sys.argv[1])
while monotonic() < end:
    windows, count = POINTER(c_ulong)(), c_uint()
    x11.XQueryTree(display, root, byref(c_ulong()), byref(c_ulong()), byref(windows), byref(count))
    for window in windows[: count.value]:
        name = c_char_p()
        if x11.XFetchName(display, window, byref(name)) and name.value == b"Quilto" and has_only_text(window):
            raise SystemExit
    sleep(0.05)
raise SystemExit("Nothing says that Quilto is starting.")

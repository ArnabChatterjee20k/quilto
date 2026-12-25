"""Closes the topmost window with a title as its close button does. Without a title, prints those of all windows, the topmost
last. Without a window manager, no program that comes with Linux can."""

import sys
from ctypes import CDLL, CFUNCTYPE, POINTER, Structure, Union, byref, c_char_p, c_int, c_long, c_uint, c_ulong, c_void_p

CLIENT_MESSAGE = 33
VIEWABLE = 2


class ClientMessage(Structure):
    _fields_ = [("type", c_int), ("serial", c_ulong), ("send_event", c_int), ("display", c_void_p), ("window", c_ulong),
                ("message_type", c_ulong), ("format", c_int), ("data", c_long * 5)]


class Attributes(Structure):
    _fields_ = [("before", c_int * 6), ("visual", c_void_p), ("root", c_ulong), ("between", c_int * 4), ("planes", c_ulong * 2),
                ("save_under", c_int), ("colors", c_ulong), ("is_installed", c_int), ("map_state", c_int), ("room", c_long * 8)]


class Event(Union):
    _fields_ = [("message", ClientMessage), ("room", c_long * 24)]


x11 = CDLL("libX11.so.6")
x11.XOpenDisplay.restype = c_void_p
x11.XDefaultRootWindow.argtypes = [c_void_p]
x11.XDefaultRootWindow.restype = c_ulong
x11.XQueryTree.argtypes = [c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_ulong), POINTER(POINTER(c_ulong)), POINTER(c_uint)]
x11.XFetchName.argtypes = [c_void_p, c_ulong, POINTER(c_char_p)]
x11.XGetWindowAttributes.argtypes = [c_void_p, c_ulong, POINTER(Attributes)]
x11.XInternAtom.argtypes = [c_void_p, c_char_p, c_int]
x11.XInternAtom.restype = c_ulong
x11.XSendEvent.argtypes = [c_void_p, c_ulong, c_int, c_long, POINTER(Event)]
x11.XCloseDisplay.argtypes = [c_void_p]

# A window can be gone before the next question about it. Without this, the program would end.
ignore = CFUNCTYPE(c_int, c_void_p, c_void_p)(lambda display, error: 0)
x11.XSetErrorHandler(ignore)
display = x11.XOpenDisplay(None)
if not display:
    raise SystemExit("There is no screen.")
unused, windows, count = c_ulong(), POINTER(c_ulong)(), c_uint()
x11.XQueryTree(display, x11.XDefaultRootWindow(display), byref(unused), byref(unused), byref(windows), byref(count))
found = []
for window in windows[: count.value]:
    name, attributes = c_char_p(), Attributes()
    if x11.XFetchName(display, window, byref(name)) and x11.XGetWindowAttributes(display, window, byref(attributes)) and attributes.map_state == VIEWABLE:
        found.append((name.value.decode(), window))
if len(sys.argv) == 1:
    print("\n".join(name for name, _ in found))
    raise SystemExit
topmost = [window for name, window in found if name == sys.argv[1]][-1:]
for window in topmost:
    protocols, delete = (x11.XInternAtom(display, atom, 0) for atom in (b"WM_PROTOCOLS", b"WM_DELETE_WINDOW"))
    event = Event(ClientMessage(CLIENT_MESSAGE, 0, 1, display, window, protocols, 32, (c_long * 5)(delete)))
    x11.XSendEvent(display, window, 0, 0, byref(event))
x11.XCloseDisplay(display)
raise SystemExit(0 if topmost else f"No window is called {sys.argv[1]}")

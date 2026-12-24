"""Closes Quilto's window as its close button does. Without a window manager, no program that comes with Linux can."""

from ctypes import CDLL, POINTER, Structure, Union, byref, c_char_p, c_int, c_long, c_uint, c_ulong, c_void_p

CLIENT_MESSAGE = 33


class ClientMessage(Structure):
    _fields_ = [("type", c_int), ("serial", c_ulong), ("send_event", c_int), ("display", c_void_p), ("window", c_ulong),
                ("message_type", c_ulong), ("format", c_int), ("data", c_long * 5)]


class Event(Union):
    _fields_ = [("message", ClientMessage), ("room", c_long * 24)]


x11 = CDLL("libX11.so.6")
x11.XOpenDisplay.restype = c_void_p
x11.XDefaultRootWindow.argtypes = [c_void_p]
x11.XDefaultRootWindow.restype = c_ulong
x11.XQueryTree.argtypes = [c_void_p, c_ulong, POINTER(c_ulong), POINTER(c_ulong), POINTER(POINTER(c_ulong)), POINTER(c_uint)]
x11.XFetchName.argtypes = [c_void_p, c_ulong, POINTER(c_char_p)]
x11.XInternAtom.argtypes = [c_void_p, c_char_p, c_int]
x11.XInternAtom.restype = c_ulong
x11.XSendEvent.argtypes = [c_void_p, c_ulong, c_int, c_long, POINTER(Event)]
x11.XCloseDisplay.argtypes = [c_void_p]

display = x11.XOpenDisplay(None)
unused, windows, count = c_ulong(), POINTER(c_ulong)(), c_uint()
x11.XQueryTree(display, x11.XDefaultRootWindow(display), byref(unused), byref(unused), byref(windows), byref(count))
closed = 0
for window in windows[: count.value]:
    name = c_char_p()
    if not x11.XFetchName(display, window, byref(name)) or name.value != b"Quilto":
        continue
    protocols, delete = (x11.XInternAtom(display, atom, 0) for atom in (b"WM_PROTOCOLS", b"WM_DELETE_WINDOW"))
    event = Event(ClientMessage(CLIENT_MESSAGE, 0, 1, display, window, protocols, 32, (c_long * 5)(delete)))
    closed += x11.XSendEvent(display, window, 0, 0, byref(event))
x11.XCloseDisplay(display)
raise SystemExit(0 if closed else "Quilto has no window")

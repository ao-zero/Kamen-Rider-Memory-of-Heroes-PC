# SPDX-License-Identifier: GPL-2.0-or-later
"""
Gamepad / Controller Detection Utility
Detects PlayStation (DualShock 3/4, DualSense via Win32 Raw Input HID),
Xbox / XInput controllers, and generic DirectInput USB gamepads.
"""

import ctypes
import sys
from ctypes import wintypes

SONY_VID = 0x054C
SONY_PIDS = {
    0x0268: "PlayStation DualShock 3",
    0x05C4: "PlayStation DualShock 4 (Gen 1)",
    0x09CC: "PlayStation DualShock 4 (Gen 2)",
    0x0BA0: "PlayStation DualShock 4 USB Wireless",
    0x0CE6: "PlayStation DualSense (PS5)",
    0x0DF2: "PlayStation DualSense Edge (PS5)",
}
XBOX_VID = 0x045E
NINTENDO_VID = 0x057E

_XINPUT_DLL = None
_XINPUT_STATE_CLASS = None


class _RAWINPUTDEVICELIST(ctypes.Structure):
    _fields_ = [("hDevice", wintypes.HANDLE), ("dwType", wintypes.DWORD)]


class _RID_DEVICE_INFO_HID(ctypes.Structure):
    _fields_ = [
        ("dwVendorId", wintypes.DWORD),
        ("dwProductId", wintypes.DWORD),
        ("dwVersionNumber", wintypes.DWORD),
        ("usUsagePage", wintypes.USHORT),
        ("usUsage", wintypes.USHORT),
    ]


class _RID_DEVICE_INFO_UNION(ctypes.Union):
    _fields_ = [("hid", _RID_DEVICE_INFO_HID), ("pad", wintypes.BYTE * 24)]


class _RID_DEVICE_INFO(ctypes.Structure):
    _fields_ = [
        ("cbSize", wintypes.DWORD),
        ("dwType", wintypes.DWORD),
        ("u", _RID_DEVICE_INFO_UNION),
    ]


def _get_xinput():
    global _XINPUT_DLL, _XINPUT_STATE_CLASS
    if _XINPUT_DLL is not None:
        return _XINPUT_DLL, _XINPUT_STATE_CLASS
    if sys.platform != "win32":
        return None, None

    class XINPUT_GAMEPAD(ctypes.Structure):
        _fields_ = [
            ("wButtons", ctypes.c_ushort),
            ("bLeftTrigger", ctypes.c_ubyte),
            ("bRightTrigger", ctypes.c_ubyte),
            ("sThumbLX", ctypes.c_short),
            ("sThumbLY", ctypes.c_short),
            ("sThumbRX", ctypes.c_short),
            ("sThumbRY", ctypes.c_short),
        ]

    class XINPUT_STATE(ctypes.Structure):
        _fields_ = [
            ("dwPacketNumber", ctypes.c_uint32),
            ("Gamepad", XINPUT_GAMEPAD),
        ]

    for dll_name in ("xinput1_4.dll", "xinput1_3.dll", "xinput9_1_0.dll"):
        try:
            dll = ctypes.windll.LoadLibrary(dll_name)
            if hasattr(dll, "XInputGetState"):
                _XINPUT_DLL = dll
                _XINPUT_STATE_CLASS = XINPUT_STATE
                return _XINPUT_DLL, _XINPUT_STATE_CLASS
        except Exception:
            continue
    return None, None


def _detect_raw_hid_gamepads() -> list:
    """Detect HID gamepads/joysticks (especially Sony PlayStation USB & Bluetooth)."""
    if sys.platform != "win32":
        return []
    out = []
    seen_vp = set()
    try:
        user32 = ctypes.windll.user32
        user32.GetRawInputDeviceList.argtypes = [ctypes.c_void_p, ctypes.POINTER(wintypes.UINT), wintypes.UINT]
        user32.GetRawInputDeviceList.restype = wintypes.UINT
        user32.GetRawInputDeviceInfoW.argtypes = [wintypes.HANDLE, wintypes.UINT, ctypes.c_void_p, ctypes.POINTER(wintypes.UINT)]
        user32.GetRawInputDeviceInfoW.restype = wintypes.UINT

        num = wintypes.UINT(0)
        cb_elem = ctypes.sizeof(_RAWINPUTDEVICELIST)
        if user32.GetRawInputDeviceList(None, ctypes.byref(num), cb_elem) == 0xFFFFFFFF or num.value == 0:
            return []

        arr = (_RAWINPUTDEVICELIST * num.value)()
        got = user32.GetRawInputDeviceList(ctypes.byref(arr), ctypes.byref(num), cb_elem)
        if got == 0xFFFFFFFF:
            return []

        RIM_TYPEHID = 2
        RIDI_DEVICEINFO = 0x2000000B
        for i in range(got):
            if arr[i].dwType != RIM_TYPEHID:
                continue
            info = _RID_DEVICE_INFO()
            info.cbSize = ctypes.sizeof(_RID_DEVICE_INFO)
            sz = wintypes.UINT(info.cbSize)
            if user32.GetRawInputDeviceInfoW(arr[i].hDevice, RIDI_DEVICEINFO, ctypes.byref(info), ctypes.byref(sz)) == 0xFFFFFFFF:
                continue
            hid = info.u.hid
            # Generic Desktop Page (0x01) + Joystick (0x04) or Gamepad (0x05) or Multi-axis (0x08)
            if hid.usUsagePage != 0x01 or hid.usUsage not in (0x04, 0x05, 0x08):
                continue
            vp = (int(hid.dwVendorId), int(hid.dwProductId))
            if vp in seen_vp:
                continue
            seen_vp.add(vp)
            vid, pid = vp
            if vid == SONY_VID:
                name = SONY_PIDS.get(pid, f"PlayStation Controller (054C:{pid:04X})")
                out.append({"name": name, "type": "ps"})
            elif vid == XBOX_VID:
                out.append({"name": f"Xbox Controller ({vid:04X}:{pid:04X})", "type": "xbox"})
            elif vid == NINTENDO_VID:
                out.append({"name": f"Nintendo Controller ({vid:04X}:{pid:04X})", "type": "generic"})
            else:
                out.append({"name": f"USB/BT Gamepad ({vid:04X}:{pid:04X})", "type": "generic"})
    except Exception:
        pass
    return out


def get_controllers_detailed() -> list:
    """Return list of dicts: [{'name': str, 'type': 'ps'|'xbox'|'generic'}]."""
    if sys.platform != "win32":
        return []

    found = _detect_raw_hid_gamepads()
    has_xbox = any(c["type"] == "xbox" for c in found)
    has_ps = any(c["type"] == "ps" for c in found)
    has_generic = any(c["type"] == "generic" for c in found)

    # Check XInput (catches Xbox controllers, 3rd-party XInput pads & DS4Windows virtual XInput)
    xinput, state_class = _get_xinput()
    if xinput and state_class:
        for idx in range(4):
            try:
                state = state_class()
                if xinput.XInputGetState(idx, ctypes.byref(state)) == 0:
                    # Avoid duplicating DS4Windows virtual XInput when ONLY a Sony HID pad is connected
                    if not has_xbox and (not has_ps or has_generic):
                        found.append({"name": f"Xbox / XInput Controller (Slot {idx + 1})", "type": "xbox"})
                        has_xbox = True
                    elif not has_xbox and idx > 0:
                        found.append({"name": f"XInput Controller (Slot {idx + 1})", "type": "xbox"})
            except Exception:
                pass

    # Fallback: WinMM DirectInput joysticks not caught above
    if not found:
        try:
            winmm = ctypes.windll.winmm
            num_joys = winmm.joyGetNumDevs()
            for i in range(min(num_joys, 8)):
                buf = (ctypes.c_uint32 * 13)()
                buf[0] = 52
                buf[1] = 255
                if winmm.joyGetPosEx(i, ctypes.byref(buf)) == 0:
                    found.append({"name": f"DirectInput Gamepad #{i + 1}", "type": "generic"})
        except Exception:
            pass

    return found


def get_connected_controllers() -> list:
    """Backward-compatible helper returning controller display names."""
    return [c["name"] for c in get_controllers_detailed()]


if __name__ == "__main__":
    print("Detailed Controllers:", get_controllers_detailed())

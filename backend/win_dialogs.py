from __future__ import annotations

import platform
import sys
import threading
from pathlib import Path
from typing import Any

_DPI_AWARENESS_INITIALIZED = False
WINDOWS_DIALOG_CANCELLED = 0x800704C7
COINIT_APARTMENTTHREADED = 0x2
RPC_E_CHANGED_MODE = 0x80010106
CLSCTX_INPROC_SERVER = 0x1
FOS_FORCEFILESYSTEM = 0x40
FOS_ALLOWMULTISELECT = 0x200
SIGDN_FILESYSPATH = 0x80058000


def enable_windows_dpi_awareness(*, force: bool = False) -> None:
    global _DPI_AWARENESS_INITIALIZED
    if _DPI_AWARENESS_INITIALIZED and not force:
        return
    _DPI_AWARENESS_INITIALIZED = True
    if platform.system() != "Windows":
        return
    try:
        import ctypes

        try:
            ctypes.windll.shcore.SetProcessDpiAwareness(2)
            return
        except Exception:  # noqa: BLE001
            pass
        try:
            ctypes.windll.user32.SetProcessDPIAware()
        except Exception:  # noqa: BLE001
            pass
    except Exception:  # noqa: BLE001
        pass


def _signed_hresult(value: int) -> int:
    if value < 0:
        return value
    return value - 0x100000000 if value & 0x80000000 else value


def _hresult_failed(value: int) -> bool:
    return _signed_hresult(value) < 0


def _raise_for_hresult(value: int, message: str) -> None:
    if _hresult_failed(value):
        raise OSError(_signed_hresult(value), message)


def _choose_windows_files_native(title: str, filetypes: list[tuple[str, str]], multiple: bool = True) -> list[str]:
    import ctypes
    import uuid as uuidlib
    from ctypes import wintypes

    class GUID(ctypes.Structure):
        _fields_ = [
            ("Data1", wintypes.DWORD),
            ("Data2", wintypes.WORD),
            ("Data3", wintypes.WORD),
            ("Data4", ctypes.c_ubyte * 8),
        ]

        @classmethod
        def from_string(cls, value: str) -> "GUID":
            parsed = uuidlib.UUID(value)
            return cls(
                parsed.time_low,
                parsed.time_mid,
                parsed.time_hi_version,
                (ctypes.c_ubyte * 8).from_buffer_copy(parsed.bytes[8:]),
            )

    class COMDLG_FILTERSPEC(ctypes.Structure):
        _fields_ = [("pszName", wintypes.LPCWSTR), ("pszSpec", wintypes.LPCWSTR)]

    def method(interface: ctypes.c_void_p, index: int, restype: Any, *argtypes: Any) -> Any:
        prototype = ctypes.WINFUNCTYPE(restype, ctypes.c_void_p, *argtypes)
        vtable = ctypes.cast(interface, ctypes.POINTER(ctypes.POINTER(ctypes.c_void_p))).contents
        return prototype(vtable[index])

    def release(interface: ctypes.c_void_p | None) -> None:
        if interface:
            method(interface, 2, wintypes.ULONG)(interface)

    def get_shell_item_path(item: ctypes.c_void_p) -> str:
        raw_path = ctypes.c_wchar_p()
        try:
            get_display_name = method(item, 5, ctypes.c_long, wintypes.DWORD, ctypes.POINTER(ctypes.c_wchar_p))
            _raise_for_hresult(get_display_name(item, SIGDN_FILESYSPATH, ctypes.byref(raw_path)), "无法读取所选文件路径")
            return str(Path(raw_path.value).resolve())
        finally:
            if raw_path:
                ole32.CoTaskMemFree(raw_path)

    clsid_file_open_dialog = GUID.from_string("DC1C5A9C-E88A-4DDE-A5A1-60F82A20AEF7")
    iid_file_open_dialog = GUID.from_string("D57C7288-D4AD-4768-BE02-9D969532D960")
    ole32 = ctypes.WinDLL("ole32", use_last_error=True)
    ole32.CoInitializeEx.argtypes = [wintypes.LPVOID, wintypes.DWORD]
    ole32.CoInitializeEx.restype = ctypes.c_long
    ole32.CoUninitialize.argtypes = []
    ole32.CoUninitialize.restype = None
    ole32.CoCreateInstance.argtypes = [
        ctypes.POINTER(GUID),
        wintypes.LPVOID,
        wintypes.DWORD,
        ctypes.POINTER(GUID),
        ctypes.POINTER(ctypes.c_void_p),
    ]
    ole32.CoCreateInstance.restype = ctypes.c_long
    ole32.CoTaskMemFree.argtypes = [ctypes.c_void_p]
    ole32.CoTaskMemFree.restype = None
    user32 = ctypes.WinDLL("user32", use_last_error=True)
    user32.GetForegroundWindow.argtypes = []
    user32.GetForegroundWindow.restype = wintypes.HWND

    initialized = False
    dialog = ctypes.c_void_p()
    shell_items = ctypes.c_void_p()
    filters = (COMDLG_FILTERSPEC * len(filetypes))(
        *[COMDLG_FILTERSPEC(name, pattern) for name, pattern in filetypes]
    )
    try:
        hr = ole32.CoInitializeEx(None, COINIT_APARTMENTTHREADED)
        if hr == _signed_hresult(RPC_E_CHANGED_MODE):
            initialized = False
        else:
            _raise_for_hresult(hr, "无法初始化 Windows 文件选择器")
            initialized = True

        _raise_for_hresult(
            ole32.CoCreateInstance(
                ctypes.byref(clsid_file_open_dialog),
                None,
                CLSCTX_INPROC_SERVER,
                ctypes.byref(iid_file_open_dialog),
                ctypes.byref(dialog),
            ),
            "无法创建 Windows 文件选择器",
        )

        set_options = method(dialog, 9, ctypes.c_long, wintypes.DWORD)
        get_options = method(dialog, 10, ctypes.c_long, ctypes.POINTER(wintypes.DWORD))
        set_file_types = method(dialog, 4, ctypes.c_long, wintypes.UINT, ctypes.POINTER(COMDLG_FILTERSPEC))
        set_file_type_index = method(dialog, 5, ctypes.c_long, wintypes.UINT)
        set_title = method(dialog, 17, ctypes.c_long, wintypes.LPCWSTR)
        show = method(dialog, 3, ctypes.c_long, wintypes.HWND)
        get_results = method(dialog, 27, ctypes.c_long, ctypes.POINTER(ctypes.c_void_p))

        options = wintypes.DWORD()
        _raise_for_hresult(get_options(dialog, ctypes.byref(options)), "无法读取文件选择器选项")
        dialog_options = options.value | FOS_FORCEFILESYSTEM
        dialog_options = (dialog_options | FOS_ALLOWMULTISELECT) if multiple else (dialog_options & ~FOS_ALLOWMULTISELECT)
        _raise_for_hresult(set_options(dialog, dialog_options), "无法设置文件选择器选项")
        if filetypes:
            _raise_for_hresult(set_file_types(dialog, len(filetypes), filters), "无法设置文件选择器类型过滤")
            _raise_for_hresult(set_file_type_index(dialog, 1), "无法设置默认文件类型")
        _raise_for_hresult(set_title(dialog, title), "无法设置文件选择器标题")

        hr = show(dialog, user32.GetForegroundWindow())
        if hr == _signed_hresult(WINDOWS_DIALOG_CANCELLED):
            return []
        _raise_for_hresult(hr, "Windows 文件选择器打开失败")

        _raise_for_hresult(get_results(dialog, ctypes.byref(shell_items)), "无法读取所选文件列表")
        get_count = method(shell_items, 7, ctypes.c_long, ctypes.POINTER(wintypes.DWORD))
        get_item_at = method(shell_items, 8, ctypes.c_long, wintypes.DWORD, ctypes.POINTER(ctypes.c_void_p))
        count = wintypes.DWORD()
        _raise_for_hresult(get_count(shell_items, ctypes.byref(count)), "无法读取所选文件数量")
        paths: list[str] = []
        for index in range(count.value):
            item = ctypes.c_void_p()
            try:
                _raise_for_hresult(get_item_at(shell_items, index, ctypes.byref(item)), "无法读取所选文件")
                paths.append(get_shell_item_path(item))
            finally:
                release(item)
        return paths
    finally:
        release(shell_items)
        release(dialog)
        if initialized:
            ole32.CoUninitialize()


def _choose_tk_files(title: str, filetypes: list[tuple[str, str]], multiple: bool = True) -> list[str]:
    result: list[str] = []
    dialog_error: list[BaseException] = []

    def run_dialog() -> None:
        enable_windows_dpi_awareness()
        import tkinter as tk
        from tkinter import filedialog

        root: tk.Tk | None = None
        try:
            root = tk.Tk()
            root.withdraw()
            root.attributes("-topmost", True)
            root.lift()
            root.update_idletasks()
            root.update()
            if multiple:
                files = filedialog.askopenfilenames(parent=root, title=title, filetypes=filetypes)
            else:
                selected = filedialog.askopenfilename(parent=root, title=title, filetypes=filetypes)
                files = (selected,) if selected else ()
            result.extend(str(Path(file).resolve()) for file in files)
        except BaseException as exc:  # noqa: BLE001
            dialog_error.append(exc)
        finally:
            if root is not None:
                root.destroy()

    thread = threading.Thread(target=run_dialog)
    thread.start()
    thread.join()
    if dialog_error:
        raise dialog_error[0]
    return result


def choose_local_files(title: str, filetypes: list[tuple[str, str]], multiple: bool = True) -> list[str]:
    if platform.system() == "Windows":
        enable_windows_dpi_awareness()
        try:
            if multiple:
                return _choose_windows_files_native(title, filetypes)
            return _choose_windows_files_native(title, filetypes, multiple=False)
        except Exception as exc:  # noqa: BLE001
            print(f"Windows 原生文件选择器不可用，回退到 Tk：{exc}", file=sys.stderr, flush=True)
    if multiple:
        return _choose_tk_files(title, filetypes)
    return _choose_tk_files(title, filetypes, multiple=False)

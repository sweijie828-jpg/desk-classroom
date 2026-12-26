"""Windowed launcher for Windows. The CLI entry is server.py --open."""
import ctypes
from pathlib import Path
import sys

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))

if __name__ == '__main__':
    try:
        from server import run
        run()
    except Exception as exc:
        if sys.platform == 'win32':
            ctypes.windll.user32.MessageBoxW(None, '启动未完成。请确认目录可写，使用 Python 3.10 或更高版本。\n' + str(exc)[:180], '桌面课堂', 0x10)
        else:
            raise

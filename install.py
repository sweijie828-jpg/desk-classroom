"""Optional offline installer. Copies a fixed set of files into a new directory only."""
import argparse
from pathlib import Path
import sys


ROOT = Path(__file__).resolve().parent
FILES = (
    '.gitignore',
    'LICENSE',
    'README.md',
    'CODEX.md',
    'install.py',
    '打开桌面课堂.pyw',
    'contract.py',
    'room.py',
    'server.py',
    'teach.py',
    'web/index.html',
    'web/classroom.css',
    'web/adaptive.css',
    'web/classroom.js',
    'web/camera.js',
    'web/whiteboard.js',
    'web/notation.js',
    'web/ui.js',
    'web/assets/book.svg',
    'web/assets/desk.svg',
    'tests/test_core.py',
)


def inspect(folder):
    if sys.version_info < (3, 10):
        raise ValueError('请使用 Python 3.10 或更高版本。')
    files = {}
    for name in FILES:
        src = folder / name
        if not src.is_file() or src.resolve() != src:
            raise ValueError(f'缺少普通文件或发现重定向路径 {name}')
        raw = src.read_bytes()
        source = raw.decode('utf-8')
        if not source.strip():
            raise ValueError(f'文件内容为空 {name}')
        if src.suffix in ('.py', '.pyw'):
            compile(source, name, 'exec')
        files[name] = raw
    return files


def install(files, target):
    # The caller selects a new private location. Never update an existing copy.
    if not target.name or target.name in ('.', '..'):
        raise ValueError('请指定尚不存在的新文件夹。')
    dest = target.parent.resolve(strict=True) / target.name
    try:
        dest.mkdir(mode=0o700)
    except FileExistsError:
        raise ValueError('目标已存在。不会覆盖，请换一个新目录。') from None
    for name in FILES:
        file = dest / name
        file.parent.mkdir(parents=True, exist_ok=True, mode=0o700)
        with file.open('xb') as handle:
            handle.write(files[name])
    if inspect(dest) != {name: files[name] for name in FILES}:
        raise ValueError('复制后核对未通过。请保留原文件并检查新目录。')
    return dest


def main():
    parser = argparse.ArgumentParser(description='桌面课堂 · 离线检查和安装')
    choice = parser.add_mutually_exclusive_group(required=True)
    choice.add_argument('--check', action='store_true', help='检查 Python 版本、清单和 Python 语法')
    choice.add_argument('--to', type=Path, help='在已有父目录下创建一个新的安装目录')
    args = parser.parse_args()
    try:
        files = inspect(ROOT)
        if args.check:
            print(f'已通过检查。Python {sys.version.split()[0]}，共 {len(files)} 个发布文件。')
            return 0
        dest = install(files, args.to)
        print(f'已复制并核对 {len(files)} 个文件。打开 {dest / "打开桌面课堂.pyw"} 即可启动。')
        return 0
    except (OSError, SyntaxError, ValueError) as exc:
        print(f'操作未完成。{exc}', file=sys.stderr)
        return 1


if __name__ == '__main__':
    raise SystemExit(main())

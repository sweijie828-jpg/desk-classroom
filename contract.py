"""Public command contract for a running Desk Classroom. Uses only the standard library."""
from __future__ import annotations

import math
from pathlib import Path

BASE = Path(__file__).resolve().parent
PORT = 18793
APP = 'desk-classroom/v1'
HOST = '127.0.0.1'

SIMPLE = ('status', 'board', 'new', 'clear', 'undo', 'redo', 'prev', 'next', 'look')
TEXT = {'text', 'x', 'y', 'size', 'center', 'hand', 'color'}
FIELDS = {
    **{name: set() for name in SIMPLE},
    'write': TEXT | {'replace'},
    'add': TEXT,
    'page': {'value'},
    'focus': {'target'},
    'mark': {'shape', 'points', 'color', 'width'},
}
COLORS = ('ink', 'blue', 'red', 'green', 'amber')
SHAPES = ('circle', 'line', 'arrow', 'box', 'highlighter')
FOCUS = ('board', 'camera', 'split')


def runtime(port):
    if type(port) is not int or not 1024 <= port <= 65535:
        raise ValueError('请选择 1024 到 65535 之间的本机端口。')
    return BASE / '.session' / str(port)


def fail(code, message):
    return {'ok': False, 'code': code, 'error': message}


def number(value, low, high):
    return type(value) in (int, float) and low <= value <= high and math.isfinite(value)


def validate(cmd):
    """Reject unknown fields and malformed values before the window sees anything."""
    if not isinstance(cmd, dict) or not isinstance(cmd.get('action'), str):
        raise ValueError('缺少 action。')
    action = cmd['action']
    if action not in FIELDS:
        raise ValueError('本机白板不支持这条指令。')
    if cmd.keys() - FIELDS[action] - {'action'}:
        raise ValueError('指令包含不支持的字段。')
    for k in ('hand', 'center', 'replace'):
        if k in cmd and type(cmd[k]) is not bool:
            raise ValueError(f'{k} 必须是布尔值。')
    for k, lo, hi in [('size', 24, 122), ('width', 2, 20), ('x', 20, 915), ('y', 35, 650)]:
        if k in cmd and not number(cmd[k], lo, hi):
            raise ValueError(f'{k} 必须在 {lo} 和 {hi} 之间。')
    if cmd.get('color', 'ink') not in COLORS:
        raise ValueError('颜色可选 ink、blue、red、green、amber。')
    if action in ('write', 'add'):
        value = cmd.get('text')
        if not isinstance(value, str) or not value.strip() or len(value.encode('utf-16-le')) > 1300:
            raise ValueError('请输入 1 到 650 个 UTF-16 单元的文字。')
    if action == 'mark':
        if cmd.get('shape') not in SHAPES:
            raise ValueError('请选择支持的标记类型。')
        pts = cmd.get('points')
        if not isinstance(pts, list) or len(pts) != 4 or not all(
            number(v, 0, limit) for v, limit in zip(pts, (1000, 675, 1000, 675))
        ):
            raise ValueError('请在 1000 × 675 画布内提供四个坐标。')
    if action == 'page' and (type(cmd.get('value')) is not int or not 1 <= cmd['value'] <= 48):
        raise ValueError('页号应为 1 至 48 的整数。')
    if action == 'focus' and cmd.get('target') not in FOCUS:
        raise ValueError('视图可选 board、camera、split。')
    return cmd

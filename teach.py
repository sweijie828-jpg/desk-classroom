"""Command line for a local Codex session. No remote endpoints, background capture or API keys."""
from __future__ import annotations
import argparse
import http.client
import json
import sys

from contract import APP, COLORS, FOCUS, HOST, PORT, SHAPES, fail, runtime, validate


def request(cmd, port=PORT):
    validate(cmd)
    try:
        info = json.loads((runtime(port) / 'connection.json').read_text('utf-8'))
    except (ValueError, OSError):
        return fail('offline', '请先打开桌面课堂。')
    if not isinstance(info, dict) or info.get('app') != APP or info.get('port') != port or not isinstance(info.get('secret'), str):
        return fail('offline', '连接信息不匹配。请重新打开桌面课堂。')
    body = json.dumps(cmd, ensure_ascii=False, allow_nan=False).encode('utf-8')
    conn = http.client.HTTPConnection(HOST, port, timeout=2)
    try:
        try:
            conn.connect()
        except (TimeoutError, PermissionError):
            return fail('unreachable', '请检查教室是否打开，当前终端是否获准访问本机回环地址。')
        except ConnectionRefusedError:
            return fail('offline', '本机教室没有启动。')
        conn.sock.settimeout(12)
        conn.request('POST', '/v1/command', body, {
            'Authorization': 'Bearer ' + info['secret'], 'Content-Type': 'application/json'})
        resp = conn.getresponse()
        result = json.loads(resp.read().decode('utf-8'))
        if not isinstance(result, dict) or not isinstance(result.get('ok'), bool):
            return fail('unknown', '无法核对结果。请查看当前白板。')
        return result
    except (OSError, ValueError, http.client.HTTPException):
        return fail('unknown', '未收到有效的显示确认。请先检查 status，避免重复写入。')
    finally:
        conn.close()


def parser():
    ap = argparse.ArgumentParser(description='桌面课堂 · 本机 Codex 接口', allow_abbrev=False)
    ap.add_argument('--port', type=int, default=PORT)
    commands = ap.add_subparsers(dest='action', required=True)
    for name, helptext in {
        'status': '查询授权与当前白板状态', 'new': '新建空白页', 'board': '显示白板',
        'undo': '撤销', 'redo': '重做', 'prev': '上一页', 'next': '下一页',
        'clear': '清空本页，可撤销', 'look': '在本次取图授权范围内请求一张桌面图',
        'json': '从标准输入读取一条 JSON 指令'
    }.items():
        commands.add_parser(name, help=helptext)
    for name, helptext in [('write', '在空白页写入，已有内容自动换页'), ('add', '续写')]:
        op = commands.add_parser(name, help=helptext)
        op.add_argument('text')
        op.add_argument('--color', choices=COLORS)
        for key in ('x', 'y', 'size'):
            op.add_argument('--' + key, type=float)
        for key in ('hand', 'center'):
            op.add_argument('--' + key, action='store_true')
        if name == 'write':
            op.add_argument('--replace', action='store_true', help='替换本页，可撤销')
    op = commands.add_parser('mark', help='标记一段或一个区域')
    op.add_argument('shape', choices=SHAPES)
    op.add_argument('points', type=float, nargs=4)
    op.add_argument('--width', type=float)
    op.add_argument('--color', choices=COLORS)
    commands.add_parser('page', help='跳转已有页').add_argument('value', type=int)
    commands.add_parser('focus', help='切换视图，不会开启摄像头').add_argument('target', choices=FOCUS)
    return ap


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    try:
        args = {k: v for k, v in vars(parser().parse_args()).items() if v is not None}
        port = args.pop('port')
        if args['action'] == 'json':
            content = sys.stdin.buffer.read(16385)
            if len(content) > 16384:
                raise ValueError('指令超过 16 KiB。')
            args = json.loads(content.decode('utf-8-sig'))
        result = request(args, port)
    except (ValueError, TypeError, RecursionError, OSError) as exc:
        result = fail('invalid', str(exc)[:120])
    print(json.dumps(result, ensure_ascii=False, separators=(',', ':')))
    return 0 if result['ok'] else 1


if __name__ == '__main__':
    raise SystemExit(main())

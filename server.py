"""Local Desk Classroom. Run python -B server.py --open. Not a public web server."""
from __future__ import annotations

import argparse
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
import socket
import sys
import time
import webbrowser

from contract import APP, BASE, HOST, PORT, fail, runtime, validate
from room import Room

WEB = BASE / 'web'
ASSETS = ('index.html', 'classroom.css', 'adaptive.css', 'ui.js', 'classroom.js',
          'whiteboard.js', 'camera.js', 'notation.js', 'assets/book.svg', 'assets/desk.svg')
MIME = {'.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml'}


def asset(name):
    if name not in ASSETS:
        raise ValueError('Not a UI asset')
    p = WEB / name
    if p.resolve() != p or not p.is_file():
        raise ValueError(f'缺少界面文件 {name}')
    return p


def is_open(port):
    c = HTTPConnection(HOST, port, timeout=1.3)
    try:
        c.request('GET', '/ping')
        reply = c.getresponse()
        info = json.loads(reply.read(256))
        if reply.status != 200 or info.get('app') != APP or not info.get('instance'):
            return False
        # Compare public instance IDs, without requesting board contents or sending credentials.
        marker = json.loads((runtime(port) / 'connection.json').read_text('utf-8'))
        return marker.get('app') == APP and marker.get('instance') == info['instance']
    except (OSError, HTTPException, ValueError, AttributeError):
        return False
    finally:
        c.close()


def open_window(port):
    webbrowser.open(f'http://{HOST}:{port}/', new=2)


class LocalServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False
    request_queue_size = 20

    def server_bind(self):
        if hasattr(socket, 'SO_EXCLUSIVEADDRUSE'):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def handle_error(self, request, client_address):
        # Browser page closes and cancelled polls should not log classroom data.
        pass


class Handler(BaseHTTPRequestHandler):
    server_version = 'DeskClassroom'
    sys_version = ''
    timeout = 16

    def log_message(self, *args):
        pass

    def send_data(self, status, body, mime='application/json; charset=utf-8'):
        self.send_response(status)
        self.send_header('Content-Type', mime)
        self.send_header('Content-Length', str(len(body)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Permissions-Policy', 'camera=(self), microphone=(), display-capture=(), geolocation=()')
        self.send_header('Content-Security-Policy',
                         "default-src 'self'; script-src 'self'; connect-src 'self'; "
                         "img-src 'self' blob:; media-src 'self' blob:; style-src 'self' 'unsafe-inline'; "
                         "object-src 'none'; frame-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'")
        self.end_headers()
        self.wfile.write(body)

    def reply(self, data, status=200):
        self.send_data(status, json.dumps(data, ensure_ascii=False, allow_nan=False).encode('utf-8'))

    def valid_host(self):
        return self.headers.get_all('Host') == [self.server.host]

    def do_GET(self):
        if not self.valid_host() or self.headers.get('Sec-Fetch-Site', 'none') not in ('none', 'same-origin'):
            return self.reply(fail('forbidden', '仅允许本机访问。'), 403)
        if self.path == '/ping':
            return self.reply({'app': APP, 'instance': self.server.room.instance})
        name = 'index.html' if self.path == '/' else self.path[1:]
        try:
            p = asset(name)
            body = p.read_bytes()
        except (ValueError, OSError):
            return self.reply(fail('not_found', '没有这个页面。'), 404)
        self.send_data(200, body, MIME[p.suffix] + '; charset=utf-8')

    def do_POST(self):
        room = self.server.room
        if not self.valid_host():
            return self.reply(fail('forbidden', '请求来源无效。'), 403)
        if self.path == '/v1/command':
            auth = self.headers.get('Authorization', '').encode()
            if ('Origin' in self.headers or 'Sec-Fetch-Site' in self.headers or
                    not secrets.compare_digest(auth, ('Bearer ' + room.secret).encode())):
                return self.reply(fail('forbidden', '请通过本机 teach.py 调用。'), 403)
            cap = 16 * 1024
        elif self.path == '/ui':
            if (self.headers.get_all('Origin') != ['http://' + self.server.host] or
                    self.headers.get('Sec-Fetch-Site', 'same-origin') != 'same-origin' or
                    self.headers.get('X-Classroom-UI') != '1'):
                return self.reply(fail('forbidden', '窗口来源无效。'), 403)
            cap = 5_600_000
        else:
            return self.reply(fail('not_found', '未知请求。'), 404)
        if self.headers.get_content_type() != 'application/json' or 'Transfer-Encoding' in self.headers:
            return self.reply(fail('content_type', '需要 JSON 请求体。'), 415)
        try:
            n = int(self.headers.get('Content-Length', ''))
            if not 1 <= n <= cap:
                return self.reply(fail('size', '请求长度不符。'), 413)
            payload = json.loads(self.rfile.read(n).decode('utf-8'))
            if not isinstance(payload, dict):
                raise ValueError('需要一个 JSON 对象。')
            if self.path == '/v1/command':
                result = room.call(validate(payload))
            else:
                result = room.window(payload)
            self.reply(result)
        except (UnicodeError, json.JSONDecodeError, TypeError, RecursionError):
            self.reply(fail('invalid', '需要有效的 UTF-8 JSON 对象。'), 400)
        except ValueError as exc:
            self.reply(fail('invalid', str(exc)[:120]), 400)


def run(port=PORT, launch=True, idle=75):
    runtime(port)
    for name in ASSETS:
        asset(name)
    try:
        http = LocalServer((HOST, port), Handler)
    except OSError:
        if is_open(port):
            if launch:
                open_window(port)
            return
        raise RuntimeError(f'本机端口 {port} 不可用。请指定其他端口。') from None
    with http:
        room = Room(port)
        http.host = f'{HOST}:{port}'
        http.room = room
        http.timeout = .4
        room.publish()
        try:
            if sys.stdout:
                print(f'桌面课堂  http://{http.host}/', flush=True)
            if launch:
                open_window(port)
            while not idle or time.monotonic() - room.last_seen < idle:
                http.handle_request()
                room.tick()
        except KeyboardInterrupt:
            pass
        finally:
            room.close()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='桌面课堂 · 仅限本机')
    parser.add_argument('--port', type=int, default=PORT)
    parser.add_argument('--idle', type=int, default=75, help='最后一次窗口心跳后的退出秒数，0 为不自动退出')
    parser.add_argument('--open', action='store_true', help='使用本机默认浏览器打开界面')
    args = parser.parse_args()
    if args.idle < 0:
        parser.error('--idle 不能小于 0')
    run(args.port, args.open, args.idle)

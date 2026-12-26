"""One local controller and one consenting window. No accounts, network services or storage backends."""
from __future__ import annotations

import base64
import binascii
import json
import os
import re
import secrets
import threading
import time

from contract import APP, BASE, fail, runtime

clock = time.monotonic
FRAME_SECONDS = 90
CALL_SECONDS = 8
LEASE_SECONDS = 40


class Room:
    """One in-flight call. Acknowledgements are tied to a grant and a per-command ID."""

    def __init__(self, port):
        self.port = port
        self.path = runtime(port)
        self.marker = self.path / 'connection.json'
        self.instance = secrets.token_hex(12)
        self.secret = secrets.token_urlsafe(38)
        self.owner = None
        self.owner_seen = 0
        self.last_seen = clock()
        self.cv = threading.Condition()
        self.pending = None
        self.frames = {}
        self.generation = 0

    def publish(self):
        for folder in (self.path.parent, self.path):
            folder.mkdir(mode=0o700, exist_ok=True)
            if folder.resolve() != folder or folder.is_symlink():
                raise ValueError('临时目录不能指向其他位置。')
        data = {'app': APP, 'port': self.port, 'instance': self.instance, 'secret': self.secret}
        tmp = self.path / ('start-' + secrets.token_hex(8))
        with os.fdopen(os.open(tmp, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'w') as f:
            json.dump(data, f)
        tmp.replace(self.marker)

    def close(self):
        with self.cv:
            self._release()
            try:
                obj = json.loads(self.marker.read_text('utf-8'))
                if obj.get('secret') == self.secret:
                    self.marker.unlink()
            except (AttributeError, OSError, ValueError):
                pass

    def _release(self):
        self.owner = None
        self._revoke()
        self.pending = None
        self.cv.notify_all()

    def _revoke(self):
        self.generation += 1
        self._expire(all_frames=True)

    def _expire(self, all_frames=False):
        for p, (until, identity) in list(self.frames.items()):
            if not all_frames and until > clock():
                continue
            try:
                stat = p.stat()
                same = (stat.st_ino, stat.st_size, stat.st_mtime_ns) == identity
                if same and not p.is_symlink() and p.resolve().parent == self.path:
                    p.unlink()
            except FileNotFoundError:
                pass
            except OSError:
                self.frames[p] = (0, identity)
                continue
            self.frames.pop(p, None)

    def tick(self):
        with self.cv:
            if self.owner and clock() - self.owner_seen > LEASE_SECONDS:
                self._release()
            self._expire()

    def _image(self, reply):
        try:
            prefix, data = reply.pop('image').split(',', 1)
            if prefix != 'data:image/jpeg;base64':
                raise ValueError
            pixels = base64.b64decode(data, validate=True)
            if not pixels.startswith(b'\xff\xd8') or not pixels.endswith(b'\xff\xd9') or len(pixels) > 4_000_000:
                raise ValueError
            if self.path.resolve() != self.path:
                raise ValueError
            # Keep a single short-lived image, always in the per-port runtime directory.
            self._expire(all_frames=True)
            p = self.path / ('frame-' + secrets.token_hex(15) + '.jpg')
            with os.fdopen(os.open(p, os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, 'O_BINARY', 0), 0o600), 'wb') as f:
                f.write(pixels)
            stat = p.stat()
            self.frames[p] = (clock() + FRAME_SECONDS, (stat.st_ino, stat.st_size, stat.st_mtime_ns))
            return dict(ok=True, framePath=str(p), expiresIn=FRAME_SECONDS,
                        **{k: reply.get(k) for k in ('width', 'height', 'frozen', 'cropped')})
        except (OSError, binascii.Error, TypeError, KeyError, ValueError, AttributeError):
            return fail('capture_error', '临时图片不可用，请确认设备、画面和本机写入权限。')

    def call(self, cmd):
        with self.cv:
            self.tick()
            if not self.owner:
                if cmd['action'] == 'status':
                    return {'ok': True, 'enabled': False, 'app': APP}
                return fail('disabled', '请在桌面课堂顶部打开 Codex 接口，允许本次连接。')
            if self.pending:
                return fail('busy', '正在处理另一条指令，请稍后再试。')
            item = {'id': secrets.token_hex(12), 'cmd': cmd, 'claimed': False,
                    'result': None, 'generation': self.generation}
            self.pending = item
            self.cv.notify_all()
            try:
                self.cv.wait_for(lambda: self.pending is not item or item['result'] is not None, CALL_SECONDS)
                if self.pending is not item:
                    return fail('closed', '本次控制已结束。')
                reply = item['result']
                if reply is None:
                    return fail('timeout', '没有收到界面确认，先核对 status，不要直接重复写入。')
                if cmd['action'] == 'look' and reply.get('ok'):
                    if item['generation'] != self.generation:
                        return fail('revoked', '取图授权已撤销。')
                    return self._image(reply)
                reply.pop('image', None)
                return reply
            finally:
                if self.pending is item:
                    self.pending = None
                    self.cv.notify_all()

    def window(self, packet):
        event = packet.get('event')
        key = packet.get('key', '')
        with self.cv:
            self.tick()
            if event == 'ping':
                self.last_seen = clock()
                return {'ok': True, 'app': APP}
            if not isinstance(key, str) or not re.fullmatch(r'[0-9a-f-]{36}', key):
                return fail('invalid', '无效的窗口标记。')
            if event == 'enable':
                if self.owner and self.owner != key:
                    return fail('occupied', '另一个窗口正在使用接口，请先在那个窗口关闭接口。')
                self.owner = key
                self.owner_seen = self.last_seen = clock()
                return {'ok': True, 'port': self.port, 'tool': str(BASE / 'teach.py')}
            if key != self.owner:
                return fail('closed', '连接已失效，请手动重新启用。')
            self.owner_seen = self.last_seen = clock()
            if event == 'disable':
                self._release()
            elif event == 'revoke':
                self._revoke()
            elif event == 'poll':
                self.cv.wait_for(lambda: self.owner != key or (self.pending and not self.pending['claimed']), 9)
                if key != self.owner:
                    return fail('closed', '本次连接已结束。')
                if self.pending and not self.pending['claimed']:
                    self.pending['claimed'] = True
                    return {'ok': True, 'id': self.pending['id'], 'cmd': self.pending['cmd']}
            elif event == 'done':
                item = self.pending
                result = packet.get('result')
                if (item and item['claimed'] and item['result'] is None and
                        item['id'] == packet.get('id') and isinstance(result, dict) and
                        type(result.get('ok')) is bool):
                    item['result'] = result
                    self.cv.notify_all()
            else:
                return fail('invalid', '未知的窗口操作。')
            return {'ok': True}

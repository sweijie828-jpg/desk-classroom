"""Run from the project root with python -B -X utf8 -m unittest discover -s tests -v."""
import base64
from concurrent.futures import ThreadPoolExecutor
from http.client import HTTPConnection
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import threading
import unittest
from unittest.mock import patch
from uuid import uuid4

from contract import APP, FIELDS, HOST, SIMPLE, runtime, validate
from room import Room, FRAME_SECONDS, LEASE_SECONDS
from server import ASSETS, Handler, LocalServer, asset, is_open
import teach


class Commands(unittest.TestCase):
    def test_complete_vocabulary(self):
        examples = [{'action': action} for action in SIMPLE] + [
            {'action': 'write', 'text': 'A + B', 'center': True, 'replace': False},
            {'action': 'add', 'text': '下一步', 'hand': True, 'size': 48, 'x': 20, 'y': 120},
            {'action': 'page', 'value': 1},
            {'action': 'focus', 'target': 'split'},
            {'action': 'mark', 'shape': 'arrow', 'points': [0, 0, 1000, 675], 'color': 'red'},
        ]
        self.assertEqual(set(FIELDS), {c['action'] for c in examples})
        for c in examples:
            self.assertEqual(validate(c), c)

    def test_strict_inputs(self):
        for bad in [
            None, [], {}, {'action': 'enable'}, {'action': 'start_camera'},
            {'action': 'look', 'path': 'custom.jpg'}, {'action': 'status', 'extra': None},
            {'action': 'write', 'text': ' '}, {'action': 'add', 'text': 'a' * 651},
            {'action': 'add', 'text': 'x', 'size': float('nan')},
            {'action': 'write', 'text': 'x', 'center': 1},
            {'action': 'page', 'value': True}, {'action': 'page', 'value': 49},
            {'action': 'mark', 'shape': 'line', 'points': [1, 2, 3, 676]},
            {'action': 'focus', 'target': 'other'},
        ]:
            with self.subTest(command=bad), self.assertRaises(ValueError):
                validate(bad)
        for port in (True, 1, 65536, '8000'):
            with self.assertRaises(ValueError):
                runtime(port)


class Isolated(unittest.TestCase):
    def setUp(self):
        tmp = TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.path = Path(tmp.name).resolve()
        for name in ('room.runtime', 'teach.runtime', 'server.runtime'):
            mock = patch(name, lambda port: self.path / '.session' / str(port))
            mock.start()
            self.addCleanup(mock.stop)
        self.srv = LocalServer((HOST, 0), Handler)
        self.addCleanup(self.srv.server_close)
        self.port = self.srv.server_port
        self.room = Room(self.port)
        self.room.publish()
        self.addCleanup(self.room.close)
        self.key = str(uuid4())

    def ui(self, event, **kwargs):
        return self.room.window({'event': event, 'key': self.key, **kwargs})


class Lifecycle(Isolated):
    def test_default_off(self):
        self.assertEqual(self.room.call({'action': 'status'}), {'ok': True, 'enabled': False, 'app': APP})
        for action in ('look', 'new'):
            self.assertEqual(self.room.call({'action': action})['code'], 'disabled')

    def test_single_window(self):
        self.assertTrue(self.ui('enable')['ok'])
        self.assertEqual(self.ui('enable', key=str(uuid4()))['code'], 'occupied')
        self.assertEqual(self.ui('disable', key=str(uuid4()))['code'], 'closed')
        self.assertTrue(self.ui('disable')['ok'])
        self.assertEqual(self.ui('poll')['code'], 'closed')

    def test_confirm_once(self):
        self.ui('enable')
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(self.room.call, {'action': 'new'})
            msg = self.ui('poll')
            self.assertEqual(msg['cmd'], {'action': 'new'})
            self.assertEqual(self.room.call({'action': 'status'})['code'], 'busy')
            self.ui('done', id='unrelated', result={'ok': False})
            self.ui('done', id=msg['id'], result={'ok': 'not a boolean'})
            self.assertFalse(future.done())
            self.ui('done', id=msg['id'], result={'ok': True, 'image': 'unused'})
            self.assertEqual(future.result(timeout=2), {'ok': True})
        self.assertIsNone(self.room.pending)

    def test_revoke_in_flight(self):
        self.ui('enable')
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(self.room.call, {'action': 'look'})
            msg = self.ui('poll')
            self.ui('revoke')
            self.ui('done', id=msg['id'], result={'ok': True})
            self.assertEqual(future.result(timeout=2)['code'], 'revoked')

    def test_stop_during_command(self):
        self.ui('enable')
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(self.room.call, {'action': 'new'})
            self.ui('poll')
            self.ui('disable')
            self.assertEqual(future.result(timeout=2)['code'], 'closed')

    def test_lost_window(self):
        self.ui('enable')
        with patch('room.CALL_SECONDS', 0.02):
            self.assertEqual(self.room.call({'action': 'undo'})['code'], 'timeout')
        self.assertIsNone(self.room.pending)
        with patch('room.clock', return_value=self.room.owner_seen + LEASE_SECONDS + 1):
            self.room.tick()
        self.assertIsNone(self.room.owner)

    def frame(self):
        # An inert byte fixture, no devices or stored media.
        sample = base64.b64encode(b'\xff\xd8test\xff\xd9').decode()
        result = {'ok': True, 'width': 2, 'height': 1, 'cropped': False, 'frozen': False,
                  'image': 'data:image/jpeg;base64,' + sample}
        with ThreadPoolExecutor(1) as pool:
            future = pool.submit(self.room.call, {'action': 'look'})
            msg = self.ui('poll')
            self.ui('done', id=msg['id'], result=result)
            ret = future.result(timeout=2)
        self.assertEqual(ret['expiresIn'], FRAME_SECONDS)
        self.assertNotIn('image', ret)
        p = Path(ret['framePath'])
        self.assertEqual(p.parent, self.room.path)
        self.assertTrue(p.is_file())
        return p

    def test_next_image_and_expiry(self):
        self.ui('enable')
        with patch('room.clock', return_value=500):
            first = self.frame()
            last = self.frame()
        self.assertFalse(first.exists())
        with patch('room.clock', return_value=501 + FRAME_SECONDS):
            self.room.owner_seen = 501 + FRAME_SECONDS
            self.room.tick()
        self.assertFalse(last.exists())

    def test_revoke_disable_and_close(self):
        self.ui('enable')
        for event in ('revoke', 'disable'):
            image = self.frame()
            self.ui(event)
            self.assertFalse(image.exists())
        self.ui('enable')
        image = self.frame()
        self.room.close()
        self.assertFalse(image.exists())
        self.assertFalse(self.room.marker.exists())
        self.assertEqual(teach.request({'action': 'status'}, self.port)['code'], 'offline')

    def test_invalid_frame(self):
        data = self.room._image({'image': 'data:text/plain;base64,YQ=='})
        self.assertEqual(data['code'], 'capture_error')
        self.assertEqual(list(self.room.path.glob('*.jpg')), [])


class LocalHTTP(Isolated):
    def setUp(self):
        super().setUp()
        self.srv.room = self.room
        self.srv.host = f'{HOST}:{self.port}'
        thread = threading.Thread(target=self.srv.serve_forever, args=(.025,), daemon=True)
        thread.start()
        self.addCleanup(thread.join, 2)
        self.addCleanup(self.srv.shutdown)

    def send(self, path, obj=None, **headers):
        conn = HTTPConnection(HOST, self.port, timeout=3)
        try:
            if obj is None:
                conn.request('GET', path, headers=headers)
            else:
                conn.request('POST', path, json.dumps(obj), {'Content-Type': 'application/json', **headers})
            reply = conn.getresponse()
            raw = reply.read()
            self.assertEqual(reply.getheader('Cache-Control'), 'no-store')
            self.assertIn('microphone=()', reply.getheader('Permissions-Policy'))
            return reply.status, raw
        finally:
            conn.close()

    def test_public_files(self):
        for name in ASSETS:
            status, raw = self.send('/' + name)
            self.assertEqual(status, 200)
            self.assertEqual(raw, asset(name).read_bytes())
        for name in ('/server.py', '/.session/connection.json', '/private', '/assets/'):
            self.assertEqual(self.send(name)[0], 404)

    def test_instance_is_local_to_this_copy(self):
        self.assertTrue(is_open(self.port))
        status, body = self.send('/ping')
        self.assertEqual(status, 200)
        self.assertEqual(set(json.loads(body)), {'app', 'instance'})
        with patch('server.runtime', return_value=self.path / 'other'):
            self.assertFalse(is_open(self.port))

    def test_ui_source(self):
        event = {'event': 'ping'}
        self.assertEqual(self.send('/ui', event)[0], 403)
        headers = {'X-Classroom-UI': '1', 'Origin': 'http://' + self.srv.host}
        self.assertEqual(self.send('/ui', event, **headers)[0], 200)
        self.assertEqual(self.send('/ui', event, **{**headers, 'Origin': 'null'})[0], 403)
        self.assertEqual(self.send('/', Host='unrelated.invalid')[0], 403)

    def test_client_and_browser_separation(self):
        cmd = {'action': 'status'}
        self.assertEqual(self.send('/v1/command', cmd)[0], 403)
        self.assertFalse(teach.request(cmd, self.port)['enabled'])
        auth = {'Authorization': 'Bearer ' + self.room.secret}
        self.assertEqual(self.send('/v1/command', cmd, Origin='http://' + self.srv.host, **auth)[0], 403)
        self.assertEqual(self.send('/v1/command', {**cmd, 'foo': 1}, **auth)[0], 400)
        self.assertEqual(self.send('/v1/command', cmd, **auth)[0], 200)


class Installation(unittest.TestCase):
    def test_clean_copy_and_no_overwrite(self):
        import install
        files = install.inspect(install.ROOT)
        self.assertEqual(set(files), set(install.FILES))
        self.assertTrue(all('.session' not in name for name in files))
        with TemporaryDirectory() as tmp:
            target = Path(tmp).resolve() / 'Classroom Test'
            fake = {**files, 'extra.txt': b'ignored'}
            dest = install.install(fake, target)
            self.assertEqual(install.inspect(dest), files)
            self.assertFalse((dest / 'extra.txt').exists())
            with self.assertRaises(ValueError):
                install.install(files, dest)

    def test_reject_missing_file(self):
        import install
        with TemporaryDirectory() as tmp:
            with self.assertRaises(ValueError):
                install.inspect(Path(tmp).resolve())


if __name__ == '__main__':
    unittest.main()

"""Exercise browser-origin checks through the HTTP handler without loading SAM2."""
import argparse
import http.client
from http.server import ThreadingHTTPServer
import json
import threading
from types import SimpleNamespace
import unittest

from tools.sam2_annotation_server import Handler, public_origin


class PreviewOriginTests(unittest.TestCase):
    def setUp(self):
        class TestHandler(Handler):
            public_origin = 'https://review.example.test'
            access_key = 'private-test-session'
            annotator = SimpleNamespace(rescan=None, status={'state': 'loading'})

            def log_message(self, *args):
                pass

        self.handler = TestHandler
        self.server = ThreadingHTTPServer(('127.0.0.1', 0), TestHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.addCleanup(self.close)

    def close(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join()

    def post(self, origin, authenticated=True, **extra):
        connection = http.client.HTTPConnection(*self.server.server_address, timeout=5)
        headers = {'Host': 'internal-review:3000', 'Content-Type': 'application/json', **extra}
        if authenticated:
            headers['Cookie'] = 'stoneham_session=private-test-session'
        if origin is not None:
            headers['Origin'] = origin
        try:
            body = {'points': [{'point': [.2, .3], 'label': 1}]}
            connection.request('POST', '/api/sam2/predict', json.dumps(body), headers)
            response = connection.getresponse()
            return response.status, json.loads(response.read())
        finally:
            connection.close()

    def test_external_origin_reaches_prediction_despite_rewritten_host(self):
        status, body = self.post('https://review.example.test')
        self.assertEqual(status, 503)
        self.assertIn('SAM2 is not ready', body['error'])

    def test_unrelated_origins_and_spoofed_forwarded_headers_remain_blocked(self):
        for origin in ('https://other.example.test', 'http://review.example.test',
                       'https://review.example.test.evil.test', 'http://internal-review:3000'):
            with self.subTest(origin=origin):
                self.assertEqual(self.post(origin, **{'X-Forwarded-Host': 'review.example.test'})[0], 403)

    def test_external_origin_still_requires_authentication(self):
        self.assertEqual(self.post('https://review.example.test', authenticated=False)[0], 401)

    def test_direct_local_usage_without_override(self):
        self.handler.public_origin = None
        self.assertEqual(self.post('http://internal-review:3000')[0], 503)
        self.assertEqual(self.post('https://other.example.test')[0], 403)
        self.assertEqual(self.post(None)[0], 503)

    def test_cli_accepts_only_bare_http_origins(self):
        self.assertEqual(public_origin('https://review.example.test/'), 'https://review.example.test')
        for value in ('*', 'file:///tmp/review', 'https://user:pass@review.example.test',
                      'https://review.example.test/path', 'https://review.example.test?token=x',
                      'https://review.example.test#fragment', 'https://review.example.test:invalid'):
            with self.subTest(value=value):
                with self.assertRaises(argparse.ArgumentTypeError):
                    public_origin(value)


if __name__ == '__main__':
    unittest.main()

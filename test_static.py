import http.client
import threading
import unittest

from relay import Handler, PUBLIC_FILES, ThreadingHTTPServer


class StaticFiles(unittest.TestCase):
    def setUp(self):
        server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.client = http.client.HTTPConnection(*server.server_address, timeout=3)
        self.addCleanup(self.client.close)

    def test_browser_assets(self):
        for path in ["/", "/auth.html?v=1", *("/" + name for name in PUBLIC_FILES)]:
            with self.subTest(path=path):
                self.client.request("HEAD", path)
                self.assertEqual(self.client.getresponse().status, 200)

    def test_non_public_paths(self):
        for method in ("GET", "HEAD"):
            for path in ("/relay.py", "/bundles.json", "/proto_gen/", "/examples/", "/Dockerfile"):
                with self.subTest(method=method, path=path):
                    self.client.request(method, path)
                    response = self.client.getresponse()
                    response.read()
                    self.assertEqual(response.status, 404)


if __name__ == "__main__":
    unittest.main()

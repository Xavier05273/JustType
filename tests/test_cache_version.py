"""網站更新後，回訪者應立刻拿到新版樣式與程式（含程式互相載入的檔案）。

用法：python3 tests/test_cache_version.py（需要 playwright）
"""
import re
import shutil
import sys
import tempfile
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from stamp_version import code_files, stamp  # noqa: E402


class CachingHandler(SimpleHTTPRequestHandler):
    """模擬會讓瀏覽器快取 10 分鐘的主機。"""

    def do_GET(self):
        # 修改時間只精確到秒，測試在同一秒內改檔會被誤判為沒變，所以不回 304
        del self.headers["If-Modified-Since"]
        super().do_GET()

    def end_headers(self):
        self.send_header("Cache-Control", "max-age=600")
        super().end_headers()

    def log_message(self, *args):
        pass


class CacheVersion(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.site = Path(temp.name) / "site"
        shutil.copytree(ROOT, self.site, ignore=shutil.ignore_patterns(".git", "tests", "__pycache__"))
        stamp(self.site)
        self.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(CachingHandler, directory=str(self.site)))
        threading.Thread(target=self.server.serve_forever, daemon=True).start()
        self.addCleanup(self.stop_server)
        self.url = f"http://127.0.0.1:{self.server.server_port}/"

    def stop_server(self):
        if self.server:
            self.server.shutdown()
            self.server.server_close()
            self.server = None

    def visit(self, service_workers):
        context = self.browser.new_context(service_workers=service_workers)
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(self.url)
        page.wait_for_selector(".mode-card")
        if service_workers == "allow":
            page.wait_for_function("() => navigator.serviceWorker.controller")
        return context, page

    def release(self):
        """改動樣式、主程式與被兩層載入的程式檔，再更新版本號。"""
        for name, extra in (
            ("style.css", "\n:root { --release: new; }\n"),
            ("app.js", "\nwindow.releaseApp = 'new';\n"),
            ("js/constants.js", "\nwindow.releaseNested = 'new';\n"),
        ):
            with open(self.site / name, "a", encoding="utf-8") as f:
                f.write(extra)
        stamp(self.site)

    def assert_new(self, page):
        page.wait_for_selector(".mode-card")
        self.assertEqual(page.evaluate("""() => [
            getComputedStyle(document.documentElement).getPropertyValue('--release').trim(),
            window.releaseApp, window.releaseNested]"""), ["new", "new", "new"])

    def test_reload_gets_new_release_without_service_worker(self):
        _, page = self.visit("block")
        self.release()
        page.reload()
        self.assert_new(page)

    def test_reload_and_new_tab_get_new_release_with_service_worker(self):
        for action in ("reload", "new tab"):
            with self.subTest(action):
                context, page = self.visit("allow")
                self.release()
                if action == "reload":
                    page.reload()
                else:
                    page = context.new_page()
                    page.goto(self.url)
                self.assert_new(page)

    def test_new_release_works_offline(self):
        _, page = self.visit("allow")
        self.release()
        version = stamp(self.site)[0]
        page.reload()
        page.wait_for_function("""async name => {
            const keys = await caches.keys();
            return keys.length === 1 && keys[0] === name
                && (await (await caches.open(name)).keys()).length >= 26;
        }""", arg=f"justtype-cache-{version}")
        self.stop_server()
        page.reload()
        self.assert_new(page)

    def test_every_code_reference_has_the_same_version(self):
        version = stamp(self.site)[0]
        for path in [self.site / "index.html", self.site / "sw.js", *code_files(self.site)]:
            text = path.read_text(encoding="utf-8")
            refs = re.findall(
                r"""(?:from\s*|import\s*\(?\s*|href=|src=|^\s*)["']((?:\./)?(?:js/)?[\w-]+\.(?:js|css)[^"']*)["']""",
                text, re.M)
            for ref in refs:
                self.assertTrue(ref.endswith(f"?v={version}"), f"{path.name}: {ref}")
        self.assertEqual(stamp(self.site), (version, []))


if __name__ == "__main__":
    unittest.main()

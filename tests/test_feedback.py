"""意見回饋：按鈕、表單檢查，以及送出成功與失敗的顯示。

用法：python3 tests/test_feedback.py（需要 playwright）
"""
import re
import sys
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SOURCE = (ROOT / "js/feedback.js").read_text(encoding="utf-8")


class QuietHandler(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Feedback(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietHandler, directory=str(ROOT)))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def open(self, status=201, **options):
        context = self.browser.new_context(service_workers="block", **options)
        self.addCleanup(context.close)
        self.sent = []

        def receive(route):
            self.sent.append(route.request.post_data_json)
            if status:
                route.fulfill(status=status, json={}, headers={"Access-Control-Allow-Origin": "*"})
            else:
                route.abort()

        # 測試不連到真正的接收端
        context.route("**/js/feedback.js*", lambda route: route.fulfill(
            content_type="text/javascript",
            body=re.sub(r'const ENDPOINT = ".*?";', 'const ENDPOINT = "/fake-feedback";', SOURCE)))
        context.route("**/fake-feedback", receive)
        page = context.new_page()
        page.goto(f"http://127.0.0.1:{self.server.server_port}/")
        page.wait_for_selector(".mode-card.is-center")
        page.click("#feedbackBtn")
        page.wait_for_selector("#feedbackOverlay:not(.hidden)")
        return page

    def test_sends_text_and_optional_fields(self):
        page = self.open()
        text = "打字 & 換題 #1 會卡住\n第二行 100%"
        page.fill("#feedbackText", text)
        page.select_option("#feedbackDevice", "手機")
        page.select_option("#feedbackBrowser", "Safari")
        page.click("#submitFeedbackBtn")
        page.wait_for_selector("#feedbackStatus:not(.hidden)")
        self.assertEqual(self.sent, [{"text": text, "device": "手機", "browser": "Safari", "website": ""}])
        self.assertIn("已收到", page.text_content("#feedbackStatus"))
        self.assertEqual(page.input_value("#feedbackText"), "")

    def test_failure_is_shown_and_text_is_kept(self):
        for status, message in ((500, "沒有送出成功"), (429, "稍後再試"), (0, "沒有送出成功")):
            with self.subTest(status=status):
                page = self.open(status=status)
                page.fill("#feedbackText", "很好用")
                page.click("#submitFeedbackBtn")
                page.wait_for_selector("#feedbackError:not(.hidden)")
                self.assertIn(message, page.text_content("#feedbackError"))
                self.assertTrue(page.is_hidden("#feedbackStatus"))
                self.assertEqual(page.input_value("#feedbackText"), "很好用")
                self.assertTrue(page.is_enabled("#submitFeedbackBtn"))

    def test_empty_and_too_long_are_rejected(self):
        page = self.open()
        for text, message in (("  \n ", "請先輸入"), ("字" * 2001, "內容太長")):
            page.fill("#feedbackText", text)
            page.click("#submitFeedbackBtn")
            self.assertIn(message, page.text_content("#feedbackError"))
        self.assertEqual(self.sent, [])

    def test_closing_keeps_draft_and_restores_focus(self):
        page = self.open()
        page.fill("#feedbackText", "寫到一半")
        page.keyboard.press("Escape")
        self.assertTrue(page.is_hidden("#feedbackOverlay"))
        self.assertEqual(page.evaluate("() => document.activeElement.id"), "feedbackBtn")
        page.click("#feedbackBtn")
        self.assertEqual(page.input_value("#feedbackText"), "寫到一半")

    def test_topbar_fits_small_phone(self):
        page = self.open(viewport={"width": 320, "height": 640}, has_touch=True, is_mobile=True)
        self.assertLessEqual(page.evaluate("() => document.documentElement.scrollWidth"), 320)
        self.assertLessEqual(page.evaluate("() => document.querySelector('#feedbackBtn').getBoundingClientRect().right"), 320)


if __name__ == "__main__":
    sys.exit(unittest.main())

"""意見回饋：按鈕、表單檢查，以及帶到 GitHub 的內容。

用法：python3 tests/test_feedback.py（需要 playwright）
"""
import sys
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, quote, urlsplit

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent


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

    def open(self, **options):
        context = self.browser.new_context(service_workers="block", **options)
        self.addCleanup(context.close)
        # 測試不連到真正的 GitHub
        context.route("https://github.com/**", lambda route: route.fulfill(body="github"))
        page = context.new_page()
        page.goto(f"http://127.0.0.1:{self.server.server_port}/")
        page.wait_for_selector(".mode-card.is-center")
        page.click("#feedbackBtn")
        page.wait_for_selector("#feedbackOverlay:not(.hidden)")
        return page

    def submit(self, page):
        with page.expect_popup() as popup:
            page.click("#feedbackForm [type=submit]")
        popup.value.wait_for_url("https://github.com/**")
        return popup.value.url

    def test_optional_fields_are_included_when_chosen(self):
        page = self.open()
        text = "打字 & 換題 #1 會卡住\n第二行 100%"
        page.fill("#feedbackText", text)
        page.select_option("#feedbackDevice", "手機")
        page.select_option("#feedbackBrowser", "Safari")
        url = urlsplit(self.submit(page))
        query = parse_qs(url.query)
        self.assertEqual(url.path, "/Xavier05273/JustType/issues/new")
        self.assertEqual(query["title"], ["回饋：打字 & 換題 #1 會卡住"])
        self.assertEqual(query["body"], [text + "\n\n---\n裝置：手機\n瀏覽器：Safari"])
        self.assertIn("按下送出", page.text_content("#feedbackStatus"))

    def test_optional_fields_can_be_skipped(self):
        page = self.open()
        page.fill("#feedbackText", "很好用")
        self.assertEqual(parse_qs(urlsplit(self.submit(page)).query)["body"], ["很好用"])

    def test_empty_and_too_long_are_rejected(self):
        page = self.open()
        for text, message in (("  \n ", "請先輸入"), ("字" * 451, "內容太長")):
            page.fill("#feedbackText", text)
            page.click("#feedbackForm [type=submit]")
            self.assertIn(message, page.text_content("#feedbackError"))
        self.assertEqual(len(page.context.pages), 1)

    def test_longest_text_fits_github_url_limit(self):
        page = self.open()
        page.fill("#feedbackText", "字" * 450)
        page.select_option("#feedbackDevice", "電腦")
        page.select_option("#feedbackBrowser", "Samsung Internet")
        # 未登入時 GitHub 會把整個網址再編碼一次，放進登入頁的 return_to
        self.assertLess(len(quote(self.submit(page), safe="")), 8000)

    def test_blocked_popup_is_not_reported_as_opened(self):
        page = self.open()
        page.evaluate("() => { window.open = () => null; }")
        page.fill("#feedbackText", "很好用")
        page.click("#feedbackForm [type=submit]")
        self.assertIn("擋下", page.text_content("#feedbackError"))
        self.assertTrue(page.is_hidden("#feedbackStatus"))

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

"""自訂碼表：匯入任意輸入法的 .cin，拆字、鍵位提示與組字判定都照它走。

用法：python3 tests/test_custom_cin.py（需要 playwright）
"""
import subprocess
import time
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 8123
URL = f"http://127.0.0.1:{PORT}/"
CIN = """%gen_inp
%ename three
%cname 三碼
%keyname begin
q 甲
; 乙
1 丙
<b> x
%keyname end
%chardef begin
q;1z\t蘋
q;1\t蘋
1;\t果
#q\t香
%chardef end
"""


class CustomCin(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = subprocess.Popen(
            ["python3", "serve.py", str(PORT)], cwd=ROOT,
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        time.sleep(1)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.terminate()
        cls.server.wait()

    def open(self, **options):
        context = self.browser.new_context(service_workers="block", **options)
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(URL)
        page.wait_for_selector(".mode-card.is-center")
        return page

    def start(self, page, text="蘋果香"):
        page.evaluate("t => { localStorage.setItem('tp-lite-custom-text-v1', t); startRound('custom_text'); }", text)

    def upload(self, page, text, encoding="utf-8"):
        page.set_input_files("#boshiamyFileInput", {
            "name": "my.cin", "mimeType": "text/plain", "buffer": text.encode(encoding)})

    def import_cin(self, page):
        self.start(page)
        page.check("#onKeyboardCheck")
        page.select_option("#layoutSelect", "custom")
        page.click(".on-kb-overlay-btn")
        self.assertEqual(page.inner_text("#boshiamyModalTitle"), "匯入自己的碼表")
        self.upload(page, CIN)
        page.wait_for_selector("#boshiamyImportOverlay", state="hidden")

    def hint(self, page):
        return page.text_content(".decomp-wheel-card[data-method=custom]")

    def next_key(self, page):
        return page.evaluate("() => document.querySelector('.on-kb-key.is-next')?.dataset.code")

    def parse(self, page, text):
        return page.evaluate("async t => (await import('./js/cin-parser.js')).parseCustomCin(t)", text)

    def test_parse(self):
        page = self.open()
        self.assertEqual(self.parse(page, CIN), {
            "name": "三碼", "keys": {"q": "甲", ";": "乙", "1": "丙"},
            "chars": {"蘋": "q;1", "果": "1;", "香": "#q"}})
        self.assertEqual(self.parse(page, "# 註解\nversion: 1\nABC 蘋\n果\tx1\t99\n蘋果 zz")["chars"], {"蘋": "abc", "果": "x1"})
        self.assertIsNone(self.parse(page, "隨便一篇文章\n沒有碼"))

    def test_hints_follow_table_and_survive_reload(self):
        page = self.open()
        self.import_cin(page)
        for text in ("三碼", "甲 乙 丙", "q;1"):
            self.assertIn(text, self.hint(page))
        self.assertIn("甲", page.inner_text(".on-kb-key[data-code=KeyQ]"))
        self.assertEqual(self.next_key(page), "KeyQ")
        page.reload()
        page.wait_for_selector(".mode-card.is-center")
        self.start(page)
        page.wait_for_function("() => document.querySelector('.decomp-wheel-card.is-center')?.textContent.includes('甲 乙 丙')")
        page.wait_for_function("() => document.querySelector('.on-kb-key[data-code=KeyQ]').textContent.includes('甲')")

    def test_composing_with_codes_or_key_names(self):
        page = self.open()
        self.import_cin(page)
        cdp = page.context.new_cdp_session(page)

        def compose(text):
            cdp.send("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
            page.wait_for_timeout(50)

        for preedits, char in (((("q", "Semicolon"), ("q;", "Digit1"), ("q;1", "Space")), "蘋"),
                               ((("丙", "Semicolon"), ("丙乙", "Space")), "果")):
            for preedit, expected in preedits:
                compose(preedit)
                self.assertEqual(self.next_key(page), expected, preedit)
                self.assertEqual(page.locator(".char.error").count(), 0, preedit)
            cdp.send("Input.insertText", {"text": char})
            page.wait_for_timeout(50)
        self.assertIn("# Q", self.hint(page).replace("#", "# ").replace("  ", " ").upper())
        cdp.send("Input.insertText", {"text": "香"})
        page.wait_for_timeout(50)
        self.assertEqual(page.evaluate("() => { const s = getState(); return [s.finished, s.totalTyped, s.totalCorrect]; }"), [True, 3, 3])

    def test_big5_and_boshiamy_are_kept_apart(self):
        page = self.open()
        self.start(page)
        page.click(".decomp-wheel-card[data-method=bopomofo]")
        page.evaluate("() => setDecompWheelTarget(4, true)")
        page.click(".decomp-wheel-card[data-method=custom] .decomp-import-btn")
        self.upload(page, "這不是碼表")
        page.wait_for_function("() => document.querySelector('#boshiamyStatusMsg').textContent.includes('解析失敗')")
        self.upload(page, CIN, "big5")
        page.wait_for_selector("#boshiamyImportOverlay", state="hidden")
        self.assertIn("甲 乙 丙", self.hint(page))
        self.assertIn("匯入 .cin 檔", page.text_content(".decomp-wheel-card[data-method=boshiamy]"))

    def test_phone_can_import(self):
        page = self.open(viewport={"width": 390, "height": 664}, is_mobile=True, has_touch=True)
        self.start(page)
        page.select_option("#layoutSelect", "custom")
        self.assertTrue(page.locator("#inputBox input").is_enabled())
        page.locator(".decomp-wheel-card.is-center .decomp-import-btn").tap()
        self.upload(page, CIN)
        page.wait_for_selector("#boshiamyImportOverlay", state="hidden")
        self.assertIn("甲 乙 丙", self.hint(page))


if __name__ == "__main__":
    unittest.main()

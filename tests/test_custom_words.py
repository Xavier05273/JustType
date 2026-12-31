"""自訂詞表：解析、匯入檔案、存檔與練習。

用法：python3 tests/test_custom_words.py（需要 playwright）
"""
import subprocess
import time
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 8123
URL = f"http://127.0.0.1:{PORT}/"
KEY = "tp-lite-custom-words-v1"


class CustomWords(unittest.TestCase):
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

    def open(self):
        context = self.browser.new_context(service_workers="block")
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(URL)
        page.wait_for_selector(".mode-card.is-center")
        return page

    def click_card(self, page):
        page.locator(".carousel-dot").nth(-2).click()
        card = page.locator(".mode-card.m-custom_words.is-center")
        card.wait_for()
        page.wait_for_timeout(800)
        card.click()

    def parse(self, page, text):
        return page.evaluate("async t => (await import('./js/word-list.js')).parseWordList(t)", text)

    def saved(self, page):
        return page.evaluate("k => localStorage.getItem(k)", KEY)

    def test_parse(self):
        page = self.open()
        cases = {
            "蘋果\r\n香蕉\n\n 鳳梨 \n蘋果": ["蘋果", "香蕉", "鳳梨"],
            "蘋果 香蕉、鳳梨，芒果\u3000西瓜": ["蘋果", "香蕉", "鳳梨", "芒果", "西瓜"],
            "蘋果\tabc\t120\na;/ 香蕉": ["蘋果", "香蕉"],
            '"蘋果","香蕉"': ["蘋果", "香蕉"],
            "# 水果\n%keyname begin\n1. 蘋果\n2.香蕉": ["蘋果", "香蕉"],
            "LINE 群組\n3C": ["LINE", "群組", "3C"],
            "ice cream\napple, banana": ["ice cream", "apple", "banana"],
            "𠮷野家\nㄅㄆ": ["𠮷野家", "ㄅㄆ"],
            " \n#\n": [],
        }
        for text, words in cases.items():
            with self.subTest(text=text):
                self.assertEqual(self.parse(page, text), words)

    def test_first_use_saves_and_practises_whole_short_list(self):
        page = self.open()
        self.click_card(page)
        page.wait_for_selector("#customWordsOverlay:not(.hidden)")
        page.click("#startWordsBtn")
        self.assertIn("還沒有詞", page.inner_text("#customWordsError"))
        page.fill("#customWordsInput", "蘋果 香蕉\n鳳梨")
        self.assertEqual(page.inner_text("#customWordsCount"), "共 3 個詞")
        page.click("#startWordsBtn")
        page.wait_for_selector("#practiceView:not(.hidden)")
        self.assertEqual(page.inner_text("#practiceTitle"), "自訂詞表")
        self.assertEqual(page.input_value("#settleCountInput"), "3")

        seen = []
        for _ in range(3):
            word = page.evaluate("() => getState().lines[0]")
            seen.append(word)
            page.keyboard.insert_text(word)
            page.wait_for_function(
                "() => !getState().finished || !document.querySelector('#resultOverlay').classList.contains('hidden')")
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        self.assertEqual(sorted(seen), sorted(["蘋果", "香蕉", "鳳梨"]))

        # 重新開啟網站，詞表還在，點卡片直接開始
        page.reload()
        page.wait_for_selector(".mode-card.is-center")
        self.assertIn("3 個詞", page.text_content(".mode-card.m-custom_words .mode-meta"))
        self.click_card(page)
        page.wait_for_selector("#practiceView:not(.hidden)")
        self.assertTrue(page.locator("#customWordsOverlay").is_hidden())

    def test_replacing_list_mid_round_starts_over(self):
        page = self.open()
        page.evaluate("k => localStorage.setItem(k, '蘋果\\n香蕉\\n鳳梨')", KEY)
        page.reload()
        self.click_card(page)
        page.keyboard.insert_text(page.evaluate("() => getState().lines[0]"))
        page.wait_for_function("() => getState().sessionCompleted === 1 && !getState().finished")
        page.click("text=更換詞表")
        self.assertEqual(page.input_value("#customWordsInput"), "蘋果\n香蕉\n鳳梨")
        page.fill("#customWordsInput", "貓咪\n小狗")
        page.click("#startWordsBtn")
        state = page.evaluate("() => { const s = getState(); return [s.sessionCompleted, s.lines[0]]; }")
        self.assertEqual(state[0], 0)
        self.assertIn(state[1], ["貓咪", "小狗"])

    def test_import_files(self):
        page = self.open()
        self.click_card(page)
        text = "蘋果\tabc\r\n香蕉\tdef\r\n"
        for name, data in {
            "utf8.txt": text.encode(),
            "bom.csv": text.encode("utf-8-sig"),
            "big5.txt": text.encode("big5"),
            "utf16.txt": text.encode("utf-16"),
        }.items():
            with self.subTest(name=name):
                page.fill("#customWordsInput", "")
                page.set_input_files("#wordsFileInput", {"name": name, "mimeType": "text/plain", "buffer": data})
                page.wait_for_function("() => document.querySelector('#customWordsInput').value")
                self.assertEqual(page.input_value("#customWordsInput"), "蘋果\n香蕉")
        self.assertIsNone(self.saved(page))

        page.set_input_files("#wordsFileInput", {
            "name": "a.xlsx", "mimeType": "application/zip", "buffer": b"PK\x03\x04\x00\x00abc"})
        page.wait_for_selector("#customWordsError:not(.hidden)")
        self.assertIn(".csv", page.inner_text("#customWordsError"))
        self.assertEqual(page.input_value("#customWordsInput"), "蘋果\n香蕉")

    def test_limits(self):
        page = self.open()
        self.click_card(page)
        for text, message in {
            "\n".join(f"詞{chr(0x4e00 + i)}" for i in range(5001)): "超過上限",
            "長" * 41: "自訂文本",
        }.items():
            page.fill("#customWordsInput", "")
            page.evaluate("""t => {
              const clipboardData = new DataTransfer();
              clipboardData.setData("text/plain", t);
              const input = document.querySelector("#customWordsInput");
              if (input.dispatchEvent(new ClipboardEvent("paste", { clipboardData, cancelable: true }))) input.value = t;
            }""", text)
            page.click("#startWordsBtn")
            self.assertIn(message, page.inner_text("#customWordsError"))
        self.assertIsNone(self.saved(page))

    def test_unknown_input_method_with_letter_codes(self):
        """網站不認得的輸入法：組字時出現英文字母編碼，不應算錯或被清掉。"""
        page = self.open()
        page.evaluate("k => localStorage.setItem(k, '蘋果')", KEY)
        page.reload()
        self.click_card(page)
        cdp = page.context.new_cdp_session(page)
        for char, code in (("蘋", "qxz"), ("果", "wjk")):
            for n in range(1, 4):
                cdp.send("Input.imeSetComposition", {"text": code[:n], "selectionStart": n, "selectionEnd": n})
            cdp.send("Input.insertText", {"text": char})
        result = page.evaluate("() => { const s = getState(); return [s.finished, s.totalTyped, s.totalCorrect]; }")
        self.assertEqual(result, [True, 2, 2])


if __name__ == "__main__":
    unittest.main()

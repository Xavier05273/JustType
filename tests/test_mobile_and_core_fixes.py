"""手機打字畫面、焦點、英文保護、深色模式與多音字注音的回歸測試。

用法：python3 tests/test_mobile_and_core_fixes.py（需要 playwright）
"""
import os
import subprocess
import time
import unittest

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8098
URL = f"http://127.0.0.1:{PORT}/"
PHONE = {"viewport": {"width": 390, "height": 664}, "is_mobile": True, "has_touch": True}

VISIBLE_JS = """() => {
  const cur = document.querySelector('.char.current');
  if (!cur) return true;
  const c = cur.getBoundingClientRect();
  const i = document.querySelector('#inputBox input').getBoundingClientRect();
  return c.top >= 0 && c.bottom <= i.top + 1 && i.bottom <= innerHeight;
}"""


class MobileAndCoreFixes(unittest.TestCase):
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
        page.wait_for_selector(".mode-card")
        return page

    def start_custom(self, page, text):
        page.evaluate("t => localStorage.setItem('tp-lite-custom-text-v1', t)", text)
        page.evaluate("() => startRound('custom_text')")

    def type_current_round(self, page):
        while page.evaluate("() => !getState().finished"):
            page.keyboard.insert_text(page.locator(".char.current").first.text_content())

    def finish_words_round(self, page):
        page.evaluate("() => startRound('words')")
        for _ in range(10):
            self.type_current_round(page)
            page.wait_for_function(
                "() => !getState().finished || !document.querySelector('#resultOverlay').classList.contains('hidden')")
        page.wait_for_selector("#resultOverlay:not(.hidden)")

    def test_target_stays_visible_above_phone_keyboard(self):
        for width, height, keyboard_height in ((390, 664, 330), (360, 560, 270), (750, 342, 180)):
            with self.subTest(width=width):
                page = self.open(**{**PHONE, "viewport": {"width": width, "height": height}})
                page.evaluate("() => startRound('long_articles')")
                page.set_viewport_size({"width": width, "height": keyboard_height})
                page.wait_for_timeout(200)
                for n in range(100):
                    self.assertTrue(page.evaluate(VISIBLE_JS), f"第 {n + 1} 字看不到")
                    page.keyboard.insert_text(page.locator(".char.current").text_content())

    def test_target_collapsed_on_phone_without_keyboard_or_key_hint(self):
        for hint in (False, True):
            with self.subTest(hint=hint):
                page = self.open(**PHONE)
                page.evaluate("""(on) => {
                  const c = document.querySelector('#onKeyboardCheck');
                  if (c.checked !== on) c.click();
                  startRound('long_articles');
                }""", hint)
                box = "() => { const b = document.querySelector('#targetBox'); return [b.clientHeight, b.scrollHeight, b.scrollTop]; }"
                height, content, _ = page.evaluate(box)
                self.assertLess(height, 200)
                self.assertGreater(content, height * 1.5)
                for _ in range(100):
                    self.assertTrue(page.evaluate(VISIBLE_JS))
                    page.keyboard.insert_text(page.locator(".char.current").text_content())
                self.assertGreater(page.evaluate(box)[2], 0, "題目應自動捲動")

    def test_side_cards_not_squashed_on_phone(self):
        page = self.open(**PHONE)
        page.evaluate("() => document.querySelectorAll('.carousel-dot')[3].click()")
        page.wait_for_timeout(1000)
        rects = page.evaluate("""() => [2, 3, 4].map((i) => {
          const r = document.querySelectorAll('.mode-card')[i].getBoundingClientRect();
          return { left: r.left, right: r.right, width: r.width, height: r.height };
        })""")
        left, center, right = rects
        for side in (left, right):
            self.assertGreater(side["width"] / side["height"], 0.9 * center["width"] / center["height"])
        self.assertLess(left["right"], center["left"])
        self.assertGreater(right["left"], center["right"])
        self.assertGreater(left["right"], 20)
        self.assertLess(right["left"], 370)

    def test_result_buttons_reachable_and_next_round_focused(self):
        for width, height in ((390, 664), (360, 560), (750, 342)):
            with self.subTest(width=width):
                page = self.open(**{**PHONE, "viewport": {"width": width, "height": height}})
                self.finish_words_round(page)
                for button in ("#againBtn", "#homeBtn"):
                    box = page.locator(button).bounding_box()
                    self.assertGreaterEqual(box["y"], 0)
                    self.assertLessEqual(box["y"] + box["height"], height)
                page.tap("#againBtn")
                self.assertEqual(page.evaluate("() => document.activeElement.tagName"), "INPUT")

    def test_result_keyboard_shortcuts(self):
        page = self.open()
        self.finish_words_round(page)
        page.keyboard.press("Enter")
        page.wait_for_timeout(300)
        self.assertEqual(page.evaluate("() => document.activeElement.tagName"), "INPUT")
        self.assertIsNone(page.evaluate("() => getState().startedAt"), "還沒打字就開始計時")
        page.evaluate("() => { getState().sessionCompleted = 9; }")
        self.type_current_round(page)
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        page.focus("#homeBtn")
        page.keyboard.press("Enter")
        self.assertTrue(page.locator("#homeView").is_visible())

    def test_input_element_survives_rounds_and_chat_turns(self):
        page = self.open(**PHONE)
        page.evaluate("() => startRound('words')")
        page.evaluate("() => { window.firstInput = document.querySelector('#inputBox input'); }")
        self.type_current_round(page)
        page.wait_for_function("() => !getState().finished")
        same = "() => window.firstInput === document.activeElement && !window.firstInput.disabled"
        self.assertTrue(page.evaluate(same))
        page.evaluate("() => startRound('life_situations')")
        self.assertTrue(page.evaluate(same))
        page.keyboard.insert_text("等待中")
        self.assertEqual(page.input_value("#inputBox input"), "")
        self.assertIsNone(page.evaluate("() => getState().startedAt"))
        page.wait_for_function("() => document.querySelector('.chat-draft')")
        page.keyboard.insert_text(page.locator(".chat-draft .chat-bubble").text_content())
        page.keyboard.press("Enter")
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 1)
        self.assertTrue(page.evaluate(same))

    def test_long_chat_reply_stays_visible(self):
        page = self.open(**PHONE)
        page.evaluate("() => startRound('life_situations')")
        page.wait_for_function("() => document.querySelector('.chat-draft')")
        page.set_viewport_size({"width": 390, "height": 330})
        # 拉長目前這句，確認超過兩行時正在打的字仍在畫面內
        page.evaluate("""() => {
          const s = getState();
          s.lines[s.lineIdx] = '這是一句特別長的回覆用來確認訊息框會跟著捲動'.repeat(4);
        }""")
        page.evaluate("() => { document.querySelector('.chat-draft .chat-bubble').innerHTML = Array.from(getState().lines[getState().lineIdx]).map((c, i) => `<span class='char' data-line='${getState().lineIdx}' data-pos='${i}'>${c}</span>`).join(''); paint(); }")
        for _ in range(80):
            self.assertTrue(page.evaluate("""() => {
              const c = document.querySelector('.char.current').getBoundingClientRect();
              const b = document.querySelector('.chat-body').getBoundingClientRect();
              return c.top >= b.top - 1 && c.bottom <= b.bottom + 1;
            }"""))
            page.keyboard.insert_text(page.locator(".char.current").text_content())

    def test_english_protection_keeps_target_english(self):
        page = self.open()
        self.start_custom(page, "使用AI工具，hello world 很方便VIP卡片")
        for ch in "使用AI工具，hello world 很方便VIP":
            page.keyboard.insert_text(ch)
        self.assertEqual(page.input_value("#inputBox input"), "使用AI工具，hello world 很方便VIP")
        page.keyboard.type("dk")
        self.assertEqual(page.input_value("#inputBox input"), "使用AI工具，hello world 很方便VIP")
        page.keyboard.insert_text("卡片")
        self.assertTrue(page.evaluate("() => getState().finished"))
        self.assertEqual(page.evaluate("() => getState().totalCorrect"), page.evaluate("() => getState().totalTyped"))

    def test_wrong_ime_letters_still_removed(self):
        page = self.open()
        self.start_custom(page, "今天天氣很好")
        page.keyboard.type("ru")
        self.assertEqual(page.input_value("#inputBox input"), "")

    def test_dark_theme_persists(self):
        page = self.open(color_scheme="light")
        page.click("#themeToggleBtn")
        page.reload()
        page.wait_for_selector(".mode-card")
        self.assertEqual(page.evaluate("() => document.documentElement.dataset.theme"), "dark")

    def test_zhuyin_readings_follow_context(self):
        page = self.open()
        cases = {
            "銀行行員": ["ㄧㄣˊ", "ㄏㄤˊ", "ㄏㄤˊ", "ㄩㄢˊ"],
            "聽音樂很快樂": [None, None, "ㄩㄝˋ", None, None, "ㄌㄜˋ"],
            "覺得想睡覺": ["ㄐㄩㄝˊ", "ㄉㄜ˙", None, None, "ㄐㄧㄠˋ"],
            "洗乾淨": [None, "ㄍㄢ", None],
            "寫著作業": [None, "ㄓㄜ˙", None, None],
            "慢慢地走在地上": [None, None, "ㄉㄜ˙", None, None, "ㄉㄧˋ", None],
            "排成長長的隊伍": [None, None, "ㄔㄤˊ", "ㄔㄤˊ", None, None, None],
        }
        for text, expected in cases.items():
            actual = page.evaluate("""async (text) => {
              const { zhuyinAt } = await import('./js/zhuyin.js');
              window.zy ??= await (await fetch('data/zhuyin.json')).json();
              const chars = Array.from(text);
              return chars.map((_, i) => zhuyinAt(window.zy, chars, i));
            }""", text)
            for ch, got, want in zip(text, actual, expected):
                if want:
                    self.assertEqual(got, want, f"{text} 的「{ch}」")
        self.start_custom(page, "銀行行員服務")
        page.wait_for_function("() => document.querySelector('#cangjieHint').textContent.includes('ㄧ ㄣ')")
        page.keyboard.insert_text("銀")
        self.assertIn("ㄏ ㄤ", page.locator("#cangjieHint").inner_text())


if __name__ == "__main__":
    unittest.main()

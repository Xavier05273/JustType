"""手機打字畫面、焦點、英文保護、深色模式與多音字注音的回歸測試。

用法：python3 tests/test_mobile_and_core_fixes.py（需要 playwright）
"""
import os
import subprocess
import time
import unittest

from chat_fixture import say, use_chat_questions
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8117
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

    def open(self, chat_questions=None, **options):
        context = self.browser.new_context(service_workers="block", **options)
        self.addCleanup(context.close)
        page = context.new_page()
        if chat_questions is None:
            use_chat_questions(page)
        else:
            use_chat_questions(page, chat_questions)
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

    def test_longest_decomposition_hints_fit_on_phone(self):
        """各輸入法最長的拆字提示都要完整顯示，且開著鍵盤時題目與輸入框仍在畫面內。"""
        # 窗：注音三符號加 Space；影：注音四符號、倉頡五碼、嘸蝦米最寬字母五碼
        cin = "%chardef begin\nwwwww 影\nwwwww 窗\n%chardef end\n"
        fits = """() => {
          const card = document.querySelector('.decomp-wheel-card.is-center');
          const wheel = card.parentElement.parentElement.getBoundingClientRect();
          const range = document.createRange();
          range.selectNodeContents(card);
          const text = range.getBoundingClientRect(), box = card.getBoundingClientRect();
          return text.left >= box.left && text.right <= box.right && box.left >= wheel.left
            && box.right <= wheel.right && wheel.left >= 0 && wheel.right <= innerWidth;
        }"""
        for width, height, keyboard_height in ((320, 568, 260), (360, 640, 300), (390, 664, 330), (750, 342, 240)):
            page = self.open(**{**PHONE, "viewport": {"width": width, "height": height}})
            page.set_input_files("#boshiamyFileInput", {
                "name": "liu.cin", "mimeType": "text/plain", "buffer": cin.encode()})
            page.wait_for_timeout(1000)  # 等匯入完成的自動關窗
            for char, expected in (("窗", "t j ; Space"), ("影", "afhhh")):
                self.start_custom(page, char * 40)
                page.set_viewport_size({"width": width, "height": keyboard_height})
                page.wait_for_timeout(200)
                shown = []
                for index in range(4):
                    page.evaluate("i => setDecompWheelTarget(i, true)", index)
                    shown.append(page.locator(".decomp-wheel-card.is-center").inner_text())
                    with self.subTest(width=width, hint=shown[-1]):
                        self.assertTrue(page.evaluate(fits), "提示被切掉")
                        self.assertTrue(page.evaluate(VISIBLE_JS), "題目或輸入框看不到")
                self.assertIn(expected, " ".join(shown))
                self.assertIn("W W W W W", " ".join(shown))
                page.set_viewport_size({"width": width, "height": height})

    def test_settle_count_can_be_edited_with_phone_keyboard_open(self):
        for keyboard_height in (330, 220):
            with self.subTest(keyboard_height=keyboard_height):
                page = self.open(**PHONE)
                page.evaluate("() => startRound('sentences')")
                field = page.locator("#settleCountInput")
                field.tap()
                page.set_viewport_size({"width": 390, "height": keyboard_height})
                page.wait_for_timeout(300)
                self.assertEqual(page.evaluate("() => document.activeElement.id"), "settleCountInput")
                self.assertTrue(page.evaluate("""() => {
                  const r = document.querySelector('#settleCountInput').getBoundingClientRect();
                  return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
                }"""), "數字欄看不到")
                page.keyboard.press("Backspace")
                page.keyboard.type("8")
                # 開始打字後設定列照舊收起，留空間給題目
                page.locator("#inputBox input").focus()
                self.assertFalse(field.is_visible())
                self.assertEqual(field.input_value(), "8")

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
        page.evaluate("() => startRound('life_stories')")
        self.assertTrue(page.evaluate(same))
        page.keyboard.insert_text("等待中")
        self.assertEqual(page.input_value("#inputBox input"), "")
        self.assertIsNone(page.evaluate("() => getState().startedAt"))
        page.wait_for_function("() => document.querySelector('.chat-draft')")
        page.keyboard.insert_text(page.locator(".chat-draft .chat-bubble").text_content())
        page.keyboard.press("Enter")
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 1)
        self.assertTrue(page.evaluate(same))

    def compose(self, page, steps, text):
        """用瀏覽器的輸入法介面模擬組字：steps 是組字中的內容，text 是選定的字。"""
        cdp = page.context.new_cdp_session(page)
        for step in steps:
            cdp.send("Input.imeSetComposition", {"text": step, "selectionStart": len(step), "selectionEnd": len(step)})
            page.wait_for_timeout(80)
            self.assertIn(step, page.input_value("#inputBox input"), "組字中不可清掉")
        cdp.send("Input.insertText", {"text": text})
        page.wait_for_timeout(120)

    def test_phone_unfinished_spelling_of_several_characters_is_not_judged(self):
        # 手機輸入法會連續拼好幾個字，音節之間還會插入空格
        judged = "() => [...document.querySelectorAll('.char')].map((c) => c.classList.contains('correct') ? 'o' : c.classList.contains('error') ? 'x' : c.classList.contains('current') ? '^' : '-').join('')"
        steps = [
            ("ㄐㄧㄣ", "^-----"),
            ("ㄐㄧㄣ ", "^-----"),
            ("ㄐㄧㄣ ㄊㄧㄢ", "^-----"),
            ("ㄐㄧㄣ ㄊㄧㄢ ㄊㄧㄢ ㄑㄧˋ", "^-----"),
            ("ㄐㄧㄣˉㄊㄧㄢˉㄊ", "^-----"),
            ("今天ㄊㄧㄢ ㄑㄧˋ ㄏ", "oo^---"),
            ("今天 ㄊㄧㄢ ㄑㄧˋ", "oo^---"),
            ("jin tian tian", "^-----"),
            ("jin\u2006tian\u2006qi", "^-----"),
            ("今天tian qi", "oo^---"),
        ]
        page = self.open(**PHONE)
        self.start_custom(page, "今天天氣很好")
        cdp = page.context.new_cdp_session(page)
        for text, expected in steps:
            with self.subTest(text=text):
                cdp.send("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
                self.assertEqual(page.evaluate(judged), expected)
                self.assertTrue(page.evaluate("() => getState().charLogs.every((l) => !l.error)"))
        cdp.send("Input.insertText", {"text": "今天天氣很好"})
        page.wait_for_timeout(120)
        self.assertEqual(page.evaluate("() => { const s = getState(); return [s.finished, s.totalCorrect]; }"), [True, 6])

    def test_spelling_after_text_that_ends_with_a_space(self):
        page = self.open()
        self.start_custom(page, "用 VIP 卡片")
        page.keyboard.insert_text("用 VIP ")
        cdp = page.context.new_cdp_session(page)
        for text in ("ㄎ", "ㄎㄚˇ ㄆㄧㄢˋ", "ka", "ka pian"):
            with self.subTest(text=text):
                cdp.send("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
                self.assertEqual(page.locator(".char.correct").count(), 6)
                self.assertEqual(page.locator(".char.error").count(), 0)

    def test_phone_clears_correct_text_without_enter(self):
        value = "#inputBox input"
        page = self.open(**PHONE)
        self.start_custom(page, "今天天氣很好，用app打字")
        self.compose(page, ["ㄐ", "ㄐㄧㄣ", "今ㄊ", "今天"], "今天")
        self.assertEqual(page.input_value(value), "")
        self.assertEqual(page.evaluate("() => getState().inputs[0]"), "今天")
        self.compose(page, ["ㄊㄧㄢ"], "田")
        self.assertEqual(page.input_value(value), "田", "打錯的字要留著讓人修改")
        page.keyboard.press("Backspace")
        self.compose(page, ["ㄊㄧㄢ"], "天")
        self.assertEqual(page.input_value(value), "")
        page.keyboard.insert_text("氣很好，用")
        page.wait_for_timeout(120)
        self.assertEqual(page.input_value(value), "")
        page.keyboard.type("ap", delay=70)
        page.wait_for_timeout(120)
        self.assertEqual(page.input_value(value), "ap", "英文單字打完前不清掉")
        page.keyboard.type("p")
        page.wait_for_timeout(120)
        self.assertEqual(page.input_value(value), "")
        self.compose(page, ["ㄉㄚ"], "打字")
        result = page.evaluate("() => { const s = getState(); return [s.finished, s.totalTyped, s.totalCorrect]; }")
        self.assertEqual(result, [True, 13, 13])

    def test_phone_never_needs_enter_in_any_mode(self):
        page = self.open(**PHONE)
        modes = page.evaluate("() => [...document.querySelectorAll('.mode-card')].map((c) => c.dataset.modeKey)")
        self.assertIn("words", modes)
        for mode in modes:
            if mode in ("life_situations", "life_stories", "custom_text"):
                continue
            with self.subTest(mode=mode):
                page.evaluate("m => startRound(m)", mode)
                for _ in range(2):
                    if page.evaluate("() => getState().finished"):
                        break
                    ch = page.locator(".char.current").first.text_content()
                    self.compose(page, [], ch)
                    if not ch.isascii() and not page.evaluate("() => getState().finished"):
                        self.assertEqual(page.input_value("#inputBox input"), "")

    def test_phone_sends_correct_chat_message_without_enter(self):
        page = self.open(**PHONE)
        page.evaluate("() => startRound('life_stories')")
        page.wait_for_function("() => document.querySelector('.chat-draft')")
        text = page.locator(".chat-draft .chat-bubble").text_content()
        self.compose(page, ["ㄅ"], text[:-1])
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 0)
        self.compose(page, ["ㄅ"], "錯" if text[-1] != "錯" else "對")
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 0, "有錯字不可自動送出")
        page.keyboard.press("Backspace")
        self.compose(page, ["ㄅ"], text[-1])
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 1)
        self.assertEqual(page.input_value("#inputBox input"), "")

    def test_desktop_still_waits_for_enter(self):
        page = self.open()
        self.start_custom(page, "今天天氣很好")
        self.compose(page, ["ㄐㄧㄣ"], "今天")
        self.assertEqual(page.input_value("#inputBox input"), "今天")
        page.keyboard.press("Enter")
        self.assertEqual(page.input_value("#inputBox input"), "")

    def test_stats_button_expands_only_with_mouse(self):
        width = "() => document.querySelector('#statsBtn').getBoundingClientRect().width"
        phone = self.open(**PHONE)
        before = phone.evaluate(width)
        self.assertTrue(phone.evaluate("() => matchMedia('(hover: none) and (pointer: coarse)').matches"))
        # iOS 點一下會讓按鈕停在 :hover；用 hover() 重現這個狀態
        phone.hover("#statsBtn")
        phone.wait_for_timeout(500)
        self.assertTrue(phone.evaluate("() => document.querySelector('#statsBtn').matches(':hover')"))
        self.assertEqual(phone.evaluate(width), before)
        phone.tap("#statsBtn")
        phone.wait_for_selector("#statsOverlay:not(.hidden)")
        desktop = self.open()
        before = desktop.evaluate(width)
        desktop.hover("#statsBtn")
        desktop.wait_for_timeout(500)
        self.assertGreater(desktop.evaluate(width), before + 20)

    def test_switching_cards_has_no_flash(self):
        for options in (PHONE, {}):
            with self.subTest(phone=bool(options)):
                page = self.open(color_scheme="dark", **options)
                page.click("#carouselNext")
                animations = page.evaluate("""() => new Promise((done) => {
                  const seen = new Set();
                  const start = performance.now();
                  (function check() {
                    document.getAnimations().forEach((a) => { if (a.animationName) seen.add(a.animationName); });
                    if (performance.now() - start < 1200) requestAnimationFrame(check); else done([...seen]);
                  })();
                })""")
                self.assertEqual(animations, [])

    def test_home_returns_to_practiced_card(self):
        for options in (PHONE, {}):
            with self.subTest(phone=bool(options)):
                page = self.open(**options)
                center = "() => document.querySelector('.mode-card.is-center').dataset.modeKey"
                self.assertEqual(page.evaluate(center), "words")
                page.evaluate("""() => {
                  const cards = [...document.querySelectorAll('.mode-card')];
                  const i = cards.findIndex((c) => c.dataset.modeKey === 'litigation_legal_docs');
                  document.querySelectorAll('.carousel-dot')[i].click();
                }""")
                page.wait_for_function("() => document.querySelector('.mode-card.is-center').dataset.modeKey === 'litigation_legal_docs'")
                page.wait_for_timeout(800)
                page.click(".mode-card.is-center")
                self.assertEqual(page.evaluate("() => getState().modeKey"), "litigation_legal_docs")
                page.click("#backHomeBtn")
                self.assertTrue(page.locator("#homeView").is_visible())
                self.assertEqual(page.evaluate(center), "litigation_legal_docs")
                self.assertEqual(page.evaluate("() => document.body.dataset.mode"), "litigation_legal_docs")
                # 卡鍵重練不是首頁上的卡片，回來仍停在原本那張
                page.evaluate("() => { startRound('litigation_legal_docs'); getState().modeKey = 'bottlenecks'; }")
                page.click("#backHomeBtn")
                self.assertEqual(page.evaluate(center), "litigation_legal_docs")

    def test_multi_line_placeholder_is_short(self):
        page = self.open()
        self.start_custom(page, "第一行\n第二行")
        placeholder = "() => document.querySelector('#inputBox input').placeholder"
        self.assertEqual(page.evaluate("() => getState().lines.length"), 2)
        self.assertEqual(page.evaluate(placeholder), "在此輸入…")
        page.keyboard.insert_text("第一行")
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 1, "打滿仍會自動換行")
        self.assertEqual(page.evaluate(placeholder), "在此輸入…")
        for mode in ("general_legal_docs", "litigation_legal_docs"):
            page.evaluate("m => startRound(m)", mode)
            self.assertEqual(page.evaluate(placeholder), "在此輸入…")

    def test_long_chat_reply_stays_visible(self):
        page = self.open(**PHONE)
        page.evaluate("() => startRound('life_stories')")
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

    def test_chat_theme_switch_keeps_typing_progress(self):
        page = self.open(**PHONE)
        select = page.locator("#chatThemeSelect")
        page.evaluate("() => startRound('words')")
        self.assertFalse(select.is_visible(), "其他題型不顯示聊天主題選單")
        page.evaluate("() => startRound('life_stories')")
        self.assertEqual(select.input_value(), "line")
        page.wait_for_function("() => document.querySelector('.chat-draft')")
        page.keyboard.insert_text(page.locator(".chat-draft .char.current").text_content())
        progress = "() => [getState().totalTyped, getState().lineIdx, document.querySelector('#inputBox input').value]"
        before = page.evaluate(progress)
        background = "() => getComputedStyle(document.querySelector('.chat-body')).background"
        looks = {page.evaluate(background + " + getComputedStyle(document.querySelector('.chat-draft .chat-bubble')).background")}
        themes = select.locator("option").evaluate_all("els => els.map((e) => e.value)")
        for theme in themes[1:]:
            select.select_option(theme)
            looks.add(page.evaluate(background + " + getComputedStyle(document.querySelector('.chat-draft .chat-bubble')).background"))
            self.assertEqual(page.evaluate(progress), before)
            self.assertTrue(page.evaluate("() => document.activeElement === document.querySelector('#inputBox input')"))
            self.assertTrue(page.evaluate(VISIBLE_JS), theme)
            self.assertFalse(page.evaluate("() => document.querySelector('#practiceView').scrollWidth > innerWidth"), theme)
        self.assertEqual(len(looks), len(themes), "每個主題的外觀都要不同")
        page.reload()
        page.wait_for_selector(".mode-card")
        self.assertEqual(page.evaluate("() => document.body.dataset.chatTheme"), themes[-1])
        page.evaluate("() => localStorage.setItem('tp-lite-chat-theme-v1', '\"unknown\"')")
        page.reload()
        page.wait_for_selector(".mode-card")
        self.assertEqual(page.evaluate("() => document.body.dataset.chatTheme"), "line")

    def send_draft(self, page, expected):
        page.wait_for_selector(".chat-draft", timeout=8000)
        self.assertEqual(page.locator(".chat-draft .chat-bubble").text_content(), expected)
        page.keyboard.insert_text(expected)
        page.keyboard.press("Enter")

    def test_chat_story_choices_and_unread(self):
        story = [{"id": "s", "title": "測試", "group": "測試群", "script":
            say("我", "在嗎", "回我一下")
            + [{"from": "阿哲", "image": "assets/icon-192.png", "alt": "照片", "w": 192, "h": 192}]
            + say("阿哲", "怎樣", "快講")
            + [{"choices": [say("我", "沒事", "掰掰"), say("我", "借我錢") + say("阿哲", "不要")]}]
            + say("阿哲", "我要睡了")
            + [{"choices": [say("我", "晚安", unread=True), say("我", "好吧", unread=True)]}]}]
        page = self.open(chat_questions=story)
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.evaluate("() => startRound('life_stories')")
        self.send_draft(page, "在嗎")
        self.send_draft(page, "回我一下")  # 自己連講兩句，不必等對方
        page.wait_for_selector(".chat-choice", timeout=12000)
        messages = "() => [...document.querySelectorAll('.chat-msg .chat-bubble')].map((b) => b.querySelector('img') ? b.querySelector('img').alt : b.textContent)"
        self.assertEqual(page.evaluate(messages), ["在嗎", "回我一下", "照片", "怎樣", "快講"], "對方連講幾句都要出現才輪到玩家")
        self.assertEqual(page.locator(".chat-choice").all_inner_texts(), ["沒事\n掰掰", "借我錢"])
        rows = page.locator(".chat-choice").nth(0).locator("div").evaluate_all("els => els.map((e) => e.getBoundingClientRect()).map((r) => [r.top, r.bottom])")
        self.assertGreaterEqual(rows[1][0], rows[0][1], "選項裡每則訊息各自一個泡泡，不並排")
        elapsed = "() => getState().elapsed"
        before = page.evaluate(elapsed)
        page.wait_for_timeout(600)
        self.assertEqual(page.evaluate(elapsed), before, "等對方與選回覆的時間不計入成績")
        self.assertLess(before, 3)
        page.keyboard.press("ArrowDown")
        page.keyboard.press("ArrowDown")
        page.keyboard.press("Enter")
        self.send_draft(page, "借我錢")
        page.wait_for_selector(".chat-choice", timeout=12000)
        self.assertEqual(page.evaluate(messages)[-3:], ["借我錢", "不要", "我要睡了"])
        page.locator(".chat-choice").nth(0).click()
        self.send_draft(page, "晚安")
        read = "() => [...document.querySelectorAll('.chat-read')].map((e) => getComputedStyle(e, '::before').content.includes('已讀'))"
        self.assertEqual(page.evaluate(read), [True, True, True, False], "對方沒讀的那句不顯示已讀")
        page.wait_for_function("() => getState().finished", timeout=8000)
        result = page.evaluate("() => { const s = getState(); return [s.totalCorrect, s.totalTyped, s.lines]; }")
        self.assertEqual(result, [11, 11, ["在嗎", "回我一下", "借我錢", "晚安"]])
        self.assertEqual(page.evaluate("() => document.querySelector('#progressBar').style.width"), "100%")
        logs = page.evaluate("() => getState().charLogs.map((l) => l.duration)")
        self.assertLess(max(logs), 2500, "等待時間不可算成卡鍵")
        self.assertEqual(errors, [])

    def test_chat_send_button(self):
        page = self.open(**PHONE)
        send = page.locator("#chatSendBtn")
        page.evaluate("() => startRound('words')")
        self.assertFalse(send.is_visible(), "其他題型沒有送出鍵")
        page.evaluate("() => startRound('life_stories')")
        page.wait_for_selector(".chat-draft")
        box, bar = (page.locator(q).bounding_box() for q in ("#targetBox", "#inputBox"))
        self.assertAlmostEqual(box["y"] + box["height"], bar["y"], delta=1, msg="輸入列要接在聊天視窗下方")
        self.assertEqual((box["x"], box["width"]), (bar["x"], bar["width"]))
        text = page.locator(".chat-draft .chat-bubble").text_content()
        page.keyboard.insert_text(text[:-1])
        send.tap()
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 0, "沒打滿不能送出")
        page.keyboard.insert_text("錯")
        page.wait_for_timeout(100)
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 0)
        send.tap()
        self.assertEqual(page.evaluate("() => getState().lineIdx"), 1, "打滿後有錯字也能按鍵送出")
        self.assertTrue(page.evaluate("() => document.activeElement === document.querySelector('#inputBox input')"))

    def test_mode_without_questions_cannot_start(self):
        page = self.open(chat_questions=[])
        page.evaluate("() => startRound('life_stories')")
        self.assertTrue(page.locator("#homeView").is_visible())
        page.evaluate("() => startRound('words')")
        self.assertTrue(page.locator("#practiceView").is_visible())

    def test_closed_beta_goes_straight_to_old_version(self):
        page = self.open()
        page.locator(".carousel-dot").nth(4).click()
        page.wait_for_function("() => document.querySelector('.mode-card.m-life_situations.is-center')")
        page.wait_for_timeout(600)
        page.click(".mode-card.m-life_situations")
        self.assertFalse(page.locator("#chatVersionOverlay").is_visible())
        self.assertEqual(page.evaluate("() => getState().modeKey"), "life_situations")

    def test_choose_chat_version(self):
        """新版重新開放後的選版本彈窗。"""
        page = self.open(**PHONE)
        page.evaluate("""async () => {
          const url = performance.getEntriesByType("resource").map((r) => r.name).find((n) => n.includes("/js/constants.js"));
          (await import(url)).MODES.find((m) => m.key === "life_stories").closed = false;
        }""")
        errors = []
        page.on("pageerror", lambda e: errors.append(str(e)))
        self.assertEqual(page.locator(".mode-card").count(), 10, "Beta 不另外佔一張卡")
        page.select_option("#chatThemeSelect", "discord", force=True)
        overlay = page.locator("#chatVersionOverlay")
        card = page.locator('.mode-card[data-mode-key="life_situations"]')
        self.assertIn("40 題", card.text_content())

        def open_dialog():
            page.locator(".carousel-dot").nth(4).tap()
            page.wait_for_function("() => document.querySelector('.mode-card.m-life_situations.is-center')")
            page.wait_for_timeout(600)
            card.tap()
            self.assertTrue(overlay.is_visible())

        open_dialog()
        page.keyboard.press("Escape")
        self.assertFalse(overlay.is_visible())
        self.assertTrue(page.locator("#homeView").is_visible())

        open_dialog()
        page.locator("#chatVersionOld").tap()
        page.wait_for_selector(".chat-draft")
        look = "() => [getState().modeKey, document.body.dataset.chatTheme]"
        self.assertEqual(page.evaluate(look), ["life_situations", "discord"], "兩版共用聊天主題")
        self.assertTrue(page.locator("#chatThemeSelect").is_visible())
        self.assertTrue(page.locator("#chatSendBtn").is_visible())

        page.locator("#backHomeBtn").tap()
        self.assertTrue(page.locator("#homeView").is_visible())
        open_dialog()
        page.locator("#chatVersionNew").tap()
        page.wait_for_selector(".chat-draft")
        self.assertEqual(page.evaluate(look), ["life_stories", "discord"])
        self.assertTrue(page.locator("#chatSendBtn").is_visible())
        self.assertEqual(errors, [])

    def test_old_chat_version_plays_to_the_end(self):
        page = self.open()
        page.evaluate("() => startRound('life_situations')")
        for i in range(2):
            page.wait_for_function("i => getState().lineIdx === i && document.querySelector('.chat-draft')", arg=i)
            page.keyboard.insert_text(page.locator(".chat-draft .chat-bubble").text_content())
            page.click("#chatSendBtn")
        self.assertFalse(any(line.endswith("。") for line in page.evaluate("() => getState().lines")), "訊息句尾不加句號")
        page.wait_for_selector("#resultOverlay:not(.hidden)", timeout=10000)

    def test_old_chat_input_is_joined_to_chat_window(self):
        for options in (PHONE, {}):
            with self.subTest(phone=bool(options)):
                page = self.open(**options)
                page.evaluate("() => startRound('life_situations')")
                page.wait_for_selector(".chat-draft")
                gap, same = page.evaluate("""() => {
                  const a = document.querySelector('#targetBox').getBoundingClientRect();
                  const b = document.querySelector('#inputBox').getBoundingClientRect();
                  return [Math.abs(b.top - a.bottom), Math.abs(a.width - b.width) < 1];
                }""")
                self.assertLess(gap, 1)
                self.assertTrue(same)

    def test_typing_indicator_differs_per_chat_theme(self):
        page = self.open(**PHONE)
        page.evaluate("() => startRound('life_stories')")
        page.wait_for_function("() => document.querySelector('.chat-draft')")
        page.keyboard.insert_text(page.locator(".chat-draft .chat-bubble").text_content())
        page.keyboard.press("Enter")
        page.wait_for_function("""() => {
          const s = getState();
          if (s.animationPhase !== 'pause_brief') return false;
          clearTimeout(s.animTimer);
          return true;
        }""")
        shown = """() => ['.chat-typing', '.chat-typing-bar', '.chat-status .chat-dots'].filter((q) => {
          const e = document.querySelector(q);
          return e && e.getClientRects().length && getComputedStyle(e).visibility === 'visible';
        })"""
        places = {"line": [], "messenger": [".chat-typing"], "instagram": [".chat-typing"],
                  "telegram": [".chat-status .chat-dots"], "discord": [".chat-typing-bar"],
                  "chatgpt": [".chat-typing"]}
        for theme, expected in places.items():
            page.select_option("#chatThemeSelect", theme)
            self.assertEqual(page.evaluate(shown), expected, theme)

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

"""自訂文本清單：新增、命名、編輯、刪除，以及舊版單篇文本的搬移。

用法：python3 tests/test_custom_text_library.py（需要 playwright）
"""
import json
import subprocess
import time
import unittest
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
PORT = 8124
URL = f"http://127.0.0.1:{PORT}/"
OLD_KEY = "tp-lite-custom-text-v1"
KEY = "tp-lite-custom-texts-v1"


class CustomTextLibrary(unittest.TestCase):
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

    def open(self, old=None):
        context = self.browser.new_context(service_workers="block")
        self.addCleanup(context.close)
        page = context.new_page()
        page.goto(URL)
        if old is not None:
            page.evaluate("([k, v]) => localStorage.setItem(k, v)", [OLD_KEY, old])
            page.reload()
        page.wait_for_selector(".mode-card.is-center")
        self.accept = True
        self.dialogs = []

        def on_dialog(dialog):
            self.dialogs.append(dialog.message)
            dialog.accept() if self.accept else dialog.dismiss()
        page.on("dialog", on_dialog)
        return page

    def open_modal(self, page):
        page.locator(".carousel-dot").last.click()
        page.wait_for_timeout(800)
        page.click(".mode-card.m-custom_text.is-center")
        page.wait_for_selector("#customTextOverlay:not(.hidden)")

    def add(self, page, title, text):
        if page.locator("#customListView").is_visible():
            page.click("#addCustomTextBtn")
        page.fill("#customNameInput", title)
        page.fill("#customTextInput", text)
        page.click("#saveCustomBtn")

    def menu(self, page, nth, act):
        page.click(f".custom-item:nth-child({nth}) [data-act=menu]")
        page.click(f"#customMenu [data-act={act}]")

    def titles(self, page):
        return page.locator(".custom-item strong").all_inner_texts()

    def test_add_edit_delete_and_practise(self):
        page = self.open()
        self.open_modal(page)
        self.assertTrue(page.locator("#customEditView").is_visible(), "沒有文本時直接新增")
        self.add(page, "第一篇", "今天天氣很好")
        self.add(page, "", "沒有命名的文章\n第二行")
        self.add(page, "<b>粗體</b>", "名稱不可當成網頁語法")
        self.assertEqual(self.titles(page), ["<b>粗體</b>", "沒有命名的文章", "第一篇"])

        self.menu(page, 3, "edit")
        self.assertEqual(page.input_value("#customTextInput"), "今天天氣很好")
        page.fill("#customNameInput", "改名")
        page.fill("#customTextInput", "明天天氣也好")
        page.click("#saveCustomBtn")
        self.assertEqual(self.titles(page)[2], "改名")

        page.click(".custom-item:nth-child(3) [data-act=start]")
        self.assertEqual(page.evaluate("() => getState().lines"), ["明天天氣也好"])
        self.assertIn("改名", page.inner_text("#practiceTitle"))

        page.click("#changeCustomTextBtn")
        self.accept = False
        self.menu(page, 1, "delete")
        self.assertEqual(len(self.titles(page)), 3, "取消刪除就保留")
        self.accept = True
        self.menu(page, 1, "delete")
        self.assertEqual(self.titles(page), ["沒有命名的文章", "改名"])

        page.reload()
        page.wait_for_selector(".mode-card.is-center")
        self.assertIn("2 篇", page.text_content(".mode-card.m-custom_text .mode-meta"))
        self.open_modal(page)
        self.assertEqual(self.titles(page), ["沒有命名的文章", "改名"])

    def test_many_texts_scroll_inside_the_list(self):
        for viewport in ({"width": 390, "height": 664}, {"width": 1200, "height": 760}):
            with self.subTest(viewport=viewport):
                page = self.open()
                page.set_viewport_size(viewport)
                items = [{"id": str(i), "title": f"文本 {i}", "text": "今天天氣很好"} for i in range(200)]
                page.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps({"items": items, "currentId": "0"})])
                self.open_modal(page)
                fits = "(q) => { const r = document.querySelector(q).getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight; }"
                self.assertTrue(page.evaluate(fits, "#customTextOverlay .modal"))
                page.locator(".custom-item").last.scroll_into_view_if_needed()
                self.assertTrue(page.evaluate("() => document.querySelector('#customTextList').scrollTop > 1000"))
                for button in ("#addCustomTextBtn", "#closeCustomTextBtn"):
                    self.assertTrue(page.evaluate(fits, button), "捲到底仍看得到上方按鈕")

                page.click(".custom-item:last-child [data-act=menu]")
                self.assertTrue(page.evaluate(fits, "#customMenu"), "最後一篇的選單不可超出畫面")
                page.keyboard.press("Escape")
                self.assertTrue(page.locator("#customMenu").is_hidden())
                self.assertTrue(page.locator("#customListView").is_visible(), "Esc 先關選單，不關視窗")
                self.menu(page, 200, "delete")
                self.assertEqual(len(self.titles(page)), 199)
                self.assertTrue(page.evaluate("() => document.querySelector('#customTextList').scrollTop > 1000"))

    def test_old_single_text_is_kept(self):
        for old, title, text in (
            ("舊版貼上的文章內容", "舊版貼上的文章內容", "舊版貼上的文章內容"),
            (json.dumps({"title": "舊名稱", "content": "舊版的內文"}), "舊名稱", "舊版的內文"),
        ):
            with self.subTest(old=old):
                page = self.open(old)
                self.open_modal(page)
                self.assertEqual(self.titles(page), [title])
                page.click(".custom-item-start")
                self.assertEqual(page.evaluate("() => getState().lines"), [text])
                self.assertIsNone(page.evaluate("k => localStorage.getItem(k)", OLD_KEY))

    def test_old_drill_is_never_listed(self):
        drill = json.dumps({"title": "卡鍵專項重練", "content": "家家家"}, ensure_ascii=False)
        wrapped = json.dumps(drill, ensure_ascii=False)
        for old in (drill, wrapped):
            with self.subTest(old=old):
                page = self.open(old)
                self.assertIn("0 篇", page.text_content(".mode-card.m-custom_text .mode-meta"))
                self.assertIsNone(page.evaluate("k => localStorage.getItem(k)", OLD_KEY))

        # 已經誤收進清單的要清掉，使用者自己的文本全部留著
        mine = [
            {"id": "a", "title": "卡鍵專項重練", "text": "我自己取這個名稱的文章"},
            {"id": "b", "title": "筆記", "text": "內文提到卡鍵專項重練這幾個字"},
            {"id": "c", "title": "資料", "text": json.dumps({"title": "卡鍵專項重練", "content": "我的", "note": "x"}, ensure_ascii=False)},
        ]
        bad = {"id": "x", "title": wrapped[:15] + "…", "text": wrapped}
        page = self.open()
        page.evaluate("([k, v]) => localStorage.setItem(k, v)", [KEY, json.dumps({"items": [bad, *mine], "currentId": "x"})])
        page.reload()
        page.wait_for_selector(".mode-card.is-center")
        saved = page.evaluate("k => JSON.parse(localStorage.getItem(k)).items", KEY)
        self.assertEqual(saved, mine)

    def test_old_double_encoded_text_is_unwrapped(self):
        page = self.open(json.dumps(json.dumps({"title": "舊名稱", "content": "舊版的內文"})))
        self.open_modal(page)
        self.assertEqual(self.titles(page), ["舊名稱"])

    def test_drill_does_not_touch_custom_texts(self):
        page = self.open("原本的文章內容")
        stored = "() => JSON.stringify(Object.entries(localStorage).filter(([k]) => k.includes('custom-text')))"
        before = page.evaluate(stored)
        self.assertIn("原本的文章內容", before)
        page.evaluate("() => startBottlenecksPractice([{ char: '家' }])")
        self.assertEqual(page.evaluate("() => [getState().modeKey, getState().lines[0]]"), ["bottlenecks", "家家家"])
        self.assertEqual(page.inner_text("#practiceTitle"), "卡鍵專項重練")
        self.assertFalse(page.locator("#changeCustomTextBtn").is_visible())
        page.keyboard.insert_text("家家家")
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        page.click("#homeBtn")
        self.open_modal(page)
        self.assertEqual(self.titles(page), ["原本的文章內容"])
        self.assertEqual(page.evaluate(stored), before)

    def test_unsaved_changes_ask_before_closing(self):
        page = self.open("原本的文章內容")
        self.open_modal(page)
        self.menu(page, 1, "edit")
        page.keyboard.press("Escape")
        self.assertEqual(self.dialogs, [], "沒有修改就不用問")
        self.open_modal(page)
        self.menu(page, 1, "edit")
        page.fill("#customTextInput", "改到一半的內容")
        self.accept = False
        page.keyboard.press("Escape")
        self.assertEqual(page.input_value("#customTextInput"), "改到一半的內容")
        self.accept = True
        page.click("#cancelCustomBtn")
        self.assertEqual(len(self.dialogs), 2)
        self.assertEqual(self.titles(page), ["原本的文章內容"])

    def test_invalid_text_and_json_paste(self):
        page = self.open()
        self.open_modal(page)
        for text, message in (("", "不能為空"), ("太短", "至少輸入 5 個字"), ("長" * 5001, "過長")):
            page.fill("#customTextInput", text)
            page.click("#saveCustomBtn")
            self.assertIn(message, page.inner_text("#customErrorMsg"))
        self.assertIsNone(page.evaluate("k => localStorage.getItem(k)", KEY))
        self.add(page, "", '{"title": "名稱", "content": "五個字內文"}')
        self.assertEqual(self.titles(page), ["名稱"])

    def test_deleting_everything_while_practising(self):
        page = self.open("今天天氣很好")
        self.open_modal(page)
        page.click(".custom-item-start")
        page.click("#changeCustomTextBtn")
        self.menu(page, 1, "delete")
        page.click("#closeCustomTextBtn")
        page.keyboard.insert_text("今天天氣很好")
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        page.click("#againBtn")
        page.wait_for_selector("#homeView:not(.hidden)")
        self.assertIn("0 篇", page.text_content(".mode-card.m-custom_text .mode-meta"))


if __name__ == "__main__":
    unittest.main()

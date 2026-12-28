"""結算畫面速度曲線圖的回歸測試。

用法：python3 tests/test_result_chart.py（需要 playwright）
"""
import os
import subprocess
import time
import unittest

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8119
URL = f"http://127.0.0.1:{PORT}/"
PHONE = {"viewport": {"width": 390, "height": 664}, "is_mobile": True, "has_touch": True}

SERIES_JS = """async () => {
  const { computeSpeedSeries } = await import('/js/chart.js');
  return computeSpeedSeries(window.lastResultTelemetry);
}"""


class ResultChart(unittest.TestCase):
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
        self.errors = []
        page.on("pageerror", lambda e: self.errors.append(str(e)))
        page.clock.install()
        page.goto(URL)
        page.wait_for_selector(".mode-card")
        self.ime = context.new_cdp_session(page)
        return page

    def commit(self, page, text, ms):
        """用輸入法組字 ms 毫秒後一次送出 text。"""
        self.ime.send("Input.imeSetComposition", {"text": "ㄅ", "selectionStart": 1, "selectionEnd": 1})
        page.clock.run_for(ms)
        self.ime.send("Input.insertText", {"text": text})

    def play_custom(self, page, commits):
        text = "".join(t for t, _ in commits)
        page.evaluate("t => localStorage.setItem('tp-lite-custom-text-v1', t)", text)
        page.evaluate("() => startRound('custom_text')")
        for chunk, ms in commits:
            self.commit(page, chunk, ms)
        page.clock.run_for(600)
        page.wait_for_selector("#resultOverlay:not(.hidden)")

    def assert_ends_at_result(self, page, series):
        shown = int(page.locator("#kpiWpm").text_content())
        self.assertAlmostEqual(series["points"][-1]["average"], shown, delta=0.51)
        self.assertEqual(self.errors, [])

    def test_steady_typing_is_flat_even_when_ime_commits_phrases(self):
        page = self.open()
        self.play_custom(page, [("今天", 1600), ("天", 800), ("氣真的很好", 4000),
                                ("我", 800), ("們一起", 2400), ("出去走走吧", 4000)])
        series = page.evaluate(SERIES_JS)
        for p in series["points"]:
            self.assertAlmostEqual(p["instant"], 75, delta=1)
            self.assertAlmostEqual(p["average"], 75, delta=1)
        self.assert_ends_at_result(page, series)

    def test_quick_first_commit_does_not_make_average_start_too_high(self):
        page = self.open()
        self.play_custom(page, [("今天", 300)] + [(c, 900) for c in "天氣真的很好我們一起出去走走然後再去吃一頓好吃的晚餐"])
        series = page.evaluate(SERIES_JS)
        average = [p["average"] for p in series["points"]]
        self.assertLess(max(average), average[-1] * 1.3)
        self.assert_ends_at_result(page, series)

    def test_real_slowdown_shows_without_jumping(self):
        page = self.open()
        self.play_custom(page, [(c, 500) for c in "今天天氣真的很好我們一起出去走走"]
                         + [(c, 1500) for c in "然後再去吃一頓好吃的晚餐吧朋友"])
        series = page.evaluate(SERIES_JS)
        instant = [p["instant"] for p in series["points"]]
        self.assertAlmostEqual(instant[0], 120, delta=5)
        self.assertAlmostEqual(instant[-1], 40, delta=5)
        self.assertLess(max(abs(a - b) for a, b in zip(instant, instant[1:])), 5)
        self.assert_ends_at_result(page, series)

    def test_corrected_character_counts_as_correct(self):
        page = self.open()
        page.evaluate("() => { localStorage.setItem('tp-lite-custom-text-v1', '今天天氣'); startRound('custom_text'); }")
        self.commit(page, "金", 800)
        page.keyboard.press("Backspace")
        for char in "今天天氣":
            self.commit(page, char, 800)
        page.clock.run_for(600)
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        self.assertEqual(page.locator("#kpiAcc").text_content(), "100%")
        self.assert_ends_at_result(page, page.evaluate(SERIES_JS))

    def test_rounds_with_several_questions_join_into_one_timeline(self):
        page = self.open()
        page.evaluate("() => startRound('words')")
        for _ in range(10):
            text = page.evaluate("() => getState().lines[0]")
            self.commit(page, text, 900 * len(text))
            page.clock.run_for(600)
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        series = page.evaluate(SERIES_JS)
        self.assertEqual(len(series["spans"]), page.evaluate("() => window.lastResultTelemetry.totalTyped"))
        for before, after in zip(series["spans"], series["spans"][1:]):
            self.assertAlmostEqual(before["to"], after["from"], delta=0.05)
        self.assert_ends_at_result(page, series)

    def test_very_short_text_and_phone_width(self):
        for width in (320, 390):
            for commits in ([("一", 300)], [("今天", 1500)]):
                with self.subTest(width=width, commits=commits):
                    page = self.open(**{**PHONE, "viewport": {"width": width, "height": 664}})
                    self.play_custom(page, commits)
                    canvas, box = page.evaluate(
                        "() => [resultChartCanvas, chartCanvasContainer].map((e) => e.getBoundingClientRect().width)")
                    self.assertAlmostEqual(canvas, box, delta=1)
                    self.assertAlmostEqual(
                        page.evaluate("() => resultChartCanvas.width / devicePixelRatio"), box, delta=1)
                    series = page.evaluate(SERIES_JS)
                    self.assertTrue(all(p["instant"] is not None and p["average"] is not None
                                        for p in series["points"]))
                    self.assert_ends_at_result(page, series)


if __name__ == "__main__":
    unittest.main()

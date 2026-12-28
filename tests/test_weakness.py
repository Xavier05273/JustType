"""弱點字排行：公式、防誤判濾網、注音輸入、介面與備份的測試。

用法：python3 tests/test_weakness.py（需要 playwright）
"""
import json
import os
import subprocess
import tempfile
import time
import unittest

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PORT = 8121
URL = f"http://127.0.0.1:{PORT}/"
PHONE = {"viewport": {"width": 390, "height": 664}, "is_mobile": True, "has_touch": True}
DAY = 86400000

# 在頁面裡重播一連串輸入：[已成字內容, 還在拼的內容, 是否組字中, 時間]，最後併入累計資料
HELPERS = """async () => {
  const src = [...performance.getEntriesByType('resource')].map((r) => r.name).find((n) => n.includes('js/weakness.js'));
  const W = window.W = await import(src);
  window.char = (o) => ({ attempts: 10, errors: 0, weighted: 0, emaError: 0, ratios: [], streak: 0, lastSeenAt: 0, lastErrorAt: 0, lastSlowAt: 0, ...o });
  window.play = (target, steps, data = W.emptyWeakness(), complete = true) => {
    const t = W.createTracker();
    for (const [shown, preedit, composing, now] of steps) {
      if (shown === null) W.interruptTracker(t);
      else W.observe(t, { line: 0, target: [...target], shown: [...shown], preedit, composing, now });
    }
    return W.recordCells(data, W.trackedCells(t, complete), 'k', 1000);
  };
  window.withBaseline = () => ({ chars: {}, baselines: { k: Array(20).fill(400) } });
  window.save = (data) => new Promise((done) => {
    const open = indexedDB.open('justtype_db', 1);
    open.onsuccess = () => {
      const tx = open.result.transaction('tables', 'readwrite');
      tx.objectStore('tables').put(data, 'weakness_v1');
      tx.oncomplete = done;
    };
  });
  window.load = () => new Promise((done) => {
    const open = indexedDB.open('justtype_db', 1);
    open.onsuccess = () => {
      const req = open.result.transaction('tables').objectStore('tables').get('weakness_v1');
      req.onsuccess = () => done(req.result || null);
    };
  });
}"""


class Weakness(unittest.TestCase):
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
        page.evaluate(HELPERS)
        return page

    def play(self, page, target, steps, complete=True):
        return page.evaluate(
            "([t, s, c]) => play(t, s, withBaseline(), c).chars", [target, steps, complete])

    def start_custom(self, page, text):
        page.evaluate("t => localStorage.setItem('tp-lite-custom-text-v1', t)", text)
        page.evaluate("() => startRound('custom_text')")

    # ---- 公式與排行 ----
    def test_smoothed_error_matches_examples(self):
        page = self.open()
        for weighted, attempts, expected in ((1, 1, 2 / 6), (10, 20, 11 / 25), (10, 200, 11 / 205)):
            value = page.evaluate("([w, a]) => W.smoothedError(char({ weighted: w, attempts: a }))", [weighted, attempts])
            self.assertAlmostEqual(value, expected)

    def test_score_combines_error_hesitation_and_decay(self):
        page = self.open()
        rank = "([s, now]) => W.rankWeakness({ chars: { 字: char(s) } }, 'score', now)[0]?.value"
        now = 100 * DAY
        base = {"attempts": 20, "errors": 10, "weighted": 10, "lastErrorAt": now}
        self.assertAlmostEqual(page.evaluate(rank, [base, now]), 11 / 25)
        self.assertAlmostEqual(page.evaluate(rank, [{**base, "ratios": [2, 2, 2], "lastSlowAt": now}, now]), 11 / 25 * 1.5)
        self.assertAlmostEqual(page.evaluate(rank, [base, now + 14 * DAY]), 11 / 50)
        self.assertAlmostEqual(page.evaluate(rank, [{**base, "streak": 3}, now]), 11 / 25 * 0.6)
        self.assertIsNone(page.evaluate(rank, [{**base, "streak": 5}, now]))
        self.assertIsNone(page.evaluate(rank, [{**base, "attempts": 2, "weighted": 2}, now]))
        self.assertIsNone(page.evaluate(rank, [{**base, "weighted": 1.4}, now]))

    def test_views_sort_differently_and_slow_chars_need_no_errors(self):
        page = self.open()
        ranks = page.evaluate("""() => {
          const now = 1000;
          const data = { chars: {
            的: char({ attempts: 200, errors: 10, weighted: 10, lastErrorAt: now }),
            錯: char({ attempts: 20, errors: 10, weighted: 10, lastErrorAt: now }),
            慢: char({ ratios: [1, 3, 3], streak: 10, lastSlowAt: now }),
            順: char({ ratios: [1, 1, 1], streak: 10 }),
            偶: char({ ratios: [4], streak: 10, lastSlowAt: now }),
          } };
          return ['score', 'error', 'slow'].map((v) => W.rankWeakness(data, v, now).map((r) => r.char).join(''));
        }""")
        self.assertEqual(ranks, ["錯慢的", "錯的", "慢"])

    # ---- 防誤判 ----
    def test_slip_and_knowledge_gap_weights(self):
        page = self.open()
        start = ["今", "", False, 0]
        cases = {
            "手滑立刻改對": ([start, ["今田", "", False, 400], ["今", "", False, 700], ["今天", "", False, 1000]], 0.4),
            "猶豫很久才打錯": ([start, ["今田", "", False, 1200], ["今", "", False, 1500], ["今天", "", False, 1900]], 1),
            "錯兩次": ([start, ["今田", "", False, 400], ["今", "", False, 600], ["今甜", "", False, 900],
                     ["今", "", False, 1100], ["今天", "", False, 1500]], 1.5),
            "錯了沒改": ([start, ["今田", "", False, 400], ["今田好", "", False, 800]], 1),
            "一次打對": ([start, ["今天", "", False, 400]], 0),
        }
        for name, (steps, weight) in cases.items():
            with self.subTest(name):
                self.assertAlmostEqual(self.play(page, "今天好", steps)["天"]["weighted"], weight)

    def test_last_char_of_line_cannot_be_fixed_so_counts_as_slip(self):
        page = self.open()
        chars = self.play(page, "今天", [["今", "", False, 0], ["今田", "", False, 400]])
        self.assertAlmostEqual(chars["天"]["weighted"], 0.4)

    def test_misaligned_run_is_ignored(self):
        page = self.open()
        steps = [["今", "", False, 0]]
        for i, text in enumerate(["今氣", "今氣很", "今氣很好"]):
            steps.append([text, "", False, 300 * (i + 1)])
        self.assertEqual(list(self.play(page, "今天天氣很好", steps)), ["今"])

    def test_wrong_input_method_is_not_an_error(self):
        page = self.open()
        self.assertNotIn("天", self.play(page, "今天好", [["今", "", False, 0], ["今w", "", False, 300]]))

    def test_long_pause_is_not_counted_as_hesitation(self):
        page = self.open()
        for gap, expected in ((800, [2]), (2800, [7]), (3100, []), (60000, [])):
            with self.subTest(gap=gap):
                chars = self.play(page, "今天", [["今", "", False, 0], ["今天", "", False, gap]])
                self.assertEqual(chars["天"]["ratios"], expected)
        chars = self.play(page, "今天", [["今", "", False, 0], [None, "", False, 0], ["今天", "", False, 900]])
        self.assertEqual(chars["天"]["ratios"], [], "中途切走不算")

    def test_slow_typist_keeps_own_baseline(self):
        page = self.open()
        steps = [["一" * (i + 1), "", False, 3500 * i] for i in range(15)]
        data = page.evaluate("s => play('一'.repeat(15), s)", steps)
        self.assertEqual(data["chars"]["一"]["ratios"][-1], 1)

    def test_abandoned_wrong_char_is_not_counted(self):
        page = self.open()
        steps = [["今", "", False, 0], ["今田", "", False, 400]]
        self.assertEqual(list(self.play(page, "今天好", steps, complete=False)), ["今"])

    def test_time_is_only_kept_when_measurable(self):
        page = self.open()
        start = ["今", "", False, 0]
        cases = {
            "一次送出兩個字": [start, ["今天天", "", False, 800]],
            "連續拼好再逐字選": [start, ["今", "ㄊㄧㄢ ㄊㄧㄢ", True, 500], ["今天", "ㄊㄧㄢ", True, 800], ["今天天", "", True, 900]],
            "拼好兩個字、分兩次送出": [start, ["今", "ㄊㄧㄢㄊㄧㄢ", True, 500], ["今天", "", False, 800], ["今天天", "", False, 850]],
        }
        for name, steps in cases.items():
            with self.subTest(name):
                chars = self.play(page, "今天天", steps)
                self.assertEqual(chars.get("天", {"ratios": []})["ratios"], [])
        chars = self.play(page, "今天氣", [start, ["今", "ㄊㄧㄢ", True, 300], ["今天", "", True, 400],
                                       ["今天", "ㄑ", True, 600], ["今天氣", "", True, 1000], ["今天氣", "", False, 1200]])
        self.assertEqual([chars["天"]["ratios"], chars["氣"]["ratios"]], [[1], [1.5]])

    def test_ime_auto_correction_is_not_an_error(self):
        page = self.open()
        chars = self.play(page, "今天", [["金", "", True, 0], ["金", "ㄊ", True, 200], ["今天", "", True, 400], ["今天", "", False, 500]])
        self.assertEqual([chars["今"]["errors"], chars["天"]["errors"]], [0, 0])

    # ---- 實際頁面 ----
    def test_typing_is_recorded_with_phone_ime(self):
        page = self.open(**PHONE)
        self.start_custom(page, "今天天氣很好")
        cdp = page.context.new_cdp_session(page)
        for text in ("ㄐㄧㄣ", "ㄐㄧㄣ ㄊㄧㄢ ㄊㄧㄢ", "今天ㄊㄧㄢ ㄑㄧˋ"):
            cdp.send("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
            page.wait_for_timeout(300)
        cdp.send("Input.insertText", {"text": "今天天氣"})
        page.wait_for_timeout(400)
        cdp.send("Input.insertText", {"text": "很好"})
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        chars = page.evaluate("() => load()")["chars"]
        self.assertEqual({c: s["attempts"] for c, s in chars.items()}, {"今": 1, "天": 2, "氣": 1, "很": 1, "好": 1})
        self.assertTrue(all(s["errors"] == 0 and s["ratios"] == [] for s in chars.values()), chars)

    def test_leaving_midway_records_once_and_paste_is_ignored(self):
        page = self.open()
        self.start_custom(page, "今天天氣很好")
        for ch in "今天":
            page.keyboard.insert_text(ch)
            page.wait_for_timeout(350)
        page.click("#backHomeBtn")
        page.wait_for_timeout(200)
        self.assertEqual(page.evaluate("async () => (await load()).chars.今.attempts"), 1)
        self.start_custom(page, "今天天氣很好")
        page.evaluate("""() => {
          const i = document.querySelector('#inputBox input');
          i.value = '今天';
          i.dispatchEvent(new InputEvent('input', { inputType: 'insertFromPaste' }));
        }""")
        page.wait_for_timeout(700)
        page.click("#backHomeBtn")
        page.wait_for_timeout(200)
        self.assertEqual(page.evaluate("async () => (await load()).chars.今.attempts"), 1)

    SAMPLE = """() => save({ baselines: {}, chars: Object.fromEntries([...'鬱龜齒體點鹽證權護觀聽'].map((c, i) => [c, char({
      attempts: 12, errors: 8 - (i % 8), weighted: 8 - (i % 8) + 1, lastErrorAt: Date.now(),
      ratios: i % 2 ? [2, 2, 2] : [1, 1, 1], lastSlowAt: Date.now() })])) })"""

    def test_ranking_panel_and_practice_button(self):
        for options in (PHONE, {**PHONE, "viewport": {"width": 320, "height": 568}}, {}):
            with self.subTest(options=options):
                page = self.open(**options)
                page.click("#statsBtn")
                page.wait_for_selector("#weaknessList li")
                self.assertIn("還沒有弱點字", page.inner_text("#weaknessList"))
                self.assertFalse(page.locator("#practiceWeaknessBtn").is_visible())
                page.click("#closeStatsBtn")
                page.evaluate(self.SAMPLE)
                page.click("#statsBtn")
                page.wait_for_selector("#weaknessList .weakness-char")
                self.assertEqual(page.locator(".weakness-char").count(), 10)
                self.assertTrue(page.evaluate("""() => {
                  const m = document.querySelector('.stats-modal');
                  const tops = new Set([...document.querySelectorAll('.stats-modal .weakness-tab')].map((t) => t.getBoundingClientRect().top));
                  return m.scrollWidth <= m.clientWidth && tops.size === 1;
                }"""), "分頁要排在同一列且不超出視窗")
                page.click('.stats-modal .weakness-tab[data-view="slow"]')
                self.assertEqual(page.locator('.stats-modal .weakness-tab[aria-pressed="true"]').inner_text(), "最容易卡")
                chars = "".join(page.locator(".weakness-char").all_inner_texts())
                self.assertEqual(sorted(chars), sorted("龜體鹽權觀"))
                page.click("#practiceWeaknessBtn")
                self.assertEqual(page.evaluate("() => [getState().modeKey, getState().lines[0]]"), ["bottlenecks", chars * 3])
                self.assertFalse(page.locator("#statsOverlay").is_visible())
                self.assertEqual(page.evaluate("() => document.activeElement.tagName"), "INPUT")

    def test_more_opens_full_page_with_every_ranked_char(self):
        for options in (PHONE, {**PHONE, "viewport": {"width": 320, "height": 568}}, {}):
            with self.subTest(options=options):
                page = self.open(**options)
                # 3000 個字全部上榜；其中 5 個字不慢，切到「最容易卡」會少 5 個
                page.evaluate("""() => save({ baselines: {}, chars: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => [
                  String.fromCodePoint(0x4e00 + i), char({ attempts: 20, errors: 9, weighted: 2 + i / 1000, lastErrorAt: Date.now(),
                    ratios: i < 5 ? [1, 1, 1] : [2, 2, 2], lastSlowAt: Date.now() })])) })""")
                page.click("#statsBtn")
                page.wait_for_selector("#weaknessList .weakness-char")
                top = page.locator("#weaknessList .weakness-char").all_inner_texts()
                self.assertEqual((len(top), page.inner_text("#moreWeaknessBtn")), (10, "更多（共 3000 個）"))
                ms = page.evaluate("""() => new Promise((done) => {
                  const start = performance.now();
                  document.querySelector('#moreWeaknessBtn').click();
                  requestAnimationFrame(() => setTimeout(() => done(performance.now() - start)));
                })""")
                self.assertLess(ms, 1500)
                rows = page.locator("#weaknessFullList .weakness-char")
                self.assertEqual(rows.count(), 3000)
                self.assertTrue(page.evaluate("""() => {
                  const p = document.querySelector('#weaknessPage');
                  const r = p.getBoundingClientRect();
                  const tops = new Set([...p.querySelectorAll('.weakness-tab')].map((t) => t.getBoundingClientRect().top));
                  return r.width === innerWidth && r.height === innerHeight && p.scrollWidth <= p.clientWidth && tops.size === 1;
                }"""), "要蓋滿畫面，返回鍵和分頁排在同一列")
                page.evaluate("() => { document.querySelector('#weaknessPage').scrollTop = 20000; }")
                page.wait_for_timeout(200)
                back = page.locator("#closeWeaknessPageBtn").bounding_box()
                self.assertTrue(back["x"] < 20 and 0 <= back["y"] < 20, "捲動後返回鍵仍在左上角")
                page.click('#weaknessPage [data-view="slow"]')
                self.assertEqual(rows.count(), 2995)
                self.assertEqual(page.evaluate("() => document.querySelector('#weaknessPage').scrollTop"), 0)
                page.click('#weaknessPage [data-view="score"]')
                page.click("#closeWeaknessPageBtn")
                self.assertFalse(page.locator("#weaknessPage").is_visible())
                self.assertTrue(page.locator("#statsOverlay").is_visible())
                page.click("#moreWeaknessBtn")
                page.keyboard.press("Escape")
                self.assertTrue(page.locator("#statsOverlay").is_visible(), "Esc 只退一層")
                page.click("#practiceWeaknessBtn")
                self.assertEqual(page.evaluate("() => getState().lines[0]"), "".join(top) * 3)

    # ---- 卡鍵專項重練：每個字各自確定，輸入法才不會拿前後字改選字 ----
    def start_drill(self, chars, **options):
        page = self.open(**options)
        page.evaluate("cs => startBottlenecksPractice([...cs].map((char) => ({ char })))", chars)
        cdp = page.context.new_cdp_session(page)

        def compose(*steps):
            for text in steps:
                cdp.send("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
                page.wait_for_timeout(120)
            return page.evaluate("() => [getState().inputs[0], getState().composing, document.querySelector('#inputBox input').value]")
        return page, cdp, compose

    def test_drill_commits_each_char_without_enter(self):
        page, _, compose = self.start_drill("卡鍵人")
        self.assertEqual(compose("ㄎ", "ㄎㄚ", "卡"), ["卡", False, ""])
        self.assertEqual(page.evaluate("() => document.activeElement === document.querySelector('#inputBox input')"), True)
        self.assertEqual(compose("ㄐㄧㄢ", "見"), ["卡", True, "見"], "選錯字時留在組字中讓使用者改選")
        self.assertEqual(compose("鍵"), ["卡鍵", False, ""])
        self.assertEqual(compose("ㄖㄣ", "人"), ["卡鍵人", False, ""], "倉頡字根同形的字也要能確定")
        page.keyboard.press("Enter")
        self.assertEqual(page.evaluate("() => [getState().inputs[0], getState().finished]"), ["卡鍵人", False])
        for _ in range(2):
            for spelling, ch in (("ㄎㄚ", "卡"), ("ㄐㄧㄢ", "鍵"), ("ㄖㄣ", "人")):
                compose(spelling, ch)
        page.wait_for_selector("#resultOverlay:not(.hidden)")
        page.keyboard.press("Enter")
        self.assertTrue(page.locator("#resultOverlay").is_visible(), "習慣性補按的 Enter 不能關掉成績")
        logs = page.evaluate("() => getState().charLogs.map((l) => [l.char, l.correct, l.netDuration])")
        self.assertEqual("".join(c for c, _, _ in logs), "卡鍵人" * 3)
        self.assertTrue(all(ok for _, ok, _ in logs))
        self.assertTrue(all(net > 100 for c, _, net in logs if c != "人"), f"上一個字的組字時間不能扣在下一個字上：{logs}")
        chars = page.evaluate("() => load()")["chars"]
        self.assertEqual({c: (s["attempts"], s["errors"]) for c, s in chars.items()}, {c: (3, 0) for c in "卡鍵人"})

    def test_drill_does_not_commit_cangjie_radicals_or_wrong_chars(self):
        page, cdp, compose = self.start_drill("大卡")
        self.assertEqual(compose("大"), ["", True, "大"], "倉頡字根還在拆碼，不能當成打好的字")
        cdp.send("Input.insertText", {"text": "太"})
        page.wait_for_timeout(150)
        self.assertEqual(page.evaluate("() => [getState().inputs[0], document.querySelector('#inputBox input').value]"), ["太", "太"])
        page.keyboard.press("Backspace")
        cdp.send("Input.insertText", {"text": "大"})
        page.wait_for_timeout(150)
        self.assertEqual(page.evaluate("() => [getState().inputs[0], document.querySelector('#inputBox input').value]"), ["大", ""])

    def test_only_the_drill_commits_for_the_user(self):
        page = self.open()
        self.start_custom(page, "今天天氣")
        cdp = page.context.new_cdp_session(page)
        for text in ("ㄐㄧㄣ", "今"):
            cdp.send("Input.imeSetComposition", {"text": text, "selectionStart": len(text), "selectionEnd": len(text)})
            page.wait_for_timeout(150)
        self.assertEqual(page.evaluate("() => [getState().composing, getState().currentInputEl.value]"), [True, "今"])

    def test_drill_on_phone_leaves_composition_alone(self):
        page, cdp, compose = self.start_drill("卡鍵", **PHONE)
        page.evaluate("() => { window.blurs = 0; document.querySelector('#inputBox input').addEventListener('blur', () => blurs++); }")
        self.assertEqual(compose("ㄎㄚ ㄐㄧㄢ", "卡ㄐㄧㄢ"), ["", True, "卡ㄐㄧㄢ"])
        cdp.send("Input.insertText", {"text": "卡鍵"})
        page.wait_for_timeout(200)
        self.assertEqual(page.evaluate("() => [getState().inputs[0], getState().currentInputEl.value, blurs]"), ["卡鍵", "", 0])

    def test_backup_round_trip_and_reset(self):
        page = self.open()
        page.evaluate(self.SAMPLE)
        page.click("#statsBtn")
        with page.expect_download() as download:
            page.click("#exportStatsBtn")
        path = os.path.join(tempfile.mkdtemp(), "stats.json")
        download.value.save_as(path)
        before = page.evaluate("() => load()")
        page.once("dialog", lambda d: d.accept())
        page.click("#resetStatsBtn")
        page.wait_for_function("() => document.querySelector('#weaknessList').innerText.includes('還沒有')")
        self.assertIsNone(page.evaluate("() => load()"))
        for _ in range(2):  # 重複匯入不會累加
            page.set_input_files("#statsFileInput", path)
            page.wait_for_function("() => document.querySelector('#statsMsg').innerText.includes('匯入成功')")
            self.assertEqual(page.evaluate("() => load()"), before)
        with open(path, "w", encoding="utf-8") as f:
            json.dump({"best": {}, "history": [], "weakness": {"chars": {
                "<b>": {"attempts": 5}, "壞": {"attempts": "x"}, "好": None}, "baselines": {"k": "x"}}}, f)
        page.set_input_files("#statsFileInput", path)
        page.wait_for_timeout(300)
        self.assertEqual(page.evaluate("async () => (await load()).chars"), before["chars"])


if __name__ == "__main__":
    unittest.main()

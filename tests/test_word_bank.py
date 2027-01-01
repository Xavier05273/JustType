"""單字題庫：全中文（不必中途切換輸入法）、不重複，且每個字都有拆字提示資料。"""
import json
import os
import re
import unittest

DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data")


def load(name):
    with open(os.path.join(DATA_DIR, name), encoding="utf-8") as f:
        return json.load(f)


class TestWordBank(unittest.TestCase):
    def setUp(self):
        self.words = [t["text"] for t in load("data.json")["words"]["texts"]]

    def test_words_are_pure_chinese(self):
        self.assertEqual([w for w in self.words if not re.fullmatch(r"[\u4e00-\u9fff]+", w)], [])

    def test_words_are_unique(self):
        self.assertEqual(sorted({w for w in self.words if self.words.count(w) > 1}), [])

    def test_every_character_has_hints(self):
        zhuyin = load("zhuyin.json")["chars"]
        cangjie = load("cangjie.json")
        cangjie = cangjie.get("chars", cangjie)
        chars = set("".join(self.words))
        self.assertEqual([c for c in chars if not zhuyin.get(c)], [])
        self.assertEqual([c for c in chars if not cangjie.get(c)], [])

    def test_chat_questions_split_into_messages(self):
        for item in load("data.json")["life_situations"]["texts"]:
            with self.subTest(id=item["id"]):
                parts = re.split(r"(?:^|(?<=[。？！]))([\u4e00-\u9fff]{1,4})：", item["text"])
                speakers, messages = parts[1::2], parts[2::2]
                self.assertEqual(parts[0], "")
                self.assertGreaterEqual(speakers.count("我"), 2)
                self.assertEqual(len(set(speakers)), 2)
                self.assertTrue(all(re.fullmatch(r"[^：]+[。？！]", m) for m in messages), messages)


if __name__ == "__main__":
    unittest.main()

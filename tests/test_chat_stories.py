"""生活情境題新版（Beta）劇本：格式正確、圖片存在，而且玩家要打的中文字都有拆字提示。"""
import json
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def load(name):
    with open(os.path.join(ROOT, "data", name), encoding="utf-8") as f:
        return json.load(f)


def walk(script):
    for node in script:
        yield node
        for branch in node.get("choices", []):
            yield from walk(branch)


class TestChatStories(unittest.TestCase):
    def setUp(self):
        self.stories = load("data.json")["life_stories"]["texts"]

    def test_nodes_are_valid(self):
        self.assertEqual(len({s["id"] for s in self.stories}), len(self.stories))
        for story in self.stories:
            for node in walk(story["script"]):
                with self.subTest(story=story["title"], node=node):
                    if "choices" in node:
                        self.assertGreaterEqual(len(node["choices"]), 2)
                        for branch in node["choices"]:
                            self.assertEqual(branch[0]["from"], "我", "選項要從玩家的話開始")
                    elif "image" in node:
                        self.assertNotEqual(node["from"], "我")
                        self.assertTrue(os.path.isfile(os.path.join(ROOT, node["image"])))
                        self.assertTrue(node["alt"] and node["w"] and node["h"])
                    else:
                        self.assertTrue(node["from"] and node["text"].strip() == node["text"] != "")

    def test_every_typed_character_has_hints(self):
        zhuyin = load("zhuyin.json")["chars"]
        cangjie = load("cangjie.json")
        cangjie = cangjie.get("chars", cangjie)
        typed = "".join(n["text"] for s in self.stories for n in walk(s["script"]) if n.get("from") == "我")
        chars = set(re.findall(r"[\u4e00-\u9fff]", typed))
        self.assertEqual([c for c in chars if not zhuyin.get(c) or not cangjie.get(c)], [])


if __name__ == "__main__":
    unittest.main()

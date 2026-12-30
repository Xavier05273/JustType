"""聊天題的測試用題目：測試不依賴正式題庫，題庫清空或改寫時仍可驗證聊天畫面。"""
import json
import os

DATA_FILE = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "data", "data.json")

CHAT_QUESTIONS = [
    {"id": "test_1", "text": "阿哲：中午要一起吃飯嗎？我：好啊，我想吃麵。阿哲：樓下那間可以嗎？我：可以，我十二點過去。"},
    {"id": "test_2", "text": "小雨：車票訂好了嗎？我：訂好了，早上八點的車。小雨：我想坐靠窗。我：沒問題，幫你留靠窗的位置。"},
]


def use_chat_questions(page, questions=CHAT_QUESTIONS):
    """page.goto 之前呼叫：把生活情境題換成 questions，其他題庫不變。"""
    with open(DATA_FILE, encoding="utf-8") as f:
        data = json.load(f)
    data["life_situations"] = {"texts": questions}
    body = json.dumps(data, ensure_ascii=False)
    page.route("**/data/data.json*", lambda route: route.fulfill(body=body, content_type="application/json"))

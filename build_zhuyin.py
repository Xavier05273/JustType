#!/usr/bin/env python3
"""產生 zhuyin.json（JustType 國語注音字庫）。

來源：政府資料開放平臺 CNS11643 中文標準交換碼全字庫（https://data.gov.tw/dataset/5961）
  - 屬性資料：https://data.cns11643.gov.tw/opendata/Properties.zip (CNS_phonetic.txt)
  - 碼表對照：https://data.cns11643.gov.tw/opendata/MapingTables.zip (Unicode/CNS2UNICODE_*.txt)

授權：政府資料開放授權條款-第1版（Open Government Data License, version 1.0）
  依條款規定任何人皆得自由利用、改作與散布。

用法：
  python3 build_zhuyin.py                # 自動下載全字庫資料並產生
  python3 build_zhuyin.py /path/to/cns   # 指定已解壓全字庫目錄產生
  python3 build_zhuyin.py --polyphones   # 不下載，只更新多音字預設讀音與詞彙

更新字庫後，請一併遞增 js/storage.js 的 IDB_KEY_ZHUYIN，舊使用者才會拿到新版。
"""
import glob
import json
import os
import sys
import urllib.request
import zipfile
from collections import defaultdict

ROOT = os.path.dirname(os.path.abspath(__file__))
DATA_DIR = os.path.join(ROOT, "data")
PROPERTIES_URL = "https://data.cns11643.gov.tw/opendata/Properties.zip"
MAPING_URL = "https://data.cns11643.gov.tw/opendata/MapingTables.zip"

# 臺灣在地常用語意破音字首選偏好（對齊教育部重編國語辭典 / 臺灣大眾規範讀音）
TAIWAN_PREF = {
    "圾": "ㄙㄜˋ",       # 垃圾（ㄌㄜˋ ㄙㄜˋ）
    "微": "ㄨㄟˊ",       # 微笑、微妙（ㄨㄟˊ）
    "質": "ㄓˊ",         # 品質、物質（ㄓˊ）
    "攜": "ㄒㄧ",         # 攜帶（ㄒㄧ）
    "識": "ㄕˋ",         # 知識、認識（ㄕˋ）
    "期": "ㄑㄧˊ",       # 期待、星期（ㄑㄧˊ）
    "蚵": "ㄜˊ",         # 蚵仔（ㄜˊ）
    "泊": "ㄅㄛˊ",       # 停泊、漂泊（ㄅㄛˊ）
    "昔": "ㄒㄧˊ",       # 往昔（ㄒㄧˊ）
    "諷": "ㄈㄥˋ",       # 諷刺（ㄈㄥˋ）
    "浣": "ㄏㄨㄢˇ",     # 浣熊（ㄏㄨㄢˇ）
    "郄": "ㄒㄧˋ",       # 郄（ㄒㄧˋ）
    "和": "ㄏㄜˊ",       # 和平、我和你（ㄏㄜˊ）
    "行": "ㄒㄧㄥˊ",     # 行走、行動（ㄒㄧㄥˊ）
    "重": "ㄓㄨㄥˋ",     # 重要、重量（ㄓㄨㄥˋ）
    "會": "ㄏㄨㄟˋ",     # 開會、會議（ㄏㄨㄟˋ）
    "得": "ㄉㄜˊ",       # 得到、獲得（ㄉㄜˊ）
    "地": "ㄉㄧˋ",       # 地方、土地（ㄉㄧˋ）
    "長": "ㄔㄤˊ",       # 長度、長短（ㄔㄤˊ）
    "沒": "ㄇㄟˊ",       # 沒有（ㄇㄟˊ）
    "給": "ㄍㄟˇ",       # 送給（ㄍㄟˇ）
    "著": "ㄓㄜ˙",       # 看著、走著（ㄓㄜ˙）
    "的": "ㄉㄜ˙",       # 我的、好的（ㄉㄜ˙）
    "了": "ㄌㄜ˙",       # 好了、來了（ㄌㄜ˙）
    "麼": "ㄇㄜ˙",       # 什麼（ㄇㄜ˙）
}


# 單字預設讀音修正：全字庫第一個讀音並非現代常用讀音的字
DEFAULT_FIXES = {
    "乾": "ㄍㄢ", "姊": "ㄐㄧㄝˇ", "舍": "ㄕㄜˋ", "差": "ㄔㄚ", "調": "ㄊㄧㄠˊ",
    "為": "ㄨㄟˊ", "角": "ㄐㄧㄠˇ", "卷": "ㄐㄩㄢˋ", "佛": "ㄈㄛˊ",
}

# 多音字詞彙：(字, 該詞中的讀音, 詞彙)。只需列出與預設讀音不同、或用來避免誤判的詞。
# 查詢時取「涵蓋該字的最長詞」，見 js/zhuyin.js。
POLYPHONE_WORDS = [
    ("行", "ㄏㄤˊ", "銀行 行員 行業 行列 同行 行情 行號 行家 字裡行間 商行 分行 總行 央行 本行 行庫 行貨 一行字 每行 首行 末行 換行 第一行"),
    ("行", "ㄒㄧㄥˋ", "德行 品行"),
    ("樂", "ㄩㄝˋ", "音樂 樂器 樂團 樂曲 樂音 樂隊 樂譜 樂章 樂手 樂壇 國樂 管樂 弦樂 聲樂 配樂 響樂 奏樂 民樂 樂理 樂句"),
    ("覺", "ㄐㄧㄠˋ", "睡覺 午覺 一覺 睡一覺 補覺 睡個覺 好覺"),
    ("覺", "ㄐㄩㄝˊ", "一覺得"),
    ("長", "ㄓㄤˇ", "成長 長輩 長大 家長 校長 市長 店長 院長 部長 局長 隊長 班長 會長 長官 生長 增長 長子 長女 長兄 長孫 審判長 所長 首長 里長 縣長 鄉長 鎮長 區長 處長 組長 課長 科長 股長 社長 董事長 執行長 秘書長 長老 長者 學長 師長 船長 機長 年長 長得 長高 長出 長滿 長什麼 長進 長相 長幼 少長咸集 助長 滋長 船長 村長 廠長 團長"),
    ("長", "ㄔㄤˊ", "排成長長"),
    ("重", "ㄔㄨㄥˊ", "重新 重複 重修 重來 重陽 重逢 重疊 重拾 重看 重寫 重做 重播 重建 重組 重返 重申 重練 重整 重考 重現 重啟 重溫 重置 重打 重聚 重蹈 重印 重製 重演 九重 雙重 多重 萬重 重重疊疊"),
    ("還", "ㄏㄨㄢˊ", "歸還 還給 還書 還錢 還債 還款 償還 退還 返還 發還 交還 代還 還清 還願 還原 還價 還手 還車 奉還 送還"),
    ("為", "ㄨㄟˋ", "因為 為了 為什麼 為何 為此 為您 為你 為我 為他 為她 為它 為誰 為大家 為甚麼 特為 細心為 願為市"),
    ("為", "ㄨㄟˊ", "認為我 以為我 以為你 以為他 以為她 視為他 成為他 成為我 成為你"),
    ("處", "ㄔㄨˇ", "處理 處罰 處分 相處 處於 處置 處方 處境 處女 懲處 論處 處刑 處決 獨處 共處 處世 判處 處以 處斷 裁處 處事"),
    ("調", "ㄉㄧㄠˋ", "調查 調閱 調動 調職 調派 調度 調卷 調任 調換 調取 強調 音調 語調 單調 步調 曲調 腔調 聲調 格調 論調 低調 高調 色調 筆調 對調 調出 調虎離山"),
    ("差", "ㄔㄞ", "出差 郵差 差事 差遣 差旅 欽差 當差 交差"),
    ("差", "ㄘ", "參差"), ("參", "ㄘㄣ", "參差"), ("參", "ㄕㄣ", "人參 海參 參茸"),
    ("參", "ㄘㄢ", "人參加 人參與 人參觀 人參賽"),
    ("乾", "ㄑㄧㄢˊ", "乾坤 乾隆 康乾 乾卦"),
    ("舍", "ㄕㄜˇ", "舍魚 舍生取義 舍我其誰"),
    ("角", "ㄐㄩㄝˊ", "角色 主角 配角 角逐 角力 丑角 名角 要角 女角 男角 口角"),
    ("卷", "ㄐㄩㄢˇ", "蛋卷 花卷 壽司卷 春卷 卷髮 卷起"),
    ("佛", "ㄈㄨˊ", "仿佛"),
    ("與", "ㄩˋ", "參與 與會"), ("與", "ㄩˇ", "與會說 與會議"),
    ("率", "ㄕㄨㄞˋ", "率領 率先 坦率 草率 直率 輕率 率性 表率"),
    ("挑", "ㄊㄧㄠˇ", "挑戰 挑釁 挑撥 挑逗 挑起"),
    ("應", "ㄧㄥˋ", "反應 適應 回應 對應 效應 應用 應付 供應 因應 響應 呼應 應變 應徵 應對 應邀 應酬 應聲 應試 應考 應急 感應 答應 應訊 應景 報應 相應 應戰 應驗 應答"),
    ("予", "ㄩˊ", "予獨愛 予觀夫 予謂菊"),
    ("屬", "ㄓㄨˇ", "屬予作文"),
    ("載", "ㄗㄞˇ", "記載 刊載 登載 轉載 所載 千載 三年五載"),
    ("曾", "ㄗㄥ", "曾孫 曾祖 曾子 曾國藩"),
    ("炸", "ㄓㄚˊ", "炸雞 油炸 煎炸 酥炸 炸得 炸物 炸醬 炸魚 炸蝦 炸薯條 炸豬排"),
    ("種", "ㄓㄨㄥˋ", "種下 栽種 種滿 種植 種菜 種花 種田 種樹 耕種 播種 接種 種地 種的 種了 種稻 種瓜 種豆 種大蒜 認真種"),
    ("種", "ㄓㄨㄥˇ", "這種花 那種花 各種花 一種花 幾種花 這種菜 那種菜 各種菜 一種菜 各種的 這種的 那種的 各種樹 各種豆 各種植 種種的"),
    ("便", "ㄆㄧㄢˊ", "便宜 大腹便便"), ("便", "ㄅㄧㄢˋ", "便宜行事"),
    ("論", "ㄌㄨㄣˊ", "論語"),
    ("寧", "ㄋㄧㄥˋ", "寧可 寧願 寧死 寧缺勿濫"),
    ("稱", "ㄔㄥˋ", "稱職 對稱 相稱 勻稱 稱心"),
    ("冠", "ㄍㄨㄢˋ", "冠軍 奪冠 季冠 衛冕冠軍"),
    ("更", "ㄍㄥ", "更新 更迭 變更 更改 更換 更動 更正 更衣 更生 更替 三更 半夜三更 打更"),
    ("更", "ㄍㄥˋ", "更新鮮 更新奇 更新穎 更正確 更正式 更正面 更生氣 更生動"),
    ("供", "ㄍㄨㄥˋ", "供品 供桌 口供 供奉 供詞 上供"),
    ("薄", "ㄅㄛˋ", "薄荷"), ("薄", "ㄅㄛˊ", "薄霧 薄弱 淺薄 單薄 微薄 稀薄 薄暮"),
    ("累", "ㄌㄟˇ", "日積月累 月累 累積 累計 累犯 累進 積累"),
    ("量", "ㄌㄧㄤˊ", "商量 測量 丈量 衡量 量測 量身 打量 量體溫 估量 思量"),
    ("鋪", "ㄆㄨ", "鋪路 鋪上 鋪床 鋪滿 鋪設 鋪陳 鋪平 鋪在 鋪著 鋪張 平鋪"),
    ("奇", "ㄐㄧ", "奇數"),
    ("曲", "ㄑㄩ", "彎曲 曲折 曲線 委曲 扭曲 歪曲 其曲中規 曲水 曲解"),
    ("中", "ㄓㄨㄥˋ", "其曲中規 中獎 中毒 中暑 中風 中彈 命中 射中 猜中 擊中 看中 打中 考中 切中 中肯 中傷 中計"),
    ("散", "ㄙㄢˇ", "散文 廣陵散 懶散 鬆散 閒散 散漫 散裝 散戶 散兵 藥散 零散 散光"),
    ("散", "ㄙㄢˋ", "閒散步"),
    ("似", "ㄕˋ", "似的"),
    ("興", "ㄒㄧㄥ", "興奮 興建 興起 興盛 復興 新興 振興 興旺 興隆 興亡 興衰 興辦 時興 波不興 興修 興利"),
    ("擔", "ㄉㄢˋ", "擔子 重擔 扁擔 擔中肉"),
    ("大", "ㄉㄞˋ", "大夫"), ("大", "ㄉㄚˋ", "士大夫"),
    ("縫", "ㄈㄥˊ", "裁縫 縫紉 縫補 縫合 縫製 縫衣 縫上"),
    ("號", "ㄏㄠˊ", "哀號 號哭 呼號 號啕"),
    ("好", "ㄏㄠˋ", "好學 好奇 嗜好 愛好 好尚 好客 喜好 好勝 好動 好色 好惡 好戰 好鶴 偏好 好逸惡勞"),
    ("好", "ㄏㄠˇ", "好學生 好學校 好奇怪 好客氣 你好學 剛好學 最好學 正好學"),
    ("喝", "ㄏㄜˋ", "吆喝 喝采 喝令 喝斥 喝彩"),
    ("華", "ㄏㄨㄚˋ", "華陰 華山 華佗 華歆"),
    ("會", "ㄎㄨㄞˋ", "會稽 會計"), ("稽", "ㄐㄧ", "會稽"), ("會", "ㄏㄨㄟˋ", "會計算 會計較 會計畫"),
    ("假", "ㄐㄧㄚˇ", "假扣押 假處分 假執行 假設 假如 假裝 真假 虛假 假的 作假 造假 假冒 假若 假使 假借 假釋 假象 假牙 假髮 何假於 假此科 假話 假貨 假山 半真半假"),
    ("假", "ㄐㄧㄚˋ", "暑假的 寒假的 請假的 放假的 休假的 連假的 年假的 病假的 事假的"),
    ("監", "ㄐㄧㄢˋ", "太監 國子監"),
    ("校", "ㄐㄧㄠˋ", "校對 校正 校稿 檢校 校訂 校閱 校準"),
    ("看", "ㄎㄢ", "看守 看護 看管 看門狗 看家"),
    ("石", "ㄉㄢˋ", "粟一石"), ("食", "ㄙˋ", "食馬者 簞食"),
    ("帖", "ㄊㄧㄝˇ", "軍帖 請帖 喜帖 名帖"), ("帖", "ㄊㄧㄝˋ", "字帖 碑帖"),
    ("吐", "ㄊㄨˋ", "嘔吐 上吐下瀉 吐血"),
    ("相", "ㄒㄧㄤˋ", "相機 照相 丞相 宰相 真相 首相 面相 長相 相片 相簿 相貌 相聲 亮相 將相 王侯將相 吉人天相 相親節目"),
    ("正", "ㄓㄥ", "正月 新正"), ("占", "ㄓㄢ", "占卜 占星 占卦"),
    ("鑽", "ㄗㄨㄢˋ", "鑽石 鑽戒 電鑽"),
    ("著", "ㄓㄨˋ", "著作 著名 名著 顯著 土著 原著 編著 拙著 著稱 著述 著書立說 卓著 巨著 合著 專著 著者"),
    ("著", "ㄓㄜ˙", "著作業 著作文 著名片 著名牌 著書包 著書本 著書名 著書籤 活著作 接著作 跟著作"),
    ("著", "ㄓㄠ", "著急 著涼 著慌"), ("著", "ㄓㄠˊ", "睡著 著火 著迷 點著了 找著"),
    ("著", "ㄓㄨㄛˊ", "著手 著重 著陸 沉著 著想 著色 著裝 著落 著眼於 執著 附著 衣著"),
    ("著", "ㄓㄜ˙", "著手機 著手電 著手臂 著手提 著手指 著重物 著火鍋 著火把 著火車"),
    ("和", "ㄏㄨㄛ˙", "暖和"), ("和", "ㄏㄨㄛˋ", "攪和 和稀泥"), ("和", "ㄏㄨㄛˊ", "和麵"), ("和", "ㄏㄜˊ", "和麵包 和麵條"),
    ("給", "ㄐㄧˇ", "給予 供給 補給 自給 給付 給與 給養 給水 給薪 配給"),
    ("沒", "ㄇㄛˋ", "沒收 淹沒 沉沒 出沒 埋沒 沒落 隱沒 吞沒 覆沒 湮沒 即沒 方沒"), ("沒", "ㄇㄟˊ", "沒收到 沒收拾 沒收據"),
    ("子", "ㄗˇ", "女子 男子 子女 君子 弟子 子弟 電子 分子 原子 質子 量子 粒子 離子 核子 孔子 孟子 荀子 莊子 老子 墨子 韓非子 曾子 王子 公子 太子 天子 父子 母子 親子 種子 子曰 遊子 才子 夫子 子孫 長子 次子 養子 瓜子 蓮子 子房 子夜 子時 子彈 子音 赤子 浪子 甲子 子喬 子猷 子公司 子晉 孺子 宣子 文子 滕子京 壬子 姊子 兄子 宦家子 賈人子 寒家子 多子 子雲 蘇子 瞳子 子非 子母"),
    ("分", "ㄈㄣˋ", "身分 部分 水分 成分 養分 緣分 過分 充分 本分 鹽分 糖分 分量 分內 分外 安分 天分 名分 福分 分子"),
    ("分", "ㄈㄣ", "十分外"),
    ("空", "ㄎㄨㄥˋ", "有空 空位 空閒 空格 空白 空地 空隙 填空 抽空 空檔 沒空 空缺 得空 空出"),
    ("空", "ㄎㄨㄥ", "有空調 有空氣 有空間 沒空調 沒空氣 沒空間 天空白 天空出"),
    ("匙", "ㄔˊ", "湯匙 茶匙"),
    ("塞", "ㄙㄜˋ", "壅塞 阻塞 閉塞 堵塞 栓塞 茅塞頓開"), ("塞", "ㄙㄞˋ", "塞外 邊塞 要塞 塞翁失馬"),
    ("咖", "ㄍㄚ", "咖哩"),
    ("仔", "ㄗˇ", "仔細"),
    ("模", "ㄇㄨˊ", "模樣 模具 模子 模板"),
    ("惡", "ㄨˋ", "可惡 厭惡 憎惡 好惡 羞惡 深惡痛絕 所惡 好逸惡勞"), ("惡", "ㄨ", "惡乎"), ("惡", "ㄜˇ", "惡心"),
    ("創", "ㄔㄨㄤ", "創傷 重創 創口"),
    ("騎", "ㄐㄧˋ", "車騎 坐騎 鐵騎 騎兵"), ("騎", "ㄑㄧˊ", "車騎到 車騎去 車騎得 車騎車 車騎回"),
    ("從", "ㄘㄨㄥ", "從容"),
    ("可", "ㄎㄜˋ", "可汗"), ("汗", "ㄏㄢˊ", "可汗"),
    ("朝", "ㄓㄠ", "朝陽 今朝 朝夕 朝氣 朝露 朝霞 朝會 朝朝暮暮 明朝有意"),
    ("藏", "ㄗㄤˋ", "西藏 寶藏 藏族 藏經"),
    ("傳", "ㄓㄨㄢˋ", "傳記 自傳 水滸傳 列傳 左傳 小傳 白蛇傳 經傳"),
    ("彈", "ㄊㄢˊ", "彈性 彈琴 彈奏 彈唱 彈吉他 彈鋼琴 彈了 彈起 彈跳 反彈 彈出 琴彈之 彈回 彈劾 彈指 彈簧 彈牙"),
    ("當", "ㄉㄤˋ", "適當 恰當 正當 妥當 當作 上當 當成 當真 當機 當鋪 不當 典當 穩當 正正當當 得當 失當 當掉"),
    ("當", "ㄉㄤ", "正當中 正當防衛 不當班 當機立斷"),
    ("倒", "ㄉㄠˇ", "臥倒 跌倒 摔倒 打倒 倒塌 倒閉 倒下 昏倒 倒楣 絆倒 滑倒 推倒 倒在 倒地 倒霉 撲倒 病倒 難倒 倒店"),
    ("間", "ㄐㄧㄢˋ", "間接 間諜 離間 間隔 間斷 間隙 相間 間歇"), ("間", "ㄐㄧㄢ", "時間隔 房間隔"),
    ("降", "ㄒㄧㄤˊ", "投降 降伏 降服 降龍"),
    ("教", "ㄐㄧㄠ", "教我 教你 教他 教她 教您 教書 教媽 教爸 教給 教會我 教會他 教會你 教大家 教同學 教學生 教孩子 教弟 教妹 教得"),
    ("將", "ㄐㄧㄤˋ", "將領 大將 名將 將士 上將 武將 老將 王侯將相 將相"),
    ("強", "ㄑㄧㄤˇ", "勉強 強迫 強求 強詞 強辯 牽強"), ("強", "ㄐㄧㄤˋ", "倔強"),
    ("切", "ㄑㄧㄝ", "切好 切成 切進 切水 切菜 切片 切開 切塊 切割 切換 切碎 切斷 切蛋糕 切肉 切絲 切洋蔥 切除 切磋 切到 切了 切一"),
    ("切", "ㄑㄧㄝˋ", "一切好 一切成 一切都 親切了"),
    ("少", "ㄕㄠˋ", "少年 年少 少女 少爺 逸少 少長咸集 少婦 少將 少主 少東 老少 青少 少林"), ("少", "ㄕㄠˇ", "多少年 不少年 不少女 多少女"),
    ("省", "ㄒㄧㄥˇ", "反省 參省 三省吾身 自省 省思 內省 省悟 省曰"),
    ("盛", "ㄔㄥˊ", "盛飯 盛滿 盛湯 盛水"),
    ("說", "ㄕㄨㄟˋ", "遊說 說服"),
    ("數", "ㄕㄨˇ", "數一數 數不清 數落 數數看 屈指可數 數得"),
    ("宿", "ㄒㄧㄡˋ", "星宿"), ("宿", "ㄒㄧㄡˇ", "一宿沒睡"),
    ("背", "ㄅㄟˋ", "背景 背後 背脊 背部 後背 手背 椅背 其背 不背於 背燈 浹背 背誦 背書 違背 背面 背叛 背影 背離 背對 駝背 書背 刀背 背棄 腹背 摸過背 亂樹背"),
    ("背", "ㄅㄟ", "背書包 後背包"),
    ("豁", "ㄏㄨㄛˋ", "豁然 豁達 豁免"), ("刨", "ㄅㄠˋ", "刨冰"),
    ("了", "ㄌㄧㄠˇ", "了解 不了 不得了 了不起 了結 了斷 了然 明了 末了 沒完沒了 受得了 了卻 一目了然 了無"),
    ("了", "ㄌㄜ˙", "為了解決 除了解 對不了解"),
    ("的", "ㄉㄧˊ", "的確"), ("的", "ㄉㄧˋ", "目的 標的 眾矢之的"),
    ("的", "ㄉㄜ˙", "題目的 科目的 項目的 節目的 數目的 醒目的 盲目的 曲目的 書目的 達標的"),
    ("地", "ㄉㄜ˙", "開心地 安心地 熱心地 耐心地 用心地 細心地 小心地 專心地 用力地 認真地 快樂地 高興地 仔細地 安靜地 迅速地 自然地 不停地 不斷地 溫柔地 努力地 慢慢地 忽然地 突然地 仔細地 親切地 熱情地 大聲地 小聲地 快速地 緩緩地 細語地 轟隆地 熟練地"),
    ("得", "ㄉㄜ˙", "覺得 記得 懂得 免得 值得 曉得 認得 省得 捨得 顯得 使得 變得 長得 弄得 懶得 亮得 吃得 吹得 寫得 拉得 排得 擺得 炸得 煎得 照得 熱得 燙得 甜得 睡得 紅得 奮得 學得 折得 跑得 走得 說得 聽得 看得 做得 打得 玩得 笑得 哭得 唱得 跳得 坐得 站得 過得 來得 穿得 洗得 曬得 烤得 煮得 冷得 累得 忙得 快得 慢得 高得 大得 多得 少得 美得 好得 香得 痛得 氣得 嚇得 急得 開得 關得 拍得 畫得 念得 讀得 背得 騎得 飛得 游得 收得 切得 擦得 掃得 整得 顧得 教得 講得 問得 想得 受得 數得 樂得 靜得 軟得 薄得 厚得 藍得 綠得 白得 黑得 金得 閃得 脆得 嫩得 鮮得 準得 刷得 磨得 泡得 壓得 捲得 貼得 塞得 擠得 疊得 熟得 變得很 差得 難得很 理得井 趕得 抱得 爬得 掛得 映得 顯得很 起得 不由得 鬧得 齊得 存得"),
    ("得", "ㄉㄟˇ", "我得 你得 他得 她得 還得 就得 總得 必得 可得 非得 都得 晚得早"),
    ("得", "ㄉㄜˊ", "我得到 你得到 他得到 她得到 還得到 就得到 可得到 都得到 必得到 可得兼 看得獎 受得獎 不得了 不得已 多得是 收得款 可得而 開得獎 說得獎"),
]


def polyphone_phrases():
    """展開成 {詞: [各字讀音]}；不需覆寫的字留空字串，由單字預設讀音決定。"""
    phrases = {}
    for ch, reading, words in POLYPHONE_WORDS:
        for word in words.split():
            if ch not in word:
                raise ValueError(f"{word} 不含 {ch}")
            syms = phrases.setdefault(word, [""] * len(word))
            for i, c in enumerate(word):
                if c == ch:
                    syms[i] = reading
    return phrases


def update_polyphones_only():
    """不重新下載全字庫，只把多音字修正套用到現有 zhuyin.json。"""
    dest = os.path.join(DATA_DIR, "zhuyin.json")
    with open(dest, encoding="utf-8") as f:
        data = json.load(f)
    data["chars"].update(DEFAULT_FIXES)
    data["phrases"] = polyphone_phrases()
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        f.write("\n")
    print(f"多音字更新完成: {len(DEFAULT_FIXES)} 字、{len(data['phrases'])} 詞")


def load_cns_unicode_maps(base_dir):
    """讀取 CNS 對應至 Unicode 的對照表"""
    cns_to_char = {}
    pattern = os.path.join(base_dir, "Unicode", "CNS2UNICODE_*.txt")
    files = glob.glob(pattern)
    if not files:
        pattern = os.path.join(base_dir, "**", "CNS2UNICODE_*.txt")
        files = glob.glob(pattern, recursive=True)
    for path in files:
        with open(path, encoding="utf-8", errors="ignore") as f:
            for line in f:
                parts = line.strip().split()
                if len(parts) >= 2:
                    cns, uhex = parts[0], parts[1]
                    try:
                        cns_to_char[cns] = chr(int(uhex, 16))
                    except ValueError:
                        pass
    return cns_to_char


def load_cns_phonetics(phonetic_path, cns_to_char):
    """讀取 CNS 注音對照表，並將輕聲記號 ˙ 移至字尾"""
    char_to_phonetics = defaultdict(list)
    with open(phonetic_path, encoding="utf-8", errors="ignore") as f:
        for line in f:
            parts = line.strip().split()
            if len(parts) >= 2:
                cns, bopomofo = parts[0], parts[1]
                if cns in cns_to_char:
                    ch = cns_to_char[cns]
                    # 輕聲符號 ˙ 移至字尾以符合臺灣標準鍵盤敲鍵習慣
                    if bopomofo.startswith("˙"):
                        bopomofo = bopomofo[1:] + "˙"
                    if bopomofo not in char_to_phonetics[ch]:
                        char_to_phonetics[ch].append(bopomofo)
    return char_to_phonetics


def build_zhuyin_dict(char_to_phonetics, old_chars=None):
    """為每個漢字決定標準注音讀音"""
    res = {}
    for ch, phones in char_to_phonetics.items():
        if len(phones) == 1:
            res[ch] = phones[0]
        else:
            # 優先採用臺灣偏好表
            if ch in TAIWAN_PREF and TAIWAN_PREF[ch] in phones:
                res[ch] = TAIWAN_PREF[ch]
            elif old_chars and ch in old_chars and old_chars[ch] in phones:
                res[ch] = old_chars[ch]
            else:
                res[ch] = phones[0]
    return res


def main():
    if "--polyphones" in sys.argv[1:]:
        update_polyphones_only()
        return
    target_dir = sys.argv[1] if len(sys.argv) > 1 else None
    cleanup_dirs = []

    if not target_dir or not os.path.exists(target_dir):
        tmp_dir = os.path.join(ROOT, ".cns_opendata_tmp")
        os.makedirs(tmp_dir, exist_ok=True)
        cleanup_dirs.append(tmp_dir)

        prop_zip = os.path.join(tmp_dir, "Properties.zip")
        map_zip = os.path.join(tmp_dir, "MapingTables.zip")

        print(f"正在下載全字庫屬性資料: {PROPERTIES_URL} ...")
        urllib.request.urlretrieve(PROPERTIES_URL, prop_zip)
        with zipfile.ZipFile(prop_zip) as z:
            z.extractall(tmp_dir)

        print(f"正在下載全字庫對照表: {MAPING_URL} ...")
        urllib.request.urlretrieve(MAPING_URL, map_zip)
        with zipfile.ZipFile(map_zip) as z:
            z.extractall(tmp_dir)

        target_dir = tmp_dir

    try:
        print("解析 CNS2UNICODE 碼表...")
        cns_to_char = load_cns_unicode_maps(target_dir)
        print(f"CNS 映射字元總數: {len(cns_to_char)}")

        phonetic_path = os.path.join(target_dir, "CNS_phonetic.txt")
        if not os.path.exists(phonetic_path):
            found = glob.glob(os.path.join(target_dir, "**/CNS_phonetic.txt"), recursive=True)
            if found:
                phonetic_path = found[0]

        print(f"解析注音資料表: {phonetic_path} ...")
        char_to_phones = load_cns_phonetics(phonetic_path, cns_to_char)
        print(f"收錄注音之漢字數: {len(char_to_phones)}")

        # 讀取舊注音庫以保留合理的歷史單字選擇
        old_path = os.path.join(DATA_DIR, "zhuyin.json")
        old_chars = {}
        if os.path.exists(old_path):
            try:
                with open(old_path, encoding="utf-8") as f:
                    old_data = json.load(f)
                    old_chars = old_data.get("chars", old_data)
            except Exception:
                pass

        new_chars = build_zhuyin_dict(char_to_phones, old_chars)

        # 題庫覆蓋度檢驗
        data_path = os.path.join(DATA_DIR, "data.json")
        data = json.load(open(data_path, encoding="utf-8"))
        used = set()
        for pool in data.values():
            for item in pool.get("texts", []):
                used.update(item.get("text", ""))

        import unicodedata
        han_used = [c for c in used if "\u4e00" <= c <= "\u9fff" or unicodedata.category(c) == "Lo"]
        uncovered = [c for c in han_used if c not in new_chars]
        print(f"題庫漢字覆蓋率: {len(han_used) - len(uncovered)} / {len(han_used)}")
        if uncovered:
            print("未覆蓋漢字:", "".join(uncovered))

        new_chars.update(DEFAULT_FIXES)
        new_phrases = polyphone_phrases()

        out_data = {
            "chars": new_chars,
            "phrases": new_phrases
        }

        dest = os.path.join(DATA_DIR, "zhuyin.json")
        with open(dest, "w", encoding="utf-8") as f:
            json.dump(out_data, f, ensure_ascii=False, separators=(",", ":"))
            f.write("\n")

        print(f"zhuyin.json 寫入完成: {len(new_chars)} 字, 檔案大小 {os.path.getsize(dest)} bytes -> {dest}")

    finally:
        for d in cleanup_dirs:
            if os.path.exists(d):
                import shutil
                shutil.rmtree(d, ignore_errors=True)


if __name__ == "__main__":
    main()

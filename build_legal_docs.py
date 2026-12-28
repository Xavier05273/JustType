#!/usr/bin/env python3
"""從官方網站重建「一般法律公文」與「訴訟法律公文」題庫。

題目文字全部由程式從官方網頁擷取，不手寫、不改字：
  - 法條、大法官解釋：全國法規資料庫 https://law.moj.gov.tw
  - 公文：總統府公報 https://www.president.gov.tw/Page/129

只調整排版：
  - 條號（或解釋字號）自成第一行，項、款、目各自一行，不保留縮排
  - 大法官解釋在網頁上每 34 字左右就硬換行，這裡接回同一段
  - 公文保留「令」的名稱、日期、字號與本文，不收附件連結與首長署名

用法：
  python3 build_legal_docs.py          重建 data/data.json 的兩個分類
  python3 build_legal_docs.py --check  重新下載官方原文，與 data/data.json 逐字比對（不寫檔）
"""
import html
import http.cookiejar
import json
import os
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor

# 總統府網站會先設定 cookie 再轉址回同一頁，需要能保存 cookie
OPENER = urllib.request.build_opener(
    urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
DATA_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data", "data.json")

# (法規代碼, 題目用名稱, 官方名稱, 條號)
GENERAL_LAWS = [
    ("A0000001", "憲法", "中華民國憲法", ["8", "57"]),
    ("A0000002", "憲法增修條文", "中華民國憲法增修條文", ["5"]),
    ("B0000001", "民法", "民法", ["14", "187", "799", "1030-1", "1052", "1055-1"]),
    ("C0000001", "刑法", "中華民國刑法", ["51", "74", "80"]),
    ("J0070017", "著作權法", "著作權法", ["65", "88"]),
    ("I0050021", "個人資料保護法", "個人資料保護法", ["8", "19", "20"]),
    ("K0040012", "道路交通管理處罰條例", "道路交通管理處罰條例", ["43"]),
    ("D0050071", "家庭暴力防治法", "家庭暴力防治法", ["2"]),
    ("A0030055", "行政程序法", "行政程序法", ["11", "64", "128"]),
    ("J0170001", "消費者保護法", "消費者保護法", ["19"]),
    ("S0020038", "公務員服務法", "公務員服務法", ["14"]),
    ("N0030001", "勞動基準法", "勞動基準法", ["12", "14", "38"]),
    ("I0020004", "國家賠償法", "國家賠償法", ["3"]),
    ("D0070118", "公寓大廈管理條例", "公寓大廈管理條例", ["16"]),
    ("J0150002", "公平交易法", "公平交易法", ["21"]),
]
LITIGATION_LAWS = [
    ("B0010001", "民事訴訟法", "民事訴訟法", ["32", "116", "149", "244", "249", "255", "270-1", "447"]),
    ("C0010001", "刑事訴訟法", "刑事訴訟法", ["31", "93", "101", "228", "253-2", "376", "455-2"]),
    ("A0030154", "行政訴訟法", "行政訴訟法", ["57", "111", "229"]),
    ("A0030159", "憲法訴訟法", "憲法訴訟法", ["15"]),
    ("B0010004", "強制執行法", "強制執行法", ["4", "77", "122"]),
    ("B0010048", "家事事件法", "家事事件法", ["10"]),
    ("A0030020", "訴願法", "訴願法", ["56", "77", "97"]),
    ("A0030023", "行政執行法", "行政執行法", ["7", "19"]),
    ("A0030320", "國民法官法", "國民法官法", ["13"]),
    ("I0020001", "仲裁法", "仲裁法", ["13"]),
]
# 司法院大法官解釋（解釋文）
INTERPRETATIONS = [384, 443, 507, 509, 590, 626, 631, 654, 681,
                   689, 690, 696, 704, 716, 725, 727, 736, 737]
# 總統府公報：(公報內容頁編號, 該頁第幾則令, 分類)
GAZETTE = [
    (50241, 0, "褒揚令"), (50264, 0, "褒揚令"), (50291, 1, "褒揚令"),
    (50315, 0, "法律公布令"), (50349, 0, "褒揚令"), (50349, 1, "褒揚令"),
    (50395, 1, "褒揚令"), (50401, 2, "褒揚令"), (50412, 0, "褒揚令"),
    (50435, 0, "褒揚令"), (50440, 0, "褒揚令"), (50440, 1, "褒揚令"),
    (50444, 0, "褒揚令"), (50471, 0, "褒揚令"), (50486, 0, "褒揚令"),
]


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    for attempt in range(3):
        try:
            with OPENER.open(req, timeout=60) as res:
                return res.read().decode("utf-8")
        except OSError:
            if attempt == 2:
                raise


def plain(fragment):
    return html.unescape(re.sub(r"<[^>]+>", "", fragment)).strip()


def must(match, what):
    if not match:
        raise SystemExit(f"官方頁面找不到{what}，請確認網頁格式或條文是否已變更")
    return match


def law_items(pcode, name, official, numbers, page):
    items = []
    must(re.search(rf">\s*{official}\s*</a>", page), official)
    for no in numbers:
        row = must(re.search(
            rf'name="{no}">(第 {no} 條)</a></div><div class="col-data"><div class="law-article">(.*?)</div></div>',
            page, re.S), f"{name}第 {no} 條")
        lines = [plain(l) for l in re.findall(r'<div class="line-[^"]*">(.*?)(?:</div>|$)', row[2], re.S)]
        items.append({
            "text": "\n".join([f"{name}{row[1]}"] + lines),
            "category": name,
            "source": f"{official}{row[1]}",
            "url": f"https://law.moj.gov.tw/LawClass/LawSingle.aspx?pcode={pcode}&flno={no}",
        })
    return items


def interpretation_url(no):
    return f"https://law.moj.gov.tw/LawClass/ExContent.aspx?ty=C&CC=D&CNO={no}"


def interpretation_item(no, page):
    title = f"釋字第 {no} 號"
    must(re.search(rf"解釋字號：</div>.{{0,400}}?{title}", page, re.S), title)
    body = must(re.search(r'解釋文：</div>\s*<div class="col-td text-pre">(.*?)</div>', page, re.S), f"{title}解釋文")
    # 行首四個半形空格是新段落，其餘換行是網頁的固定行寬
    paragraphs = re.split(r"(?:^|\r?\n) {4}(?=\S)", html.unescape(body[1]))
    lines = [re.sub(r"\s", "", p) for p in paragraphs if p.strip()]
    return {
        "text": "\n".join([title] + lines),
        "category": "大法官解釋",
        "source": f"司法院{title}解釋文",
        "url": interpretation_url(no),
    }


def gazette_url(page_id):
    return f"https://www.president.gov.tw/Page/294/{page_id}"


def gazette_item(page_id, index, category, page):
    article = must(re.search(r'<div class="article1">(.*?)</div>', page, re.S), f"公報 {page_id}")[1]
    volume = must(re.search(r"號次：(第\d+號)", article), "公報號次")[1]
    article = re.sub(r"(?s)<h4.*?</h4>", "", article)
    text = plain(re.sub(r"(?i)<br\s*/?>|</p>", "\n", article)).replace("[pdf]", "")
    lines = [l.strip() for l in text.split("\n") if l.strip()]
    starts = [i for i, l in enumerate(lines) if l == "總統令"]
    order = lines[starts[index]:(starts + [len(lines)])[index + 1]]
    end = next(i for i, l in enumerate(order) if re.match(r"總\s*統\s", l))
    order = order[:end]
    must(re.match(r"中華民國\d+年\d+月\d+日$", order[1]), "發文日期")
    must(re.match(r"華總.*字第\d+號$", order[2]), "發文字號")
    return {
        "text": "\n".join(order),
        "category": category,
        "source": f"總統府公報{volume}，{order[1]}{order[2]}令",
        "url": gazette_url(page_id),
    }


def build():
    laws = GENERAL_LAWS + LITIGATION_LAWS
    law_url = "https://law.moj.gov.tw/LawClass/LawAll.aspx?pcode="
    urls = ([law_url + law[0] for law in laws]
            + [interpretation_url(n) for n in INTERPRETATIONS]
            + sorted({gazette_url(g[0]) for g in GAZETTE}))
    with ThreadPoolExecutor(6) as pool:
        pages = dict(zip(urls, pool.map(fetch, urls)))

    def collect(selection, sub):
        return [{**item, "sub": sub} for law in selection
                for item in law_items(*law, pages[law_url + law[0]])]

    general = collect(GENERAL_LAWS, "一般法律") + [
        {**gazette_item(*g, pages[gazette_url(g[0])]), "sub": "普通公文"} for g in GAZETTE]
    litigation = collect(LITIGATION_LAWS, "訴訟法律") + [
        {**interpretation_item(n, pages[interpretation_url(n)]), "sub": "訴訟公文"} for n in INTERPRETATIONS]
    for item in general + litigation:
        # 官方網頁偶有打不出來的異體符號（如以注音ㄧ代替一）；原文不能改，遇到就換一題
        odd = re.findall(r"[^\u4e00-\u9fff0-9 \n\-、。，：；「」『』《》〈〉（）]", item["text"])
        if odd:
            raise SystemExit(f"{item['source']}含不易輸入的字元 {odd}，請改選其他題目")
    keys = ("id", "text", "category", "sub", "source", "url")
    return {
        key: {"texts": [{k: {**item, "id": f"{prefix}_{i:03d}"}[k] for k in keys}
                        for i, item in enumerate(items, 1)]}
        for key, prefix, items in (("general_legal_docs", "gl", general),
                                   ("litigation_legal_docs", "ll", litigation))
    }


def main():
    with open(DATA_PATH, encoding="utf-8") as f:
        data = json.load(f)
    built = build()
    if "--check" in sys.argv:
        bad = 0
        for key, pool in built.items():
            current = data[key]["texts"]
            for old, new in zip(current, pool["texts"]):
                if old != new:
                    bad += 1
                    print(f"不一致：{old['id']} {new['source']}")
            bad += abs(len(current) - len(pool["texts"]))
            print(f"{key}：比對 {len(current)} 題")
        if bad:
            raise SystemExit(f"有 {bad} 題與官方原文不同")
        print("全部與官方原文逐字相同")
        return
    data.update(built)
    with open(DATA_PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    for key, pool in built.items():
        lengths = [len(t["text"]) for t in pool["texts"]]
        print(f"{key}：{len(lengths)} 題，{min(lengths)}–{max(lengths)} 字")


if __name__ == "__main__":
    main()

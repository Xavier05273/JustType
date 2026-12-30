# JustType — 繁體中文打字練習

> 🌐 **線上體驗**：[https://justtype.tw](https://justtype.tw)

輕量、解壓就能跑，練習功能不需要後端，免安裝開啟即用。共 959 題。

## 模式

| 模式 | 題數 | 玩法 |
|---|---|---|
| 單字 | 494 | 常用詞，10 題一輪 |
| 短句子 | 115 | 日常短句，5 題一輪 |
| 小短文 | 60 | 80–88 字，一篇一輪 |
| 長文章 | 36 | 231–274 字，一篇一輪 |
| 生活情境題 | 40 | LINE 對話格式，一題一輪 |
| 生活情境題 Beta | 4 | 可選回覆走不同分支的劇情對話，一篇一輪；點生活情境題後選「新版」 |
| 中英雜燴 | 60 | 中英混排日常句，一題一輪 |
| 文言文 | 57 | 古文與志怪節錄，一題一輪 |
| 一般法律公文 | 45 | 一般法律＋總統令，一題一輪 |
| 訴訟法律公文 | 48 | 程序法＋大法官解釋，一題一輪 |

## 怎麼跑

### 1. 線上直接玩（免安裝）
前往 [https://justtype.tw](https://justtype.tw) 開啟瀏覽器即可直接開始練習。

### 2. 本地端執行
```sh
./serve.sh
# 或
python3 serve.py 8092
```

瀏覽器開 `http://127.0.0.1:8092/`。不要直接雙擊 `index.html`，`data.json` 的 fetch 在 `file://` 會被擋。

## 功能

- 逐字判定：對綠、錯紅、當前字底線提示
- 計時與結算：字／分鐘、正確率、答對字數、個人最佳，存在本機 `localStorage`
- 弱點字排行：綜合弱點／最常打錯／最容易卡 三種排序，可直接練排行上的字；資料存在本機 IndexedDB，隨成績匯出匯入
- 無盡模式（預設關閉）：不結算、自動跳下一題
- 鍵位提示：注音／倉頡／嘸蝦米／速成 四版面，一次只亮下一鍵
- 拆字提示：倉頡／嘸蝦米／速成 可切換，跟著打字進度更新
- 標點寬容：半形與全形 `, . ! ? ; :` `，。！？；：` 互通
- 注音組字期間不計分，誤入英文字母自動攔截清除並震動提示，無損保留練習進度
- 生活情境題 Beta 可切換聊天畫面主題：LINE、Messenger、Instagram、Telegram、Discord、ChatGPT
- 深色模式、首頁輪播選關
- 意見回饋：右上角「訊息 !」按鈕，免帳號直接送出，可選填裝置與瀏覽器類型

## 檔案

- `index.html`、`style.css`、`app.js` — 頁面、樣式與打字引擎
- `assets/` — favicon 圖示
- `data/` — 題庫與字庫：`data.json`（題庫）、`zhuyin.json`（注音，源自 CNS11643 全字庫）、`cangjie.json`（倉頡，源自 Cangjie3-Plus，速成由倉頡推導）
- `build_cangjie.py` — 重建倉頡拆字字庫（Cangjie3-Plus）
- `build_zhuyin.py` — 重建注音字庫（全字庫 CNS11643）
- `build_legal_docs.py` — 從官方網站重建法律公文題庫
- `stamp_version.py` — 替樣式與程式檔網址加上版本號（合併到 `main` 後自動執行）
- `feedback-worker/` — 意見回饋的接收端（Cloudflare Worker + D1），與網站分開部署
- `serve.py`、`serve.sh` — 靜態伺服器
- `validate_queue.js` — 抽題回歸門（`node validate_queue.js`）

## 嘸蝦米支援

因版權限制，本站不內建嘸蝦米碼表。當選擇嘸蝦米輸入法模式時，可直接拖曳或選取您的 `.cin` 檔（例如 `liu.cin`），於瀏覽器本地解析並存於 IndexedDB，開機即練。

## 題庫來源

- 單字、句子、小短文、長文章、生活情境、中英雜燴：原創撰寫
- 文言文：古代公有領域文本，已轉為台灣常用繁體
- 法律條文、大法官解釋：全國法規資料庫（law.moj.gov.tw）原文
- 公文：總統府公報（www.president.gov.tw）刊載的總統令原文
- 每題的 `source`、`url` 記錄出處；`python3 build_legal_docs.py --check` 可重新抓官方原文逐字比對

## 授權

- 程式碼與原創文件：AGPL-3.0 License（見 `LICENSE`）
- `cangjie.json`：MIT
- 詳見 `NOTICE` 與 `LICENSES/`

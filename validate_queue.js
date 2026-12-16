// validate_queue.js — 抽題隊列回歸門（直接載入 js/queue.js 來跑，跑真碼）
// 用法：node validate_queue.js
//
// js/queue.js 是沒有相依的 ES module，這裡以 data: URL 動態 import，
// 不需要 package.json 的 "type": "module"，也不是複製原型。

"use strict";
const fs = require("fs");
const assert = require("assert");
const path = require("path");

const queueSrc = fs.readFileSync(path.join(__dirname, "js", "queue.js"), "utf-8");
const appSrc = fs.readFileSync(path.join(__dirname, "app.js"), "utf-8");

assert(appSrc.includes('from "./js/queue.js"'), "app.js 沒有使用 js/queue.js");
assert(!/function (shuffleArray|buildQueue|nextFromQueue|pick)\(/.test(appSrc), "app.js 殘留重複的抽題函式");

const DATA = JSON.parse(fs.readFileSync(path.join(__dirname, "data", "data.json"), "utf-8"));
const MODES = [
  { key: "words", dataKey: "words" },
  { key: "sentences", dataKey: "sentences" },
  { key: "articles_punct", dataKey: "articles_punct" },
  { key: "long_articles", dataKey: "long_articles" },
  { key: "life_situations", dataKey: "life_situations" },
  { key: "mixed_zh_en", dataKey: "mixed_zh_en" },
  { key: "general_legal_docs", dataKey: "general_legal_docs" },
  { key: "litigation_legal_docs", dataKey: "litigation_legal_docs" },
  { key: "classical_texts", dataKey: "classical_texts" },
];

const LS_LAST = "tp-lite-last-v1";
const store = {};
const loadJSON = (k, d) => (store[k] ? JSON.parse(store[k]) : JSON.parse(JSON.stringify(d)));
const saveJSON = (k, v) => { store[k] = JSON.stringify(v); };

async function main() {
  const queue = await import("data:text/javascript;charset=utf-8," + encodeURIComponent(queueSrc));
  const { QUEUE } = queue;
  const buildQueue = (modeKey) => queue.buildQueue(modeKey, MODES, DATA);
  const nextFromQueue = (modeKey) => queue.nextFromQueue(modeKey, MODES, DATA, loadJSON, saveJSON, LS_LAST);

  function resetMode(modeKey) {
    delete QUEUE[modeKey];
    delete store[LS_LAST];
  }

  // (1) sentences（115 題池）115 連抽零重複 + 第 116 題跨邊界不同題
  {
    resetMode("sentences");
    const seen = new Set();
    let prev = null;
    for (let i = 0; i < 116; i++) {
      const item = nextFromQueue("sentences");
      if (i < 115) {
        assert(!seen.has(item.id), `sentences 第 ${i} 抽重複: ${item.id}`);
        seen.add(item.id);
      } else {
        assert(item.id !== prev, "sentences 跨重洗邊界連續重複");
      }
      prev = item.id;
    }
    console.log("PASS sentences: 115 題整池零重複、跨邊界第 116 題不同題");
  }

  // (2) words（494 題池）494 連抽零重複 + 第 495 題跨邊界不同題
  {
    resetMode("words");
    const seen = new Set();
    let prev = null;
    for (let i = 0; i < 495; i++) {
      const item = nextFromQueue("words");
      if (i < 494) {
        assert(!seen.has(item.id), `words 第 ${i} 抽重複: ${item.id}`);
        seen.add(item.id);
      } else {
        assert(item.id !== prev, "words 跨重洗邊界連續重複");
      }
      prev = item.id;
    }
    console.log("PASS words: 494 題整池零重複、跨邊界第 495 題不同題");
  }

  // (3) LS_LAST skip：把 LS_LAST 設定為 queue 首題 id → nextFromQueue 應 skip 回傳第二題
  {
    resetMode("classical_texts");
    buildQueue("classical_texts");
    store[LS_LAST] = JSON.stringify({ classical_texts: QUEUE["classical_texts"].order[0] });
    const got = nextFromQueue("classical_texts");
    assert.strictEqual(got.id, QUEUE["classical_texts"].order[1], "LS_LAST=首題時應 skip 到第二題");
    console.log("PASS LS_LAST skip: 首題與上一題相同時跳過");
  }

  // (4) 小池 articles_punct（30 題）30 連抽零重複 + 第 31 題跨邊界不同題
  {
    resetMode("articles_punct");
    const seen = new Set();
    let prev = null;
    for (let i = 0; i < 31; i++) {
      const item = nextFromQueue("articles_punct");
      if (i < 30) {
        assert(!seen.has(item.id), `articles_punct 第 ${i} 抽重複: ${item.id}`);
        seen.add(item.id);
      } else {
        assert(item.id !== prev, "articles_punct 跨重洗邊界連續重複");
      }
      prev = item.id;
    }
    console.log("PASS articles_punct: 30 題整池零重複、31 題跨邊界不同題");
  }

  console.log("\nALL PASS");
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});

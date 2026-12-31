// app.js — JustType 繁體中文打字練習核心主程式
// 模組化重構：各專門功能已拆分至 js/ 目錄（constants, storage, queue, cin-parser, bottlenecks, weakness, chart, keyboard, decomp-wheel, chat-mode, carousel）

import {
  LS_BEST, LS_HIST, LS_LAST, LS_THEME, LS_FONT, LS_ENDLESS, LS_ONKB, LS_LAYOUT, LS_DECOMP,
  LS_CUSTOM_TEXT, LS_CUSTOM_WORDS, LS_CHAT_THEME, LS_SETTLE_COUNT, ANSI_KEYBOARD_ROWS, BOPOMOFO_TO_KEY, CODE_TO_KEY,
  CANGJIE_RADICAL, CANGJIE_RADICAL_TO_KEY, PUNCT_KEY_MAP, PUNCT_MAP, ROUND_TARGET, MODES,
  LEGACY_MODE_TITLES, ANIMATION_PHASE, ME, norm, escapeHtml, fmtTime
} from "./js/constants.js?v=4900e372ab";

import {
  loadJSON, saveJSON, loadBest, loadHist, openIndexedDB, loadTableFromIDB, saveTableToIDB,
  fetchOrLoadCached, removeTablesFromIDB, loadBoshiamyFromIDB, saveBoshiamyToIDB,
  updateTableInIDB, IDB_KEY_BOSHIAMY, IDB_KEY_ZHUYIN, IDB_KEY_CANGJIE, IDB_KEY_WEAKNESS, IDB_OLD_KEYS
} from "./js/storage.js?v=4900e372ab";

import { parseCinTable } from "./js/cin-parser.js?v=4900e372ab";
import { zhuyinAt } from "./js/zhuyin.js?v=4900e372ab";
import { analyzeBottlenecks, generateBottleneckDrill } from "./js/bottlenecks.js?v=4900e372ab";
import {
  createTracker, interruptTracker, observe, trackedCells, recordCells, emptyWeakness, mergeWeakness,
  rankWeakness, WEAKNESS_VIEWS
} from "./js/weakness.js?v=4900e372ab";
import {
  renderResultChart, setupChartInteractions, setLastResultTelemetry, getLastResultTelemetry
} from "./js/chart.js?v=4900e372ab";

import {
  buildOnKeyboard, flashKeyElement, clearKeyError, findOnKbKey, setExpectedKey,
  getCurrentExpectedKey, clearCurrentExpectedKey
} from "./js/keyboard.js?v=4900e372ab";

import {
  DECOMP_METHODS, DECOMP_RING_STEP, DECOMP_RING_RADIUS, lookupCangjieForChar,
  radicalsForCode, suchengCodeForChar, decompositionFor, decompositionCardHTML, methodLabel, methodIndex,
  getDecompWheel, clearDecompWheel, setDecompWheelTarget, buildDecompWheel,
  updateDecompWheelCardText, setDecompWheelChar, bindDecompWheelEvents
} from "./js/decomp-wheel.js?v=4900e372ab";

import {
  buildChatState, chooseReply, choicePreview, remainingReplyChars, CHAT_THEMES, normalizeChatTheme
} from "./js/chat-mode.js?v=4900e372ab";

import { parseWordList, wordListError, decodeWordFile } from "./js/word-list.js?v=4900e372ab";
import { FEEDBACK_MAX, submitFeedback } from "./js/feedback.js?v=4900e372ab";

// ---- DOM 選擇器與快取節點 ----
const $ = (s) => document.querySelector(s);
const homeView = $("#homeView");
const practiceView = $("#practiceView");
const modeGrid = $("#modeGrid");
const resultOverlay = $("#resultOverlay");
const endlessCheck = $("#endlessCheck");
const endlessLabel = $("#endlessLabel");
const settleCountInput = $("#settleCountInput");
const carouselViewport = $("#carouselViewport");
const carouselDots = $("#carouselDots");
const carouselPrev = $("#carouselPrev");
const carouselNext = $("#carouselNext");
const onKeyboardCheck = $("#onKeyboardCheck");
const layoutLabel = $("#layoutLabel");
const onKeyboardWrap = $("#onKeyboardWrap");
const onKeyboard = $("#onKeyboard");
const layoutSelect = $("#layoutSelect");
const chatThemeSelect = $("#chatThemeSelect");
const cangjieHint = $("#cangjieHint");
const statsOverlay = $("#statsOverlay");
const boshiamyImportOverlay = $("#boshiamyImportOverlay");
const closeBoshiamyModalBtn = $("#closeBoshiamyModalBtn");
const cancelBoshiamyBtn = $("#cancelBoshiamyBtn");
const boshiamyDropzone = $("#boshiamyDropzone");
const boshiamyFileInput = $("#boshiamyFileInput");
const selectBoshiamyFileBtn = $("#selectBoshiamyFileBtn");
const boshiamyStatusMsg = $("#boshiamyStatusMsg");
const statsBtn = $("#statsBtn");
const closeStatsBtn = $("#closeStatsBtn");
const exportStatsBtn = $("#exportStatsBtn");
const importStatsBtn = $("#importStatsBtn");
const statsFileInput = $("#statsFileInput");
const statsMsg = $("#statsMsg");
const weaknessTabs = document.querySelectorAll(".weakness-tabs");
const weaknessList = $("#weaknessList");
const weaknessActions = $("#weaknessActions");
const practiceWeaknessBtn = $("#practiceWeaknessBtn");
const moreWeaknessBtn = $("#moreWeaknessBtn");
const weaknessPage = $("#weaknessPage");
const weaknessFullList = $("#weaknessFullList");
const closeWeaknessPageBtn = $("#closeWeaknessPageBtn");
const WEAKNESS_TOP = 10; // 統計視窗列出的字數，也是一次練習的字數
const backHomeBtn = $("#backHomeBtn");
const changeCustomTextBtn = $("#changeCustomTextBtn");
const customTextOverlay = $("#customTextOverlay");
const chatVersionOverlay = $("#chatVersionOverlay");
const feedbackOverlay = $("#feedbackOverlay");
const closeCustomTextBtn = $("#closeCustomTextBtn");
const cancelCustomBtn = $("#cancelCustomBtn");
const startCustomBtn = $("#startCustomBtn");
const customTextInput = $("#customTextInput");
const customCharCount = $("#customCharCount");
const toggleJsonModeBtn = $("#toggleJsonModeBtn");
const customErrorMsg = $("#customErrorMsg");
const customModalSub = $("#customModalSub");

let isCustomJsonMode = false;
let openCustomTextModal = null;
let closeCustomTextModal = null;
const customWordsOverlay = $("#customWordsOverlay");
let openCustomWordsModal = null;
let closeCustomWordsModal = null;
let openBoshiamyModal = null;
let closeBoshiamyModal = null;
let closeWeaknessPage = null;
let escConfirmTimer = null;
let escConfirmActive = false;
let resultTimeoutId = null;

let DATA = null;
let ZHUYIN = null;
let CANGJIE = null;
let BOSHIAMY = null;
let decompMethod = "cangjie";
let state = null;
let carousel = null;
let currentBottleneckDrillText = "";

// 觸控手機（直向或橫向）。用 any-pointer：部分附觸控筆的手機主要指標會回報 fine
const PHONE_QUERY = window.matchMedia("(any-pointer: coarse) and (max-width: 680px), (any-pointer: coarse) and (max-height: 500px)");

// ---- 抽題隊列（Queue 演算法相容區）----
const QUEUE = {};

function shuffleArray(arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildQueue(modeKey) {
  const mode = MODES.find((m) => m.key === modeKey);
  const items = DATA[mode.dataKey].texts;
  const order = shuffleArray(items.map((it) => it.id));
  QUEUE[modeKey] = { order, cursor: 0 };
  return order;
}

function nextFromQueue(modeKey) {
  const mode = MODES.find((m) => m.key === modeKey);
  const items = DATA[mode.dataKey].texts;
  const byId = new Map(items.map((it) => [it.id, it]));
  let q = QUEUE[modeKey];
  if (!q || q.cursor >= q.order.length) buildQueue(modeKey);
  q = QUEUE[modeKey];
  let item = byId.get(q.order[q.cursor++]);
  const last = loadJSON(LS_LAST, {});
  if (item && items.length > 1 && last[modeKey] === item.id && q.cursor < q.order.length) {
    item = byId.get(q.order[q.cursor++]);
  }
  if (item) {
    last[modeKey] = item.id;
    saveJSON(LS_LAST, last);
  }
  return item;
}

// ---- 打字速度與統計計算核心 ----
function effectiveStats(totalTyped, totalCorrect, rawSec, totalKeys) {
  const floorSec = Math.max(1.0, totalCorrect * 0.20);
  const effSec = Math.max(rawSec || 0, floorSec);
  const anomalous = (rawSec || 0) < floorSec * 0.6 && totalCorrect >= 5;
  // WPM: 實際打了多少字，除以秒數換算為每分鐘（即 (字數 / 秒數) * 60，不套用 / 5 死公式）
  const wpm = effSec > 0 ? Math.round(totalCorrect / (effSec / 60)) : 0;
  // CPM: 實際按了多少鍵，換算為每分鐘（即 (按鍵數 / 秒數) * 60）
  const keys = Math.max(totalKeys != null ? totalKeys : 0, totalTyped || 0);
  const cpm = effSec > 0 ? Math.round(keys / (effSec / 60)) : 0;
  const acc = totalTyped > 0 ? Math.round((totalCorrect / totalTyped) * 1000) / 10 : 100;
  return { sec: effSec, rawSec: rawSec || 0, wpm, cpm, acc, anomalous, totalTyped, totalCorrect, totalKeys: keys };
}

// ---- 生活情境題回合排程 ----
// life_situations 是舊版（40 題 LINE 對話），life_stories 是新版 Beta（可選回覆的劇情）
function isChatMode(modeKey) {
  return modeKey === "life_situations" || modeKey === "life_stories";
}

function isChatBeta() {
  return state.modeKey === "life_stories";
}

// 舊版流程維持 Beta 推出前的樣子；新版轉正後，這三個函數與 isChatBeta 的判斷可以整段刪除
function oldOpponentEnter() {
  const next = state.chatSegs[state.chatVisible];
  if (!next || next.isMe) return oldUserTyping();
  state.chatVisible++;
  lifePhase(ANIMATION_PHASE.OPPONENT_ENTERING);
  lifeSchedule(oldUserTyping, 1000);
}

function oldUserTyping() {
  if (state.lineIdx >= state.lines.length) lifeCompleted();
  else lifeUserTyping();
}

function oldUserSent() {
  state.chatVisible++;
  state.lineIdx++;
  lifePhase(ANIMATION_PHASE.USER_SENT);
  lifeSchedule(() => {
    lifePhase(ANIMATION_PHASE.PAUSE_BRIEF);
    lifeSchedule(oldOpponentEnter, 1300);
  }, 1100);
}

function lifeSchedule(fn, ms) {
  if (state.animTimer) clearTimeout(state.animTimer);
  state.animTimer = setTimeout(() => {
    state.animTimer = null;
    if (!state || state.finished) return;
    fn();
  }, ms);
}

function lifeKick() {
  if (!state || !isChatMode(state.modeKey)) return;
  lifePhase(ANIMATION_PHASE.IDLE);
  lifeSchedule(isChatBeta() ? lifeNext : oldOpponentEnter, 700);
}

function lifePhase(phase) {
  state.animationPhase = phase;
  renderPractice();
  paint();
}

// 依劇本決定下一步：對方講話、輪到玩家打字、選回覆，或結束
function lifeNext() {
  const next = state.chatSegs[state.chatVisible];
  if (!next) {
    if (state.chatChoices) lifeChoosing();
    else lifeCompleted();
  } else if (next.isMe) {
    lifeUserTyping();
  } else if (state.chatVisible === 0) {
    lifeOpponentEnter();
  } else {
    lifePhase(ANIMATION_PHASE.PAUSE_BRIEF);
    lifeSchedule(lifeOpponentEnter, Math.min(1600, 600 + Array.from(next.text || "一張圖片要選一下").length * 70));
  }
}

// 最後一則訊息多停一下再結算，讓玩家看完結局
function lifeScheduleNext() {
  const more = state.chatVisible < state.chatSegs.length || state.chatChoices;
  const last = state.chatSegs[state.chatVisible - 1];
  lifeSchedule(lifeNext, !more ? 1800 : last && last.image ? 2200 : 900); // 圖片多留一點時間看
}

function lifeOpponentEnter() {
  state.chatVisible++;
  lifePhase(ANIMATION_PHASE.OPPONENT_ENTERING);
  lifeScheduleNext();
}

function lifeUserTyping() {
  lifePhase(ANIMATION_PHASE.USER_TYPING);
  focusCurrent();
}

// 目前這句打滿了沒（有錯字也可以送，和按 Enter 一樣）
function lifeCanSend() {
  if (isInputLocked() || state.composing) return false;
  return Array.from(state.inputs[state.lineIdx] || "").length >= Array.from(state.lines[state.lineIdx] || "").length;
}

function lifeTrySend() {
  if (lifeCanSend()) lifeUserSent();
  else if (!isInputLocked()) hint("這句還沒打完");
}

function lifeUserSent() {
  if (!isChatBeta()) return oldUserSent();
  state.chatVisible++;
  state.lineIdx++;
  const next = state.chatSegs[state.chatVisible];
  // 連續好幾句都是自己講的：馬上接下一句，計時不中斷
  if (next && next.isMe) {
    lifeUserTyping();
    return;
  }
  pauseTimer();
  lifePhase(ANIMATION_PHASE.USER_SENT);
  lifeScheduleNext();
}

function lifeChoosing() {
  state.choiceIdx = -1;
  lifePhase(ANIMATION_PHASE.CHOOSING);
  focusCurrent();
}

function lifeMoveChoice(step) {
  const count = state.chatChoices.length;
  state.choiceIdx = state.choiceIdx < 0 ? (step > 0 ? 0 : count - 1) : (state.choiceIdx + step + count) % count;
  document.querySelectorAll(".chat-choice").forEach((b, i) => {
    b.classList.toggle("is-active", i === state.choiceIdx);
    if (i === state.choiceIdx) b.scrollIntoView({ block: "nearest" });
  });
}

function lifeChoose(index) {
  if (!state || state.animationPhase !== ANIMATION_PHASE.CHOOSING) return;
  Object.assign(state, chooseReply(state, index));
  state.lines = replyLines(state.chatSegs);
  while (state.inputs.length < state.lines.length) state.inputs.push("");
  lifeNext();
}

function replyLines(segs) {
  return segs.filter((s) => s.isMe).map((s) => s.text);
}

function lifeCompleted() {
  state.animationPhase = ANIMATION_PHASE.COMPLETED;
  renderPractice();
  paint();
  maybeFinish();
}

// ---- 主題與偏好管理 ----
function getSavedTheme() {
  const saved = loadJSON(LS_THEME, "system");
  return saved === "dark" || saved === "light" ? saved : "system";
}

function applyTheme(theme) {
  const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.setAttribute("data-theme", isDark ? "dark" : "light");
  const icon = $("#themeIcon");
  const text = $("#themeText");
  if (icon && text) {
    icon.textContent = isDark ? "🌙" : "☀️";
    text.textContent = isDark ? "深色" : "淺色";
  }
  const metaTheme = $('meta[name="theme-color"]');
  if (metaTheme) metaTheme.setAttribute("content", isDark ? "#0f172a" : "#2563eb");
}

function toggleTheme() {
  const cur = document.documentElement.getAttribute("data-theme") === "dark" ? "dark" : "light";
  const next = cur === "dark" ? "light" : "dark";
  saveJSON(LS_THEME, next);
  applyTheme(next);
}

// 只換 body 上的標記，不重畫對話，打到一半切換也不會影響輸入與計分
function applyChatTheme(key) {
  const theme = normalizeChatTheme(key);
  document.body.dataset.chatTheme = theme;
  chatThemeSelect.value = theme;
}

function applyFontSize(size) {
  const sizes = { sm: "19px", md: "22px", lg: "26px" };
  document.documentElement.style.setProperty("--font-size", sizes[size] || sizes.md);
  const sel = $("#fontSizeSelect");
  if (sel) sel.value = size;
}

function isShortMode(modeKey) {
  return modeKey === "words" || modeKey === "sentences";
}

// 自訂文本（單一文本）與卡鍵專項重練（固定練習字）不適用換題／無盡／多題結算
const SINGLE_TEXT_MODES = ["custom_text", "bottlenecks"];
function getModeSettleTarget(modeKey) {
  if (SINGLE_TEXT_MODES.includes(modeKey)) return 1;
  const defaults = { words: 10, sentences: 5 };
  // 詞表不到 10 個詞時，一輪就是整份詞表
  if (modeKey === "custom_words") defaults.custom_words = Math.min(10, DATA.custom_words.texts.length || 1);
  const defaultVal = defaults[modeKey] !== undefined ? defaults[modeKey] : 1;
  const custom = loadJSON(LS_SETTLE_COUNT, {});
  if (custom && typeof custom[modeKey] === "number" && custom[modeKey] >= 1) {
    return custom[modeKey];
  }
  return defaultVal;
}

function setModeSettleTarget(modeKey, val) {
  const num = Math.max(1, Math.min(999, Math.round(Number(val) || 1)));
  const custom = loadJSON(LS_SETTLE_COUNT, {});
  custom[modeKey] = num;
  saveJSON(LS_SETTLE_COUNT, custom);
}

function isEndlessEnabled(modeKey) {
  if (SINGLE_TEXT_MODES.includes(modeKey)) return false;
  const pref = loadJSON(LS_ENDLESS, {});
  return pref && pref[modeKey] === true;
}

function setEndlessEnabled(modeKey, val) {
  const pref = loadJSON(LS_ENDLESS, {});
  pref[modeKey] = !!val;
  saveJSON(LS_ENDLESS, pref);
}

function isEndlessApplicable(modeKey) {
  return !SINGLE_TEXT_MODES.includes(modeKey);
}

function getCurrentLayout() {
  let val = (layoutSelect ? layoutSelect.value : "") ||
            decompMethod ||
            ((loadJSON(LS_ONKB, {}) || {}).layout) ||
            "bopomofo";
  if (val === "qwerty") val = "boshiamy";
  return val;
}

function isOnKeyboardEnabled() {
  return onKeyboardCheck ? onKeyboardCheck.checked : false;
}

// ---- 自訂文本處理 ----
function getCustomTextRaw() {
  const raw = localStorage.getItem(LS_CUSTOM_TEXT) || "";
  // 清除舊版遺留：卡鍵專項重練曾誤寫入自訂文本，現已獨立，發現即移除
  if (raw.includes("卡鍵專項重練")) {
    try {
      const o = JSON.parse(raw);
      if (o && o.title === "卡鍵專項重練") {
        localStorage.removeItem(LS_CUSTOM_TEXT);
        return "";
      }
    } catch {}
  }
  return raw;
}

function parseCustomText(raw) {
  if (!raw || !raw.trim()) return null;
  let title = "自訂文本";
  let content = raw.trim();
  if (raw.trim().startsWith("{")) {
    try {
      const obj = JSON.parse(raw);
      if (obj && typeof obj.content === "string") {
        content = obj.content.trim();
        if (obj.title && typeof obj.title === "string") {
          title = obj.title.trim();
        }
      }
    } catch {}
  }
  return { title, content };
}

function ensureCustomData() {
  const raw = getCustomTextRaw();
  const parsed = parseCustomText(raw);
  if (parsed && parsed.content) {
    DATA.custom_text = {
      label: parsed.title,
      texts: [{ id: "custom-1", title: parsed.title, text: parsed.content }]
    };
  } else {
    DATA.custom_text = {
      label: "自訂文本",
      texts: []
    };
  }
}

// ---- 自訂詞表處理 ----
function ensureCustomWords() {
  const words = parseWordList(localStorage.getItem(LS_CUSTOM_WORDS));
  DATA.custom_words = {
    label: "自訂詞表",
    texts: words.map((text, i) => ({ id: "custom-word-" + i, text }))
  };
}

// ---- 弱點字紀錄 ----
let weaknessSaved = Promise.resolve();

// 完成一題或中途離開時各呼叫一次；同一題只會記錄一次
function saveWeakness(complete) {
  const tracker = state && state.tracker;
  if (!tracker) return;
  state.tracker = null;
  const { anomalous } = effectiveStats(state.totalTyped, state.totalCorrect, elapsedNow(), state.totalKeys);
  if (anomalous || state.pasted) return;
  const cells = trackedCells(tracker, complete);
  if (!cells.length) return;
  const device = getCurrentLayout() + (PHONE_QUERY.matches ? ":phone" : "");
  const now = Date.now();
  weaknessSaved = updateTableInIDB(IDB_KEY_WEAKNESS, (data) => recordCells(data || emptyWeakness(), cells, device, now));
}

function interruptTyping() {
  if (state && state.tracker) interruptTracker(state.tracker);
}

// ---- 首頁 3D 卡片輪播 ----
function renderHome() {
  ensureCustomData();
  ensureCustomWords();
  const best = loadBest();
  modeGrid.innerHTML = "";
  modeGrid.style.pointerEvents = "none";
  if (carouselDots) carouselDots.innerHTML = "";
  const cards = [];
  MODES.forEach((m, idx) => {
    if (m.hidden) return;
    const isCustom = m.key === "custom_text";
    const isCustomWords = m.key === "custom_words";
    const items = (DATA[m.dataKey] && DATA[m.dataKey].texts) || [];
    const b = best[m.key];
    const card = document.createElement("button");
    card.className = "mode-card m-" + m.key;
    card.type = "button";
    card.dataset.modeKey = m.key;
    card.dataset.index = idx;
    const isEmpty = isModeEmpty(m.key) && !isCustomWords;
    card.classList.toggle("is-empty", isEmpty);
    card.setAttribute("aria-label", m.title + (isEmpty ? "，題目準備中" : "，點擊開始練習"));

    const customSub = isCustom && items.length > 0
      ? `<span>長度 <strong>${Array.from(items[0].text).length} 字</strong></span>`
      : isCustomWords && items.length > 0
      ? `<span>詞表 <strong>${items.length} 個詞</strong></span>`
      : `<span>題庫 <strong>${isCustom || isCustomWords ? "尚未設定" : items.length + " 題"}</strong></span>`;
    const editLabel = isCustomWords ? "編輯詞表" : "編輯文本";

    card.innerHTML =
      `<span class="mode-card-bar" aria-hidden="true"></span>` +
      ((isCustom || isCustomWords) && items.length > 0 ? `<span class="mode-card-edit" title="${editLabel}" aria-label="${editLabel}">✎</span>` : "") +
      `<h3>${m.title}</h3><p>${m.desc}</p>` +
      `<div class="mode-meta">${customSub}` +
      `<span>個人最佳 <strong>${b ? b.wpm + " 字/分 · " + b.acc + "%" : "—"}</strong></span></div>` +
      `<span class="mode-card-go">${isEmpty ? "題目準備中" : "開始挑戰 →"}</span>`;

    if (isCustom || isCustomWords) {
      const editBtn = card.querySelector(".mode-card-edit");
      if (editBtn) {
        editBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          if (isCustomWords) openCustomWordsModal();
          else openCustomTextModal();
        });
      }
    }

    card.addEventListener("click", () => onCardClicked(idx));
    modeGrid.appendChild(card);
    cards.push(card);
    if (carouselDots) {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "carousel-dot";
      dot.setAttribute("aria-label", "切換到" + m.title);
      dot.addEventListener("click", () => setCarouselTarget(idx));
      carouselDots.appendChild(dot);
    }
  });

  // 重新產生卡片時停在原本那張，第一次載入才從第一張開始
  const startIndex = carousel ? carousel.selected : 0;
  carousel = {
    cards,
    pos: startIndex,
    target: startIndex,
    selected: startIndex,
    dragging: false,
    dragStartX: 0,
    dragStartPos: 0,
    lastX: 0,
    lastT: 0,
    velocity: 0,
    moved: false,
    raf: null,
    wheelLockedUntil: 0,
  };
  bindCarousel();
  paintCarousel();
  if (MODES[carousel.selected]) {
    document.body.dataset.mode = MODES[carousel.selected].key;
  }
  queueCarouselFrame();
}

function syncHomeTheme() {
  if (!carousel) return;
  if (homeView && homeView.classList.contains("hidden")) return;
  const mode = MODES[carousel.selected];
  if (mode) document.body.dataset.mode = mode.key;
}

// 窄螢幕兩側只露出一小截，用桌面版的大角度旋轉會把卡片壓扁，改成幾乎平放
const NARROW_CAROUSEL = window.matchMedia("(max-width: 680px)");

function carouselSpacing() {
  const card = carousel && carousel.cards[0];
  const w = card ? card.offsetWidth : 320;
  return NARROW_CAROUSEL.matches ? w * 1.01 : Math.max(180, w * 0.88);
}

function queueCarouselFrame() {
  if (carousel && carousel.raf == null) {
    carousel.raf = requestAnimationFrame(carouselFrame);
  }
}

function carouselFrame() {
  if (!carousel) return;
  if (!carousel.dragging) {
    const diff = carousel.target - carousel.pos;
    if (Math.abs(diff) > 0.0008) {
      carousel.pos += diff * 0.16;
    } else {
      carousel.pos = carousel.target;
    }
  }
  paintCarousel();
  const settled = !carousel.dragging && Math.abs(carousel.target - carousel.pos) <= 0.0008;
  carousel.raf = settled ? null : requestAnimationFrame(carouselFrame);
}

function paintCarousel() {
  const { cards, pos } = carousel;
  const spacing = carouselSpacing();
  const { tilt, depth, shrink } = NARROW_CAROUSEL.matches
    ? { tilt: 8, depth: 40, shrink: 0.06 }
    : { tilt: 42, depth: 180, shrink: 0.19 };
  cards.forEach((card, i) => {
    const off = i - pos;
    const ao = Math.abs(off);
    const rot = Math.max(-60, Math.min(60, -off * tilt));
    const z = -Math.min(ao * depth, 400);
    const scale = Math.max(0.6, 1 - shrink * ao);
    const opacity = Math.max(0.12, 1 - 0.34 * ao);
    card.style.transform =
      `translate(-50%,-50%) translateX(${(off * spacing).toFixed(1)}px) ` +
      `translateZ(${z.toFixed(1)}px) rotateY(${rot.toFixed(1)}deg) scale(${scale.toFixed(3)})`;
    card.style.opacity = opacity.toFixed(2);
    card.style.zIndex = String(100 - Math.round(ao * 10));
    card.style.visibility = opacity < 0.16 ? "hidden" : "visible";
    card.style.pointerEvents = ao <= 1.6 ? "auto" : "none";
    card.classList.toggle("is-center", ao < 0.5);
  });
  const sel = Math.max(0, Math.min(cards.length - 1, Math.round(pos)));
  if (sel !== carousel.selected) {
    carousel.selected = sel;
    syncHomeTheme();
  }
  if (carouselDots) {
    Array.from(carouselDots.children).forEach((d, i) =>
      d.classList.toggle("active", i === carousel.selected));
  }
  if (carouselPrev) carouselPrev.disabled = carousel.selected <= 0;
  if (carouselNext) carouselNext.disabled = carousel.selected >= cards.length - 1;
}

function setCarouselTarget(idx) {
  if (!carousel) return;
  carousel.target = Math.max(0, Math.min(carousel.cards.length - 1, idx));
  if (homeView && !homeView.classList.contains("hidden")) {
    const mode = MODES[carousel.target];
    if (mode) document.body.dataset.mode = mode.key;
  }
  queueCarouselFrame();
}

function onCardClicked(idx) {
  if (!carousel) return;
  if (carousel.dragging || carousel.moved) {
    carousel.moved = false;
    return;
  }
  if (idx === carousel.selected) {
    const modeKey = MODES[idx].key;
    if (modeKey === "custom_text") {
      const raw = getCustomTextRaw();
      if (!raw || !raw.trim()) {
        openCustomTextModal();
        return;
      }
    }
    if (modeKey === "custom_words" && isModeEmpty(modeKey)) {
      openCustomWordsModal();
      return;
    }
    if (modeKey === "life_situations") {
      chatVersionOverlay.classList.remove("hidden");
      $("#chatVersionNew").focus();
      return;
    }
    startRound(modeKey);
  } else {
    setCarouselTarget(idx);
  }
}

function bindCarousel() {
  if (!carouselViewport || carouselViewport.dataset.bound) return;
  carouselViewport.dataset.bound = "1";

  carouselViewport.addEventListener("pointerdown", (e) => {
    if (!carousel) return;
    carousel.dragging = true;
    carousel.moved = false;
    carousel.dragStartX = e.clientX;
    carousel.dragStartPos = carousel.pos;
    carousel.lastX = e.clientX;
    carousel.lastT = performance.now();
    carousel.velocity = 0;
    carouselViewport.classList.add("dragging");
  });
  window.addEventListener("pointermove", (e) => {
    if (!carousel || !carousel.dragging) return;
    const spacing = carouselSpacing();
    const dx = e.clientX - carousel.dragStartX;
    if (Math.abs(dx) > 6) carousel.moved = true;
    const max = carousel.cards.length - 1;
    let raw = carousel.dragStartPos - dx / spacing;
    if (raw < 0) raw *= 0.3;
    else if (raw > max) raw = max + (raw - max) * 0.3;
    carousel.pos = raw;
    const now = performance.now();
    const dt = Math.max(1, now - carousel.lastT) / 1000;
    carousel.velocity = (-(e.clientX - carousel.lastX) / spacing) / dt;
    carousel.lastX = e.clientX;
    carousel.lastT = now;
    queueCarouselFrame();
  });
  const endDrag = () => {
    if (!carousel || !carousel.dragging) return;
    carousel.dragging = false;
    carouselViewport.classList.remove("dragging");
    if (carousel.moved) {
      const projected = carousel.pos + carousel.velocity * 0.18;
      setCarouselTarget(Math.round(projected));
      queueCarouselFrame();
    }
  };
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);

  carouselViewport.addEventListener("wheel", (e) => {
    if (!carousel) return;
    const now = performance.now();
    if (now < carousel.wheelLockedUntil) return;
    const delta = e.deltaY + e.deltaX;
    if (Math.abs(delta) < 4) return;
    carousel.wheelLockedUntil = now + 400;
    if (delta > 0) setCarouselTarget(carousel.selected + 1);
    else setCarouselTarget(carousel.selected - 1);
  }, { passive: true });

  if (carouselPrev) carouselPrev.addEventListener("click", () =>
    setCarouselTarget(carousel.selected - 1));
  if (carouselNext) carouselNext.addEventListener("click", () =>
    setCarouselTarget(carousel.selected + 1));

  // 首頁鍵盤操作：← → 切換關卡、Enter 進入目前關卡
  document.addEventListener("keydown", (e) => {
    if (!carousel || !homeView || homeView.classList.contains("hidden")) return;
    if (e.isComposing || e.keyCode === 229 || e.ctrlKey || e.altKey || e.metaKey) return;
    if (document.querySelector(".overlay:not(.hidden)")) return;
    const t = e.target;
    if (t && t.closest && t.closest("input, textarea, select, button, [contenteditable]")) return;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      setCarouselTarget(carousel.selected - 1);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      setCarouselTarget(carousel.selected + 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      onCardClicked(carousel.selected);
    }
  });
}

// ---- 打字狀態與題目流程 ----
function showHome() {
  saveWeakness(false);
  if (state && state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
  if (state && state.autoNextTimer) {
    clearTimeout(state.autoNextTimer);
    state.autoNextTimer = null;
  }
  if (state && state.animTimer) {
    clearTimeout(state.animTimer);
    state.animTimer = null;
  }
  if (state) {
    state.roundTotalTyped = 0;
    state.roundTotalCorrect = 0;
    state.roundTotalKeys = 0;
    state.roundElapsed = 0;
    state.roundStartedAt = null;
    state.roundCharLogs = [];
  }
  resultOverlay.classList.add("hidden");
  practiceView.classList.add("hidden");
  document.body.classList.remove("is-practicing");
  homeView.classList.remove("hidden");
  stopTimer();
  const practiced = state ? MODES.findIndex((m) => m.key === (isChatMode(state.modeKey) ? "life_situations" : state.modeKey)) : -1;
  if (carousel && practiced >= 0) carousel.selected = practiced;
  renderHome();
}

function showPractice() {
  homeView.classList.add("hidden");
  resultOverlay.classList.add("hidden");
  practiceView.classList.remove("hidden");
  document.body.classList.add("is-practicing");
  if (changeCustomTextBtn) {
    changeCustomTextBtn.classList.toggle("hidden", !["custom_text", "custom_words"].includes(state.modeKey));
    changeCustomTextBtn.textContent = state.modeKey === "custom_words" ? "更換詞表" : "更換文章";
  }
  const restartBtnEl = $("#restartBtn");
  if (restartBtnEl) {
    restartBtnEl.classList.toggle("hidden", SINGLE_TEXT_MODES.includes(state.modeKey));
  }
}

// 忘記切換輸入法時打進來的英文：只看「目標不是英文」的位置，題目本身的英文（例如「Wi-Fi」）不算
function straySpans(typed, target, offset) {
  const isLetter = (ch) => ch !== undefined && /[a-zA-Z]/.test(ch);
  const spans = [];
  let count = 0;
  for (let i = 0; i < typed.length; i++) {
    if (!isLetter(typed[i]) || isLetter(target[offset + i])) continue;
    // 從第一個誤打的字母起，連同後面相連的字母一起算
    let end = i;
    while (end < typed.length && isLetter(typed[end])) end++;
    spans.push([i, end]);
    count += end - i;
    i = end;
  }
  return { spans, count };
}

// 英文誤入保護：自動攔截並消除誤打英文字母，不作廢整題
function checkEnglishProtection(val) {
  if (!state || state.finished || state.composing) return false;
  if (state.modeKey === "mixed_zh_en") return false;
  if (getCurrentLayout() === "boshiamy") return false;

  const li = state.lineIdx;
  const typed = Array.from(val || "");
  const target = Array.from(state.lines[li] || "");
  const { spans, count } = straySpans(typed, target, Array.from(inputPrefix(li)).length);
  if (count < 2) return false;
  for (const [start, end] of spans.reverse()) typed.splice(start, end - start);
  triggerEnglishProtection(typed.join(""));
  return true;
}

function triggerEnglishProtection(cleaned) {
  const inputEl = state.currentInputEl;
  if (!inputEl) return;
  interruptTyping();
  inputEl.value = cleaned;
  state.lastInputVal = cleaned;
  state.inputs[state.lineIdx] = inputPrefix(state.lineIdx) + cleaned;
  inputEl.classList.remove("input-shake");
  void inputEl.offsetWidth;
  inputEl.classList.add("input-shake");
  setTimeout(() => inputEl.classList.remove("input-shake"), 500);
  paint();
}

// 題庫還沒有題目的題型：首頁照常顯示，但不能開始
function isModeEmpty(modeKey) {
  const mode = MODES.find((m) => m.key === modeKey);
  if (!mode || SINGLE_TEXT_MODES.includes(modeKey)) return false;
  const bank = DATA && DATA[mode.dataKey];
  return !bank || !bank.texts || !bank.texts.length;
}

function startRound(modeKey) {
  if (isModeEmpty(modeKey)) return;
  saveWeakness(false);
  if (state && state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
  if (state && state.autoNextTimer) {
    clearTimeout(state.autoNextTimer);
    state.autoNextTimer = null;
  }
  if (state && state.animTimer) {
    clearTimeout(state.animTimer);
    state.animTimer = null;
  }
  const mode = MODES.find((m) => m.key === modeKey);
  const isCustom = modeKey === "custom_text";
  const isBottlenecks = modeKey === "bottlenecks";
  let item;
  if (isCustom) {
    ensureCustomData();
    item = DATA.custom_text.texts[0];
  } else if (isBottlenecks) {
    item = {
      id: "bottlenecks-drill",
      title: "卡鍵專項重練",
      text: currentBottleneckDrillText || "卡鍵字練習"
    };
  } else {
    item = nextFromQueue(modeKey);
  }

  let lines;
  let chat = null;
  if (isChatMode(modeKey)) {
    chat = buildChatState(item);
    lines = replyLines(chat.chatSegs);
  } else {
    lines = (item.text || item.content || "")
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
  }
  if (!lines.length && !chat) lines = [""];

  const sameMode = state && state.modeKey === modeKey;
  const prevCount = sameMode ? (state.sessionCompleted || 0) : 0;
  const prevRoundTyped = sameMode && prevCount > 0 ? (state.roundTotalTyped || 0) : 0;
  const prevRoundCorrect = sameMode && prevCount > 0 ? (state.roundTotalCorrect || 0) : 0;
  const prevRoundKeys = sameMode && prevCount > 0 ? (state.roundTotalKeys || 0) : 0;
  const prevRoundElapsed = sameMode && prevCount > 0 ? (state.roundElapsed || 0) : 0;
  const prevRoundStartedAt = sameMode && prevCount > 0 ? (state.roundStartedAt || null) : null;
  const prevStages = sameMode && prevCount > 0 ? (state.roundStages || []) : [];
  state = {
    modeKey,
    item,
    lines,
    inputs: lines.map(() => ""),
    lineIdx: 0,
    startedAt: null,
    timerId: null,
    elapsed: 0,
    composing: false,
    composingText: "",
    composingRawText: "",
    imePreedit: "",
    nextImePreedit: "",
    composingKeys: [],
    composingKeysBase: 0,
    compositionStartAt: null,
    selectionStartAt: null,
    selectionInteractionDuration: 0,
    charStartTime: null,
    charFirstKeyTime: null,
    charBackspaces: 0,
    charLogs: [],
    tracker: createTracker(),
    pasted: false,
    roundCharLogs: sameMode && prevCount > 0 ? (state.roundCharLogs || []) : [],
    roundStages: prevStages,
    finished: false,
    totalTyped: 0,
    totalCorrect: 0,
    totalKeys: 0,
    sessionCompleted: prevCount,
    roundTotalTyped: prevRoundTyped,
    roundTotalCorrect: prevRoundCorrect,
    roundTotalKeys: prevRoundKeys,
    roundElapsed: prevRoundElapsed,
    roundStartedAt: prevRoundStartedAt,
    autoNextTimer: null,
    animTimer: null,
  };
  if (isChatMode(modeKey)) {
    Object.assign(state, chat);
    state.animationPhase = ANIMATION_PHASE.IDLE;
    // 先載入圖片，劇情走到時才不會空一塊
    JSON.stringify(item.script, (k, v) => { if (k === "image") new Image().src = v; return v; });
  }

  document.body.dataset.mode = modeKey;
  document.body.dataset.chatTheme = modeKey === "life_stories" ? chatThemeSelect.value : "line"; // 舊版只有 LINE
  let titleText = mode ? mode.title : (isBottlenecks ? "卡鍵專項" : modeKey);
  if (isChatMode(modeKey)) {
    // 新版的篇名會透露劇情，不顯示
    titleText = modeKey === "life_stories" ? "新版 Beta" : `${mode.title} · LINE 對話`;
  } else if (isCustom && item.title && item.title !== mode.title) {
    titleText = `${mode.title} · ${item.title}`;
  } else if (isBottlenecks) {
    titleText = "卡鍵專項重練";
  }
  $("#practiceTitle").textContent = titleText;
  showPractice();
  renderPractice();
  paint();
  focusCurrent();
  setHintDefault();
  updateHud();
  if (isChatMode(modeKey)) {
    lifeKick();
  }
}

// 這段時間不接受輸入，但保留焦點讓手機鍵盤維持開啟
function isInputLocked() {
  if (!state || state.finished) return true;
  return isChatMode(state.modeKey) && state.animationPhase !== ANIMATION_PHASE.USER_TYPING;
}

function syncInputState() {
  const inp = state && state.currentInputEl;
  if (!inp) return;
  const isChat = isChatMode(state.modeKey);
  const li = state.lineIdx || 0;
  const active = li < (state.lines ? state.lines.length : 1) && !state.finished;
  const lifeActive = !isChat || state.animationPhase === ANIMATION_PHASE.USER_TYPING;
  const layout = getCurrentLayout();
  const isBoshiamyUninitialized = layout === "boshiamy" && !BOSHIAMY;

  if (isBoshiamyUninitialized) {
    inp.placeholder = "請先點擊上方或鍵盤匯入碼表";
    inp.disabled = true;
  } else if (isChat) {
    const phone = PHONE_QUERY.matches;
    if (state.animationPhase === ANIMATION_PHASE.COMPLETED || state.finished) inp.placeholder = "（已完成）";
    else if (state.animationPhase === ANIMATION_PHASE.CHOOSING) inp.placeholder = phone ? "選一句回覆" : "選一句回覆（↑↓ 再按 Enter）";
    else if (lifeActive && !isChatBeta()) inp.placeholder = phone ? "輸入訊息…（打對整句自動送出）" : "輸入訊息…（打滿按 Enter 送出）";
    else if (lifeActive) inp.placeholder = phone ? "輸入訊息" : "輸入訊息，打完按 Enter";
    else inp.placeholder = "等對方回覆…";
    // 等對方回覆時不停用輸入框：停用會讓手機鍵盤收起，改由 isInputLocked() 擋下輸入
    inp.disabled = false;
  } else {
    inp.placeholder = active ? "在此輸入…" : "（已完成）";
    inp.disabled = !active;
  }
}

// 整個網站共用同一個輸入框：換題、換行時若重建元素，手機鍵盤會收起
let practiceInput = null;

function createPracticeInput() {
  const inp = document.createElement("input");
  practiceInput = inp;
  inp.type = "text";
  inp.autocomplete = "off"; inp.autocorrect = "off"; inp.autocapitalize = "off"; inp.spellcheck = false;

  inp.addEventListener("compositionstart", () => {
    if (isInputLocked()) return;
    ensureTimerStarted();
    state.composing = true;
    state.compositionStartAt = Date.now();
    state.selectionStartAt = null;
    state.selectionInteractionDuration = 0;
    state.composingText = "";
    state.composingRawText = "";
    state.imePreedit = "";
    state.nextImePreedit = "";
    state.composingKeys = [];
    state.composingKeysBase = 0;
    state.composedByZhuyin = false;
    state.frozenCangjieHint = cangjieHint ? cangjieHint.innerHTML : null;
    state.frozenCangjieInfo = getCurrentPosInfo();
    paint();
  });
  inp.addEventListener("compositionupdate", (e) => {
    if (isInputLocked() || !state.composing) return;
    const li = state.lineIdx;
    ensureTimerStarted();
    state.composingRawText = e.data || state.composingRawText;
    state.composingText = e.data || state.composingText;
    // 此時輸入框還是上一步的內容，等 input 事件更新後才套用
    state.nextImePreedit = e.data || "";
    if (/[ㄅ-ㄩ]/.test(state.nextImePreedit)) state.composedByZhuyin = true;
    onCommitted(li);
    paint();
  });
  inp.addEventListener("compositionend", (e) => {
    if (isInputLocked()) {
      if (state) state.composing = false;
      if (state && !state.finished) inp.value = "";
      return;
    }
    const li = state.lineIdx;
    ensureTimerStarted();
    const compEndNow = Date.now();
    let imeDuration = 0;
    if (state.selectionStartAt) {
      imeDuration = compEndNow - state.selectionStartAt;
    } else if (state.compositionStartAt) {
      imeDuration = compEndNow - state.compositionStartAt;
    }
    state.selectionInteractionDuration = Math.max(0, imeDuration);
    state.composing = false;
    state.compositionStartAt = null;
    state.composingText = "";
    state.composingRawText = "";
    state.imePreedit = "";
    state.nextImePreedit = "";
    state.composingKeys = [];
    state.composingKeysBase = 0;
    state.frozenCangjieHint = null;
    state.frozenCangjieInfo = null;
    if (checkEnglishProtection(e.target.value)) return;
    state.inputs[li] = inputPrefix(li) + e.target.value;
    onCommitted(li);
    state.selectionInteractionDuration = 0; // 只屬於這次組字，不能留到下一個字扣時間
    paint();
    maybeFinish();
    const enterCommit = state.enterCommitAt && Date.now() - state.enterCommitAt < 500;
    state.enterCommitAt = null;
    if (enterCommit && !state.finished && state.lineIdx === li && !isChatMode(state.modeKey) &&
        Array.from(state.inputs[li] || "").length < Array.from(state.lines[li] || "").length) {
      collapseTypedInput(li, inp);
    }
    scheduleAutoSubmit();
    focusCurrent();
  });
  inp.addEventListener("input", (e) => {
    if (isInputLocked()) {
      if (state && !state.finished && !e.isComposing) inp.value = "";
      return;
    }
    const li = state.lineIdx;
    ensureTimerStarted();
    if (e.inputType === "insertFromPaste" || e.inputType === "insertFromDrop") state.pasted = true;
    if (checkEnglishProtection(e.target.value)) return;
    if (e.inputType === "deleteContentBackward" || e.inputType === "deleteContentForward") {
      clearKeyError(onKeyboard, state);
      setHintDefault();
    }
    if (state && typeof state.lastInputVal === "string" && e.target.value.length < state.lastInputVal.length) {
      clearKeyError(onKeyboard, state);
      setHintDefault();
    }
    if (state) state.lastInputVal = e.target.value;

    if (state.composing) {
      state.imePreedit = state.nextImePreedit;
      const val = e.target.value;
      const layoutNow = getCurrentLayout();
      const isCodeNow = layoutNow === "cangjie" || layoutNow === "boshiamy" || layoutNow === "sucheng";
      const hasTrailingPreedit = isCodeNow
        ? /[a-zA-Z日月金木水火土竹戈十大中一弓人心手口尸廿山女田難卜重]$/.test(val)
        : ZHUYIN_PREEDIT.test(val);
      if (hasTrailingPreedit) {
        state.composingText = val;
        state.composingRawText = val;
      } else {
        state.composingText = "";
        state.composingRawText = "";
      }
      onCommitted(li);
      paint();
      if (isDrillPreeditCorrect()) setTimeout(commitDrillPreedit, 0);
      return;
    }
    state.forceCollapse = null;
    state.inputs[li] = inputPrefix(li) + e.target.value;
    onCommitted(li);
    paint();
    maybeFinish();
    scheduleAutoSubmit();
  });
  inp.addEventListener("keydown", (e) => {
    if (!state) return;
    const li = state.lineIdx;
    if (state.animationPhase === ANIMATION_PHASE.CHOOSING) {
      if (e.isComposing || e.keyCode === 229) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        lifeMoveChoice(e.key === "ArrowDown" ? 1 : -1);
      } else if (e.key === "Enter" && !e.repeat) {
        e.preventDefault();
        if (state.choiceIdx < 0) lifeMoveChoice(1);
        else lifeChoose(state.choiceIdx);
      }
      return;
    }
    if (!isInputLocked()) {
      const now = Date.now();
      if (state.charStartTime == null) state.charStartTime = now;
      if (state.charFirstKeyTime == null) state.charFirstKeyTime = now;
      if (e.key === "Backspace" || e.code === "Backspace" || e.keyCode === 8) {
        state.charBackspaces = (state.charBackspaces || 0) + 1;
      }
    }
    const ignoreCodes = new Set([
      "Tab", "Escape", "ShiftLeft", "ShiftRight", "ControlLeft", "ControlRight",
      "AltLeft", "AltRight", "MetaLeft", "MetaRight", "CapsLock",
      "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
      "Home", "End", "PageUp", "PageDown", "Insert", "Delete",
      "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12",
      "ContextMenu", "NumLock", "ScrollLock", "Pause"
    ]);
    const ignoreKeys = new Set([
      "Tab", "Escape", "Shift", "Control", "Alt", "Meta", "CapsLock",
      "ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown",
      "Home", "End", "PageUp", "PageDown", "Insert", "Delete",
      "F1", "F2", "F3", "F4", "F5", "F6", "F7", "F8", "F9", "F10", "F11", "F12"
    ]);
    const isModifierOrNav = ignoreCodes.has(e.code) || ignoreKeys.has(e.key) || e.ctrlKey || e.altKey || e.metaKey;
    const isBackspace = e.key === "Backspace" || e.code === "Backspace" || e.keyCode === 8;
    const isEnter = e.key === "Enter" || e.code === "Enter" || e.keyCode === 13;

    if (!isInputLocked()) {
      const isSelectionNavOrChoice = (
        e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "ArrowRight" || e.key === "ArrowLeft" ||
        e.code === "ArrowDown" || e.code === "ArrowUp" || e.code === "ArrowRight" || e.code === "ArrowLeft" ||
        e.key === "PageDown" || e.key === "PageUp" ||
        /^[0-9]$/.test(e.key) || /^Digit[0-9]$/.test(e.code) || /^Numpad[0-9]$/.test(e.code) ||
        isEnter || e.key === " " || e.code === "Space"
      );
      if (!isModifierOrNav || isBackspace || isEnter || ((state.composing || state.compositionStartAt) && isSelectionNavOrChoice)) {
        state.totalKeys = (state.totalKeys || 0) + 1;
      }
    }

    if (isBackspace) {
      clearKeyError(onKeyboard, state);
      setHintDefault();
    }

    // Flash feedback for on-screen keyboard: white = correct, red = wrong (persist until Backspace)
    if (onKeyboard && onKeyboardWrap && !onKeyboardWrap.classList.contains("hidden") && !isBackspace && !isEnter && !isModifierOrNav) {
      const expected = getCurrentExpectedKey();
      if (expected) {
        let pressedEl = null;
        if (e.code) {
          pressedEl = onKeyboard.querySelector(`.on-kb-key[data-code="${e.code}"]`);
        }
        if (!pressedEl && e.key && e.key !== "Process") {
          const k = e.key.toLowerCase();
          pressedEl = k === " "
            ? onKeyboard.querySelector('.on-kb-key[data-code="Space"]')
            : findOnKbKey(k, onKeyboard);
        }

        if (pressedEl) {
          const isSpacePress = e.code === "Space" || (expected.isSpace && (e.code === "Digit1" || e.key === "1")) || (e.key === " " && e.key !== "Process");
          let isCorrect = false;

          if (expected.isSpace) {
            isCorrect = isSpacePress;
          } else if (isSpacePress) {
            isCorrect = false;
          } else {
            isCorrect = (
              (expected.code && pressedEl.dataset.code === expected.code) ||
              (expected.el && pressedEl === expected.el) ||
              (expected.key && pressedEl.dataset.key && pressedEl.dataset.key.toLowerCase() === expected.key.toLowerCase())
            );
          }

          if (isCorrect) {
            flashKeyElement(pressedEl, "flash-white");
            clearKeyError(onKeyboard, state);
            setHintDefault();
          } else {
            flashKeyElement(pressedEl, "flash-red");
            onKeyboard.querySelectorAll(".is-error").forEach((k) => k.classList.remove("is-error"));
            pressedEl.classList.add("is-error");
            if (state) state.lastKeyError = pressedEl.dataset.code || pressedEl.dataset.key || "error";
            hint("❌ 按錯鍵 — 請按 Backspace 修改");
          }
        }
      }
    }

    if (state && !state.finished && (state.composing || state.compositionStartAt)) {
      let pressedLetter = null;
      if (/^[a-zA-Z]$/.test(e.key)) {
        pressedLetter = e.key.toLowerCase();
      } else if (e.code && CODE_TO_KEY[e.code]) {
        pressedLetter = CODE_TO_KEY[e.code];
      }
      if (pressedLetter) state.composingKeys.push(pressedLetter);
      else if (isBackspace) state.composingKeys.pop();
    } else if (!isBackspace && !isModifierOrNav && e.key && e.key !== "Process") {
      if (/^[a-zA-Z]$/.test(e.key)) {
        state.composingKeys.push(e.key.toLowerCase());
      } else if (e.code && CODE_TO_KEY[e.code]) {
        state.composingKeys.push(CODE_TO_KEY[e.code]);
      }
    }

    if (isEnter) {
      e.preventDefault();
      // 只有 IME 自己吃掉的 Enter（isComposing / keyCode 229）才略過；state.composing 若殘留為 true 不應卡住 Enter
      if (state.composing && (e.isComposing || e.keyCode === 229)) {
        // 這個 Enter 是用來確認選字：記下來，compositionend 後一併收起輸入框（只需按一次 Enter）
        state.enterCommitAt = Date.now();
        return;
      }
      const isLife = isChatMode(state.modeKey);
      const targetLen = Array.from(state.lines[li] || "").length;
      const cur = Array.from(state.inputs[li] || "").length;
      if (isLife) {
        lifeTrySend();
        return;
      }
      if (cur < targetLen) {
        if (collapseTypedInput(li, inp)) return;
        hint("本行還沒打完（" + cur + "/" + targetLen + "）。打滿按 Enter。");
        return;
      }
      advance(li);
    }
  });

  $("#chatSendBtn").before(inp);
  return inp;
}

// 各家聊天軟體右上角的按鈕；每個主題顯示哪幾個由樣式決定
const CHAT_HEADER_ICONS = `<span class="chat-icons" aria-hidden="true">${[
  ["search", '<circle cx="11" cy="11" r="6.5"/><path d="m16 16 5 5"/>'],
  ["phone", '<path d="M6.5 3.5 9 4l1.2 4-2 1.8a13 13 0 0 0 6 6l1.8-2 4 1.2.5 2.5c-.3 1.8-1.8 3-3.5 3C10 20.5 3.5 14 3.5 7c0-1.7 1.2-3.2 3-3.5Z"/>'],
  ["video", '<rect x="2.5" y="6" width="13" height="12" rx="3"/><path d="m15.5 11 6-3.5v9l-6-3.5"/>'],
  ["menu", '<path d="M4 6.5h16M4 12h16M4 17.5h16"/>'],
  ["compose", '<path d="M11 4.5H7a3 3 0 0 0-3 3V17a3 3 0 0 0 3 3h9.5a3 3 0 0 0 3-3v-4M9.5 14.5l.6-3 7.2-7.2a1.7 1.7 0 0 1 2.4 2.4l-7.2 7.2Z"/>'],
  ["more", '<path d="M12 5.5v.01M12 12v.01M12 18.5v.01" stroke-width="3"/>'],
].map(([name, path]) => `<svg class="chat-icon-${name}" viewBox="0 0 24 24">${path}</svg>`).join("")}</span>`;

const CHAT_DOTS = '<span class="chat-dots" aria-hidden="true"><i></i><i></i><i></i></span>';

function renderPractice() {
  clearKeyError(onKeyboard, state);
  const box = $("#targetBox");
  box.innerHTML = "";

  const isChat = isChatMode(state.modeKey);
  if (isChat) {
    box.className = "target-box chat-target";
    const now = new Date();
    const hhmm = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
    const segs = state.chatSegs || [];
    const opp = segs.find((s) => !s.isMe);
    const group = state.item.group;
    const who = group || (opp ? opp.speaker : "對方");
    box.classList.toggle("is-group", !!group);
    const header = document.createElement("div");
    header.className = "chat-header";
    header.innerHTML = `<span class="chat-back">‹</span><span class="chat-avatar">${escapeHtml(who.slice(0, 1))}</span><span class="chat-title"><span class="chat-name">${escapeHtml(who)}</span><span class="chat-status">${CHAT_DOTS}</span></span>${isChatBeta() ? CHAT_HEADER_ICONS : '<span class="chat-icons">☎ ▸</span>'}`;
    box.appendChild(header);
    const body = document.createElement("div");
    body.className = "chat-body";
    box.appendChild(body);
    const phase = state.animationPhase;
    const visible = state.chatVisible || 0;
    let ui = 0;
    const lineOf = segs.map((s) => (s.isMe ? ui++ : -1));
    const el = (cls, text) => {
      const node = document.createElement("div");
      node.className = cls;
      if (text) node.textContent = text;
      return node;
    };
    // 每則訊息的結構在所有主題都一樣（頭像、名稱、泡泡、時間），由樣式決定顯示哪些、怎麼排
    const addMessage = (isMe, speaker, bubble, cls, withMeta, unread) => {
      const msg = el(`chat-msg ${isMe ? "chat-right" : "chat-left"}${cls ? " " + cls : ""}`);
      const main = el("chat-main");
      main.append(el("chat-speaker", speaker), bubble);
      if (withMeta) {
        const meta = el("chat-meta" + (unread ? " is-unread" : ""));
        meta.innerHTML = `${isMe ? '<span class="chat-read"></span>' : ""}<span class="chat-time">${hhmm}</span>`;
        main.appendChild(meta);
      }
      msg.append(el("chat-pic", speaker.slice(0, 1)), main);
      body.appendChild(msg);
    };
    const addUserMessage = (text, uiIdx, cls, unread) => {
      const bubble = el("chat-bubble");
      Array.from(text).forEach((ch, ci) => {
        const s = document.createElement("span");
        s.className = "char pending";
        s.dataset.line = uiIdx; s.dataset.pos = ci;
        s.textContent = ch === " " ? "\u00a0" : ch;
        bubble.appendChild(s);
      });
      addMessage(true, ME, bubble, cls, cls !== "chat-draft", unread);
    };
    for (let si = 0; si < visible && si < segs.length; si++) {
      const seg = segs[si];
      const entering = si === visible - 1 && (phase === ANIMATION_PHASE.OPPONENT_ENTERING || phase === ANIMATION_PHASE.USER_SENT ||
        (phase === ANIMATION_PHASE.USER_TYPING && seg.isMe && isChatBeta()));
      const cls = entering ? "msg-enter" : "";
      if (seg.isMe) {
        addUserMessage(seg.text, lineOf[si], cls, seg.unread);
        continue;
      }
      const bubble = el("chat-bubble chat-static" + (seg.image ? " chat-image" : ""), seg.text);
      if (seg.image) {
        const img = new Image(seg.w, seg.h);
        img.src = seg.image;
        img.alt = seg.alt || "圖片";
        img.decoding = "sync";
        bubble.appendChild(img);
      }
      addMessage(false, seg.speaker, bubble, cls, true);
    }
    if (phase === ANIMATION_PHASE.USER_TYPING && state.lineIdx < state.lines.length) {
      addUserMessage(state.lines[state.lineIdx], state.lineIdx, "chat-draft");
    }
    // 「輸入中」各家位置不同：泡泡、標題列或最下方一列都放好，由樣式決定顯示哪一種（LINE 沒有這個功能）。
    const typing = phase === ANIMATION_PHASE.PAUSE_BRIEF;
    const typist = typing && segs[visible] ? segs[visible].speaker : who;
    box.classList.toggle("is-typing", typing);
    if (typing) {
      const bubble = el("chat-bubble");
      bubble.innerHTML = CHAT_DOTS;
      addMessage(false, typist, bubble, "chat-typing", false);
    }
    if (phase === ANIMATION_PHASE.CHOOSING) {
      const list = el("chat-choices");
      list.appendChild(el("chat-choices-title", "選一句回覆"));
      state.chatChoices.forEach((script, i) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.tabIndex = -1;
        btn.className = "chat-choice" + (i === state.choiceIdx ? " is-active" : "");
        choicePreview(script).forEach((text) => btn.appendChild(el("", text)));
        // 保留輸入框焦點，手機鍵盤才不會收起
        btn.addEventListener("pointerdown", (e) => e.preventDefault());
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", () => lifeChoose(i));
        list.appendChild(btn);
      });
      body.appendChild(list);
    }
    const typingBar = el("chat-typing-bar");
    typingBar.innerHTML = `${CHAT_DOTS}<span><b>${escapeHtml(typist)}</b> 正在輸入…</span>`;
    box.appendChild(typingBar);
    body.scrollTop = body.scrollHeight;
  } else {
    box.className = "target-box";
    box.scrollTop = 0;
    state.lines.forEach((line, li) => {
      const div = document.createElement("div");
      div.className = "target-line" + (li === state.lineIdx ? " current-line" : "");
      div.dataset.line = li;
      Array.from(line).forEach((ch, ci) => {
        const s = document.createElement("span");
        s.className = "char pending";
        s.dataset.line = li; s.dataset.pos = ci;
        s.textContent = ch === " " ? "\u00a0" : ch;
        div.appendChild(s);
      });
      box.appendChild(div);
    });
  }

  const li = state.lineIdx;
  const inp = practiceInput || createPracticeInput();
  inp.classList.remove("input-shake");
  inp.value = Array.from(state.inputs[li] || "").slice(Array.from(inputPrefix(li)).length).join("");
  inp.enterKeyHint = isChat ? "send" : "enter";
  inp.setAttribute("aria-label", `第 ${li + 1} 行輸入`);
  inp.dataset.line = li;
  state.currentInputEl = inp;
  syncInputState();

  updateHud();
  setHintDefault();
  syncEndlessCheck();
  renderOnKeyboard();
  paintCangjieHint();
}

function renderOnKeyboard() {
  if (!onKeyboardWrap || !onKeyboard) return;
  // 手機本身就有螢幕鍵盤，再畫一個 22px 寬的鍵位圖只會擋住題目；保留輸入法選單切換拆字提示
  const isPhone = PHONE_QUERY.matches;
  const show = !isPhone && isOnKeyboardEnabled() && state && !state.finished;
  onKeyboardWrap.classList.toggle("hidden", !show);
  if (layoutLabel) layoutLabel.style.display = show || isPhone ? "" : "none";
  if (practiceView) practiceView.classList.toggle("onkb-on", show);
  if (!show) return;
  const layout = (loadJSON(LS_ONKB, {}) || {}).layout || (layoutSelect ? layoutSelect.value : "bopomofo");
  if (onKeyboard.dataset.layout !== layout) {
    buildOnKeyboard(layout, onKeyboard, {
      onKeyPointerDown: (item, key) => {
        if (item.type === "back") {
          clearKeyError(onKeyboard, state);
          setHintDefault();
          const inp = state && state.currentInputEl;
          if (inp && !inp.disabled && !isInputLocked()) {
            inp.value = Array.from(inp.value).slice(0, -1).join("");
            inp.dispatchEvent(new Event("input", { bubbles: true }));
          }
        } else if (item.type === "space") {
          typeOnKeyboardKey(" ", key);
        } else if (item.type === "enter") {
          const inp = state && state.currentInputEl;
          if (inp && !inp.disabled && !isInputLocked()) {
            inp.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
          }
        } else if (item.key) {
          typeOnKeyboardKey(item.key, key);
        } else {
          focusCurrent();
        }
      }
    });
  }

  const isBoshiamyUninitialized = layout === "boshiamy" && !BOSHIAMY;
  onKeyboardWrap.classList.toggle("is-uninitialized", isBoshiamyUninitialized);
  let overlay = onKeyboard.querySelector(".on-kb-overlay");
  if (isBoshiamyUninitialized) {
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "on-kb-overlay";
      overlay.innerHTML = `<button type="button" class="on-kb-overlay-btn">📥 點擊匯入 .cin 碼表啟用鍵盤</button>`;
      const btn = overlay.querySelector(".on-kb-overlay-btn");
      if (btn) {
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          if (typeof openBoshiamyModal === "function") openBoshiamyModal();
        });
      }
      onKeyboard.appendChild(overlay);
    }
  } else if (overlay) {
    overlay.remove();
  }
}

function typeOnKeyboardKey(ch, keyEl) {
  const inp = state && state.currentInputEl;
  if (!inp || inp.disabled || isInputLocked()) return;
  const exp = getCurrentExpectedKey();
  if (exp && exp.key) {
    const isTarget = exp.isSpace
      ? (ch === " " || (keyEl && keyEl.dataset.code === "Space"))
      : exp.key.toLowerCase() === ch.toLowerCase();
    if (!isTarget) {
      flashKeyElement(keyEl, "flash-red");
      if (exp.el) flashKeyElement(exp.el, "flash-white");
    }
  }
  inp.value += ch;
  inp.dispatchEvent(new Event("input", { bubbles: true }));
  focusCurrent();
}

function focusCurrent() {
  // 剛關閉視窗時背景還是 inert，無法取得焦點；先同步狀態
  updateInert();
  if (state && state.currentInputEl && !state.currentInputEl.disabled) {
    state.currentInputEl.focus();
  }
}

// 手機鍵盤開啟時可視範圍會變小，讓練習畫面剛好填滿鍵盤上方的空間
function syncViewport() {
  const vv = window.visualViewport;
  // 使用者自己放大畫面時不跟著縮
  if (!vv || vv.scale > 1.05) return;
  const root = document.documentElement.style;
  root.setProperty("--vv-height", `${Math.round(vv.height)}px`);
  root.setProperty("--vv-top", `${Math.round(vv.offsetTop)}px`);
  document.body.classList.toggle("is-short", PHONE_QUERY.matches && vv.height < 430);
  document.body.classList.toggle("is-tiny", PHONE_QUERY.matches && vv.height < 230);
  if (!state || state.finished || practiceView.classList.contains("hidden")) return;
  scrollTargetIntoView();
}

function scrollTargetIntoView() {
  const box = $("#targetBox");
  if (!box) return;
  const chatBody = box.querySelector(".chat-body");
  if (chatBody) {
    const cur = chatBody.querySelector(".char.current");
    if (!cur) {
      chatBody.scrollTop = chatBody.scrollHeight;
      return;
    }
    // 回覆很長時，讓正在打的那一列留在對話框內
    const c = cur.getBoundingClientRect();
    const b = chatBody.getBoundingClientRect();
    if (c.top < b.top + 6) chatBody.scrollTop += c.top - b.top - 6;
    else if (c.bottom > b.bottom - 14) chatBody.scrollTop += c.bottom - b.bottom + 14;
    return;
  }
  keepCurrentRowOnTop(box);
}

function ensureTimerStarted() {
  if (!state || state.finished) return;
  if (state.pausedAt) resumeTimer();
  if (!state.startedAt) startTimer();
}

function startTimer() {
  state.startedAt = Date.now();
  state.charStartTime = state.startedAt;
  state.charFirstKeyTime = state.startedAt;
  state.timerId = setInterval(() => {
    if (!state || state.finished) return;
    state.elapsed = elapsedNow();
    updateHud();
  }, 200);
}

// 等對方回覆與選回覆的時間不計入成績；玩家打下一句的第一個鍵時才繼續
function pauseTimer() {
  if (!state.startedAt || state.pausedAt) return;
  state.pausedAt = Date.now();
  state.elapsed = elapsedNow();
}

function resumeTimer() {
  const now = Date.now();
  state.startedAt += now - state.pausedAt;
  state.pausedAt = null;
  state.charStartTime = now;
  state.charFirstKeyTime = now;
  state.charBackspaces = 0;
}

function stopTimer() {
  if (state && state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
}

function elapsedNow() {
  if (!state || !state.startedAt) return 0;
  return ((state.pausedAt || Date.now()) - state.startedAt) / 1000;
}

function updateHud() {
  if (!state) return;
  const sec = state.elapsed || (state.startedAt ? elapsedNow() : 0);
  const eff = effectiveStats(state.totalTyped, state.totalCorrect, sec, state.totalKeys);
  $("#hudTime").textContent = fmtTime(sec);
  $("#hudWpm").textContent = String(eff.wpm);
  const acc = state.totalTyped > 0 ? Math.round((state.totalCorrect / state.totalTyped) * 100) : 100;
  $("#hudAcc").textContent = acc + "%";
}

function hint() {
  /* 不顯示任何警告提示 */
}
function setHintDefault() {
  hint("");
}

function resetEscConfirm() {
  if (escConfirmTimer) {
    clearTimeout(escConfirmTimer);
    escConfirmTimer = null;
  }
  escConfirmActive = false;
  if (backHomeBtn) {
    backHomeBtn.textContent = "← 回首頁";
  }
}

function syncEndlessCheck() {
  if (!endlessCheck || !state) return;
  const applicable = isEndlessApplicable(state.modeKey);
  if (endlessLabel) {
    endlessLabel.style.display = applicable ? "" : "none";
  }
  endlessCheck.disabled = !applicable;
  const on = applicable && isEndlessEnabled(state.modeKey);
  endlessCheck.checked = on;
  if (settleCountInput) {
    settleCountInput.value = getModeSettleTarget(state.modeKey);
    settleCountInput.disabled = on;
  }
  if (endlessLabel) {
    endlessLabel.classList.toggle("is-endless-active", on);
  }
}

function getCurrentPosInfo() {
  if (!state || state.lineIdx >= state.lines.length) return null;
  const targetChars = Array.from(state.lines[state.lineIdx]);
  const displayStr = displayFor(state.lineIdx);
  const inputChars = Array.from(displayStr);
  const pos = inputChars.length;
  if (pos >= targetChars.length) {
    return {
      lineIdx: state.lineIdx,
      charIdx: pos,
      char: "",
      zhuyin: null,
      completed: inputChars,
      composingSlice: "",
    };
  }
  const ch = targetChars[pos];
  const zhuyin = zhuyinAt(ZHUYIN, targetChars, pos);
  return {
    lineIdx: state.lineIdx,
    charIdx: pos,
    char: ch,
    zhuyin,
    completed: inputChars,
    composingSlice: state.composingRawText || state.composingText || "",
  };
}

function lettersFromPreedit(preedit) {
  if (!preedit) return [];
  const res = [];
  for (const ch of preedit) {
    const l = ch.toLowerCase();
    if (/^[a-z]$/.test(l)) {
      res.push(l);
    } else if (CANGJIE_RADICAL_TO_KEY[ch]) {
      res.push(CANGJIE_RADICAL_TO_KEY[ch]);
    }
  }
  return res;
}

// 拆字用的字典；注音帶入目前上下文的讀音，多音字才不會顯示錯
function dictionariesFor(ch, zhuyin) {
  return { BOSHIAMY, CANGJIE, ZHUYIN: ZHUYIN && { chars: { [ch]: zhuyin } } };
}

function paintCangjieHint() {
  if (!cangjieHint) return;
  bindDecompWheel();
  cangjieHint.classList.remove("is-done");
  if (!state || state.finished) {
    clearDecompWheel();
    cangjieHint.textContent = state ? "拆字：完成！" : "拆字：—";
    if (state) cangjieHint.classList.add("is-done");
    return;
  }
  const info = getCurrentPosInfo();
  if (!info) {
    clearDecompWheel();
    cangjieHint.textContent = "拆字：—";
    return;
  }
  if (state.composing && state.frozenCangjieHint && state.frozenCangjieInfo && state.frozenCangjieInfo.char === info.char) {
    cangjieHint.classList.remove("is-done");
    return;
  }
  state.frozenCangjieHint = cangjieHint.innerHTML;
  state.frozenCangjieInfo = info;
  const ch = info.char;
  const dictionaries = dictionariesFor(ch, info.zhuyin);
  if (getDecompWheel()) {
    setDecompWheelChar(ch);
    updateDecompWheelCardText(dictionaries);
    return;
  }
  buildDecompWheel(cangjieHint, ch, decompMethod, dictionaries, {
    onMethodChange: (newKey) => {
      if (newKey !== decompMethod) {
        decompMethod = newKey;
        saveJSON(LS_DECOMP, newKey);
        syncLayoutSelectors(newKey);
        const pref = loadJSON(LS_ONKB, {}) || {};
        pref.layout = newKey;
        saveJSON(LS_ONKB, pref);
        if (onKeyboard) onKeyboard.dataset.layout = "";
        renderOnKeyboard();
        paintOnKeyboard();
        syncInputState();
      }
    }
  });
}

function syncLayoutSelectors(layout) {
  if (layoutSelect && layoutSelect.value !== layout) {
    layoutSelect.value = layout;
  }
}

function bindDecompWheel() {
  bindDecompWheelEvents(cangjieHint, {
    openBoshiamyModal: () => {
      if (typeof openBoshiamyModal === "function") openBoshiamyModal();
    },
    focusCurrent: () => focusCurrent()
  });
}

function paintOnKeyboard() {
  if (!state || !onKeyboard || !onKeyboardWrap || onKeyboardWrap.classList.contains("hidden")) {
    clearCurrentExpectedKey();
    return;
  }
  const layout = onKeyboard.dataset.layout || (layoutSelect ? layoutSelect.value : "bopomofo");
  const isBopomofo = layout === "bopomofo";
  const isCangjie = layout === "cangjie";
  const isBoshiamy = layout === "boshiamy";
  const isSucheng = layout === "sucheng";
  const isCodeLayout = isCangjie || isBoshiamy || isSucheng;

  onKeyboard.querySelectorAll(".on-kb-key").forEach((k) => k.classList.remove("is-next"));
  clearCurrentExpectedKey();

  const info = getCurrentPosInfo();
  if (!info) return;

  const curChar = info.char;
  const zhuyin = info.zhuyin;
  const curKeys = (state.composingKeys || []).slice(state.composingKeysBase || 0);

  if (isCodeLayout) {
    let code = null;
    const isPunctOrAscii = PUNCT_KEY_MAP[curChar] || /^[\x00-\x7F]$/.test(curChar);
    if (!isPunctOrAscii) {
      if (isBoshiamy) code = BOSHIAMY ? (BOSHIAMY[curChar] || null) : null;
      else if (isSucheng) code = suchengCodeForChar(curChar, CANGJIE);
      else code = lookupCangjieForChar(curChar, CANGJIE);
    }
    if (code) {
      const keySequence = Array.from(code).map((letter) => ({
        sym: isBoshiamy ? letter.toUpperCase() : (CANGJIE_RADICAL[letter] || letter),
        key: letter,
        label: isBoshiamy
          ? letter.toUpperCase()
          : `${CANGJIE_RADICAL[letter] || letter} (${letter.toUpperCase()})`,
      }));
      keySequence.push({ sym: "空白", key: " ", isSpace: true, label: "空白 (選字)" });

      let typedSteps = 0;
      const validLetters = isBoshiamy ? (l) => /^[a-z]$/.test(l) : (l) => CANGJIE_RADICAL[l];
      let typedLetters = lettersFromPreedit(info.composingSlice).filter(validLetters);
      if (!typedLetters.length && curKeys.length) typedLetters = curKeys.filter(validLetters);

      while (
        typedSteps < typedLetters.length &&
        typedSteps < keySequence.length &&
        !keySequence[typedSteps].isSpace &&
        typedLetters[typedSteps] === keySequence[typedSteps].key
      ) {
        typedSteps++;
      }
      const nextItem = typedSteps < keySequence.length ? keySequence[typedSteps] : null;
      if (nextItem) {
        const keyEl = nextItem.isSpace
          ? onKeyboard.querySelector('.on-kb-key[data-code="Space"]')
          : findOnKbKey(nextItem.key, onKeyboard);
        setExpectedKey(keyEl, nextItem.isSpace, nextItem.key);
      }
    } else if (PUNCT_KEY_MAP[curChar]) {
      const pInfo = PUNCT_KEY_MAP[curChar];
      const keyEl = findOnKbKey(pInfo.key, onKeyboard);
      setExpectedKey(keyEl, false, pInfo.key);
      if (pInfo.shift) {
        const shiftEl = onKeyboard.querySelector(`.on-kb-key[data-code="ShiftLeft"]`);
        if (shiftEl) shiftEl.classList.add("is-next");
      }
    } else {
      const lower = curChar.toLowerCase();
      const keyEl = lower === " "
        ? onKeyboard.querySelector('.on-kb-key[data-code="Space"]')
        : findOnKbKey(lower, onKeyboard);
      setExpectedKey(keyEl, lower === " ", lower);
    }
  } else if (isBopomofo) {
    if (zhuyin && /[ㄅ-ㄩ]/.test(zhuyin)) {
      const rawSymbols = Array.from(zhuyin);
      const keySequence = [];
      let hasTone = false;
      rawSymbols.forEach((sym) => {
        if (BOPOMOFO_TO_KEY[sym]) {
          const keyChar = BOPOMOFO_TO_KEY[sym];
          if (/[ˊˇˋ˙]/.test(sym)) hasTone = true;
          keySequence.push({ sym, key: keyChar, label: `${sym} (${keyChar.toUpperCase()})` });
        }
      });
      if (!hasTone) {
        keySequence.push({ sym: "空白", key: " ", isSpace: true, label: "空白 (一聲)" });
      }

      let typedSteps = 0;
      if (info.composingSlice) {
        const typedSymbols = Array.from(info.composingSlice).filter((s) => BOPOMOFO_TO_KEY[s]);
        while (
          typedSteps < typedSymbols.length &&
          typedSteps < keySequence.length &&
          !keySequence[typedSteps].isSpace &&
          typedSymbols[typedSteps] === keySequence[typedSteps].sym
        ) {
          typedSteps++;
        }
      }
      if (typedSteps === 0 && curKeys.length) {
        while (
          typedSteps < curKeys.length &&
          typedSteps < keySequence.length &&
          !keySequence[typedSteps].isSpace &&
          curKeys[typedSteps] === keySequence[typedSteps].key
        ) {
          typedSteps++;
        }
      }

      const nextItem = typedSteps < keySequence.length ? keySequence[typedSteps] : null;
      if (nextItem) {
        const keyEl = nextItem.isSpace
          ? onKeyboard.querySelector('.on-kb-key[data-code="Space"]')
          : findOnKbKey(nextItem.key, onKeyboard);
        setExpectedKey(keyEl, nextItem.isSpace, nextItem.key);
      }
    } else if (PUNCT_KEY_MAP[curChar]) {
      const pInfo = PUNCT_KEY_MAP[curChar];
      const keyEl = findOnKbKey(pInfo.key, onKeyboard);
      setExpectedKey(keyEl, false, pInfo.key);
      if (pInfo.shift) {
        const shiftEl = onKeyboard.querySelector(`.on-kb-key[data-code="ShiftLeft"]`);
        if (shiftEl) shiftEl.classList.add("is-next");
      }
      if (curChar === "，" || curChar === "。") {
        const ctrlEl = onKeyboard.querySelector('.on-kb-key[data-code="ControlLeft"]');
        if (ctrlEl) ctrlEl.classList.add("is-next");
      }
    } else {
      const lower = curChar.toLowerCase();
      const keyEl = lower === " "
        ? onKeyboard.querySelector('.on-kb-key[data-code="Space"]')
        : findOnKbKey(lower, onKeyboard);
      setExpectedKey(keyEl, lower === " ", lower);
    }
  }

  if (/[A-Z]/.test(curChar)) {
    const shiftEl = onKeyboard.querySelector('.on-kb-key[data-code="ShiftLeft"]');
    if (shiftEl) shiftEl.classList.add("is-next");
  }
}

// 結尾還在拼的注音：從第一個注音符號起，連同音節之間的空格一起算。
// 手機輸入法會連續拼好幾個字，內容像「ㄐㄧㄣ ㄊㄧㄢ ㄑㄧˋ」
const ZHUYIN_PREEDIT = /[ㄅ-ㄯㆠ-ㆿˉˊˇˋ˙][ㄅ-ㄯㆠ-ㆿˉˊˇˋ˙\s'’]*$/;
const LETTER_PREEDIT = /[a-zA-Z][a-zA-Z\s'’]*$/;

function getComposedDisplay(li) {
  const el = state.currentInputEl;
  const val = (el && typeof el.value === "string") ? inputPrefix(li) + el.value : (state.inputs[li] || "");
  if (!val) return "";
  if (!state.composing) {
    // 防禦性處理：部分 Windows/IME/瀏覽器組合下，input 事件會先於 compositionstart 觸發，
    // 導致組字中的注音符號洩漏進 value（此時 composing=false）。
    // 若直接以原始長度計算 position，鍵位提示會提前跳到下一個字。
    // 因此結尾有注音符號時一併剝離；但若目標字在該位置本身就是注音符號（合法內容），則不剝離。
    const m = val.match(ZHUYIN_PREEDIT);
    if (m) {
      const stripped = val.slice(0, val.length - m[0].length);
      const targetChars = Array.from(state.lines[li] || "");
      const nextTarget = targetChars[stripped.length];
      if (!nextTarget || !/[ㄅ-ㄩˊˇˋ˙]/.test(nextTarget)) return stripped;
    }
    return val;
  }

  const targetLine = state.lines[li] || "";
  const targetChars = Array.from(targetLine);

  // 1) 移除結尾的注音符號（選字/組字緩衝區中的未完成拼音）
  let stripped = val.replace(ZHUYIN_PREEDIT, "");

  // 拼音會用空格分開音節（「jin tian」）：只在輸入法回報的組字範圍內找，不會動到前面已打好的英文
  const preedit = state.imePreedit || "";
  const letterRun = val.endsWith(preedit) ? preedit.match(LETTER_PREEDIT) : null;
  if (letterRun) {
    const beforeRun = val.slice(0, val.length - letterRun[0].length);
    if (!/[a-zA-Z]/.test(targetChars[Array.from(beforeRun).length] || "")) stripped = beforeRun;
  }

  // 已選好的字和還在拼的字之間，輸入法也可能插入空格；題目本身的空格要保留
  if (stripped !== val) {
    while (/\s$/.test(stripped) && !/\s/.test(targetChars[Array.from(stripped).length - 1] || "")) {
      stripped = stripped.slice(0, -1);
    }
  }

  // 2) 移除結尾的英文字母或倉頡字根（若目標字元在該位置不是英文字母）
  const strippedChars = Array.from(stripped);
  const nextTargetChar = targetChars[strippedChars.length];
  if (!nextTargetChar || !/[a-zA-Z]/.test(nextTargetChar)) {
    stripped = stripped.replace(/[a-zA-Z日月金木水火土竹戈十大中一弓人心手口尸廿山女田難卜重]+$/, "");
  }

  return stripped;
}

// 輸入框「已收起」的前綴：打對的字按 Enter 後從框內清掉避免撐出框，但完整輸入仍保留在 state.inputs
function inputPrefix(li) {
  return (state && state.inputPrefix && state.inputPrefix[li]) || "";
}

// Enter：本行未打完時收起輸入框內容。全對 → 全部收起；有錯字 → 僅在撐出框時收起錯字之前的正確部分
function collapseTypedInput(li, inp) {
  const full = Array.from(state.inputs[li] || "");
  const target = Array.from(state.lines[li] || "");
  const prefixLen = Array.from(inputPrefix(li)).length;
  let m = 0;
  while (m < full.length && full[m] === target[m]) m++;
  let cut = -1;
  if (m === full.length) {
    cut = full.length;
    state.forceCollapse = null;
  } else if (state.forceCollapse === li) {
    // 有錯字時第二次 Enter：強制清空（錯字仍計入成績）
    cut = full.length;
    state.forceCollapse = null;
  } else {
    state.forceCollapse = li;
    if (inp.scrollWidth > inp.clientWidth) cut = m;
    if (cut <= prefixLen) {
      hint("還有錯字：再按一次 Enter 強制清空輸入框");
      return true;
    }
  }
  if (cut <= prefixLen) return false;
  collapseInputTo(li, inp, cut);
  return true;
}

// 把前 cut 個字從輸入框收起（仍保留在 state.inputs）
function collapseInputTo(li, inp, cut) {
  const full = Array.from(state.inputs[li] || "");
  if (!state.inputPrefix) state.inputPrefix = {};
  state.inputPrefix[li] = full.slice(0, cut).join("");
  inp.value = full.slice(cut).join("");
  state.lastInputVal = inp.value;
  clearKeyError(onKeyboard, state);
  setHintDefault();
  paint();
}

// 卡鍵重練的字彼此無關，留在同一段組字裡，注音輸入法會拿前後字改選字。
// 電腦的注音輸入法要按 Enter 才確定，所以組字內容一打對就替使用者確定，讓下一個字從空白開始。
// 只看拼過注音的組字：「大」「人」等字同時是倉頡字根，否則會把還在拆的碼當成打好的字。
const MOUSE_QUERY = window.matchMedia("(pointer: fine)");
function isDrillPreeditCorrect() {
  if (isInputLocked() || state.modeKey !== "bottlenecks" || !state.composing || !state.composedByZhuyin) return false;
  if (!MOUSE_QUERY.matches || PHONE_QUERY.matches) return false; // 觸控裝置選字後就確定，失焦反而會收起鍵盤
  const inp = state.currentInputEl;
  const preedit = state.imePreedit;
  if (!preedit || !inp.value.endsWith(preedit)) return false;
  const typed = Array.from(inputPrefix(state.lineIdx) + inp.value);
  const target = Array.from(state.lines[state.lineIdx]);
  return typed.length <= target.length && typed.every((ch, i) => norm(ch) === norm(target[i]));
}

// 失焦會讓輸入法確定目前的組字並觸發 compositionend；延後到 input 事件之後才做
function commitDrillPreedit() {
  if (!isDrillPreeditCorrect()) return;
  state.drillCommitAt = Date.now();
  state.currentInputEl.blur();
  focusCurrent();
}

// 手機不會按 Enter：選字完成且全對時自動收起輸入框；聊天模式則在整句打對時自動送出。
// 卡鍵重練在電腦上也這樣做，讓每個字都從空白的輸入框開始。
// 延後執行是為了等輸入法處理完這次選字，不在它的事件途中改動輸入框。
let autoSubmitTimer = null;
function scheduleAutoSubmit() {
  if (!PHONE_QUERY.matches && state.modeKey !== "bottlenecks") return;
  clearTimeout(autoSubmitTimer);
  autoSubmitTimer = setTimeout(autoSubmitTyped, 50);
}

function autoSubmitTyped() {
  if (isInputLocked() || state.composing) return;
  const li = state.lineIdx;
  const inp = state.currentInputEl;
  const full = Array.from(state.inputs[li] || "");
  const target = Array.from(state.lines[li] || "");
  if (!inp || !inp.value || full.length > target.length) return;
  if (!full.every((ch, i) => norm(ch) === norm(target[i]))) return;
  if (isChatMode(state.modeKey)) {
    if (full.length === target.length) lifeUserSent();
    return;
  }
  // 英文與數字等整個詞打完再收起，避免每按一個字母就清掉
  const last = full[full.length - 1];
  const next = target[full.length];
  if (/[a-zA-Z0-9]/.test(last) && next && /[a-zA-Z0-9'’.-]/.test(next)) return;
  collapseInputTo(li, inp, full.length);
}

function displayFor(li) {
  if (li === state.lineIdx) {
    return getComposedDisplay(li);
  }
  return state.inputs[li] || "";
}

function keepCurrentRowOnTop(box) {
  const currentCharEl = box.querySelector(".char.current");
  if (currentCharEl) {
    // 讓正在打的那一行（視覺列）固定在題目框第一行，直到捲到底（瀏覽器會自動限制在最大捲動量）
    if (box.scrollHeight > box.clientHeight) {
      const cRect = currentCharEl.getBoundingClientRect();
      const bRect = box.getBoundingClientRect();
      // 對齊「行框頂端」而非字形頂端，避免上一列的下半截露在框頂
      const lh = parseFloat(getComputedStyle(currentCharEl.parentElement).lineHeight) || cRect.height;
      const halfLeading = Math.max(0, (lh - cRect.height) / 2);
      const firstChar = box.querySelector(".char");
      const onFirstRow = firstChar && Math.abs(firstChar.getBoundingClientRect().top - cRect.top) < 2;
      if (onFirstRow) {
        // 還在第一列：不捲動，保留原本的上緣留白；從第二列起才開始對齊
        if (box.scrollTop !== 0) box.scrollTop = 0;
      } else {
        const delta = cRect.top - halfLeading - (bRect.top + box.clientTop);
        if (Math.abs(delta) > 2) box.scrollTop += delta;
      }
    }
  }
}

function paint() {
  if (!state) return;
  const isChat = isChatMode(state.modeKey);
  const box = document.getElementById("targetBox");

  let totalChars = 0;
  let correctChars = 0;
  let typedChars = 0;

  state.lines.forEach((line, li) => {
    const targetArr = Array.from(line);
    const typedArr = Array.from(displayFor(li));
    totalChars += targetArr.length;
    typedChars += Math.min(targetArr.length, typedArr.length);

    let lineDiv = (!isChat && box) ? box.querySelector(`.target-line[data-line="${li}"]`) : null;
    let isLineCurrent = (li === state.lineIdx);
    if (lineDiv) {
      lineDiv.classList.toggle("current-line", isLineCurrent);
    }

    let foundCurrent = false;

    targetArr.forEach((tch, pos) => {
      let span = null;
      if (lineDiv) {
        span = lineDiv.querySelector(`.char[data-pos="${pos}"]`);
      }
      if (!span && box) {
        span = box.querySelector(`.char[data-line="${li}"][data-pos="${pos}"]`);
      }
      if (!span) return;

      span.className = "char";
      const u = typedArr[pos];

      if (u === undefined) {
        if (isLineCurrent && !foundCurrent) {
          span.classList.add("current");
          foundCurrent = true;
        } else {
          span.classList.add("pending");
        }
      } else if (norm(u) === norm(tch)) {
        span.classList.add("correct");
        correctChars++;
      } else {
        span.classList.add("error");
      }
    });
  });

  if (isChat) {
    totalChars += remainingReplyChars(state);
    $("#inputBox").classList.toggle("can-send", lifeCanSend());
  }
  const pct = totalChars > 0 ? Math.min(100, Math.round((typedChars / totalChars) * 100)) : 0;
  const progEl = document.getElementById("progressBar");
  if (progEl) progEl.style.width = pct + "%";

  scrollTargetIntoView();

  paintOnKeyboard();
  paintCangjieHint();
}

function onCommitted(lineIdx) {
  const line = state.lines[lineIdx];
  const targetChars = Array.from(line);
  const display = displayFor(lineIdx);
  const inputChars = Array.from(display);
  let correct = 0;
  const now = Date.now();
  if (state.tracker) {
    const raw = inputPrefix(lineIdx) + (state.currentInputEl ? state.currentInputEl.value : "");
    observe(state.tracker, {
      line: lineIdx, target: targetChars, shown: inputChars, preedit: raw.slice(display.length),
      composing: state.composing, now
    });
  }

  for (let i = 0; i < targetChars.length && i < inputChars.length; i++) {
    const isCorrect = norm(inputChars[i]) === norm(targetChars[i]);
    if (isCorrect) {
      correct++;
    }
    const existingLog = state.charLogs.find((l) => l.line === lineIdx && l.pos === i);
    if (existingLog) {
      // 改過的字以最後結果為準，曲線圖才會和結算速度一致
      existingLog.correct = isCorrect;
    } else {
      const start = state.charStartTime || now;
      const dur = Math.max(10, now - start);
      const imeDur = state.selectionInteractionDuration || 0;
      const netDur = Math.max(20, dur - imeDur);
      const firstKey = state.charFirstKeyTime || start;
      const latency = Math.max(0, firstKey - start);
      const ch = targetChars[i];
      let decomp = "—";
      const dec = decompositionFor(ch, decompMethod, dictionariesFor(ch, zhuyinAt(ZHUYIN, targetChars, i)));
      if (dec && !dec.missing && !dec.isBoshiamyUninitialized) {
        if (dec.lettersOnly) decomp = Array.from(dec.code).map((c) => c.toUpperCase()).join(" ");
        else if (dec.radicals) decomp = `${dec.radicals} (${dec.code})`;
        else decomp = dec.code;
      }
      state.charLogs.push({
        line: lineIdx,
        pos: i,
        char: ch,
        startMs: start - state.startedAt,
        endMs: now - state.startedAt,
        duration: dur,
        netDuration: netDur,
        imeSelectDuration: imeDur,
        cognitiveLatency: latency,
        decomp,
        backspaces: state.charBackspaces || 0,
        error: !isCorrect,
        correct: isCorrect
      });
      state.charStartTime = now;
      state.charFirstKeyTime = null;
      state.charBackspaces = 0;
      state.selectionInteractionDuration = 0;
    }
  }
  let allTyped = 0;
  let allCorrect = 0;
  state.lines.forEach((l, idx) => {
    const tChars = Array.from(l);
    const iChars = Array.from(displayFor(idx));
    allTyped += iChars.length;
    for (let j = 0; j < tChars.length && j < iChars.length; j++) {
      if (norm(iChars[j]) === norm(tChars[j])) allCorrect++;
    }
  });
  state.totalTyped = allTyped;
  state.totalCorrect = allCorrect;
}

function advance(lineIdx) {
  if (lineIdx + 1 < state.lines.length) {
    state.lineIdx++;
    renderPractice();
    paint();
    focusCurrent();
  } else {
    finishRound();
  }
}

function maybeFinish() {
  if (state.finished) return;
  // 組字（preedit / composition）中：不前進、不結束，等確定後 compositionend 再評估
  if (state.composing) return;
  const isChat = isChatMode(state.modeKey);
  if (isChat) {
    if (state.animationPhase === ANIMATION_PHASE.COMPLETED) {
      finishRound();
    }
    return;
  }
  // 自動前進：目前行打完，直接 advance，不必按 Enter 確認
  const li = state.lineIdx;
  const line = state.lines[li];
  const targetArr = Array.from(line);
  const inputArr = Array.from(displayFor(li));
  const complete = inputArr.length >= targetArr.length;
  if (li + 1 < state.lines.length && complete) {
    advance(li);
    return;
  }
  const allComplete = state.lines.every((l, i) => {
    const tArr = Array.from(l);
    const iArr = Array.from(displayFor(i));
    return iArr.length >= tArr.length;
  });
  if (allComplete) {
    finishRound();
  }
}

function finishRound() {
  if (state.finished) return;
  state.finished = true;
  stopTimer();
  state.elapsed = elapsedNow();
  saveWeakness(true);
  // 多題一輪時，把這題的時間接在前面幾題之後
  const roundOffsetMs = (state.roundElapsed || 0) * 1000;
  state.charLogs.forEach((l) => {
    l.startMs += roundOffsetMs;
    l.endMs += roundOffsetMs;
  });
  state.sessionCompleted = (state.sessionCompleted || 0) + 1;

  const currentStageEff = effectiveStats(state.totalTyped, state.totalCorrect, state.elapsed, state.totalKeys);
  const stageRecord = {
    stageNum: state.sessionCompleted,
    text: state.lines.join(" "),
    item: state.item,
    sec: state.elapsed,
    wpm: currentStageEff.wpm,
    cpm: currentStageEff.cpm,
    acc: currentStageEff.acc,
    correct: state.totalCorrect,
    typed: state.totalTyped
  };
  state.roundStages = (state.roundStages || []).concat([stageRecord]);

  const targetCount = getModeSettleTarget(state.modeKey);
  const isEndless = isEndlessEnabled(state.modeKey);

  if (isEndless) {
    state.roundTotalTyped = 0;
    state.roundTotalCorrect = 0;
    state.roundTotalKeys = 0;
    state.roundElapsed = 0;
    state.roundStartedAt = null;
    state.roundCharLogs = [];
    state.roundStages = [];
    const stats = recordStats();
    showAutoNextFeedback(stats);
    state.autoNextTimer = setTimeout(() => {
      state.autoNextTimer = null;
      startRound(state.modeKey);
    }, 450);
    return;
  }

  const reached = state.sessionCompleted >= targetCount;
  if (!reached) {
    state.roundTotalTyped = (state.roundTotalTyped || 0) + state.totalTyped;
    state.roundTotalCorrect = (state.roundTotalCorrect || 0) + state.totalCorrect;
    state.roundTotalKeys = (state.roundTotalKeys || 0) + state.totalKeys;
    state.roundElapsed = (state.roundElapsed || 0) + state.elapsed;
    state.roundCharLogs = (state.roundCharLogs || []).concat(state.charLogs || []);
    const stats = peekStats(state.roundTotalTyped, state.roundTotalCorrect, state.roundElapsed, state.roundTotalKeys);
    showAutoNextFeedback(stats, { progress: `${state.sessionCompleted} / ${targetCount}` });
    state.autoNextTimer = setTimeout(() => {
      state.autoNextTimer = null;
      startRound(state.modeKey);
    }, 450);
    return;
  }

  const combinedTyped = (state.roundTotalTyped || 0) + state.totalTyped;
  const combinedCorrect = (state.roundTotalCorrect || 0) + state.totalCorrect;
  const combinedKeys = (state.roundTotalKeys || 0) + state.totalKeys;
  const combinedSec = (state.roundElapsed || 0) + state.elapsed;
  const combinedLogs = (state.roundCharLogs || []).concat(state.charLogs || []);
  const allStages = (state.roundStages || []).slice();

  const stats = recordStats({
    totalTyped: combinedTyped,
    totalCorrect: combinedCorrect,
    totalKeys: combinedKeys,
    sec: combinedSec,
    charLogs: combinedLogs,
    stages: allStages,
  });

  state.sessionCompleted = 0;
  state.roundTotalTyped = 0;
  state.roundTotalCorrect = 0;
  state.roundTotalKeys = 0;
  state.roundElapsed = 0;
  state.roundStartedAt = null;
  state.roundCharLogs = [];
  state.roundStages = [];
  resultTimeoutId = setTimeout(() => {
    resultTimeoutId = null;
    showResultModal(stats);
  }, 250);
}

function peekStats(totalTyped, totalCorrect, sec, totalKeys) {
  return effectiveStats(totalTyped, totalCorrect, sec, totalKeys);
}

function recordStats(override) {
  const totalTyped = override ? override.totalTyped : state.totalTyped;
  const totalCorrect = override ? override.totalCorrect : state.totalCorrect;
  const totalKeys = override ? override.totalKeys : state.totalKeys;
  const rawSec = override ? override.sec : state.elapsed;
  const stages = (override && override.stages) || [];
  const eff = effectiveStats(totalTyped, totalCorrect, rawSec, totalKeys);
  const sec = eff.sec;
  const wpm = eff.wpm;
  const cpm = eff.cpm;
  const acc = eff.acc;

  const isAnomalous = eff.anomalous || wpm > 450;
  const best = loadBest();
  const prev = best[state.modeKey];
  const isRecord = !isAnomalous && (!prev || wpm > prev.wpm) && wpm > 0;
  if (isRecord) {
    best[state.modeKey] = { wpm, cpm, acc, sec: Math.round(sec) };
    saveJSON(LS_BEST, best);
  }
  if (!isAnomalous) {
    const hist = loadHist();
    const stageIds = stages.length > 0
      ? stages.map((s) => s.item && s.item.id).filter(Boolean)
      : (state.item ? [state.item.id] : []);
    const stageTexts = stages.length > 0
      ? stages.map((s) => s.text).filter(Boolean)
      : (state.lines ? [state.lines.join(" ")] : []);
    hist.unshift({
      mode: state.modeKey,
      wpm,
      cpm,
      acc,
      sec: Math.round(sec),
      id: state.item ? state.item.id : (stageIds[0] || ""),
      stageIds,
      stageTexts,
      stagesCount: stages.length || 1,
      typed: totalTyped,
      correct: totalCorrect,
      keys: eff.totalKeys,
      time: Date.now()
    });
    saveJSON(LS_HIST, hist.slice(0, 50));
  }

  const charLogs = (override && override.charLogs) || (state && state.charLogs) || [];
  const validLatencies = charLogs.map((l) => l.cognitiveLatency).filter((v) => typeof v === "number" && v > 0);
  const avgFirstKeyLatency = validLatencies.length
    ? Math.round(validLatencies.reduce((a, b) => a + b, 0) / validLatencies.length)
    : 0;

  let consistency = 80;
  if (charLogs.length > 2) {
    const durations = charLogs.map((l) => l.duration);
    const mean = durations.reduce((a, b) => a + b, 0) / durations.length;
    if (mean > 0) {
      const variance = durations.reduce((acc, d) => acc + Math.pow(d - mean, 2), 0) / durations.length;
      const cv = (Math.sqrt(variance) / mean) * 100;
      consistency = Math.max(10, Math.min(100, Math.round(100 - cv)));
    }
  }

  const bottlenecks = analyzeBottlenecks(charLogs);

  return {
    sec,
    rawSec: eff.rawSec,
    wpm,
    cpm,
    acc,
    isRecord,
    isAnomalous,
    totalTyped,
    totalCorrect,
    totalKeys: eff.totalKeys,
    avgFirstKeyLatency,
    consistency,
    bottlenecks,
    charLogs,
    stages
  };
}

function showAutoNextFeedback(stats, opts) {
  const progress = opts && opts.progress ? `（${opts.progress}）` : "";
  const speed = stats.wpm != null ? stats.wpm : stats.cpm;
  if (stats.isRecord) {
    hint(`★ 新紀錄！速度 ${speed} 字/分 · 正確率 ${stats.acc}%${progress} · 進入下一題…`);
  } else {
    hint(`完成！速度 ${speed} 字/分 · 正確率 ${stats.acc}%${progress} · 進入下一題…`);
  }
  $("#hudTime").textContent = fmtTime(stats.sec);
  $("#hudWpm").textContent = speed;
  $("#hudAcc").textContent = stats.acc + "%";
  const hudProgEl = $("#hudProg");
  if (hudProgEl) hudProgEl.textContent = "100%";
  $("#progressBar").style.width = "100%";
}

function showResultModal(stats) {
  if (practiceView.classList.contains("hidden")) return;
  setLastResultTelemetry(stats);

  const correct = stats.totalCorrect != null ? stats.totalCorrect : (state ? state.totalCorrect : 0);
  const typed = stats.totalTyped != null ? stats.totalTyped : (state ? state.totalTyped : 0);

  const kpiCpm = $("#kpiCpm");
  const kpiWpm = $("#kpiWpm");
  const kpiAcc = $("#kpiAcc");
  const kpiAccRatio = $("#kpiAccRatio");
  const kpiLatency = $("#kpiLatency");
  const kpiConsistency = $("#kpiConsistency");

  const wpmVal = stats.wpm != null ? stats.wpm : Math.round(stats.cpm / 5);
  if (kpiWpm) kpiWpm.textContent = wpmVal;
  if (kpiCpm) kpiCpm.textContent = `${stats.cpm} CPM`;
  if (kpiAcc) kpiAcc.textContent = `${stats.acc}%`;
  if (kpiAccRatio) kpiAccRatio.textContent = `${correct} / ${typed} 字`;
  if (kpiLatency) kpiLatency.innerHTML = `${stats.avgFirstKeyLatency || 0} <span class="kpi-unit">ms</span>`;
  if (kpiConsistency) kpiConsistency.textContent = `${stats.consistency || 80}%`;

  const warn = $("#anomalyLine");
  if (warn) {
    warn.classList.toggle("hidden", !stats.isAnomalous);
    if (stats.isAnomalous) warn.textContent = "⚠️ 計時異常（完成時間過短，疑似貼上或瞬間輸入），速度未計入最佳紀錄。";
  }

  const stagesPanel = $("#profilerStagesPanel");
  const stagesList = $("#stagesList");
  const stagesSummary = $("#stagesSummary");
  const stages = stats.stages || [];
  if (stagesPanel && stagesList) {
    if (stages.length > 1) {
      stagesPanel.classList.remove("hidden");
      if (stagesSummary) stagesSummary.textContent = `共 ${stages.length} 關`;
      stagesList.innerHTML = stages.map((s) => `
        <div class="stage-card">
          <div class="stage-card-head">
            <span class="stage-num">第 ${s.stageNum} 關</span>
            <span class="stage-speed text-amber">${s.wpm} 字/分</span>
          </div>
          <div class="stage-text" title="${escapeHtml(s.text)}">${escapeHtml(s.text)}</div>
          <div class="stage-meta">正確率 ${s.acc}% · ${fmtTime(s.sec)} · ${s.correct}/${s.typed} 字</div>
        </div>
      `).join("");
    } else {
      stagesPanel.classList.add("hidden");
    }
  }

  if (stages.length > 1) {
    const box = $("#targetBox");
    if (box) {
      box.className = "target-box";
      box.innerHTML = "";
      stages.forEach((s, idx) => {
        const div = document.createElement("div");
        div.className = "target-line";
        div.dataset.line = idx;
        const stagePrefix = document.createElement("span");
        stagePrefix.style.color = "var(--muted)";
        stagePrefix.style.fontSize = "13px";
        stagePrefix.style.marginRight = "8px";
        stagePrefix.textContent = `${idx + 1}.`;
        div.appendChild(stagePrefix);
        Array.from(s.text).forEach((ch) => {
          const sp = document.createElement("span");
          sp.className = "char correct";
          sp.textContent = ch === " " ? "\u00a0" : ch;
          div.appendChild(sp);
        });
        box.appendChild(div);
      });
    }
  }

  const bottleneckList = $("#bottleneckList");
  const retryBottlenecksBtn = $("#retryBottlenecksBtn");
  if (bottleneckList) {
    bottleneckList.innerHTML = "";
    const bottlenecks = stats.bottlenecks || [];
    if (!bottlenecks.length) {
      bottleneckList.innerHTML = `<div class="bottlenecks-empty">本次練習節奏流暢，未偵測到明顯卡鍵字！ 🎉</div>`;
      if (retryBottlenecksBtn) retryBottlenecksBtn.classList.add("hidden");
    } else {
      if (retryBottlenecksBtn) retryBottlenecksBtn.classList.remove("hidden");
      bottlenecks.forEach((b) => {
        const card = document.createElement("div");
        card.className = "bottleneck-card";
        card.innerHTML = `
          <div class="bottleneck-char">${escapeHtml(b.char)}</div>
          <div class="bottleneck-info">
            <div class="bottleneck-duration">${b.netDuration != null ? b.netDuration : b.duration} ms</div>
            <div class="bottleneck-decomp">${escapeHtml(b.decomp || "—")}</div>
          </div>
        `;
        bottleneckList.appendChild(card);
      });
    }
  }

  // 先顯示再畫圖，才量得到圖表實際寬度
  resultOverlay.classList.remove("hidden");
  renderResultChart(stats);
}

// 預設練這次結算的卡鍵字；也可以指定要練的字（弱點字排行）
function startBottlenecksPractice(chars) {
  const list = chars || (getLastResultTelemetry() || {}).bottlenecks || [];
  if (!list.length) return;
  const drill = generateBottleneckDrill(list);
  resultOverlay.classList.add("hidden");
  currentBottleneckDrillText = drill;
  if (state && state.timerId) {
    clearInterval(state.timerId);
    state.timerId = null;
  }
  if (state) {
    state.sessionCompleted = 0;
    state.roundTotalTyped = 0;
    state.roundTotalCorrect = 0;
    state.roundTotalKeys = 0;
    state.roundElapsed = 0;
    state.roundStartedAt = null;
    state.roundCharLogs = [];
    state.roundStages = [];
  }
  startRound("bottlenecks");
}

// ---- 全域事件與 Modal 控制 ----
function updateInert() {
  const overlays = [
    document.getElementById("resultOverlay"),
    document.getElementById("statsOverlay"),
    document.getElementById("customTextOverlay"),
    customWordsOverlay,
    chatVersionOverlay,
    feedbackOverlay,
    document.getElementById("boshiamyImportOverlay")
  ];
  const anyOpen = overlays.some((o) => o && !o.classList.contains("hidden"));
  const mainEls = [document.querySelector(".topbar"), document.getElementById("homeView"), document.getElementById("practiceView")];
  mainEls.forEach((el) => {
    if (el) {
      if (anyOpen) el.setAttribute("inert", "");
      else el.removeAttribute("inert");
    }
  });
}

function initModalInertObserver() {
  const overlays = [
    document.getElementById("resultOverlay"),
    document.getElementById("statsOverlay"),
    document.getElementById("customTextOverlay"),
    customWordsOverlay,
    chatVersionOverlay,
    feedbackOverlay,
    document.getElementById("boshiamyImportOverlay")
  ];
  if (typeof MutationObserver !== "undefined") {
    const observer = new MutationObserver(updateInert);
    overlays.forEach((o) => {
      if (o) observer.observe(o, { attributes: true, attributeFilter: ["class"] });
    });
  }
  updateInert();
}

// ---- 意見回饋 ----
function showFeedbackMsg(id, text) {
  for (const key of ["#feedbackError", "#feedbackStatus"]) {
    const el = $(key);
    el.textContent = key === id ? text : "";
    el.classList.toggle("hidden", key !== id);
  }
  $("#feedbackText").classList.toggle("is-invalid", id === "#feedbackError");
}

function updateFeedbackCount() {
  $("#feedbackCount").textContent = `${$("#feedbackText").value.trim().length} / ${FEEDBACK_MAX} 字`;
}

function openFeedback() {
  showFeedbackMsg(null);
  updateFeedbackCount();
  feedbackOverlay.classList.remove("hidden");
  $("#feedbackText").focus();
}

// 關閉時保留已輸入的內容，不小心點到外面也不會白打
function closeFeedback() {
  feedbackOverlay.classList.add("hidden");
  updateInert(); // 先解除背景的 inert，焦點才移得回去
  if (practiceView.classList.contains("hidden")) $("#feedbackBtn").focus();
  else focusCurrent();
}

function bindFeedback() {
  const input = $("#feedbackText");
  $("#feedbackBtn").addEventListener("click", openFeedback);
  $("#closeFeedbackBtn").addEventListener("click", closeFeedback);
  $("#cancelFeedbackBtn").addEventListener("click", closeFeedback);
  feedbackOverlay.addEventListener("click", (e) => {
    if (e.target === feedbackOverlay) closeFeedback();
  });
  input.addEventListener("input", () => {
    showFeedbackMsg(null);
    updateFeedbackCount();
  });
  $("#feedbackForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const text = input.value.trim();
    if (input.readOnly) return; // 送出中
    if (!text || text.length > FEEDBACK_MAX) {
      showFeedbackMsg("#feedbackError", text ? `內容太長，請縮短到 ${FEEDBACK_MAX} 字以內` : "請先輸入評論或問題");
      input.focus();
      return;
    }
    const submitBtn = $("#submitFeedbackBtn");
    submitBtn.disabled = input.readOnly = true;
    submitBtn.textContent = "送出中…";
    showFeedbackMsg(null);
    try {
      await submitFeedback({
        text, device: $("#feedbackDevice").value, browser: $("#feedbackBrowser").value, website: $("#feedbackWebsite").value
      });
      input.value = "";
      updateFeedbackCount();
      showFeedbackMsg("#feedbackStatus", "已收到，謝謝你的回饋！");
    } catch (error) {
      showFeedbackMsg("#feedbackError", error.message);
    } finally {
      submitBtn.disabled = input.readOnly = false;
      submitBtn.textContent = "送出";
    }
  });
}

function bindGlobal() {
  bindFeedback();
  initModalInertObserver();
  bindDecompWheel();
  const themeBtn = $("#themeToggleBtn");
  if (themeBtn) {
    themeBtn.addEventListener("click", toggleTheme);
  }
  $("#fontSizeSelect").addEventListener("change", (e) => {
    saveJSON(LS_FONT, e.target.value);
    applyFontSize(e.target.value);
  });

  function setStatsMsg(text, type) {
    if (!statsMsg) return;
    if (!text) {
      statsMsg.textContent = "";
      statsMsg.className = "stats-msg hidden";
      return;
    }
    statsMsg.textContent = text;
    statsMsg.className = `stats-msg is-${type || "success"}`;
  }

  let weaknessView = WEAKNESS_VIEWS[0].key;
  let weaknessData = emptyWeakness();
  let weaknessRows = [];

  async function loadWeakness() {
    await weaknessSaved;
    weaknessData = (await loadTableFromIDB(IDB_KEY_WEAKNESS)) || emptyWeakness();
    renderWeakness();
  }

  function weaknessRowHTML(r, i) {
    const wrong = `${r.attempts} 次錯 ${r.errors} 次`;
    const slow = r.ratio !== null ? `花 ${r.ratio.toFixed(1)} 倍時間` : "";
    const detail = weaknessView === "slow" ? slow
      : weaknessView === "error" ? wrong
        : [r.errors ? wrong : "", r.slow ? slow : ""].filter(Boolean).join(" · ");
    return `<li><span class="weakness-rank">${i + 1}</span><span class="weakness-char">${escapeHtml(r.char)}</span><span class="weakness-detail">${detail}</span></li>`;
  }

  // 統計視窗只列前幾名；全部弱點字的畫面開著時才一併更新完整清單
  function renderWeakness() {
    const empty = `<li class="stats-empty">還沒有弱點字，同一個字練過 3 次才會列入</li>`;
    weaknessTabs.forEach((el) => {
      el.innerHTML = WEAKNESS_VIEWS.map((v) =>
        `<button type="button" class="weakness-tab" data-view="${v.key}" aria-pressed="${v.key === weaknessView}">${v.title}</button>`
      ).join("");
    });
    weaknessRows = rankWeakness(weaknessData, weaknessView, Date.now());
    const total = weaknessRows.length;
    weaknessActions.classList.toggle("hidden", !total);
    practiceWeaknessBtn.textContent = total > WEAKNESS_TOP ? `練前 ${WEAKNESS_TOP} 個字` : "練這些字";
    moreWeaknessBtn.classList.toggle("hidden", total <= WEAKNESS_TOP);
    moreWeaknessBtn.textContent = `更多（共 ${total} 個）`;
    weaknessList.innerHTML = weaknessRows.slice(0, WEAKNESS_TOP).map(weaknessRowHTML).join("") || empty;
    if (!weaknessPage.classList.contains("hidden")) {
      weaknessFullList.innerHTML = weaknessRows.map(weaknessRowHTML).join("") || empty;
    }
  }

  weaknessTabs.forEach((el) => el.addEventListener("click", (e) => {
    const tab = e.target.closest("[data-view]");
    if (!tab) return;
    weaknessView = tab.dataset.view;
    weaknessPage.scrollTop = 0;
    renderWeakness();
    el.querySelector(`[data-view="${weaknessView}"]`).focus();
  }));

  moreWeaknessBtn.addEventListener("click", () => {
    weaknessPage.classList.remove("hidden");
    statsOverlay.setAttribute("inert", "");
    renderWeakness();
    weaknessPage.scrollTop = 0;
    closeWeaknessPageBtn.focus();
  });

  closeWeaknessPage = function () {
    weaknessPage.classList.add("hidden");
    weaknessFullList.innerHTML = "";
    statsOverlay.removeAttribute("inert");
    // 換過分頁後可能不到 10 個字，「更多」就不在了
    (moreWeaknessBtn.classList.contains("hidden") ? closeStatsBtn : moreWeaknessBtn).focus();
  };
  closeWeaknessPageBtn.addEventListener("click", closeWeaknessPage);

  practiceWeaknessBtn.addEventListener("click", () => {
    const rows = weaknessRows.slice(0, WEAKNESS_TOP);
    closeStatsModal();
    startBottlenecksPractice(rows);
  });
  window.addEventListener("blur", interruptTyping);
  document.addEventListener("visibilitychange", interruptTyping);

  function openStatsModal() {
    if (!statsOverlay) return;
    interruptTyping();
    setStatsMsg("");
    renderStatsModal();
    loadWeakness();
    statsOverlay.classList.remove("hidden");
    updateInert();
  }

  function closeStatsModal() {
    if (!statsOverlay) return;
    statsOverlay.classList.add("hidden");
    setStatsMsg("");
    if (practiceView && !practiceView.classList.contains("hidden")) {
      focusCurrent();
    }
    updateInert();
  }

  async function exportStats() {
    try {
      await weaknessSaved;
      const best = loadBest();
      const hist = loadHist();
      const data = {
        app: "JustType",
        version: 1,
        exportedAt: new Date().toISOString(),
        best,
        history: hist,
        weakness: (await loadTableFromIDB(IDB_KEY_WEAKNESS)) || emptyWeakness()
      };
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      const dateStr = new Date().toISOString().slice(0, 10);
      a.href = url;
      a.download = `justtype-stats-${dateStr}.json`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      setStatsMsg("成績匯出成功！已下載 JSON 檔案。", "success");
    } catch (err) {
      setStatsMsg("匯出失敗：" + (err && err.message ? err.message : String(err)), "error");
    }
  }

  async function importStatsJSON(jsonStr) {
    let parsed;
    try {
      parsed = JSON.parse(jsonStr);
    } catch (e) {
      setStatsMsg("匯入失敗：檔案不是有效的 JSON 格式", "error");
      return;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      setStatsMsg("匯入失敗：JSON 結構不正確（應為包含 best 或 history 的物件）", "error");
      return;
    }
    const importedBest = parsed.best || {};
    const importedHist = parsed.history || parsed.hist || [];
    if (!Array.isArray(importedHist) && typeof importedBest !== "object") {
      setStatsMsg("匯入失敗：未找到有效的成績紀錄或最佳紀錄", "error");
      return;
    }

    const currentBest = loadBest();
    let bestUpdatedCount = 0;
    if (importedBest && typeof importedBest === "object" && !Array.isArray(importedBest)) {
      for (const [mode, val] of Object.entries(importedBest)) {
        if (val && typeof val === "object" && typeof val.wpm === "number") {
          const wpm = Math.round(val.wpm);
          if (wpm > 0 && wpm <= 450) {
            const acc = Number.isFinite(val.acc) ? Math.min(100, Math.max(0, Number(val.acc))) : 100;
            const sec = Number.isFinite(val.sec) ? Math.max(0, Math.round(val.sec)) : 0;
            const existing = currentBest[mode];
            if (!existing || wpm > existing.wpm) {
              currentBest[mode] = { wpm, acc, sec };
              bestUpdatedCount++;
            }
          }
        }
      }
      saveJSON(LS_BEST, currentBest);
    }

    const currentHist = loadHist();
    let histAddedCount = 0;
    if (Array.isArray(importedHist)) {
      importedHist.forEach((item) => {
        if (!item || typeof item !== "object") return;
        const wpm = Math.round(item.wpm || 0);
        if (wpm <= 0 || wpm > 450) return;
        const acc = Number.isFinite(item.acc) ? Math.min(100, Math.max(0, Number(item.acc))) : 100;
        const sec = Number.isFinite(item.sec) ? Math.max(0, Math.round(item.sec)) : 0;
        const rawMode = typeof item.mode === "string" ? item.mode.trim().slice(0, 50) : "words";
        const mode = rawMode.replace(/[<>"'&]/g, "");
        const time = Number.isFinite(item.time) ? item.time : Date.now();
        const typed = typeof item.typed === "number" ? item.typed : undefined;
        const correct = typeof item.correct === "number" ? item.correct : undefined;
        const id = item.id;

        const isDuplicate = currentHist.some((h) =>
          h.mode === mode && Math.abs(h.time - time) < 1000 && h.wpm === wpm
        );
        if (!isDuplicate) {
          currentHist.push({ mode, wpm, acc, sec, time, typed, correct, id });
          histAddedCount++;
        }
      });
      currentHist.sort((a, b) => (b.time || 0) - (a.time || 0));
      saveJSON(LS_HIST, currentHist.slice(0, 50));
    }

    if (parsed.weakness) {
      await updateTableInIDB(IDB_KEY_WEAKNESS, (data) => mergeWeakness(data || emptyWeakness(), parsed.weakness));
      await loadWeakness();
    }

    renderHome();
    renderStatsModal();
    setStatsMsg(`匯入成功！更新了 ${bestUpdatedCount} 項最佳成績，新增了 ${histAddedCount} 筆練習紀錄。`, "success");
  }

  function renderStatsModal() {
    const hist = loadHist();
    const best = loadBest();
    const overviewEl = $("#statsOverview");
    const bestGridEl = $("#statsBestGrid");
    const histListEl = $("#statsHistList");

    const totalRounds = hist.length;
    let totalWpm = 0;
    let totalAcc = 0;
    let sumTyped = 0;
    let sumCorrect = 0;
    hist.forEach((h) => {
      totalWpm += (h.wpm || 0);
      totalAcc += (h.acc || 0);
      if (typeof h.typed === "number" && typeof h.correct === "number") {
        sumTyped += h.typed;
        sumCorrect += h.correct;
      }
    });
    const avgWpm = totalRounds > 0 ? Math.round(totalWpm / totalRounds) : 0;
    const avgAcc = sumTyped > 0
      ? ((sumCorrect / sumTyped) * 100).toFixed(1)
      : (totalRounds > 0 ? (totalAcc / totalRounds).toFixed(1) : "100");

    if (overviewEl) {
      overviewEl.innerHTML = `
        <div class="cell"><div class="k">累計練習</div><div class="v">${totalRounds} <span style="font-size:12px;font-weight:normal;color:var(--muted)">局</span></div></div>
        <div class="cell"><div class="k">平均速度</div><div class="v">${avgWpm} <span style="font-size:12px;font-weight:normal;color:var(--muted)">字/分</span></div></div>
        <div class="cell"><div class="k">平均正確率</div><div class="v">${avgAcc}%</div></div>
      `;
    }

    if (bestGridEl) {
      bestGridEl.innerHTML = "";
      MODES.forEach((m) => {
        const b = best[m.key];
        const card = document.createElement("div");
        card.className = "stats-best-card";
        card.innerHTML = `
          <div class="mode-name">${m.title}</div>
          <div class="best-wpm">${b ? b.wpm + " 字/分" : "—"}</div>
          <div class="best-sub">${b ? `正確率 ${b.acc}% · 用時 ${fmtTime(b.sec)}` : "尚未挑戰"}</div>
        `;
        bestGridEl.appendChild(card);
      });
    }

    if (histListEl) {
      if (!hist.length) {
        histListEl.innerHTML = `<div class="stats-empty">目前尚無練習紀錄，開始一局練習吧！</div>`;
      } else {
        histListEl.innerHTML = hist.slice(0, 30).map((h) => {
          const m = MODES.find((x) => x.key === h.mode);
          const mTitle = m ? m.title : (LEGACY_MODE_TITLES[h.mode] || h.mode);
          let timeStr = "";
          if (h.time) {
            const d = new Date(h.time);
            const pad = (n) => String(n).padStart(2, "0");
            timeStr = `${pad(d.getMonth() + 1)}/${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
          }
          return `
            <div class="stats-hist-item">
              <span class="hist-mode">${escapeHtml(mTitle)}</span>
              <span class="hist-wpm">${Math.round(Number(h.wpm) || 0)} 字/分</span>
              <span class="hist-meta">${Number(h.acc) || 0}% · ${fmtTime(Number(h.sec) || 0)}</span>
              <span class="hist-meta">${escapeHtml(timeStr)}</span>
            </div>
          `;
        }).join("");
      }
    }
  }

  if (statsBtn) statsBtn.addEventListener("click", openStatsModal);
  if (closeStatsBtn) closeStatsBtn.addEventListener("click", closeStatsModal);
  if (exportStatsBtn) exportStatsBtn.addEventListener("click", exportStats);
  if (importStatsBtn) {
    importStatsBtn.addEventListener("click", () => {
      if (statsFileInput) {
        statsFileInput.value = "";
        statsFileInput.click();
      }
    });
  }
  if (statsFileInput) {
    statsFileInput.addEventListener("change", (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = (evt) => {
        importStatsJSON(evt.target.result);
      };
      reader.onerror = () => {
        setStatsMsg("檔案讀取失敗，請重新嘗試", "error");
      };
      reader.readAsText(file);
    });
  }
  if (statsOverlay) {
    statsOverlay.addEventListener("click", (e) => {
      if (e.target === statsOverlay) closeStatsModal();
    });
  }

  openCustomTextModal = function () {
    if (!customTextOverlay) return;
    const raw = getCustomTextRaw();
    if (customTextInput) {
      customTextInput.value = raw;
      customTextInput.classList.remove("is-invalid");
    }
    hideCustomError();
    updateCustomMeta();
    customTextOverlay.classList.remove("hidden");
    if (customTextInput) {
      setTimeout(() => customTextInput.focus(), 50);
    }
  };

  closeCustomTextModal = function () {
    if (!customTextOverlay) return;
    customTextOverlay.classList.add("hidden");
    hideCustomError();
    if (practiceView && !practiceView.classList.contains("hidden")) {
      focusCurrent();
    }
  };

  function hideCustomError() {
    if (!customErrorMsg) return;
    customErrorMsg.textContent = "";
    customErrorMsg.classList.add("hidden");
    if (customTextInput) customTextInput.classList.remove("is-invalid");
  }

  function showCustomError(msg) {
    if (!customErrorMsg) return;
    customErrorMsg.textContent = msg;
    customErrorMsg.classList.remove("hidden");
    if (customTextInput) {
      customTextInput.classList.add("is-invalid");
      customTextInput.focus();
    }
  }

  function updateCustomMeta() {
    if (!customTextInput || !customCharCount) return;
    const val = customTextInput.value || "";
    if (isCustomJsonMode) {
      customCharCount.textContent = `JSON 模式（${val.length} 字元）`;
    } else {
      const count = Array.from(val.trim()).length;
      customCharCount.textContent = `${count} 字`;
    }
  }

  function validateCustomInput(rawText) {
    if (!rawText || !rawText.trim()) {
      return { valid: false, error: "內容不能為空，請貼上文字" };
    }
    const trimmed = rawText.trim();
    let content = trimmed;

    if (isCustomJsonMode || trimmed.startsWith("{")) {
      try {
        const data = JSON.parse(trimmed);
        if (!data || typeof data !== "object") {
          return { valid: false, error: "JSON 格式錯誤：必須是包含 content 屬性的物件" };
        }
        if (!data.content || typeof data.content !== "string" || !data.content.trim()) {
          return { valid: false, error: "缺少必要內容：content 欄位必須有文字" };
        }
        content = data.content.trim();
      } catch {
        return { valid: false, error: "JSON 格式錯誤（括號、引號未閉合或語法錯誤）" };
      }
    }

    const charCount = Array.from(content.replace(/\s/g, "")).length;
    if (charCount < 5) {
      return { valid: false, error: "內容太短，請至少輸入 5 個字" };
    }
    if (Array.from(content).length > 5000) {
      return { valid: false, error: "文本過長，請限制在 5,000 字以內" };
    }

    return { valid: true, content };
  }

  function handleStartCustom() {
    if (!customTextInput) return;
    const raw = customTextInput.value;
    const res = validateCustomInput(raw);
    if (!res.valid) {
      showCustomError(res.error);
      return;
    }
    localStorage.setItem(LS_CUSTOM_TEXT, raw.trim());
    ensureCustomData();
    renderHome();
    closeCustomTextModal();
    startRound("custom_text");
  }

  if (closeCustomTextBtn) closeCustomTextBtn.addEventListener("click", closeCustomTextModal);
  if (cancelCustomBtn) cancelCustomBtn.addEventListener("click", closeCustomTextModal);
  if (startCustomBtn) startCustomBtn.addEventListener("click", handleStartCustom);
  if (customTextInput) {
    customTextInput.addEventListener("input", () => {
      hideCustomError();
      updateCustomMeta();
    });
  }
  if (toggleJsonModeBtn) {
    toggleJsonModeBtn.addEventListener("click", () => {
      isCustomJsonMode = !isCustomJsonMode;
      hideCustomError();
      if (isCustomJsonMode) {
        toggleJsonModeBtn.textContent = "切換回純文字模式";
        if (customModalSub) customModalSub.textContent = "請輸入 JSON 格式，需包含 content 欄位：";
        if (customTextInput && !customTextInput.value.trim().startsWith("{")) {
          const currentVal = customTextInput.value.trim();
          customTextInput.value = JSON.stringify({ title: "自訂文章", content: currentVal || "請在此輸入內文..." }, null, 2);
        }
      } else {
        toggleJsonModeBtn.textContent = "進階：切換 JSON 格式";
        if (customModalSub) customModalSub.textContent = "直接貼上你想練習的文章、法條或文稿（5 ~ 5,000 字）：";
        if (customTextInput && customTextInput.value.trim().startsWith("{")) {
          try {
            const obj = JSON.parse(customTextInput.value.trim());
            if (obj && obj.content) customTextInput.value = obj.content;
          } catch {}
        }
      }
      updateCustomMeta();
    });
  }
  if (customTextOverlay) {
    customTextOverlay.addEventListener("click", (e) => {
      if (e.target === customTextOverlay) closeCustomTextModal();
    });
  }
  if (changeCustomTextBtn) {
    changeCustomTextBtn.addEventListener("click", () => {
      if (state && state.modeKey === "custom_words") openCustomWordsModal();
      else openCustomTextModal();
    });
  }

  const wordsInput = $("#customWordsInput");
  const wordsError = $("#customWordsError");
  const wordsFileInput = $("#wordsFileInput");

  function setWordsError(msg) {
    wordsError.textContent = msg;
    wordsError.classList.toggle("hidden", !msg);
    wordsInput.classList.toggle("is-invalid", !!msg);
  }

  function updateWordsMeta() {
    setWordsError("");
    $("#customWordsCount").textContent = `共 ${parseWordList(wordsInput.value).length.toLocaleString()} 個詞`;
  }

  openCustomWordsModal = function () {
    wordsInput.value = localStorage.getItem(LS_CUSTOM_WORDS) || "";
    updateWordsMeta();
    customWordsOverlay.classList.remove("hidden");
    setTimeout(() => wordsInput.focus(), 50);
  };

  closeCustomWordsModal = function () {
    customWordsOverlay.classList.add("hidden");
    if (!practiceView.classList.contains("hidden")) focusCurrent();
  };

  // 檔案內容先放進文字框讓人看過，按「開始練習」才存起來
  async function importWordsFile(file) {
    try {
      const words = parseWordList(decodeWordFile(await file.arrayBuffer()));
      if (!words.length) {
        setWordsError("檔案裡找不到詞");
        return;
      }
      wordsInput.value = words.join("\n");
      updateWordsMeta();
      setWordsError(wordListError(words));
    } catch (err) {
      setWordsError(err.message || "檔案讀取失敗，請重新嘗試");
    }
  }

  function startCustomWords() {
    const words = parseWordList(wordsInput.value);
    const error = wordListError(words);
    if (error) {
      setWordsError(error);
      wordsInput.focus();
      return;
    }
    try {
      localStorage.setItem(LS_CUSTOM_WORDS, words.join("\n"));
    } catch {
      setWordsError("瀏覽器的儲存空間不足，詞表沒有存起來");
      return;
    }
    // 換了詞表就重新抽題，練到一半的這一輪不併入新詞表的成績
    delete QUEUE.custom_words;
    if (state && state.modeKey === "custom_words") {
      saveWeakness(false);
      state.sessionCompleted = 0;
    }
    ensureCustomWords();
    closeCustomWordsModal();
    startRound("custom_words");
  }

  wordsInput.addEventListener("input", updateWordsMeta);
  // 一次貼上幾千行時，瀏覽器內建的貼上會卡住數十秒，改為直接寫入
  wordsInput.addEventListener("paste", (e) => {
    const text = e.clipboardData ? e.clipboardData.getData("text/plain") : "";
    if (text.length < 2000) return;
    e.preventDefault();
    wordsInput.setRangeText(text, wordsInput.selectionStart, wordsInput.selectionEnd, "end");
    updateWordsMeta();
  });
  $("#importWordsBtn").addEventListener("click", () => {
    wordsFileInput.value = "";
    wordsFileInput.click();
  });
  wordsFileInput.addEventListener("change", () => {
    if (wordsFileInput.files[0]) importWordsFile(wordsFileInput.files[0]);
  });
  $("#startWordsBtn").addEventListener("click", startCustomWords);
  $("#cancelWordsBtn").addEventListener("click", closeCustomWordsModal);
  $("#closeCustomWordsBtn").addEventListener("click", closeCustomWordsModal);
  customWordsOverlay.addEventListener("click", (e) => {
    if (e.target === customWordsOverlay) closeCustomWordsModal();
  });

  function showBoshiamyStatus(msg, type = "info") {
    if (!boshiamyStatusMsg) return;
    boshiamyStatusMsg.textContent = msg;
    boshiamyStatusMsg.className = `boshiamy-status is-${type}`;
    boshiamyStatusMsg.classList.remove("hidden");
  }

  function hideBoshiamyStatus() {
    if (!boshiamyStatusMsg) return;
    boshiamyStatusMsg.classList.add("hidden");
    boshiamyStatusMsg.textContent = "";
  }

  openBoshiamyModal = function () {
    if (!boshiamyImportOverlay) return;
    hideBoshiamyStatus();
    boshiamyImportOverlay.classList.remove("hidden");
  };

  closeBoshiamyModal = function () {
    if (!boshiamyImportOverlay) return;
    boshiamyImportOverlay.classList.add("hidden");
    hideBoshiamyStatus();
    if (practiceView && !practiceView.classList.contains("hidden")) {
      focusCurrent();
    }
  };

  async function handleBoshiamyFile(file) {
    if (!file) return;
    showBoshiamyStatus("正在讀取並解析碼表檔案…", "info");
    try {
      const text = await file.text();
      const table = parseCinTable(text);
      if (!table || Object.keys(table).length === 0) {
        showBoshiamyStatus("解析失敗：找不到有效的碼表字元對照（需包含 %chardef 區塊或 key/char 對照）", "error");
        return;
      }
      const count = Object.keys(table).length;
      showBoshiamyStatus(`成功解析 ${count} 個字元！正在儲存至本機資料庫…`, "info");
      await saveBoshiamyToIDB(table);
      BOSHIAMY = table;
      showBoshiamyStatus(`已啟用嘸蝦米模式（共 ${count} 字）！`, "success");
      setTimeout(() => {
        closeBoshiamyModal();
        if (state && !state.finished) {
          renderPractice();
          paint();
        }
      }, 700);
    } catch (err) {
      showBoshiamyStatus("讀取檔案出錯：" + (err.message || String(err)), "error");
    }
  }

  if (closeBoshiamyModalBtn) closeBoshiamyModalBtn.addEventListener("click", closeBoshiamyModal);
  if (cancelBoshiamyBtn) cancelBoshiamyBtn.addEventListener("click", closeBoshiamyModal);
  if (boshiamyImportOverlay) {
    boshiamyImportOverlay.addEventListener("click", (e) => {
      if (e.target === boshiamyImportOverlay) closeBoshiamyModal();
    });
  }
  if (selectBoshiamyFileBtn && boshiamyFileInput) {
    selectBoshiamyFileBtn.addEventListener("click", () => boshiamyFileInput.click());
  }
  if (boshiamyDropzone && boshiamyFileInput) {
    boshiamyDropzone.addEventListener("click", (e) => {
      if (e.target !== selectBoshiamyFileBtn) boshiamyFileInput.click();
    });
    boshiamyDropzone.addEventListener("dragover", (e) => {
      e.preventDefault();
      boshiamyDropzone.classList.add("dragover");
    });
    boshiamyDropzone.addEventListener("dragleave", () => {
      boshiamyDropzone.classList.remove("dragover");
    });
    boshiamyDropzone.addEventListener("drop", (e) => {
      e.preventDefault();
      boshiamyDropzone.classList.remove("dragover");
      const files = e.dataTransfer.files;
      if (files && files.length > 0) {
        handleBoshiamyFile(files[0]);
      }
    });
    boshiamyFileInput.addEventListener("change", (e) => {
      if (e.target.files && e.target.files.length > 0) {
        handleBoshiamyFile(e.target.files[0]);
      }
    });
  }

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (e.isComposing || (state && state.composing) || e.keyCode === 229) return;
      if (boshiamyImportOverlay && !boshiamyImportOverlay.classList.contains("hidden")) {
        closeBoshiamyModal();
        return;
      }
      if (!feedbackOverlay.classList.contains("hidden")) {
        closeFeedback();
        return;
      }
      if (!chatVersionOverlay.classList.contains("hidden")) {
        chatVersionOverlay.classList.add("hidden");
        return;
      }
      if (customTextOverlay && !customTextOverlay.classList.contains("hidden")) {
        closeCustomTextModal();
        return;
      }
      if (!customWordsOverlay.classList.contains("hidden")) {
        closeCustomWordsModal();
        return;
      }
      if (!weaknessPage.classList.contains("hidden")) {
        closeWeaknessPage();
        return;
      }
      if (statsOverlay && !statsOverlay.classList.contains("hidden")) {
        closeStatsModal();
        return;
      }
      if (practiceView && !practiceView.classList.contains("hidden")) {
        if (escConfirmActive) {
          resetEscConfirm();
          showHome();
        } else {
          escConfirmActive = true;
          if (backHomeBtn) {
            backHomeBtn.textContent = "再按一次退出…";
          }
          hint("按 Esc 再確認一次以退出回首頁");
          if (escConfirmTimer) clearTimeout(escConfirmTimer);
          escConfirmTimer = setTimeout(() => {
            resetEscConfirm();
            setHintDefault();
          }, 2000);
        }
      }
    }
  });

  $("#resetStatsBtn").addEventListener("click", () => {
    if (confirm("確定要清除所有練習紀錄、個人最佳成績與弱點字嗎？此動作無法復原。")) {
      localStorage.removeItem(LS_BEST);
      localStorage.removeItem(LS_HIST);
      weaknessSaved = weaknessSaved.then(() => removeTablesFromIDB([IDB_KEY_WEAKNESS]));
      loadWeakness();
      renderHome();
      if (statsOverlay && !statsOverlay.classList.contains("hidden")) {
        renderStatsModal();
      }
    }
  });
  $("#backHomeBtn").addEventListener("click", () => {
    resetEscConfirm();
    showHome();
  });
  $("#restartBtn").addEventListener("click", () => {
    resetEscConfirm();
    if (state) {
      state.sessionCompleted = 0;
      state.roundTotalTyped = 0;
      state.roundTotalCorrect = 0;
      state.roundTotalKeys = 0;
      state.roundElapsed = 0;
      state.roundStartedAt = null;
      state.roundCharLogs = [];
      state.roundStages = [];
    }
    startRound(state.modeKey);
  });
  $("#againBtn").addEventListener("click", () => {
    resultOverlay.classList.add("hidden");
    if (state) {
      state.sessionCompleted = 0;
      state.roundTotalTyped = 0;
      state.roundTotalCorrect = 0;
      state.roundTotalKeys = 0;
      state.roundElapsed = 0;
      state.roundStartedAt = null;
      state.roundCharLogs = [];
      state.roundStages = [];
      startRound(state.modeKey);
    }
  });
  const retryBottlenecksBtn = $("#retryBottlenecksBtn");
  if (retryBottlenecksBtn) {
    retryBottlenecksBtn.addEventListener("click", () => {
      startBottlenecksPractice();
    });
  }

  setupChartInteractions();

  let chartResizeTimer = null;
  PHONE_QUERY.addEventListener("change", () => {
    if (!state) return;
    renderOnKeyboard();
    paintOnKeyboard();
  });
  if (window.visualViewport) {
    window.visualViewport.addEventListener("resize", syncViewport);
    window.visualViewport.addEventListener("scroll", syncViewport);
    syncViewport();
  }

  window.addEventListener("resize", () => {
    if (chartResizeTimer) clearTimeout(chartResizeTimer);
    chartResizeTimer = setTimeout(() => {
      const tele = getLastResultTelemetry();
      if (!resultOverlay.classList.contains("hidden") && tele) {
        renderResultChart(tele);
      }
    }, 100);
  });

  window.addEventListener("keydown", (e) => {
    if (resultOverlay.classList.contains("hidden")) return;
    if (e.isComposing || (state && state.composing) || e.keyCode === 229) return;
    if (e.code === "Space" || e.code === "Enter") {
      // 卡鍵重練已替使用者確定最後一個字，習慣性補按的 Enter 不能把成績關掉
      if (state && state.drillCommitAt && Date.now() - state.drillCommitAt < 1000) {
        e.preventDefault();
        return;
      }
      // 焦點在按鈕上時交給按鈕自己處理，「回首頁」才不會變成下一回
      if (e.target instanceof Element && e.target.closest("#resultOverlay button")) return;
      e.preventDefault();
      resultOverlay.classList.add("hidden");
      if (state) {
        state.sessionCompleted = 0;
        state.roundTotalTyped = 0;
        state.roundTotalCorrect = 0;
        state.roundTotalKeys = 0;
        state.roundElapsed = 0;
        state.roundStartedAt = null;
        state.roundCharLogs = [];
        state.roundStages = [];
        startRound(state.modeKey);
      }
    }
  });

  $("#homeBtn").addEventListener("click", showHome);
  $("#targetBox").addEventListener("click", focusCurrent);

  endlessCheck.addEventListener("change", (e) => {
    if (!state) return;
    setEndlessEnabled(state.modeKey, e.target.checked);
    if (settleCountInput) {
      settleCountInput.disabled = e.target.checked;
    }
    if (endlessLabel) {
      endlessLabel.classList.toggle("is-endless-active", e.target.checked);
    }
    if (state.timerId) {
      state.sessionCompleted = 0;
      state.roundTotalTyped = 0;
      state.roundTotalCorrect = 0;
      state.roundTotalKeys = 0;
      state.roundElapsed = 0;
      syncEndlessCheck();
      showPractice();
      renderPractice();
      paint();
      focusCurrent();
    }
  });

  const onSettleCountChange = () => {
    if (!state) return;
    setModeSettleTarget(state.modeKey, settleCountInput.value);
    settleCountInput.value = getModeSettleTarget(state.modeKey);
    state.sessionCompleted = 0;
    state.roundTotalTyped = 0;
    state.roundTotalCorrect = 0;
    state.roundTotalKeys = 0;
    state.roundElapsed = 0;
    syncEndlessCheck();
  };
  settleCountInput.addEventListener("change", onSettleCountChange);
  settleCountInput.addEventListener("blur", onSettleCountChange);
  settleCountInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      settleCountInput.blur();
    }
  });

  function onLayoutChanged(val) {
    const pref = loadJSON(LS_ONKB, {}) || {};
    pref.layout = val;
    saveJSON(LS_ONKB, pref);
    syncLayoutSelectors(val);
    if (onKeyboard) onKeyboard.dataset.layout = "";
    renderOnKeyboard();
    decompMethod = val;
    saveJSON(LS_DECOMP, val);
    const mIdx = methodIndex(val);
    if (mIdx !== -1) {
      setDecompWheelTarget(mIdx, true);
    }
    if (state && !state.finished) {
      renderPractice();
      paint();
      focusCurrent();
    }
  }

  function syncLayoutSelectors(layout) {
    if (layoutSelect && layoutSelect.value !== layout) {
      layoutSelect.value = layout;
    }
  }

  if (onKeyboardCheck) {
    onKeyboardCheck.checked = (loadJSON(LS_ONKB, {}) || {}).show === true;
    const pref = loadJSON(LS_ONKB, {}) || {};
    const savedLayout = pref.layout;
    const migrated = savedLayout === "qwerty" ? "boshiamy" : savedLayout;
    const currentInitialLayout = decompMethod || migrated || "bopomofo";
    if (layoutSelect) {
      layoutSelect.value = currentInitialLayout;
    }
    if (savedLayout === "qwerty") {
      pref.layout = "boshiamy";
      saveJSON(LS_ONKB, pref);
    }
    onKeyboardCheck.addEventListener("change", (e) => {
      const p = loadJSON(LS_ONKB, {}) || {};
      p.show = e.target.checked;
      saveJSON(LS_ONKB, p);
      renderOnKeyboard();
      focusCurrent();
    });
  }

  if (layoutSelect) {
    layoutSelect.addEventListener("change", (e) => {
      onLayoutChanged(e.target.value);
    });
  }

  const closeChatVersion = () => chatVersionOverlay.classList.add("hidden");
  [["#chatVersionNew", "life_stories"], ["#chatVersionOld", "life_situations"]].forEach(([id, modeKey]) => {
    $(id).addEventListener("click", () => {
      closeChatVersion();
      startRound(modeKey);
    });
  });
  $("#closeChatVersionBtn").addEventListener("click", closeChatVersion);
  chatVersionOverlay.addEventListener("click", (e) => {
    if (e.target === chatVersionOverlay) closeChatVersion();
  });

  const sendBtn = $("#chatSendBtn");
  // 保留輸入框焦點，手機鍵盤才不會收起
  sendBtn.addEventListener("mousedown", (e) => e.preventDefault());
  sendBtn.addEventListener("click", () => {
    if (!state || state.finished) return;
    lifeTrySend();
    focusCurrent();
  });

  chatThemeSelect.addEventListener("change", (e) => {
    saveJSON(LS_CHAT_THEME, e.target.value);
    applyChatTheme(e.target.value);
    // 各主題的訊息高度不同，先回到最新一則，再確保正在打的字看得到
    const chatBody = document.querySelector(".chat-body");
    if (chatBody) chatBody.scrollTop = chatBody.scrollHeight;
    scrollTargetIntoView();
    focusCurrent();
  });
}

// ---- 應用初始化入口 ----
async function init() {
  applyTheme(getSavedTheme());
  applyFontSize(loadJSON(LS_FONT, "md"));
  chatThemeSelect.replaceChildren(...CHAT_THEMES.map((t) => new Option(t.title, t.key)));
  applyChatTheme(loadJSON(LS_CHAT_THEME, null));

  if (window.matchMedia) {
    window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
      if (getSavedTheme() === "system") {
        applyTheme("system");
        const tele = getLastResultTelemetry();
        if (tele && !resultOverlay.classList.contains("hidden")) renderResultChart(tele);
      }
    });
  }

  const res = await fetch("data/data.json", { cache: "no-cache" });
  DATA = await res.json();
  ensureCustomData();

  const savedDecomp = loadJSON(LS_DECOMP, null);
  const savedOnkb = (loadJSON(LS_ONKB, {}) || {}).layout;
  const migratedOnkb = savedOnkb === "qwerty" ? "boshiamy" : savedOnkb;
  const initialMethod = ["bopomofo", "cangjie", "boshiamy", "sucheng"].includes(savedDecomp)
    ? savedDecomp
    : (["bopomofo", "cangjie", "boshiamy", "sucheng"].includes(migratedOnkb) ? migratedOnkb : "bopomofo");
  decompMethod = initialMethod;
  renderHome();
  bindGlobal();

  // 背景非同步平行載入注音與倉頡字典（具備 IndexedDB 持久快取）
  Promise.all([
    fetchOrLoadCached(IDB_KEY_ZHUYIN, "data/zhuyin.json").then((d) => { ZHUYIN = d; }).catch(() => { ZHUYIN = null; }),
    fetchOrLoadCached(IDB_KEY_CANGJIE, "data/cangjie.json").then((d) => { CANGJIE = d; }).catch(() => { CANGJIE = null; }),
    loadBoshiamyFromIDB().then((d) => { BOSHIAMY = d; }).catch(() => { BOSHIAMY = null; }),
  ]).then(() => {
    removeTablesFromIDB(IDB_OLD_KEYS);
    if (state && !state.finished) {
      paintOnKeyboard();
      paintCangjieHint();
    }
  });
}

// 掛載至 window 供測試與除錯
if (typeof window !== "undefined") {
  window.effectiveStats = effectiveStats;
  window.showResultModal = showResultModal;
  window.startBottlenecksPractice = startBottlenecksPractice;
  window.startRound = startRound;
  window.paint = paint;
  window.paintOnKeyboard = paintOnKeyboard;
  window.renderOnKeyboard = renderOnKeyboard;
  window.setDecompWheelTarget = setDecompWheelTarget;
  window.getState = () => state;
}

// 註冊 Service Worker
if ("serviceWorker" in navigator && window.location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  });
}

init();

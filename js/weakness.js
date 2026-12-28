// js/weakness.js — 弱點字：逐字觀察、防誤判濾網、累計摘要與排行

import { norm } from "./constants.js?v=d10df5d1f8";

const DAY_MS = 86400000;
const HAN = /\p{Script=Han}/u;

// ---- 可調參數 ----
const ALPHA = 1;                 // 平滑錯誤率：同時也是「沒打錯但很慢」的字的基礎權重
const BETA = 5;
const HALF_LIFE_DAYS = 14;
const SLOW_RATIO = 1.5;          // 花的時間達到自己平常的幾倍才算「卡」
const MAX_RATIO = 5;
const MIN_ATTEMPTS = 3;
const MIN_WEIGHTED = 1.5;
const MIN_TIMED = 3;             // 至少量到幾次時間才採信猶豫比
const KEEP_RATIOS = 7;           // 每個字只留最近幾次的猶豫比，用來取中位數
const KEEP_BASELINE = 60;
const MIN_BASELINE = 10;
const BASELINE_MAX_MS = 10000;
const PAUSE_MS = 3000;           // 超過這個時間且超過平常的 5 倍，視為分心
const PAUSE_RATIO = 5;
const QUICK_FIX_MS = 2000;
const BURST_LENGTH = 3;
const WEIGHT_SLIP = 0.4;
const WEIGHT_UNKNOWN = 1;
const WEIGHT_REPEATED = 1.5;
const EMA_RATE = 0.2;

export const isTrackable = (ch) => HAN.test(ch || "");

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

// 還在拼的內容有幾個音節：手機會一口氣拼好幾個字，這時單字的時間量不出來
function countSyllables(text) {
  return text.split(/[\s'’]+/).filter(Boolean).reduce((sum, part) => {
    const zhuyin = (part.match(/[ㄅ-ㄙ]?[ㄧ-ㄩ]?[ㄚ-ㄦ]?[ˉˊˇˋ˙]?/g) || []).filter(Boolean).length;
    return sum + Math.max(1, zhuyin);
  }, 0);
}

// ---- 觀察一題的輸入過程 ----
export function createTracker() {
  return { cells: new Map(), line: -1, shown: [], anchor: null, pending: 0, unclear: false, composing: false };
}

// 使用者切走、或輸入法沒切對：這段時間不能算在下一個字頭上
export function interruptTracker(t) {
  t.anchor = null;
}

/**
 * 每次輸入框有變化時呼叫。
 * shown 是已經成字的內容，preedit 是後面還在拼的部分；組字中只量時間，不判對錯。
 */
export function observe(t, { line, target, shown, preedit, composing, now }) {
  if (line !== t.line) {
    Object.assign(t, { line, shown: [], anchor: null, pending: 0, unclear: false });
  }
  const before = t.shown;
  const spelling = countSyllables(preedit);
  const next = target[shown.length];
  t.pending = Math.max(t.pending, spelling);
  // 「大」「人」等字同時是倉頡字根，組字中分不出是字還是碼
  if (composing && next && isTrackable(next) && preedit.includes(next)) t.unclear = true;

  const appeared = shown.length - before.length;
  const changed = appeared !== 0 || shown.some((ch, i) => ch !== before[i]);
  if (appeared > 0) {
    const measurable = appeared === 1 && t.anchor !== null && !t.unclear && t.pending <= 1 && !spelling;
    for (let pos = before.length; pos < Math.min(shown.length, target.length); pos++) {
      const key = `${line}:${pos}`;
      if (!t.cells.has(key)) {
        t.cells.set(key, {
          char: target[pos], line, pos, lineEnd: pos === target.length - 1,
          ms: measurable ? now - t.anchor : null, last: null, tries: []
        });
      }
    }
    t.pending = Math.max(spelling, t.pending - appeared);
    // 剩下的字早就拼好了，下一個字量到的時間會短得不合理
    t.unclear = t.pending > 0;
  }
  if (changed || (t.composing && !composing)) t.anchor = now;
  t.shown = shown;
  t.composing = composing;
  if (!composing) judge(t, line, target, now);
}

function judge(t, line, target, now) {
  let run = [];
  const closeRun = () => {
    if (run.length >= BURST_LENGTH) {
      run.forEach((cell) => { if (cell.tries.length) cell.tries[cell.tries.length - 1].burst = true; });
    }
    run = [];
  };
  for (let pos = 0; pos < target.length; pos++) {
    const cell = t.cells.get(`${line}:${pos}`);
    if (!cell) break;
    const typed = pos < t.shown.length ? t.shown[pos] : null;
    if (typed !== cell.last) {
      const lastTry = cell.tries[cell.tries.length - 1];
      if (lastTry && lastTry.fixedAt === null) lastTry.fixedAt = now;
      cell.last = typed;
      if (typed !== null && norm(typed) !== norm(cell.char)) {
        if (isTrackable(typed)) cell.tries.push({ at: now, fixedAt: null, burst: false });
        else interruptTracker(t);
      }
    }
    if (typed !== null && norm(typed) !== norm(cell.char)) run.push(cell);
    else closeRun();
  }
  closeRun();
}

/** 取出這題可以列入統計的字。complete 為 false 表示中途離開，最後一個還沒改的錯字不算。 */
export function trackedCells(t, complete) {
  return [...t.cells.values()].filter((c) => {
    if (!isTrackable(c.char) || c.last === null) return false;
    const correct = norm(c.last) === norm(c.char);
    return correct || complete || c.line !== t.line || c.pos !== t.shown.length - 1;
  });
}

// ---- 累計摘要 ----
export function emptyWeakness() {
  return { chars: {}, baselines: {} };
}

function errorWeight(cell, ratio, baseline) {
  const slow = ratio !== null && ratio >= SLOW_RATIO;
  const tries = cell.tries.filter((x) => !x.burst || slow);
  if (!tries.length) return 0;
  if (tries.length >= 2) return WEIGHT_REPEATED;
  if (slow) return WEIGHT_UNKNOWN;
  const { at, fixedAt } = tries[0];
  // 整行最後一個字打完就換題，使用者沒有機會改，不能當成不會
  if (fixedAt === null) return cell.lineEnd ? WEIGHT_SLIP : WEIGHT_UNKNOWN;
  const fixed = norm(cell.last) === norm(cell.char);
  return fixed && fixedAt - at <= Math.max(QUICK_FIX_MS, 2 * (baseline || 0)) ? WEIGHT_SLIP : WEIGHT_UNKNOWN;
}

/** 把一題的觀察結果併入累計資料（直接修改 data）。device 區分輸入法與手機／電腦，各有自己的平常速度。 */
export function recordCells(data, cells, device, now) {
  const timed = cells.map((c) => c.ms).filter((ms) => ms !== null && ms <= BASELINE_MAX_MS);
  const known = data.baselines[device] || [];
  const pool = known.length >= MIN_BASELINE ? known : known.concat(timed);
  const baseline = pool.length >= MIN_BASELINE ? Math.max(1, median(pool)) : null;

  for (const cell of cells) {
    const usable = cell.ms !== null && baseline !== null && cell.ms <= Math.max(PAUSE_MS, PAUSE_RATIO * baseline);
    const ratio = usable ? cell.ms / baseline : null;
    const weight = errorWeight(cell, ratio, baseline);
    const correct = norm(cell.last) === norm(cell.char);
    if (!correct && weight === 0) continue; // 整段打歪或輸入法沒切對，也沒有改正

    const s = data.chars[cell.char] || {
      attempts: 0, errors: 0, weighted: 0, emaError: 0, ratios: [], streak: 0,
      lastSeenAt: 0, lastErrorAt: 0, lastSlowAt: 0
    };
    data.chars[cell.char] = s;
    s.emaError = s.attempts ? s.emaError + EMA_RATE * (Math.min(1, weight) - s.emaError) : Math.min(1, weight);
    s.attempts++;
    s.lastSeenAt = now;
    if (weight > 0) {
      s.errors++;
      s.weighted += weight;
      s.streak = 0;
      s.lastErrorAt = now;
    } else {
      s.streak++;
    }
    if (ratio !== null && correct) {
      s.ratios = s.ratios.concat(Math.round(ratio * 100) / 100).slice(-KEEP_RATIOS);
      if (ratio >= SLOW_RATIO) s.lastSlowAt = now;
    }
  }
  if (timed.length) data.baselines[device] = known.concat(timed).slice(-KEEP_BASELINE);
  return data;
}

// ---- 排行 ----
export const WEAKNESS_VIEWS = [
  { key: "score", title: "綜合弱點" },
  { key: "error", title: "最常打錯" },
  { key: "slow", title: "最容易卡" }
];

export function smoothedError(s) {
  return (s.weighted + ALPHA) / (s.attempts + BETA);
}

export function hesitationRatio(s) {
  return s.ratios.length >= MIN_TIMED ? Math.min(MAX_RATIO, median(s.ratios)) : null;
}

/** 回傳依指定視角排序的弱點字（最弱在前）。 */
export function rankWeakness(data, view, now, limit = 10) {
  const rows = [];
  for (const [char, s] of Object.entries(data.chars)) {
    if (s.attempts < MIN_ATTEMPTS) continue;
    const ratio = hesitationRatio(s);
    const slow = ratio !== null && ratio >= SLOW_RATIO;
    // 連對 5 次只洗掉「錯」；「慢」的字本來就一直打對，要等最近的時間真的變快才會離開
    const wrong = s.weighted >= MIN_WEIGHTED && s.streak < 5;
    const error = smoothedError(s);
    const since = Math.max(wrong ? s.lastErrorAt : 0, slow ? s.lastSlowAt : 0);
    const decay = Math.pow(0.5, Math.max(0, now - since) / DAY_MS / HALF_LIFE_DAYS);
    const recovery = !slow && s.streak >= 3 ? 0.6 : 1;
    const score = error * (1 + 0.5 * ((ratio === null ? 1 : ratio) - 1)) * decay * recovery;
    const included = { score: wrong || slow, error: wrong, slow }[view];
    if (included) {
      rows.push({ char, attempts: s.attempts, errors: s.errors, ratio, slow, value: { score, error, slow: ratio }[view] });
    }
  }
  return rows.sort((a, b) => b.value - a.value || b.attempts - a.attempts).slice(0, limit);
}

// ---- 備份匯入 ----
const count = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
const numbers = (list, max) => (Array.isArray(list) ? list.filter((v) => Number.isFinite(v) && v > 0).slice(-max) : []);

/** 併入備份檔。同一個字留練習次數較多的那份，不相加，重複匯入同一個檔案才不會越加越多。 */
export function mergeWeakness(data, imported) {
  if (!imported || typeof imported !== "object") return data;
  for (const [char, s] of Object.entries(imported.chars || {})) {
    if (!s || typeof s !== "object" || Array.from(char).length !== 1 || !isTrackable(char)) continue;
    const attempts = Math.floor(count(s.attempts));
    const mine = data.chars[char];
    if (!attempts || (mine && mine.attempts >= attempts)) continue;
    data.chars[char] = {
      attempts,
      errors: Math.min(attempts, Math.floor(count(s.errors))),
      weighted: Math.min(attempts * WEIGHT_REPEATED, count(s.weighted)),
      emaError: Math.min(1, count(s.emaError)),
      ratios: numbers(s.ratios, KEEP_RATIOS),
      streak: Math.floor(count(s.streak)),
      lastSeenAt: count(s.lastSeenAt),
      lastErrorAt: count(s.lastErrorAt),
      lastSlowAt: count(s.lastSlowAt)
    };
  }
  for (const [device, list] of Object.entries(imported.baselines || {})) {
    if (!data.baselines[device]) data.baselines[device] = numbers(list, KEEP_BASELINE);
  }
  return data;
}

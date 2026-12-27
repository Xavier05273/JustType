// js/zhuyin.js — 依上下文決定多音字讀音

let phraseIndex = null;
let indexedSource = null;

// 字 → 涵蓋該字且有指定讀音的詞（長詞在前）
function buildIndex(phrases) {
  const index = new Map();
  for (const [word, readings] of Object.entries(phrases)) {
    const chars = Array.from(word);
    chars.forEach((ch, offset) => {
      if (!readings[offset]) return;
      if (!index.has(ch)) index.set(ch, []);
      index.get(ch).push({ chars, offset, reading: readings[offset] });
    });
  }
  for (const list of index.values()) list.sort((a, b) => b.chars.length - a.chars.length);
  return index;
}

/**
 * 取得某行第 pos 個字的注音。
 * 有多個詞涵蓋該字時取最長的；沒有則用單字預設讀音。
 */
export function zhuyinAt(dict, lineChars, pos) {
  if (!dict) return null;
  const ch = lineChars[pos];
  if (!ch) return null;
  const phrases = dict.phrases;
  if (phrases) {
    if (indexedSource !== phrases) {
      phraseIndex = buildIndex(phrases);
      indexedSource = phrases;
    }
    for (const { chars, offset, reading } of phraseIndex.get(ch) || []) {
      const start = pos - offset;
      if (start >= 0 && chars.every((c, i) => lineChars[start + i] === c)) return reading;
    }
    // 疊字副詞：輕輕地、慢慢地
    if (ch === "地" && pos >= 2 && lineChars[pos - 1] === lineChars[pos - 2] && /[\u4e00-\u9fff]/.test(lineChars[pos - 1])) {
      return "ㄉㄜ˙";
    }
  }
  return (dict.chars ? dict.chars[ch] : dict[ch]) || null;
}

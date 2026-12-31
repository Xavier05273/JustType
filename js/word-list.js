// js/word-list.js — 自訂詞表：解析貼上的文字或匯入的檔案

export const WORD_LIST_MAX = 5000;
export const WORD_MAX_CHARS = 40;
const FILE_MAX_BYTES = 2 * 1024 * 1024;

const NON_ASCII = /[^\x00-\x7f]/;
// 詞旁邊附的編碼、詞頻或編號，例如「蘋果<Tab>abc<Tab>120」；含大寫的（LINE、3C）視為詞
const CODE_LIKE = /^[\x21-\x40\x5b-\x7e]+$/;

/** 把文字拆成不重複的詞。每行一個，也接受用空白、逗號、頓號、分號隔開；# 或 % 開頭的行是註解。 */
export function parseWordList(text) {
  const words = new Set();
  for (const raw of String(text || "").replace(/^\ufeff/, "").split(/\r\n|\r|\n/)) {
    const line = raw.trim().replace(/^\d+[.)](?=\D)/, "").trim();
    if (!line || /^[#%]/.test(line)) continue;
    const hasChinese = NON_ASCII.test(line.replace(/[，、；\u3000]/g, ""));
    // 純英文的行保留空格，才能放「ice cream」這種詞
    const parts = line.split(hasChinese ? /[\s,，、;；。]+/ : /[\t,，、;；]+/);
    for (const part of parts) {
      const word = part.trim().replace(/^"+|"+$/g, "").trim();
      if (!word || (hasChinese && CODE_LIKE.test(word))) continue;
      words.add(word);
    }
  }
  return [...words];
}

/** 回傳錯誤訊息；可以使用時回傳空字串。 */
export function wordListError(words) {
  if (!words.length) return "還沒有詞，請貼上或匯入至少一個詞";
  if (words.length > WORD_LIST_MAX) {
    return `共 ${words.length.toLocaleString()} 個詞，超過上限 ${WORD_LIST_MAX.toLocaleString()} 個，請分批練習`;
  }
  const long = words.find((w) => Array.from(w).length > WORD_MAX_CHARS);
  if (long) {
    return `「${Array.from(long).slice(0, 10).join("")}…」超過 ${WORD_MAX_CHARS} 個字，整篇文章請改用「自訂文本」`;
  }
  return "";
}

/** 解碼文字檔。台灣的 Windows 與 Excel 常存成 Big5，不是 UTF-8 時改用 Big5。 */
export function decodeWordFile(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes.length > FILE_MAX_BYTES) throw new Error("檔案太大，請小於 2 MB");
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes.includes(0)) throw new Error("這不是純文字檔，Excel 或 Word 請先另存成 .csv 或 .txt");
  for (const encoding of ["utf-8", "big5"]) {
    try {
      return new TextDecoder(encoding, { fatal: true }).decode(bytes);
    } catch {}
  }
  throw new Error("無法辨識檔案的文字編碼，請另存成 UTF-8 的 .txt");
}

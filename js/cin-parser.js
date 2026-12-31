// js/cin-parser.js — 嘸蝦米 .cin 碼表本地解析器

/**
 * 將 .cin 檔案內容或碼表文字解析為字元映射：{ [char]: shortest_code }
 * @param {string} text .cin 檔案文本
 * @returns {Record<string, string> | null} 碼表對照物件或 null
 */
export function parseCinTable(text) {
  if (!text || typeof text !== "string") return null;
  const table = {};
  const lines = text.split(/\r?\n/);
  let inChardef = false;
  const hasChardefBlock = lines.some((l) => l.trim().startsWith("%chardef begin"));

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.startsWith("#")) continue;

    if (line.startsWith("%chardef begin")) {
      inChardef = true;
      continue;
    }
    if (line.startsWith("%chardef end")) {
      inChardef = false;
      continue;
    }

    if (hasChardefBlock && !inChardef) continue;

    // Skip other header commands starting with %
    if (line.startsWith("%")) continue;

    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;

    let code = parts[0].toLowerCase();
    let ch = parts[1];

    // Support swapped columns (e.g. char code)
    if (code.length === 1 && !/^[a-z]+$/.test(code) && /^[a-z]+$/i.test(ch)) {
      const tmp = code;
      code = ch.toLowerCase();
      ch = tmp;
    }

    // We only index single characters with a-z keys
    if (Array.from(ch).length !== 1) continue;
    if (!/^[a-z]+$/.test(code)) continue;

    // Shortest code takes precedence; if same length, keep first seen
    if (!table[ch] || code.length < table[ch].length) {
      table[ch] = code;
    }
  }

  return Object.keys(table).length > 0 ? table : null;
}

/**
 * 解析任意輸入法的 .cin 碼表，保留輸入法名稱與字根名稱。編碼可含數字與標點鍵。
 * 沒有 %chardef 區塊時，也接受每行「編碼 字」或「字 編碼」的純文字。
 * @returns {{name: string, keys: Record<string, string>, chars: Record<string, string>} | null}
 */
export function parseCustomCin(text) {
  const lines = String(text || "").replace(/^\ufeff/, "").split(/\r\n|\r|\n/);
  const isAscii = (s) => /^[\x21-\x7e]+$/.test(s);
  const isChar = (s) => Array.from(s).length === 1 && !/^[\x00-\x7f\ufffd]$/.test(s);
  const hasChardef = lines.some((l) => /^\s*%chardef\s+begin/i.test(l));
  const keys = {};
  const chars = {};
  const names = {};
  let section = "";
  for (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    const command = line.match(/^%(\w+)\s*(.*)$/);
    if (command) {
      const key = command[1].toLowerCase();
      const value = command[2].trim();
      if (/^begin\b/i.test(value)) section = key;
      else if (/^end\b/i.test(value)) section = "";
      else names[key] = value;
      continue;
    }
    const parts = line.split(/\s+/);
    if (parts.length < 2) continue;
    if (section === "keyname") {
      if (parts[0].length === 1 && isAscii(parts[0])) keys[parts[0].toLowerCase()] = Array.from(parts[1]).slice(0, 2).join("");
      continue;
    }
    // # 開頭通常是註解，但在對照區裡 # 也可能是編碼
    if (section !== "chardef" && (hasChardef || line.startsWith("#"))) continue;
    const [code, ch] = isAscii(parts[0]) ? parts : [parts[1], parts[0]];
    if (!isAscii(code) || !isChar(ch)) continue;
    // 同一個字有多組碼時取最短，等長取先出現的
    if (!Object.hasOwn(chars, ch) || code.length < chars[ch].length) chars[ch] = code.toLowerCase();
  }
  if (!Object.keys(chars).length) return null;
  const name = names.cname || names.ename || "";
  return { name: Array.from(name).slice(0, 8).join(""), keys, chars };
}

/** 解碼碼表檔。舊的 .cin 常是 Big5，不是 UTF-8 時改用 Big5。 */
export function decodeCinFile(buffer) {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    // 罕用字可能超出 Big5 範圍，個別解不出來的字略過即可
    return new TextDecoder("big5").decode(bytes);
  }
}

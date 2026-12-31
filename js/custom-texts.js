// js/custom-texts.js — 自訂文本的清單：新增、編輯、刪除，存在 localStorage

import { LS_CUSTOM_TEXT, LS_CUSTOM_TEXTS } from "./constants.js?v=3cffa02826";

export const CUSTOM_TITLE_MAX = 30;
const TEXT_MIN = 5;
const TEXT_MAX = 5000;

const empty = () => ({ items: [], currentId: "" });

function read() {
  try {
    const data = JSON.parse(localStorage.getItem(LS_CUSTOM_TEXTS));
    if (!data || !Array.isArray(data.items)) return empty();
    const items = data.items.filter((t) => t && typeof t.id === "string" && typeof t.title === "string" && typeof t.text === "string" && t.text);
    return { items, currentId: data.currentId };
  } catch {
    return empty();
  }
}

function write(data) {
  try {
    localStorage.setItem(LS_CUSTOM_TEXTS, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

function newId() {
  return `custom-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/** 沒有命名時，用內文第一行的開頭當名稱。 */
export function defaultTitle(text) {
  const line = Array.from(text.trim().split("\n")[0].trim());
  return line.length > 15 ? line.slice(0, 15).join("") + "…" : line.join("");
}

/** 貼上 {"title": "...", "content": "..."} 時拆成名稱與內文；其他內容原樣當成內文。 */
export function parsePastedText(raw) {
  const text = String(raw || "").replace(/\r\n?/g, "\n").trim();
  if (text.startsWith("{")) {
    try {
      const obj = JSON.parse(text);
      if (obj && typeof obj.content === "string") {
        return { title: typeof obj.title === "string" ? obj.title.trim() : "", text: obj.content.trim() };
      }
    } catch {}
  }
  return { title: "", text };
}

// 舊版只存一篇，搬進清單後移除；寫入成功才刪，不會弄丟
function migrate() {
  const raw = localStorage.getItem(LS_CUSTOM_TEXT);
  if (raw === null) return;
  const { title, text } = parsePastedText(raw);
  // 更舊的版本曾把卡鍵重練誤存成自訂文本，不搬
  if (text && title !== "卡鍵專項重練") {
    const data = read();
    let item = data.items.find((t) => t.text === text);
    if (!item) {
      item = { id: newId(), title: title || defaultTitle(text), text };
      data.items.unshift(item);
    }
    data.currentId = item.id;
    if (!write(data)) return;
  }
  localStorage.removeItem(LS_CUSTOM_TEXT);
}

export function listCustomTexts() {
  migrate();
  return read().items;
}

/** 目前選定要練的那篇；沒有選過或已刪除時是第一篇，清單是空的則為 null。 */
export function currentCustomText() {
  migrate();
  const { items, currentId } = read();
  return items.find((t) => t.id === currentId) || items[0] || null;
}

export function selectCustomText(id) {
  return write({ ...read(), currentId: id });
}

export function deleteCustomText(id) {
  const data = read();
  return write({ ...data, items: data.items.filter((t) => t.id !== id) });
}

/** 新增（id 為空）或更新一篇。回傳 { id } 或 { error }。 */
export function saveCustomText(id, rawTitle, rawText) {
  const pasted = parsePastedText(rawText);
  const text = pasted.text;
  if (!text) return { error: "內容不能為空，請貼上文字" };
  if (Array.from(text.replace(/\s/g, "")).length < TEXT_MIN) return { error: `內容太短，請至少輸入 ${TEXT_MIN} 個字` };
  if (Array.from(text).length > TEXT_MAX) return { error: `文本過長，請限制在 ${TEXT_MAX.toLocaleString()} 字以內` };
  const title = Array.from(rawTitle.trim() || pasted.title || defaultTitle(text)).slice(0, CUSTOM_TITLE_MAX).join("");

  const data = read();
  const existing = data.items.find((t) => t.id === id);
  const item = existing || { id: newId() };
  Object.assign(item, { title, text });
  if (!existing) data.items.unshift(item);
  if (!write(data)) return { error: "瀏覽器的儲存空間不足，請先刪除不用的文本" };
  return { id: item.id };
}

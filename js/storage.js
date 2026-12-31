// js/storage.js — LocalStorage 與 IndexedDB 資料存取模組

import { LS_BEST, LS_HIST } from "./constants.js?v=d3ee70fd48";

// ---- LocalStorage 輔助函式 ----
export function loadJSON(key, fallback) {
  try {
    const v = localStorage.getItem(key);
    return v ? JSON.parse(v) : fallback;
  } catch {
    return fallback;
  }
}

export function saveJSON(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {}
}

// 讀取並過濾個人最佳成績（防禦異常數值）
export function loadBest() {
  const best = loadJSON(LS_BEST, {});
  let dirty = false;
  for (const k of Object.keys(best)) {
    if (best[k] && (best[k].wpm > 450 || best[k].wpm <= 0 || !Number.isFinite(best[k].wpm))) {
      delete best[k];
      dirty = true;
    }
  }
  if (dirty) saveJSON(LS_BEST, best);
  return best;
}

// 讀取練習歷史紀錄
export function loadHist() {
  const hist = loadJSON(LS_HIST, []);
  const cleaned = hist.filter((h) => h && h.wpm <= 450 && h.wpm > 0);
  if (cleaned.length !== hist.length) saveJSON(LS_HIST, cleaned);
  return cleaned;
}

// ---- IndexedDB Helper for Boshiamy Table & Large Dictionaries ----
export const IDB_NAME = "justtype_db";
export const IDB_VERSION = 1;
export const IDB_STORE = "tables";
export const IDB_KEY_BOSHIAMY = "boshiamy";
export const IDB_KEY_CUSTOM_CIN = "custom_cin_v1";
export const IDB_KEY_ZHUYIN = "zhuyin_v3";
export const IDB_OLD_KEYS = ["zhuyin", "zhuyin_v2"];
export const IDB_KEY_CANGJIE = "cangjie_v2";
export const IDB_KEY_WEAKNESS = "weakness_v1";

export function openIndexedDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB 不支援"));
      return;
    }
    const req = window.indexedDB.open(IDB_NAME, IDB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = e.target.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function loadTableFromIDB(key) {
  try {
    const db = await openIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readonly");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return null;
  }
}

export async function saveTableToIDB(key, table) {
  try {
    const db = await openIndexedDB();
    return new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const req = store.put(table, key);
      req.onsuccess = () => resolve(true);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return false;
  }
}

// 清掉舊版字典，避免在使用者裝置上永久佔空間
export async function removeTablesFromIDB(keys) {
  try {
    const db = await openIndexedDB();
    const store = db.transaction(IDB_STORE, "readwrite").objectStore(IDB_STORE);
    keys.forEach((key) => store.delete(key));
  } catch {}
}

// 讀出、修改、寫回在同一個交易內完成，同時開兩個分頁練習也不會互相蓋掉
export async function updateTableInIDB(key, update) {
  try {
    const db = await openIndexedDB();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, "readwrite");
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => store.put(update(req.result || null), key);
      tx.oncomplete = () => resolve(true);
      tx.onerror = tx.onabort = () => reject(tx.error);
    });
  } catch {
    return false;
  }
}

export async function fetchOrLoadCached(key, url) {
  const cached = await loadTableFromIDB(key);
  if (cached) return cached;
  try {
    const r = await fetch(url);
    const data = await r.json();
    saveTableToIDB(key, data);
    return data;
  } catch {
    return null;
  }
}

export async function loadBoshiamyFromIDB() {
  return loadTableFromIDB(IDB_KEY_BOSHIAMY);
}

export async function saveBoshiamyToIDB(table) {
  return saveTableToIDB(IDB_KEY_BOSHIAMY, table);
}

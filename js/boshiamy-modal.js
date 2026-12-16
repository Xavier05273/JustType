// js/boshiamy-modal.js — 嘸蝦米碼表（.cin）匯入彈窗

import { parseCinTable } from "./cin-parser.js";
import { saveBoshiamyToIDB } from "./storage.js";

const $ = (s) => document.querySelector(s);
const practiceView = $("#practiceView");
const boshiamyImportOverlay = $("#boshiamyImportOverlay");
const closeBoshiamyModalBtn = $("#closeBoshiamyModalBtn");
const cancelBoshiamyBtn = $("#cancelBoshiamyBtn");
const boshiamyDropzone = $("#boshiamyDropzone");
const boshiamyFileInput = $("#boshiamyFileInput");
const selectBoshiamyFileBtn = $("#selectBoshiamyFileBtn");
const boshiamyStatusMsg = $("#boshiamyStatusMsg");

// app.js 於 initBoshiamyModal 注入：{ setTable, refreshPractice, resumeTyping }
let app = null;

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

export function openBoshiamyModal() {
  if (!boshiamyImportOverlay) return;
  hideBoshiamyStatus();
  boshiamyImportOverlay.classList.remove("hidden");
}

export function closeBoshiamyModal() {
  if (!boshiamyImportOverlay) return;
  boshiamyImportOverlay.classList.add("hidden");
  hideBoshiamyStatus();
  if (practiceView && !practiceView.classList.contains("hidden")) {
    app.resumeTyping();
  }
}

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
    app.setTable(table);
    showBoshiamyStatus(`已啟用嘸蝦米模式（共 ${count} 字）！`, "success");
    setTimeout(() => {
      closeBoshiamyModal();
      app.refreshPractice();
    }, 700);
  } catch (err) {
    showBoshiamyStatus("讀取檔案出錯：" + (err.message || String(err)), "error");
  }
}

export function initBoshiamyModal(deps) {
  app = deps;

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
}

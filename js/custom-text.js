// js/custom-text.js — 自訂文本：儲存內容解析與編輯彈窗

import { LS_CUSTOM_TEXT } from "./constants.js";

const $ = (s) => document.querySelector(s);
const practiceView = $("#practiceView");
const changeCustomTextBtn = $("#changeCustomTextBtn");
const customTextOverlay = $("#customTextOverlay");
const closeCustomTextBtn = $("#closeCustomTextBtn");
const cancelCustomBtn = $("#cancelCustomBtn");
const startCustomBtn = $("#startCustomBtn");
const customTextInput = $("#customTextInput");
const customCharCount = $("#customCharCount");
const toggleJsonModeBtn = $("#toggleJsonModeBtn");
const customErrorMsg = $("#customErrorMsg");
const customModalSub = $("#customModalSub");

// app.js 於 initCustomText 注入：{ renderHome, startRound, resumeTyping }
let app = null;
let isCustomJsonMode = false;

// ---- 儲存內容 ----
export function getCustomTextRaw() {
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

// 依 localStorage 內容更新 data.custom_text
export function ensureCustomData(data) {
  const raw = getCustomTextRaw();
  const parsed = parseCustomText(raw);
  if (parsed && parsed.content) {
    data.custom_text = {
      label: parsed.title,
      texts: [{ id: "custom-1", title: parsed.title, text: parsed.content }]
    };
  } else {
    data.custom_text = {
      label: "自訂文本",
      texts: []
    };
  }
}

// ---- 編輯彈窗 ----
export function openCustomTextModal() {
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
}

export function closeCustomTextModal() {
  if (!customTextOverlay) return;
  customTextOverlay.classList.add("hidden");
  hideCustomError();
  if (practiceView && !practiceView.classList.contains("hidden")) {
    app.resumeTyping();
  }
}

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
  app.renderHome();
  closeCustomTextModal();
  app.startRound("custom_text");
}

export function initCustomText(deps) {
  app = deps;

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
      openCustomTextModal();
    });
  }
}

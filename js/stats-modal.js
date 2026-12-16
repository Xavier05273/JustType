// js/stats-modal.js — 練習成績彈窗：總覽、最佳紀錄、歷史、匯出／匯入、清除

import { LS_BEST, LS_HIST, MODES, LEGACY_MODE_TITLES, escapeHtml, fmtTime } from "./constants.js";
import { saveJSON, loadBest, loadHist } from "./storage.js";

const $ = (s) => document.querySelector(s);
const practiceView = $("#practiceView");
const statsOverlay = $("#statsOverlay");
const statsBtn = $("#statsBtn");
const closeStatsBtn = $("#closeStatsBtn");
const exportStatsBtn = $("#exportStatsBtn");
const importStatsBtn = $("#importStatsBtn");
const statsFileInput = $("#statsFileInput");
const statsMsg = $("#statsMsg");

// app.js 於 initStatsModal 注入：{ renderHome, focusCurrent, updateInert }
let app = null;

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

function openStatsModal() {
  if (!statsOverlay) return;
  setStatsMsg("");
  renderStatsModal();
  statsOverlay.classList.remove("hidden");
  app.updateInert();
}

export function closeStatsModal() {
  if (!statsOverlay) return;
  statsOverlay.classList.add("hidden");
  setStatsMsg("");
  if (practiceView && !practiceView.classList.contains("hidden")) {
    app.focusCurrent();
  }
  app.updateInert();
}

function exportStats() {
  try {
    const best = loadBest();
    const hist = loadHist();
    const data = {
      app: "JustType",
      version: 1,
      exportedAt: new Date().toISOString(),
      best,
      history: hist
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

function importStatsJSON(jsonStr) {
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

  app.renderHome();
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

export function initStatsModal(deps) {
  app = deps;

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

  $("#resetStatsBtn").addEventListener("click", () => {
    if (confirm("確定要清除所有練習紀錄與個人最佳成績嗎？此動作無法復原。")) {
      localStorage.removeItem(LS_BEST);
      localStorage.removeItem(LS_HIST);
      app.renderHome();
      if (statsOverlay && !statsOverlay.classList.contains("hidden")) {
        renderStatsModal();
      }
    }
  });
}

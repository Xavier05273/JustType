// js/chart.js — 測驗結算圖表（平均速度與即時速度雙曲線、Tooltip）

import { escapeHtml } from "./constants.js?v=3cffa02826";

const CHART_HEIGHT = 200;
const SAMPLE_COUNT = 160;
const TOOLTIP_WIDTH = 170;

let lastResultTelemetry = null;
let hoverIdx = -1;
let cachedStats = null;
let cachedSeries = null;
let plotted = null;

export function getLastResultTelemetry() {
  return lastResultTelemetry;
}

export function setLastResultTelemetry(stats) {
  lastResultTelemetry = stats;
  hoverIdx = -1;
  document.getElementById("chartTooltip")?.classList.add("hidden");
  // 同步掛載至 window 供測試與除錯
  if (typeof window !== "undefined") {
    window.lastResultTelemetry = stats;
  }
}

/**
 * 把每個字換算成「從幾秒打到幾秒」。
 * 輸入法一次送出好幾個字時，時間平均分給這幾個字，不會變成瞬間暴衝。
 */
function charSpans(logs, scale, totalSec) {
  const spans = [];
  for (let i = 0; i < logs.length;) {
    let next = i + 1;
    while (next < logs.length && logs[next].endMs === logs[i].endMs) next++;
    const start = Math.min(totalSec, (logs[i].startMs / 1000) * scale);
    const end = Math.min(totalSec, (logs[i].endMs / 1000) * scale);
    const each = (end - start) / (next - i);
    for (let k = i; k < next; k++) {
      const from = start + each * (k - i);
      spans.push({ from, to: from + each, char: logs[k].char, correct: logs[k].correct });
    }
    i = next;
  }
  return spans;
}

/** 三角形權重從最左邊累積到 u 的比例（u = -1 到 1） */
function triangleShare(u) {
  if (u <= -1) return 0;
  if (u >= 1) return 1;
  return u < 0 ? ((1 + u) ** 2) / 2 : 1 - ((1 - u) ** 2) / 2;
}

/**
 * 計算速度曲線。兩條線都只算打對的字，和結算畫面的「速度」同一個算法：
 * - 平均速度：從開始到該時間點的平均，終點就是結算速度；最開頭幾個字合起來算
 * - 即時速度：該時間點前後幾秒的加權平均，越近的字權重越高
 */
export function computeSpeedSeries(stats) {
  const logs = (stats && stats.charLogs) || [];
  if (!logs.length) return null;

  const totalSec = stats.sec;
  // 完成時間過短時結算會改用下限秒數，時間軸跟著等比例放大
  const scale = stats.rawSec > 0 ? totalSec / stats.rawSec : 1;
  const spans = charSpans(logs, scale, totalSec);
  const correctSpans = spans.filter((s) => s.correct);

  // 前後大約各涵蓋 5 個字；題目越長，範圍跟著放寬
  const reach = Math.max(3, (totalSec / logs.length) * 5, totalSec / 25);
  // 計時從第一個按鍵開始，第一個字沒算到看題目的時間，單獨看會快得不合理；
  // 開頭約 8 個字合在一起算平均，不從一兩個字推算
  const openingSec = Math.min(totalSec, Math.max(5, (totalSec / logs.length) * 8));
  const startSec = Math.min(1, totalSec / 4);
  const points = [];
  for (let i = 0; i < SAMPLE_COUNT; i++) {
    const t = startSec + ((totalSec - startSec) * i) / (SAMPLE_COUNT - 1);
    const averagedSec = Math.max(t, openingSec);
    let typed = 0;
    let weighted = 0;
    correctSpans.forEach(({ from, to }) => {
      const length = to - from;
      if (length > 0) {
        typed += Math.max(0, Math.min(1, (averagedSec - from) / length));
        weighted += (triangleShare((to - t) / reach) - triangleShare((from - t) / reach)) / length;
      } else {
        typed += from <= averagedSec ? 1 : 0;
        weighted += Math.max(0, 1 - Math.abs(from - t) / reach) / reach;
      }
    });
    const covered = triangleShare((totalSec - t) / reach) - triangleShare(-t / reach);
    points.push({ t, average: (typed / averagedSec) * 60, instant: (weighted / covered) * 60 });
  }
  return { totalSec, points: softenAverage(points), spans };
}

/**
 * 平均速度開頭會有小折角：每一點和前後約 1.5 秒加權平均。
 * 越靠近終點範圍越小，所以終點不變，仍等於結算速度。
 */
function softenAverage(points) {
  const lastIdx = points.length - 1;
  const secPerPoint = (points[lastIdx].t - points[0].t) / lastIdx;
  const maxRadius = Math.max(4, Math.min(Math.floor(points.length / 8), Math.ceil(1.5 / secPerPoint)));
  return points.map((p, i) => {
    const radius = Math.min(maxRadius, lastIdx - i);
    let sum = 0;
    let weights = 0;
    for (let j = Math.max(0, i - radius); j <= i + radius; j++) {
      const weight = radius + 1 - Math.abs(j - i);
      sum += points[j].average * weight;
      weights += weight;
    }
    return { ...p, average: sum / weights };
  });
}

function seriesFor(stats) {
  if (cachedStats !== stats) {
    cachedStats = stats;
    cachedSeries = computeSpeedSeries(stats);
  }
  return cachedSeries;
}

/** 取 1、2、2.5、5 × 10ⁿ 的整齊刻度間距 */
function niceStep(max, count) {
  const rough = max / count;
  const base = 10 ** Math.floor(Math.log10(rough));
  return [1, 2, 2.5, 5, 10].find((m) => m * base >= rough) * base;
}

function timeStep(totalSec, count) {
  return [1, 2, 5, 10, 15, 30, 60, 120, 300, 600].find((s) => totalSec / s <= count)
    || Math.ceil(totalSec / count / 600) * 600;
}

function formatTime(sec, totalSec) {
  if (totalSec < 60) return `${Number(sec.toFixed(1))} 秒`;
  const whole = Math.round(sec);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

function traceLine(ctx, coords) {
  coords.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
}

/**
 * 繪製平均速度與即時速度曲線
 */
export function renderResultChart(stats) {
  const canvas = document.getElementById("resultChartCanvas");
  const container = document.getElementById("chartCanvasContainer");
  if (!canvas || !container) return;
  const width = container.clientWidth;
  if (!width) return;
  const height = CHART_HEIGHT;
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);

  const ctx = canvas.getContext("2d");
  ctx.setTransform(canvas.width / width, 0, 0, canvas.height / height, 0, 0);
  const css = getComputedStyle(container);
  const color = (name) => css.getPropertyValue(name).trim();
  const font = (weight) => `${weight} 12px ${css.fontFamily}`;
  ctx.font = font(400);

  const series = seriesFor(stats);
  if (!series) {
    plotted = null;
    ctx.fillStyle = color("--muted");
    ctx.textAlign = "center";
    ctx.fillText("這次沒有足夠的打字紀錄", width / 2, height / 2);
    canvas.setAttribute("aria-label", "這次沒有足夠的打字紀錄");
    return;
  }

  const { points, totalSec } = series;
  const last = points[points.length - 1];
  const peak = Math.max(20, ...points.map((p) => Math.max(p.average, p.instant)));
  const step = niceStep(peak, 4);
  const top = Math.ceil(peak / step) * step;
  const endLabel = String(stats.wpm);

  const plot = { left: 36, right: width - 38, top: 12, bottom: height - 28 };
  const xOf = (t) => plot.left + (t / totalSec) * (plot.right - plot.left);
  const yOf = (v) => plot.bottom - (v / top) * (plot.bottom - plot.top);

  // 格線與刻度
  ctx.lineWidth = 1;
  ctx.strokeStyle = color("--chart-grid");
  ctx.fillStyle = color("--muted");
  ctx.textBaseline = "middle";
  ctx.textAlign = "right";
  for (let v = 0; v <= top; v += step) {
    const y = Math.round(yOf(v)) + 0.5;
    ctx.beginPath();
    ctx.moveTo(plot.left, y);
    ctx.lineTo(plot.right, y);
    ctx.stroke();
    ctx.fillText(String(v), plot.left - 8, y);
  }
  ctx.textAlign = "center";
  const secStep = timeStep(totalSec, Math.max(2, Math.floor((plot.right - plot.left) / 60)));
  for (let s = 0; s <= totalSec; s += secStep) {
    ctx.fillText(formatTime(s, totalSec), xOf(s), height - 12);
  }

  const instant = points.map((p) => [xOf(p.t), yOf(p.instant)]);
  const average = points.map((p) => [xOf(p.t), yOf(p.average)]);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  // 即時速度：淡色襯底，不搶主線
  ctx.beginPath();
  traceLine(ctx, instant);
  ctx.lineTo(instant[instant.length - 1][0], plot.bottom);
  ctx.lineTo(instant[0][0], plot.bottom);
  ctx.closePath();
  ctx.fillStyle = color("--chart-instant-fill");
  ctx.fill();
  ctx.beginPath();
  traceLine(ctx, instant);
  ctx.strokeStyle = color("--chart-instant");
  ctx.lineWidth = 2;
  ctx.stroke();

  // 平均速度：主線
  ctx.beginPath();
  traceLine(ctx, average);
  ctx.strokeStyle = color("--chart-average");
  ctx.lineWidth = 3;
  ctx.stroke();

  const dot = (x, y, fill) => {
    ctx.beginPath();
    ctx.arc(x, y, 4, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = color("--bg");
    ctx.lineWidth = 2;
    ctx.stroke();
  };

  const hovered = points[hoverIdx];
  if (hovered) {
    const x = xOf(hovered.t);
    ctx.beginPath();
    ctx.moveTo(x, plot.top);
    ctx.lineTo(x, plot.bottom);
    ctx.strokeStyle = color("--muted");
    ctx.lineWidth = 1;
    ctx.stroke();
    dot(x, yOf(hovered.instant), color("--chart-instant"));
    dot(x, yOf(hovered.average), color("--chart-average"));
  }

  // 終點標出結算速度
  dot(xOf(last.t), yOf(last.average), color("--chart-average"));
  ctx.font = font(700);
  ctx.fillStyle = color("--ink");
  ctx.textAlign = "left";
  ctx.fillText(endLabel, plot.right + 9, yOf(last.average));

  plotted = { series, xOf };
  canvas.setAttribute(
    "aria-label",
    `速度曲線圖：全程 ${formatTime(totalSec, totalSec)}，平均每分鐘 ${endLabel} 字`
  );
}

/**
 * 綁定圖表滑鼠懸停與觸摸互動 (Tooltip)
 */
export function setupChartInteractions() {
  const canvas = document.getElementById("resultChartCanvas");
  const tooltip = document.getElementById("chartTooltip");
  if (!canvas || !tooltip) return;

  function hideTooltip() {
    if (hoverIdx === -1) return;
    hoverIdx = -1;
    tooltip.classList.add("hidden");
    renderResultChart(lastResultTelemetry);
  }

  function updateHover(evt) {
    if (!plotted) return;
    const { series, xOf } = plotted;
    const { points, spans, totalSec } = series;
    const pointerX = evt.clientX - canvas.getBoundingClientRect().left;
    const firstX = xOf(points[0].t);
    const lastX = xOf(points[points.length - 1].t);
    const ratio = Math.max(0, Math.min(1, (pointerX - firstX) / (lastX - firstX)));
    hoverIdx = Math.round(ratio * (points.length - 1));
    renderResultChart(lastResultTelemetry);

    const point = points[hoverIdx];
    const found = spans.findIndex((s) => s.to >= point.t);
    const current = found === -1 ? spans.length - 1 : found;
    const nearby = spans.slice(Math.max(0, current - 3), current + 4).map((s) => s.char).join("");

    tooltip.innerHTML = `
      <div class="tooltip-char-line">
        <span class="tooltip-duration">${formatTime(point.t, totalSec)}</span>
      </div>
      <div class="tooltip-detail-grid">
        <div><span class="legend-line is-average"></span> 平均速度 <strong>${Math.round(point.average)}</strong> 字/分</div>
        <div><span class="legend-line is-instant"></span> 即時速度 <strong>${Math.round(point.instant)}</strong> 字/分</div>
        <div class="tooltip-range-row">正在打：<span class="tooltip-range-chars">${escapeHtml(nearby)}</span></div>
      </div>
    `;
    tooltip.classList.remove("hidden");

    // 放在游標旁邊，不蓋住正在看的點
    const x = xOf(point.t);
    const onRight = x + 14 + TOOLTIP_WIDTH <= canvas.clientWidth;
    const left = onRight ? x + 14 : Math.max(0, x - 14 - TOOLTIP_WIDTH);
    tooltip.style.width = `${TOOLTIP_WIDTH}px`;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = "12px";
  }

  const onTouch = (e) => {
    if (e.touches[0]) updateHover(e.touches[0]);
  };
  canvas.addEventListener("mousemove", updateHover);
  canvas.addEventListener("mouseleave", hideTooltip);
  canvas.addEventListener("touchstart", onTouch, { passive: true });
  canvas.addEventListener("touchmove", onTouch, { passive: true });
  canvas.addEventListener("touchend", hideTooltip);
  canvas.addEventListener("touchcancel", hideTooltip);
}

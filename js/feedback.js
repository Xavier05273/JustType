// js/feedback.js — 使用者回饋
// 本站沒有後端：把填好的內容帶到 GitHub 的新增 Issue 頁，由使用者在那裡按下送出。
// 日後要改送到別處，只需替換 submitFeedback。

const ISSUE_URL = "https://github.com/Xavier05273/JustType/issues/new";

// 內容會編碼進網址（未登入時 GitHub 還會再編碼一次，一個中文字佔 15 個字元），太長會被 GitHub 拒收
export const FEEDBACK_MAX = 450;

export function buildFeedbackUrl({ text, device, browser }) {
  const firstLine = Array.from(text.split("\n")[0].trim());
  const title = "回饋：" + firstLine.slice(0, 20).join("") + (firstLine.length > 20 ? "…" : "");
  const env = [device && `裝置：${device}`, browser && `瀏覽器：${browser}`].filter(Boolean);
  const body = env.length ? `${text}\n\n---\n${env.join("\n")}` : text;
  return `${ISSUE_URL}?title=${encodeURIComponent(title)}&body=${encodeURIComponent(body)}`;
}

// 回傳是否成功開啟新分頁；開啟不等於送達，畫面文字不可寫成「已送出」
export function submitFeedback(feedback) {
  const tab = window.open(buildFeedbackUrl(feedback), "_blank");
  if (!tab) return false;
  tab.opener = null;
  return true;
}

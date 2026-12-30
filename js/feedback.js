// js/feedback.js — 使用者回饋，送到 feedback-worker/ 的接收端

// 接收端網址
const ENDPOINT = "https://justtype-feedback.justtype.workers.dev/";

export const FEEDBACK_MAX = 2000;

// 接收端確認存好才算成功；失敗時丟出可直接顯示的訊息
export async function submitFeedback(feedback, endpoint = ENDPOINT) {
  let status = 0;
  if (endpoint) {
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(feedback),
        signal: AbortSignal.timeout(15000)
      });
      status = res.status;
    } catch { /* 斷線或逾時，status 維持 0 */ }
  }
  if (status === 201) return;
  if (status === 429) throw new Error("目前送出的回饋太多，請稍後再試。內容還在，不用重打。");
  throw new Error("沒有送出成功，請檢查網路後再試一次。內容還在，不用重打。");
}

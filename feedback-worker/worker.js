// 意見回饋接收端（Cloudflare Worker）：檢查內容後寫入 D1 資料庫。
// 沒有任何讀取用的網址，回饋只能從 Cloudflare 帳號內查看。不記錄 IP。

const ORIGINS = ["https://justtype.tw"];
const TEXT_MAX = 2000;
const BODY_MAX = 16000; // 位元組；2000 個中文字約 6000
const DAILY_MAX = 300; // 全站 24 小時上限，避免被灌爆
const DEVICES = ["", "電腦", "手機", "平板", "其他"];
const BROWSERS = ["", "Chrome", "Safari", "Edge", "Firefox", "Samsung Internet", "其他"];

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    if (!ORIGINS.includes(origin)) return new Response(null, { status: 403 });
    const headers = {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "POST",
      "Access-Control-Allow-Headers": "Content-Type",
      Vary: "Origin"
    };
    const reply = (status, body) => Response.json(body, { status, headers });

    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
    if (request.method !== "POST") return reply(405, { error: "method" });
    if (Number(request.headers.get("Content-Length")) > BODY_MAX) return reply(413, { error: "too_long" });

    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    if (!(await env.LIMITER.limit({ key: ip })).success) return reply(429, { error: "rate" });

    let data;
    try {
      data = await request.json();
    } catch {
      return reply(400, { error: "invalid" });
    }
    const { text, device = "", browser = "", website = "" } = data ?? {};
    if (typeof text !== "string" || !text.trim() || !DEVICES.includes(device) || !BROWSERS.includes(browser) || website) {
      return reply(400, { error: "invalid" }); // website 是藏起來的欄位，只有機器人會填
    }
    if (text.trim().length > TEXT_MAX) return reply(413, { error: "too_long" });

    try {
      const result = await env.DB.prepare(
        `INSERT INTO feedback (text, device, browser) SELECT ?, ?, ?
         WHERE (SELECT COUNT(*) FROM feedback WHERE created_at > strftime('%Y-%m-%dT%H:%M:%SZ', 'now', '-1 day')) < ${DAILY_MAX}`
      ).bind(text.trim(), device, browser).run();
      return result.meta.changes === 1 ? reply(201, { ok: true }) : reply(429, { error: "rate" });
    } catch (error) {
      console.error(error);
      return reply(500, { error: "server" });
    }
  }
};

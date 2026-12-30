// 意見回饋接收端測試，用法：node --test tests/test_feedback_worker.mjs（需要 Node 22.13 以上）
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const dir = new URL("../feedback-worker/", import.meta.url);
const source = readFileSync(new URL("worker.js", dir), "utf8");
const worker = (await import("data:text/javascript;base64," + Buffer.from(source).toString("base64"))).default;

function setup({ allowed = true } = {}) {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("schema.sql", dir), "utf8"));
  const env = {
    LIMITER: { limit: async () => ({ success: allowed }) },
    DB: { prepare: (sql) => ({ bind: (...args) => ({ run: async () => ({ meta: { changes: Number(db.prepare(sql).run(...args).changes) } }) }) }) }
  };
  const send = (body, { origin = "https://justtype.tw", method = "POST" } = {}) =>
    worker.fetch(new Request("https://worker.test/", {
      method, headers: { Origin: origin }, body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined
    }), env);
  const rows = () => db.prepare("SELECT text, device, browser FROM feedback").all().map((r) => ({ ...r }));
  return { db, env, send, rows };
}

test("寫入內容與選填欄位", async () => {
  const { send, rows } = setup();
  const res = await send({ text: " 會卡住'); DROP TABLE feedback;-- ", device: "手機", browser: "Safari" });
  assert.equal(res.status, 201);
  assert.equal(res.headers.get("Access-Control-Allow-Origin"), "https://justtype.tw");
  assert.equal((await send({ text: "很好用" })).status, 201);
  assert.deepEqual(rows(), [
    { text: "會卡住'); DROP TABLE feedback;--", device: "手機", browser: "Safari" },
    { text: "很好用", device: "", browser: "" }
  ]);
});

test("拒絕無效內容、機器人與其他網站，且不寫入", async () => {
  const { send, rows } = setup();
  for (const body of ["不是 JSON", "null", {}, { text: "  " }, { text: 5 }, { text: "a", device: "冰箱" }, { text: "a", website: "x" }]) {
    assert.equal((await send(body)).status, 400);
  }
  assert.equal((await send({ text: "字".repeat(2001) })).status, 413);
  assert.equal((await send({ text: "a" }, { origin: "https://example.com" })).status, 403);
  assert.equal((await send(null, { method: "GET" })).status, 405);
  assert.equal((await send(null, { method: "OPTIONS" })).status, 204);
  assert.deepEqual(rows(), []);
});

test("單一來源太頻繁、或全站達每日上限時拒絕", async () => {
  assert.equal((await setup({ allowed: false }).send({ text: "a" })).status, 429);
  const { db, send, rows } = setup();
  const add = db.prepare("INSERT INTO feedback (text) VALUES ('x')");
  for (let i = 0; i < 300; i++) add.run();
  assert.equal((await send({ text: "a" })).status, 429);
  db.exec("UPDATE feedback SET created_at = '2020-01-01T00:00:00Z'");
  assert.equal((await send({ text: "a" })).status, 201);
  assert.equal(rows().length, 301);
});

test("資料庫出錯時不回報成功", async () => {
  const { env, send } = setup();
  env.DB = { prepare() { throw new Error("測試用的資料庫錯誤"); } };
  assert.equal((await send({ text: "a" })).status, 500);
});

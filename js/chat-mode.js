// js/chat-mode.js — 生活情境題（回合對話）解析、狀態機與聊天畫面主題

import { ME } from "./constants.js?v=4fa94b1688";

// 聊天畫面主題：只影響外觀，配色與排版在 style.css 的 body[data-chat-theme="…"]。
// 要新增主題，在這裡加一筆，再到 style.css 補一組同名的樣式。
export const CHAT_THEMES = [
  { key: "line", title: "LINE" },
  { key: "messenger", title: "Messenger" },
  { key: "instagram", title: "Instagram" },
  { key: "telegram", title: "Telegram" },
  { key: "discord", title: "Discord" },
  { key: "chatgpt", title: "ChatGPT" },
];

export function normalizeChatTheme(key) {
  return CHAT_THEMES.some((t) => t.key === key) ? key : CHAT_THEMES[0].key;
}

/**
 * 劇本格式（data.json 的 life_situations）：
 *   { id, title, group?, script: [節點…] }        group 是群組名稱，有填就是群組聊天
 * 節點有三種：
 *   { from: "小晴", text: "五年了" }               from 是「我」的就是玩家要打的字；unread: true 表示對方沒讀
 *   { from: "阿哲", image: "assets/…", alt, w, h }  圖片訊息
 *   { choices: [ [節點…], [節點…] ] }              玩家選一句回覆，選完走該分支，再接回後面的劇情
 */
export function buildChatState(item) {
  return { chatVisible: 0, ...takeUntilChoice([], item.script) };
}

// 把劇本往前展開到下一個選項為止；chatRest 是選完之後才會接上的部分
function takeUntilChoice(segs, script) {
  const at = script.findIndex((n) => n.choices);
  const nodes = at < 0 ? script : script.slice(0, at);
  return {
    chatSegs: segs.concat(nodes.map((n) => ({ ...n, speaker: n.from, isMe: n.from === ME }))),
    chatChoices: at < 0 ? null : script[at].choices,
    chatRest: at < 0 ? [] : script.slice(at + 1),
  };
}

export function chooseReply(chat, index) {
  return takeUntilChoice(chat.chatSegs, chat.chatChoices[index].concat(chat.chatRest));
}

// 選項按鈕上的文字：該分支一開始玩家要打的那幾句
export function choicePreview(script) {
  const end = script.findIndex((n) => n.from !== ME);
  return (end < 0 ? script : script.slice(0, end)).map((n) => n.text);
}

// 還沒展開的劇情最多要打幾個字，用來估算進度條
function longestReply(script) {
  return script.reduce((sum, n) => sum + (n.choices
    ? Math.max(...n.choices.map(longestReply))
    : (n.from === ME ? Array.from(n.text).length : 0)), 0);
}

export function remainingReplyChars(chat) {
  return chat.chatChoices ? longestReply([{ choices: chat.chatChoices }, ...chat.chatRest]) : 0;
}

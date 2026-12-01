import { ctx } from "../context";
import { processTelegramMessage } from "./telegramBot";

// Background Telegram Polling System (Bulletproof strategy for authenticated environments / local testing)
const botOffsets: Record<string, number> = {};
const invalidBotTokens = new Set<string>();

async function pollBotUpdates(botToken: string) {
  if (invalidBotTokens.has(botToken)) return;
  try {
    const offset = botOffsets[botToken] || 0;
    const url = `https://api.telegram.org/bot${botToken}/getUpdates?offset=${offset}&timeout=1`;
    const response = await fetch(url);
    if (response.status === 401) {
      invalidBotTokens.add(botToken);
      console.log(`[Telegram Bot] Bot token ${botToken.substring(0, 10)}... is invalid or revoked (401). Polling disabled for this token.`);
      return;
    }
    if (!response.ok) return;
    const data: any = await response.json();
    if (data.error_code === 401 || data.ok === false) {
      if (data.error_code === 401) {
        invalidBotTokens.add(botToken);
        console.log(`[Telegram Bot] Bot token ${botToken.substring(0, 10)}... is invalid or revoked (401). Polling disabled for this token.`);
      }
      return;
    }
    if (data.ok && data.result && data.result.length > 0) {
      for (const update of data.result) {
        botOffsets[botToken] = update.update_id + 1;
        if (update.callback_query) {
          const { handleTradeCallback } = await import("./telegramTrades");
          await handleTradeCallback(botToken, update.callback_query);
          continue;
        }
        const msg = update.message || update.edited_message;
        if (msg) {
          await processTelegramMessage(botToken, msg);
        }
      }
    }
  } catch (err) {
    // Quiet fail to avoid spamming server logs during workspace sleep cycles
  }
}

async function getActivePollingBotTokens(): Promise<string[]> {
  const defaultBotToken = process.env.TELEGRAM_BOT_TOKEN;
  if (ctx.firestoreAvailable === false) {
    return [defaultBotToken].filter((t) => Boolean(t) && !invalidBotTokens.has(t!)) as string[];
  }

  const tokens = new Set<string>();
  
  let defaultIsWebhook = false;

  try {
    const snapshot = await ctx.adminDb.collection("telegram_chats").get();
    snapshot.docs.forEach((doc: any) => {
      const chat = doc.data();
      if (chat.botToken && !invalidBotTokens.has(chat.botToken)) {
        if (chat.isWebhookMode) {
          if (chat.botToken === defaultBotToken) {
            defaultIsWebhook = true;
          }
        } else {
          tokens.add(chat.botToken);
        }
      }
    });
  } catch (e: any) {
    if (ctx.isProduction || ctx.firestoreAvailable === true) {
      console.error("Error retrieving dynamic bot tokens:", e);
    } else {
      if (!ctx.firestoreErrorLogged) {
        console.warn("[Firestore] Cannot retrieve dynamic bot tokens (this is expected in dev environments without Firestore access):", e.message || e);
        ctx.firestoreErrorLogged = true;
      }
    }
  }

  if (defaultBotToken && !defaultIsWebhook && !invalidBotTokens.has(defaultBotToken)) {
    tokens.add(defaultBotToken);
  }

  return Array.from(tokens);
}

/**
 * Polling 只在明確設定 TELEGRAM_POLLING=true 時才啟動（本機測試用）。
 *
 * 2026-12-01 事故：AI Studio 的開發伺服器（NODE_ENV 不是 production）會自動跑這個迴圈，
 * 每 2 秒讀一次整個 telegram_chats 集合（每份文件都帶完整持股，很大），
 * 一天就把 Firestore 免費讀取額度用光，網頁和 Telegram 都無法讀資料；
 * 而且它會在開機時刪掉正式站的 webhook、搶走正式站的訊息。
 * 正式站一律用 webhook，不需要 polling。
 */
export async function startTelegramPolling() {
  if (process.env.TELEGRAM_POLLING !== "true") {
    console.log("[Telegram Bot] Polling disabled (set TELEGRAM_POLLING=true to enable for local testing). Webhook mode is used.");
    return;
  }

  console.log("🤖 [Telegram Bot] Activating multi-bot outbound long polling loop... Immune to 302 Redirect!");
  
  // Explicitly delete webhook on startup ONLY for polling bots (do not break production Webhook)
  const tokens = await getActivePollingBotTokens();
  for (const token of tokens) {
    try {
      console.log(`🤖 [Telegram Bot] Deactivating Webhooks to switch to getUpdates for bot: ${token.substring(0, 12)}...`);
      const delRes = await fetch(`https://api.telegram.org/bot${token}/deleteWebhook`);
      const delData = await delRes.json();
      if (delData.ok) {
        console.log(`🤖 [Telegram Bot] Webhook removal result on boot:`, delData);
      } else if (delData.error_code === 401) {
        invalidBotTokens.add(token);
        console.log(`🤖 [Telegram Bot] Bot token ${token.substring(0, 10)}... is invalid or revoked (401). Webhook removal skipped.`);
      } else {
        console.log(`🤖 [Telegram Bot] Webhook removal result on boot:`, delData);
      }
    } catch (err) {
      console.log(`🤖 [Telegram Bot] Webhook removal info for bot ${token.substring(0, 10)}:`, err);
    }
  }

  let cachedTokens = tokens;
  let tokensFetchedAt = Date.now();
  const pollingEngineLoop = async () => {
    // 每 10 分鐘才重讀一次 bot token，不要每圈都讀 Firestore
    if (Date.now() - tokensFetchedAt > 10 * 60 * 1000) {
      cachedTokens = await getActivePollingBotTokens();
      tokensFetchedAt = Date.now();
    }
    const activeTokens = cachedTokens;
    for (const token of activeTokens) {
      await pollBotUpdates(token);
    }
    setTimeout(pollingEngineLoop, 1000);
  };

  setTimeout(pollingEngineLoop, 2000);
}

// 伺服器端防呆：避免再把 Firestore 免費讀取額度用光
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('Telegram polling 預設關閉，只有 TELEGRAM_POLLING=true 才啟動', () => {
  const src = readFileSync(new URL('../server/services/telegramPolling.ts', import.meta.url), 'utf-8');
  const start = src.slice(src.indexOf('export async function startTelegramPolling'));
  assert.match(start.slice(0, 400), /process\.env\.TELEGRAM_POLLING !== "true"[\s\S]*?return;/);
});

test('polling 迴圈不可每圈都讀 Firestore', () => {
  const src = readFileSync(new URL('../server/services/telegramPolling.ts', import.meta.url), 'utf-8');
  const loop = src.slice(src.indexOf('const pollingEngineLoop'), src.indexOf('setTimeout(pollingEngineLoop, 1000)'));
  assert.doesNotMatch(loop.replace(/if \(Date\.now\(\) - tokensFetchedAt[\s\S]*?\n    \}/, ''), /getActivePollingBotTokens\(\)/);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { slimSnapshotStock } from '../server/lib/snapshotSlim';
import { getDividendRecords, resolveSharesAtExDate } from '../shared/dividendCalc';

const fat = {
  symbol: '0056', name: '元大高股息', shares: 15000, cost: 35.2, currentPrice: 36.4,
  trades: Array.from({ length: 50 }, (_, i) => ({ id: String(i), side: 'buy', shares: 10, price: 30 })),
  dividendInfo: {
    name: '元大高股息', amount: 0.866, exDividendDate: '2026-10-23', paymentDate: '2026-11-14', currentPrice: 36.4,
    history: [
      { date: '2018-07-23', paymentDate: '2018-08-15', amount: 1.45, note: 'x'.repeat(500) },
      { date: '2026-07-16', paymentDate: '2026-08-07', amount: 0.866 },
      { date: '2026-10-23', paymentDate: '2026-11-14', amount: 0.866 },
    ],
    news: 'y'.repeat(5000),
  },
};

test('只留算股息需要的欄位，舊歷史與交易紀錄不存', () => {
  const slim = slimSnapshotStock(fat, '2026-12-01');
  assert.equal(slim.shares, 15000);
  assert.equal(slim.trades, undefined);
  assert.equal(slim.dividendInfo.news, undefined);
  assert.equal(slim.dividendInfo.history.length, 2);
  assert.ok(JSON.stringify(slim).length < JSON.stringify(fat).length / 5);
});

test('瘦身後的快照算出來的近期股息與股數不變', () => {
  const slim = slimSnapshotStock(fat, '2026-12-01');
  const recent = (recs: any[]) => recs.filter(r => r.exDate >= '2026-01-01');
  assert.deepEqual(recent(getDividendRecords(slim.dividendInfo, slim)), recent(getDividendRecords(fat.dividendInfo, fat)));
  const snaps = [{ date: '2026-10-22', stocks: [slim] }];
  assert.equal(resolveSharesAtExDate(snaps, '0056', '2026-10-23', 0, []).shares, 15000);
});

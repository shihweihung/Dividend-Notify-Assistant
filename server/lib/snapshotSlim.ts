// 每日快照只存算股息需要的欄位。
// 以前把整份持股（含完整股息歷史、交易紀錄）原封不動存進快照，每份快照很大；
// 網頁每次打開都要讀全部快照，讀取量很快就超過 Firestore 免費額度。
//
// 快照的用途：
//  1. 除息日前一天持有幾股（shares）
//  2. 已經賣掉的股票仍要發領息通知（需要股名與近期的除息 / 發放日、每股股利）
//  3. 市值趨勢（currentPrice、totalValue）

const HISTORY_DAYS = 400;

function addDays(dateStr: string, days: number): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

function pickRecord(r: any) {
  if (!r || typeof r !== "object") return r;
  const out: any = {};
  for (const k of ["date", "exDate", "exDividendDate", "paymentDate", "payDate", "amount", "cashDividend"]) {
    if (r[k] !== undefined && r[k] !== null) out[k] = r[k];
  }
  return out;
}

export function slimSnapshotStock(stock: any, todayStr: string): any {
  const cutoff = addDays(todayStr, -HISTORY_DAYS);
  const info = stock?.dividendInfo;
  const out: any = {
    symbol: stock?.symbol,
    name: stock?.name ?? info?.name ?? null,
    shares: Number(stock?.shares) || 0,
  };
  if (stock?.cost !== undefined && stock?.cost !== null) out.cost = Number(stock.cost);
  if (stock?.currentPrice !== undefined && stock?.currentPrice !== null) out.currentPrice = Number(stock.currentPrice);
  for (const k of ["exDividendDate", "paymentDate"]) if (stock?.[k]) out[k] = stock[k];
  if (info && typeof info === "object") {
    const keep = (list: any) =>
      Array.isArray(list) ? list.filter((r: any) => String(r?.date || r?.exDate || r?.exDividendDate || "") >= cutoff).map(pickRecord) : undefined;
    const slim: any = {};
    for (const k of ["name", "amount", "exDividendDate", "paymentDate", "currentPrice", "isEtf"]) {
      if (info[k] !== undefined && info[k] !== null) slim[k] = info[k];
    }
    const history = keep(info.history);
    const dividendHistory = keep(info.dividendHistory);
    if (history) slim.history = history;
    if (dividendHistory) slim.dividendHistory = dividendHistory;
    out.dividendInfo = slim;
  }
  return out;
}

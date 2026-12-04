// Live market rates from allindiabullion.com (home page).
// The page shows, as plain text:
//   Gold Products   -> RETAIL 995 / RTGS 995 / 995 WITH GST / RETAIL 999 / RTGS 999 / 999 WITH GST  (per 10 g)
//   Silver Products -> RETAIL 999 / RTGS 999 / 999 WITH GST                                         (per kg)
//   Gold Price In Karat -> 24K, 23K, 22K, 20K, 18K, 14K  "per 10g"
// We read the page text line by line, so small design changes on their side do not break it.
// These are reference market prices only. They never change the shop's own billing rates.

const URL = 'https://allindiabullion.com/';
const CACHE_MS = 60 * 1000; // ask their site at most once a minute
const TIMEOUT_MS = 12000;

let cache = { data: null, fetchedAt: 0 };

const ENTITIES = { '&nbsp;': ' ', '&amp;': '&', '&#8377;': '₹', '&#x20b9;': '₹', '&#x20B9;': '₹', '&bull;': '•', '&#8226;': '•', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&#39;': "'" };

// HTML -> visible text lines
function toLines(html) {
  const text = String(html)
    .replace(/<script[\s\S]*?<\/script>/gi, '\n')
    .replace(/<style[\s\S]*?<\/style>/gi, '\n')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, '\n')
    .replace(/<[^>]+>/g, '\n')
    .replace(/&[#a-zA-Z0-9]+;/g, (e) => ENTITIES[e] ?? ' ');
  return text.split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const toNum = (s) => {
  const n = Number(String(s).replace(/[^\d.]/g, ''));
  return Number.isFinite(n) && n > 0 ? n : null;
};
const isPrice = (s) => /^₹?\s?[\d,]+(\.\d+)?$/.test(s);
const PRODUCT = /^(RETAIL|RTGS)\s+(995|999)$|^(995|999)\s+WITH\s+GST$/i;

export function parse(html) {
  const lines = toLines(html);
  const gold = [];
  const silver = [];
  const karat = [];
  let section = '';

  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    if (/^gold products$/i.test(l)) { section = 'gold'; continue; }
    if (/^silver products$/i.test(l)) { section = 'silver'; continue; }
    if (/^gold price in karat$/i.test(l)) { section = 'karat'; continue; }

    // "RETAIL 999" then (optional "GOLD"/"SILVER") then "₹1,21,625"
    if ((section === 'gold' || section === 'silver') && PRODUCT.test(l)) {
      const next = lines.slice(i + 1, i + 4).find(isPrice);
      const price = next && toNum(next);
      if (price) (section === 'gold' ? gold : silver).push({ label: l.toUpperCase(), price });
      continue;
    }

    // "22K" then "1,11,489" then "per 10g"
    if (section === 'karat' && /^\d{1,2}K$/i.test(l)) {
      const next = lines.slice(i + 1, i + 3).find(isPrice);
      const price = next && toNum(next);
      if (price) karat.push({ k: Number(l.replace(/\D/g, '')), price });
    }
  }

  // What the counter strip shows: karat prices first (per 10 g), then gold 999 and silver 999.
  const silverRetail = silver.find((x) => x.label === 'RETAIL 999') || silver[0];
  const goldRtgs = gold.find((x) => x.label === 'RTGS 999');
  const rates = [
    ...karat.filter((x) => x.k !== 23).map((x) => ({ name: `Gold ${x.k}K`, price: x.price, unit: '/10g' })),
    ...(goldRtgs ? [{ name: 'Gold RTGS 999', price: goldRtgs.price, unit: '/10g' }] : []),
    ...(silverRetail ? [{ name: 'Silver 999', price: silverRetail.price, unit: '/kg' }] : []),
  ];
  if (!rates.length) throw new Error('No rates found on the page (their page changed, or the rates load only in a browser)');

  // Per-gram figures, handy for comparing with the shop's own rates.
  const perGram = Object.fromEntries(karat.map((x) => [`${x.k}K`, Math.round(x.price / 10)]));
  return { rates, karat, gold, silver, perGram, source: 'All India Bullion', fetchedAt: new Date().toISOString() };
}

async function fetchFromAIB() {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(URL, {
      signal: ctrl.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
        Accept: 'text/html,application/xhtml+xml',
        'Accept-Language': 'en-IN,en;q=0.9',
      },
    });
    if (!res.ok) throw new Error(`allindiabullion.com answered ${res.status}`);
    return parse(await res.text());
  } finally {
    clearTimeout(t);
  }
}

export async function getRates() {
  const now = Date.now();
  if (cache.data && now - cache.fetchedAt < CACHE_MS) return { ...cache.data, stale: false };
  try {
    const data = await fetchFromAIB();
    cache = { data, fetchedAt: now };
    return { ...data, stale: false };
  } catch (err) {
    console.error('Live rates fetch failed:', err.message);
    // Keep showing the last good rates, marked as old.
    if (cache.data) return { ...cache.data, stale: true, lastSuccessAt: new Date(cache.fetchedAt).toISOString() };
    throw err;
  }
}

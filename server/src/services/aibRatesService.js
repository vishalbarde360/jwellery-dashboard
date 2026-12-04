const cheerio = require('cheerio'); // npm i cheerio

const URL = 'https://allindiabullion.com/gold-rate/maharashtra/nagpur';
const CACHE_MS = 60 * 1000; // 1 minute cache

let cache = { data: null, fetchedAt: 0 };

async function fetchFromAIB() {
  const res = await fetch(URL, {
    headers: {
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36',
      'Accept': 'text/html,application/xhtml+xml',
      'Accept-Language': 'en-IN,en;q=0.9',
    },
  });
  if (!res.ok) throw new Error(`AIB responded ${res.status}`);
  const html = await res.text();
  return parse(html);
}

function parse(html) {
  const $ = cheerio.load(html);
  const rates = [];

  // TODO: selectors page inspect karun adjust kara (Right click > Inspect)
  $('table tr').each((_, tr) => {
    const cells = $(tr).find('td').map((_, td) => $(td).text().trim()).get();
    if (cells.length >= 2 && /gold|silver|24|22|18/i.test(cells[0])) {
      const price = parseFloat(cells[1].replace(/[^\d.]/g, ''));
      if (!isNaN(price)) rates.push({ name: cells[0], price, unit: cells[2] || '' });
    }
  });

  if (!rates.length) throw new Error('No rates parsed (selectors/blocked page?)');

  const updatedText = $('body').text().match(/updated[^\n]{0,40}/i)?.[0] || null;
  return { rates, updatedAt: updatedText, source: 'AIB Nagpur' };
}

async function getRates() {
  const now = Date.now();
  if (cache.data && now - cache.fetchedAt < CACHE_MS) {
    return { ...cache.data, stale: false };
  }
  try {
    const data = await fetchFromAIB();
    cache = { data, fetchedAt: now };
    return { ...data, stale: false };
  } catch (err) {
    if (cache.data) {
      // fail zala: junne successful rates stale label sobat
      return { ...cache.data, stale: true, lastSuccessAt: cache.fetchedAt };
    }
    throw err; // pahili fetch fail
  }
}

module.exports = { getRates };

const cache = new Map();
const TTL_MS = 1000 * 60 * 60 * 24; // 24 小時記憶體快取

function normalizeTarget(target) {
  const t = String(target || '').toLowerCase();
  if (t === 'en' || t.startsWith('en')) return 'en';
  if (t === 'zh-cn' || t === 'zh-hans' || t === 'cn') return 'zh-CN';
  return 'zh-TW';
}

function normalizeSource(source, text) {
  const s = String(source || '').toLowerCase();
  if (s === 'en' || s.startsWith('en')) return 'en';
  if (s === 'zh-cn' || s === 'zh-hans') return 'zh-CN';
  if (s === 'zh-hk' || s.startsWith('zh-tw') || s.startsWith('zh-hant')) return 'zh-TW';
  return /[\u4e00-\u9fff]/.test(text) ? 'zh-TW' : 'en';
}

function toMyMemoryLang(code) {
  if (code === 'en') return 'en-GB';
  if (code === 'zh-CN') return 'zh-CN';
  return 'zh-TW';
}

async function tryGoogleTranslate(text, sl, tl) {
  const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
  const upstream = await fetch(url, { signal: AbortSignal.timeout(7000) });
  if (!upstream.ok) {
    const err = new Error(`Google ${upstream.status}`);
    err.status = upstream.status;
    throw err;
  }
  const data = await upstream.json();
  const translatedText = Array.isArray(data?.[0])
    ? data[0].map((item) => item?.[0] || '').join('').trim()
    : '';
  if (!translatedText) throw new Error('Empty Google response');
  return translatedText;
}

async function tryMyMemoryTranslate(text, sl, tl) {
  const pair = `${toMyMemoryLang(sl)}|${toMyMemoryLang(tl)}`;
  const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(text)}&langpair=${encodeURIComponent(pair)}`;
  const upstream = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!upstream.ok) {
    const err = new Error(`MyMemory ${upstream.status}`);
    err.status = upstream.status;
    throw err;
  }
  const data = await upstream.json();
  const translatedText = String(data?.responseData?.translatedText || '').trim();
  if (!translatedText || /MYMEMORY WARNING/i.test(translatedText)) {
    throw new Error('Invalid MyMemory response');
  }
  return translatedText;
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cache-Control', 'public, s-maxage=86400, stale-while-revalidate=604800');

  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const text = String(body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Missing text' });
    if (text.length > 2000) return res.status(400).json({ error: 'Text too long' });

    const sl = normalizeSource(body.source, text);
    const tl = normalizeTarget(body.target);
    if (sl === tl) return res.status(200).json({ translatedText: text, cached: true, provider: 'noop' });

    const key = `${sl}->${tl}::${text}`;
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return res.status(200).json({ translatedText: cached.value, cached: true, provider: cached.provider });
    }

    let translatedText = '';
    let provider = 'google';

    try {
      translatedText = await tryGoogleTranslate(text, sl, tl);
    } catch (googleErr) {
      provider = 'mymemory';
      translatedText = await tryMyMemoryTranslate(text, sl, tl);
    }

    cache.set(key, { value: translatedText, provider, expiresAt: Date.now() + TTL_MS });
    return res.status(200).json({ translatedText, cached: false, provider });
  } catch (err) {
    return res.status(502).json({ error: 'All translation providers failed' });
  }
}

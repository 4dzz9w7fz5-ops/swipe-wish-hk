const cache = new Map();
const TTL_MS = 1000 * 60 * 60 * 24; // 24 小時快取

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
  if (s === 'zh-hk' || s === 'zh-tw' || s === 'zh-hant') return 'zh-TW';
  return /[\u4e00-\u9fff]/.test(text) ? 'zh-TW' : 'en';
}

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });

  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body || '{}') : (req.body || {});
    const text = String(body.text || '').trim();
    if (!text) return res.status(400).json({ error: 'Missing text' });
    if (text.length > 2000) return res.status(400).json({ error: 'Text too long' });

    const sl = normalizeSource(body.source, text);
    const tl = normalizeTarget(body.target);
    if (sl === tl) return res.status(200).json({ translatedText: text, cached: true });

    const key = `${sl}->${tl}::${text}`;
    const cached = cache.get(key);
    if (cached && cached.expiresAt > Date.now()) {
      return res.status(200).json({ translatedText: cached.value, cached: true });
    }

    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(sl)}&tl=${encodeURIComponent(tl)}&dt=t&q=${encodeURIComponent(text)}`;
    const upstream = await fetch(url, { signal: AbortSignal.timeout(8000) });
    if (!upstream.ok) {
      return res.status(upstream.status).json({ error: `Upstream ${upstream.status}` });
    }

    const data = await upstream.json();
    const translatedText = Array.isArray(data?.[0])
      ? data[0].map((item) => item?.[0] || '').join('').trim()
      : text;

    cache.set(key, { value: translatedText || text, expiresAt: Date.now() + TTL_MS });
    return res.status(200).json({ translatedText: translatedText || text, cached: false });
  } catch (err) {
    return res.status(502).json({ error: 'Translate proxy failed' });
  }
}

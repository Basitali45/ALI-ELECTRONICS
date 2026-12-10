import type { IncomingMessage, ServerResponse } from 'http';
import { Buffer } from 'buffer';

interface VercelReq extends IncomingMessage {
  body?: unknown;
}

function sendJson(res: ServerResponse, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

async function translateSnippetUpstream(
  snippet: string,
  sourceLang: 'en' | 'ur',
  targetLang: 'en' | 'ur'
): Promise<string | null> {
  try {
    const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${sourceLang}&tl=${targetLang}&dt=t&q=${encodeURIComponent(snippet)}`;
    const gRes = await fetch(gtxUrl, {
      headers: { 'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36' },
      signal: AbortSignal.timeout(5000),
    });
    if (gRes.ok) {
      const gJson = (await gRes.json()) as unknown;
      if (Array.isArray(gJson) && Array.isArray(gJson[0])) {
        const joined = (gJson[0] as unknown[])
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
          .trim();
        if (joined) return joined;
      }
    }
  } catch {
    // fallback below
  }

  try {
    const vpRes = await fetch('https://fyp-2jte.vercel.app/api/translate-batch', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetLang, messages: [{ id: '0', text: snippet }] }),
      signal: AbortSignal.timeout(6000),
    });
    if (vpRes.ok) {
      const vpJson = (await vpRes.json()) as { messages?: Array<{ text?: string }> };
      const out = vpJson?.messages?.[0]?.text?.trim();
      if (out) return out;
    }
  } catch {
    // fallback to MyMemory below
  }

  try {
    const langPair = `${sourceLang}|${targetLang}`;
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(snippet)}&langpair=${encodeURIComponent(langPair)}`;
    const upstream = await fetch(url, { signal: AbortSignal.timeout(5000) });
    if (upstream.ok) {
      const json = (await upstream.json()) as {
        responseStatus?: number;
        responseData?: { translatedText?: string };
      };
      const out = json?.responseData?.translatedText?.trim();
      if (json?.responseStatus === 200 && out && !/MYMEMORY WARNING/i.test(out)) {
        return out;
      }
    }
  } catch {
    // ignore
  }
  return null;
}

async function readJsonBody(req: VercelReq): Promise<Record<string, unknown>> {
  if (req.body && typeof req.body === 'object') {
    return req.body as Record<string, unknown>;
  }
  if (typeof req.body === 'string') {
    try {
      return JSON.parse(req.body) as Record<string, unknown>;
    } catch {
      return {};
    }
  }
  const chunks: Buffer[] = [];
  for await (const ch of req) {
    chunks.push(typeof ch === 'string' ? Buffer.from(ch) : (ch as Buffer));
  }
  if (chunks.length === 0) return {};
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export default async function handler(req: VercelReq, res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  try {
    const body = await readJsonBody(req);
    const rawText = typeof body.text === 'string' ? body.text.trim() : '';
    const toParam = typeof body.to === 'string' ? body.to.trim().toLowerCase() : 'en';
    const targetLang: 'en' | 'ur' = toParam === 'ur' || toParam === 'urdu' ? 'ur' : 'en';

    if (!rawText) {
      sendJson(res, 400, { error: 'Missing text parameter' });
      return;
    }

    const sourceLang: 'en' | 'ur' = targetLang === 'ur' ? 'en' : 'ur';
    const lines = rawText
      .split(/\n+/)
      .map((l: string) => l.replace(/^[•●▪▸‣⁃\-*]+\s*/, '').trim())
      .filter(Boolean);

    const translatedLines: string[] = [];
    for (const line of lines) {
      const snippet = line.slice(0, 480);
      const hasUrduScript = /[\u0600-\u06FF]/.test(snippet);
      const hasLatinWords = /[A-Za-z]{2,}/.test(
        snippet.replace(/\b(?:ZX|CMP)[-\s]?\d{3,6}\b/gi, '').replace(/\b(?:Rs|COD|ZAPLIX)\b/gi, '')
      );

      if (targetLang === 'ur' && hasUrduScript && hasLatinWords) {
        let updated = snippet;
        const phraseMatches = snippet.match(/[A-Za-z][A-Za-z0-9\s&'-]{1,40}[A-Za-z0-9]|[A-Za-z]{2,}/g) || [];
        for (const phrase of phraseMatches) {
          const cleanPhrase = phrase.trim();
          if (/^(?:ZX|CMP|Rs|ZAPLIX|Zaplix|COD)$/i.test(cleanPhrase)) continue;
          const pOut = await translateSnippetUpstream(cleanPhrase, 'en', 'ur');
          if (pOut) {
            updated = updated.replace(phrase, pOut);
          }
        }
        translatedLines.push(updated);
        continue;
      }

      const out = await translateSnippetUpstream(snippet, sourceLang, targetLang);
      translatedLines.push(out || line);
    }

    sendJson(res, 200, { translatedText: translatedLines.join('\n'), targetLang });
  } catch (err) {
    console.error('Vercel translate error:', err);
    sendJson(res, 500, { error: 'Translation failed' });
  }
}

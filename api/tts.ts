import type { IncomingMessage, ServerResponse } from 'http';
import { Buffer } from 'buffer';

interface VercelReq extends IncomingMessage {
  body?: unknown;
  query?: Record<string, string | string[] | undefined>;
}

interface VercelRes extends ServerResponse {
  status?: (code: number) => VercelRes;
  json?: (data: unknown) => void;
  send?: (body: unknown) => void;
}

function sendJson(res: VercelRes, statusCode: number, data: unknown) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

function isValidAudioPayload(contentType: string, buf: Buffer): boolean {
  if (buf.length < 128) return false;
  const headAscii = buf.subarray(0, 16).toString('utf8').trimStart();
  if (headAscii.startsWith('<') || headAscii.startsWith('{')) return false;
  if (contentType && !contentType.includes('audio') && !contentType.includes('octet-stream')) {
    return false;
  }
  return true;
}

async function fetchUpstreamTtsMp3(
  rawInput: string,
  lang: 'ur' | 'en',
  allowSplitRetry = true
): Promise<Buffer | null> {
  const text = rawInput
    .replace(/[\u200B-\u200F\u202A-\u202E\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200);
  if (!text) return null;

  const encoded = encodeURIComponent(text);
  const tlAlt = lang === 'ur' ? 'ur-PK' : 'en-US';
  const candidates: Array<{ url: string; headers: Record<string, string> }> = [
    {
      url: `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=tw-ob&q=${encoded}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://translate.google.com/',
      },
    },
    {
      url: `https://translate.googleapis.com/translate_tts?ie=UTF-8&tl=${lang}&client=gtx&q=${encoded}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    },
    {
      url: `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=webapp&q=${encoded}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://translate.google.com/',
      },
    },
    {
      url: `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=dict-chrome-ex&q=${encoded}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      },
    },
    {
      url: `https://translate.google.com/translate_tts?ie=UTF-8&tl=${lang}&client=at&q=${encoded}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/126.0.0.0 Mobile Safari/537.36',
      },
    },
    {
      url: `https://translate.google.com/translate_tts?ie=UTF-8&tl=${tlAlt}&client=tw-ob&q=${encoded}`,
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
        Referer: 'https://translate.google.com/',
      },
    },
  ];

  for (const candidate of candidates) {
    try {
      const upstream = await fetch(candidate.url, {
        headers: candidate.headers,
        signal: AbortSignal.timeout(5500),
      });
      if (!upstream.ok) continue;
      const ct = (upstream.headers.get('content-type') || '').toLowerCase();
      const buf = Buffer.from(await upstream.arrayBuffer());
      if (isValidAudioPayload(ct, buf)) {
        return buf;
      }
    } catch {
      // try next provider
    }
  }

  if (allowSplitRetry && text.length > 90) {
    const mid = Math.floor(text.length / 2);
    let splitIdx = text.lastIndexOf(' ', mid + 15);
    if (splitIdx < 20) splitIdx = text.indexOf(' ', mid - 15);
    if (splitIdx > 10 && splitIdx < text.length - 10) {
      const firstHalf = await fetchUpstreamTtsMp3(text.slice(0, splitIdx), lang, false);
      const secondHalf = await fetchUpstreamTtsMp3(text.slice(splitIdx + 1), lang, false);
      if (firstHalf && secondHalf) {
        return Buffer.concat([firstHalf, secondHalf]);
      }
    }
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

export default async function handler(req: VercelReq, res: VercelRes) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  try {
    let rawText = '';
    let langParam = 'en';

    if (req.method === 'POST') {
      const body = await readJsonBody(req);
      rawText = typeof body.text === 'string' ? body.text.trim() : '';
      const rawLang = typeof body.lang === 'string' ? body.lang : typeof body.language === 'string' ? body.language : 'en';
      langParam = rawLang.trim().toLowerCase();
    } else {
      const urlObj = new URL(req.url || '/api/tts', 'https://zaplix-pk.vercel.app');
      const qText = req.query?.text;
      const qLang = req.query?.lang;
      rawText = (Array.isArray(qText) ? qText[0] : qText) || urlObj.searchParams.get('text') || '';
      langParam = (((Array.isArray(qLang) ? qLang[0] : qLang) || urlObj.searchParams.get('lang') || 'en') as string)
        .trim()
        .toLowerCase();
      rawText = rawText.trim();
    }

    if (!rawText) {
      sendJson(res, 400, { error: 'Missing text parameter' });
      return;
    }

    const lang: 'ur' | 'en' = langParam === 'ur' || langParam === 'urdu' ? 'ur' : 'en';
    const mp3Buffer = await fetchUpstreamTtsMp3(rawText, lang);
    if (!mp3Buffer) {
      sendJson(res, 502, { error: 'TTS upstream unavailable' });
      return;
    }

    if (req.method === 'POST') {
      sendJson(res, 200, {
        audioBase64: mp3Buffer.toString('base64'),
        mimeType: 'audio/mpeg',
        lang,
      });
      return;
    }

    const totalLength = mp3Buffer.length;
    res.setHeader('Content-Type', 'audio/mpeg');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'public, max-age=86400');

    const rangeHeader = req.headers.range;
    if (typeof rangeHeader === 'string') {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader);
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), totalLength - 1) : totalLength - 1;
        if (start >= 0 && start <= end && start < totalLength) {
          const slice = mp3Buffer.subarray(start, end + 1);
          res.statusCode = 206;
          res.setHeader('Content-Range', `bytes ${start}-${end}/${totalLength}`);
          res.setHeader('Content-Length', String(slice.length));
          res.end(slice);
          return;
        }
      }
    }

    res.statusCode = 200;
    res.setHeader('Content-Length', String(totalLength));
    res.end(mp3Buffer);
  } catch (err) {
    console.error('Vercel TTS error:', err);
    sendJson(res, 500, { error: 'TTS generation failed' });
  }
}

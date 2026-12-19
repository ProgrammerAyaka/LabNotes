#!/usr/bin/env node
/**
 * LabNotes Web / PWA Production Gateway (Zero external npm dependencies, Node 20+)
 *
 * Responsibilities:
 *  1. Serve Expo Web static bundle (dist/) with gzip + PWA-safe Cache-Control headers.
 *  2. Expose GET /api/ai/config (non-sensitive hosted AI capabilities).
 *  3. Expose POST /api/ai/v1/chat/completions reverse-proxy to your upstream OpenAI-compatible relay:
 *     - Keeps UPSTREAM_API_KEY strictly server-side (never exposed to browsers)
 *     - Forces model routing to configured UPSTREAM_TEXT_MODEL / UPSTREAM_VISION_MODEL
 *     - Enforces per-IP per-minute & per-day rate limits, Origin check, body size cap, and optional ACCESS_CODE
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, '..');

function loadEnvFile(envPath) {
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = line.slice(0, eqIdx).trim();
    let val = line.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

loadEnvFile(path.join(__dirname, '.env'));

const PORT = Number.parseInt(process.env.PORT || '8787', 10);
const HOST = process.env.HOST || '0.0.0.0';
const DIST_DIR = path.resolve(
  process.env.DIST_DIR || path.join(projectRoot, 'dist')
);

const UPSTREAM_BASE_URL = (process.env.UPSTREAM_BASE_URL || '')
  .trim()
  .replace(/\/+$/, '');
const UPSTREAM_API_KEY = (process.env.UPSTREAM_API_KEY || '').trim();
const UPSTREAM_TEXT_MODEL = (process.env.UPSTREAM_TEXT_MODEL || '').trim();
const UPSTREAM_VISION_MODEL = (process.env.UPSTREAM_VISION_MODEL || '').trim();
const HOSTED_DISPLAY_NAME = (
  process.env.HOSTED_DISPLAY_NAME || '内置 AI'
).trim();
const ACCESS_CODE = (process.env.ACCESS_CODE || '').trim();

const RATE_LIMIT_PER_MIN = Math.max(
  1,
  Number.parseInt(process.env.RATE_LIMIT_PER_MIN || '20', 10) || 20
);
const RATE_LIMIT_PER_DAY = Math.max(
  1,
  Number.parseInt(process.env.RATE_LIMIT_PER_DAY || '150', 10) || 150
);
const MAX_BODY_BYTES =
  Math.max(1, Number.parseInt(process.env.MAX_BODY_MB || '16', 10) || 16) *
  1024 *
  1024;
const UPSTREAM_TIMEOUT_MS =
  Math.max(
    10_000,
    Number.parseInt(process.env.UPSTREAM_TIMEOUT_MS || '120000', 10) || 120_000
  );
const TRUST_PROXY = (process.env.TRUST_PROXY || 'true').toLowerCase() === 'true';
const ALLOWED_ORIGINS = (process.env.ALLOWED_ORIGINS || '')
  .split(',')
  .map((s) => s.trim())
  .filter(Boolean);

const isUpstreamReady = Boolean(
  UPSTREAM_BASE_URL && UPSTREAM_API_KEY && UPSTREAM_TEXT_MODEL
);

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
};

const COMPRESSIBLE_EXTS = new Set([
  '.html',
  '.js',
  '.mjs',
  '.css',
  '.json',
  '.webmanifest',
  '.svg',
]);

// Sliding-window rate limit buckets keyed by client IP
const minuteBuckets = new Map();
const dayBuckets = new Map();

function pruneOldBuckets() {
  const now = Date.now();
  for (const [ip, timestamps] of minuteBuckets.entries()) {
    const kept = timestamps.filter((ts) => now - ts < 60_000);
    if (kept.length === 0) minuteBuckets.delete(ip);
    else minuteBuckets.set(ip, kept);
  }
  for (const [ip, timestamps] of dayBuckets.entries()) {
    const kept = timestamps.filter((ts) => now - ts < 86_400_000);
    if (kept.length === 0) dayBuckets.delete(ip);
    else dayBuckets.set(ip, kept);
  }
}

setInterval(pruneOldBuckets, 5 * 60_000).unref();

function getClientIp(req) {
  if (TRUST_PROXY) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
    const xri = req.headers['x-real-ip'];
    if (typeof xri === 'string' && xri.trim()) {
      return xri.trim();
    }
  }
  return req.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(ip) {
  const now = Date.now();
  const minList = (minuteBuckets.get(ip) || []).filter((ts) => now - ts < 60_000);
  if (minList.length >= RATE_LIMIT_PER_MIN) {
    return {
      ok: false,
      retryAfterSec: Math.ceil((60_000 - (now - minList[0])) / 1000),
      message: `请求过于频繁（单 IP 每分钟上限 ${RATE_LIMIT_PER_MIN} 次），请稍候再试，或在「AI 设置」切换为你自己的 API Key。`,
    };
  }

  const dayList = (dayBuckets.get(ip) || []).filter((ts) => now - ts < 86_400_000);
  if (dayList.length >= RATE_LIMIT_PER_DAY) {
    return {
      ok: false,
      retryAfterSec: 3600,
      message: `今日内置 AI 体验额度已达上限（单 IP 每日 ${RATE_LIMIT_PER_DAY} 次），明天自动恢复，或可在「AI 设置」填入你自己的 API Key 继续使用。`,
    };
  }

  minList.push(now);
  dayList.push(now);
  minuteBuckets.set(ip, minList);
  dayBuckets.set(ip, dayList);
  return { ok: true };
}

function isOriginAllowed(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Non-CORS / same-origin / curl
  if (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin)) {
    return true;
  }
  const host = req.headers['x-forwarded-host'] || req.headers.host;
  if (!host) return true;
  try {
    const parsedOrigin = new URL(origin);
    return parsedOrigin.host === host;
  } catch {
    return false;
  }
}

function sendJson(res, statusCode, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders,
  });
  res.end(body);
}

function readRequestBody(req, maxBytes) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function payloadContainsImage(messages) {
  if (!Array.isArray(messages)) return false;
  return messages.some(
    (msg) =>
      Array.isArray(msg?.content) &&
      msg.content.some((part) => part && part.type === 'image_url')
  );
}

async function handleChatProxy(req, res) {
  if (!isOriginAllowed(req)) {
    sendJson(res, 403, { error: { message: '不允许的请求来源（Origin）' } });
    return;
  }

  if (!isUpstreamReady) {
    sendJson(res, 503, {
      error: {
        message:
          '服务端尚未配置内置 AI 中转参数（UPSTREAM_BASE_URL / UPSTREAM_API_KEY / UPSTREAM_TEXT_MODEL），请检查 web-server/.env。',
      },
    });
    return;
  }

  if (ACCESS_CODE) {
    const provided = String(req.headers['x-labnotes-access-code'] || '').trim();
    if (provided !== ACCESS_CODE) {
      sendJson(res, 401, {
        error: { message: '访问口令无效或未填写，请在「AI 设置」中输入有效口令。' },
      });
      return;
    }
  }

  const clientIp = getClientIp(req);
  const limit = checkRateLimit(clientIp);
  if (!limit.ok) {
    sendJson(
      res,
      429,
      { error: { message: limit.message } },
      { 'Retry-After': String(limit.retryAfterSec) }
    );
    return;
  }

  let rawBody;
  try {
    rawBody = await readRequestBody(req, MAX_BODY_BYTES);
  } catch (err) {
    const code = err?.statusCode === 413 ? 413 : 400;
    sendJson(res, code, {
      error: {
        message:
          code === 413
            ? '上传图片体积超过限制，请在「照片画质」选择均衡压缩或减少单次图片数量。'
            : '读取请求体失败',
      },
    });
    return;
  }

  let parsed;
  try {
    parsed = JSON.parse(rawBody);
  } catch {
    sendJson(res, 400, { error: { message: '请求体不是合法 JSON' } });
    return;
  }

  if (!Array.isArray(parsed?.messages) || parsed.messages.length === 0) {
    sendJson(res, 400, { error: { message: '缺少 messages 参数' } });
    return;
  }

  const isVisionTask =
    parsed.x_labnotes_task === 'vision' ||
    parsed.model === 'vision' ||
    payloadContainsImage(parsed.messages);

  const resolvedModel = isVisionTask
    ? UPSTREAM_VISION_MODEL || UPSTREAM_TEXT_MODEL
    : UPSTREAM_TEXT_MODEL;

  const upstreamPayload = {
    model: resolvedModel,
    messages: parsed.messages,
    stream: false,
    temperature:
      typeof parsed.temperature === 'number' ? parsed.temperature : 0.3,
  };

  if (typeof parsed.max_tokens === 'number' && parsed.max_tokens > 0) {
    upstreamPayload.max_tokens = Math.min(parsed.max_tokens, 32768);
  }
  if (typeof parsed.enable_thinking === 'boolean') {
    upstreamPayload.enable_thinking = parsed.enable_thinking;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);

  try {
    const upstreamUrl = `${UPSTREAM_BASE_URL}/chat/completions`;
    const upstreamResp = await fetch(upstreamUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${UPSTREAM_API_KEY}`,
      },
      body: JSON.stringify(upstreamPayload),
      signal: controller.signal,
    });

    const respText = await upstreamResp.text();
    const contentType =
      upstreamResp.headers.get('content-type') ||
      'application/json; charset=utf-8';

    res.writeHead(upstreamResp.status, {
      'Content-Type': contentType,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(respText);
  } catch (err) {
    const isAbort = err?.name === 'AbortError';
    console.error('[LabNotes Gateway] Upstream error:', err?.message || err);
    sendJson(res, isAbort ? 504 : 502, {
      error: {
        message: isAbort
          ? '上游 AI 模型响应超时，请稍后重试（多图识别耗时较长时可减少单次图片数）。'
          : '连接上游 AI 中转站失败，请稍后重试。',
      },
    });
  } finally {
    clearTimeout(timeout);
  }
}

function serveStaticFile(req, res, pathname) {
  if (!fs.existsSync(DIST_DIR)) {
    sendJson(res, 503, {
      error: {
        message: `未找到静态构建目录 ${DIST_DIR}，请先运行 npm run web:build`,
      },
    });
    return;
  }

  let decodedPath;
  try {
    decodedPath = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    res.end('Bad Request');
    return;
  }

  const normalized = path.normalize(decodedPath).replace(/^(\.\.[/\\])+/, '');
  let targetPath = path.join(
    DIST_DIR,
    normalized === '/' ? 'index.html' : normalized
  );

  // Prevent path traversal outside DIST_DIR
  if (!targetPath.startsWith(DIST_DIR)) {
    res.writeHead(403);
    res.end('Forbidden');
    return;
  }

  if (fs.existsSync(targetPath) && fs.statSync(targetPath).isDirectory()) {
    targetPath = path.join(targetPath, 'index.html');
  }

  // SPA fallback to index.html for client-side routes without file extension
  if (!fs.existsSync(targetPath)) {
    const ext = path.extname(targetPath);
    if (!ext) {
      targetPath = path.join(DIST_DIR, 'index.html');
    }
  }

  if (!fs.existsSync(targetPath)) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not Found');
    return;
  }

  const ext = path.extname(targetPath).toLowerCase();
  const contentType = MIME_TYPES[ext] || 'application/octet-stream';
  const relPath = path.relative(DIST_DIR, targetPath).replace(/\\/g, '/');

  let cacheControl = 'public, max-age=3600';
  if (relPath === 'index.html' || relPath === 'sw.js') {
    cacheControl = 'no-cache, no-store, must-revalidate';
  } else if (relPath.startsWith('_expo/static/')) {
    cacheControl = 'public, max-age=31536000, immutable';
  } else if (relPath === 'manifest.webmanifest') {
    cacheControl = 'public, max-age=300';
  }

  const headers = {
    'Content-Type': contentType,
    'Cache-Control': cacheControl,
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  };

  if (relPath === 'sw.js') {
    headers['Service-Worker-Allowed'] = '/';
  }

  const acceptEncoding = String(req.headers['accept-encoding'] || '');
  const canGzip = COMPRESSIBLE_EXTS.has(ext) && /\bgzip\b/i.test(acceptEncoding);

  const fileBytes = fs.readFileSync(targetPath);
  if (canGzip && fileBytes.length > 1024) {
    const compressed = zlib.gzipSync(fileBytes, { level: 6 });
    headers['Content-Encoding'] = 'gzip';
    headers['Content-Length'] = String(compressed.length);
    headers.Vary = 'Accept-Encoding';
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : compressed);
  } else {
    headers['Content-Length'] = String(fileBytes.length);
    res.writeHead(200, headers);
    res.end(req.method === 'HEAD' ? undefined : fileBytes);
  }
}

const server = http.createServer(async (req, res) => {
  const method = req.method || 'GET';
  const parsedUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = parsedUrl.pathname;

  // Optional CORS headers for explicit ALLOWED_ORIGINS (e.g. EdgeOne Pages / local dev)
  const origin = req.headers.origin;
  const originMatched = Boolean(
    origin && (ALLOWED_ORIGINS.includes('*') || ALLOWED_ORIGINS.includes(origin))
  );
  if (originMatched) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Expose-Headers', 'Retry-After');
    res.setHeader('Vary', 'Origin');
  }

  if (method === 'OPTIONS' && pathname.startsWith('/api/')) {
    if (origin && !originMatched && !isOriginAllowed(req)) {
      sendJson(res, 403, { error: { message: '不允许的请求来源（Origin）' } });
      return;
    }
    res.writeHead(204, {
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-LabNotes-Access-Code',
      'Access-Control-Max-Age': '86400',
    });
    res.end();
    return;
  }

  if (pathname === '/api/health' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      service: 'labnotes-web-gateway',
      aiConfigured: isUpstreamReady,
      uptimeSec: Math.round(process.uptime()),
    });
    return;
  }

  if (pathname === '/api/ai/config' && method === 'GET') {
    sendJson(res, 200, {
      enabled: isUpstreamReady,
      displayName: HOSTED_DISPLAY_NAME,
      supportsVision: Boolean(UPSTREAM_VISION_MODEL || UPSTREAM_TEXT_MODEL),
      requiresAccessCode: Boolean(ACCESS_CODE),
      rateLimitPerMinute: RATE_LIMIT_PER_MIN,
      rateLimitPerDay: RATE_LIMIT_PER_DAY,
    });
    return;
  }

  if (pathname === '/api/ai/v1/chat/completions' && method === 'POST') {
    await handleChatProxy(req, res);
    return;
  }

  if (method !== 'GET' && method !== 'HEAD') {
    sendJson(res, 405, { error: { message: 'Method Not Allowed' } });
    return;
  }

  serveStaticFile(req, res, pathname);
});

server.listen(PORT, HOST, () => {
  console.log(`[LabNotes Gateway] Listening on http://${HOST}:${PORT}`);
  console.log(`[LabNotes Gateway] Static dir: ${DIST_DIR}`);
  console.log(
    `[LabNotes Gateway] Hosted AI: ${
      isUpstreamReady
        ? `ENABLED (text=${UPSTREAM_TEXT_MODEL}, vision=${UPSTREAM_VISION_MODEL || UPSTREAM_TEXT_MODEL})`
        : 'NOT CONFIGURED (set UPSTREAM_BASE_URL, UPSTREAM_API_KEY, UPSTREAM_TEXT_MODEL in web-server/.env)'
    }`
  );
});

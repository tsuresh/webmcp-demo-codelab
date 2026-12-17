// Express: /api/token mints a short-lived Gemini token, /api/health says what is configured.
// In dev it also hosts Vite in middleware mode, so `npm run dev` is one process.
import 'dotenv/config';
import express from 'express';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const prod = process.env.NODE_ENV === 'production';
const demo = process.argv.includes('--demo') || process.env.DEMO_MODE === 'true';
const port = Number(process.env.PORT || 5173);
const host = process.env.HOST || '127.0.0.1';
const key = process.env.GEMINI_API_KEY || '';
const otToken = process.env.ORIGIN_TRIAL_TOKEN || '';

const app = express();
app.disable('x-powered-by');

app.get('/api/health', (_req, res) => {
  // Never include the key here, only whether one exists.
  res.json({ ok: true, demo, gemini: !!key && !demo });
});

// DNS-rebinding guard: a hostile web page must not be able to mint tokens through your localhost server.
// Allowed hosts: localhost, 127.0.0.1, [::1], plus anything in ALLOWED_HOSTS (comma separated).
const allowed = new Set(['localhost', '127.0.0.1', '[::1]', ...(process.env.ALLOWED_HOSTS || '').split(',').filter(Boolean)]);
const hostOk = (req) => allowed.has((req.headers.host || '').replace(/:\d+$/, ''));

app.post('/api/token', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!hostOk(req)) return res.status(403).json({ error: 'Host not allowed. Set ALLOWED_HOSTS if this is intentional.' });
  if (demo || !key) return res.status(503).json({ error: 'No Gemini key configured, so use demo mode.' });
  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey: key, httpOptions: { apiVersion: 'v1beta' } });
    const now = Date.now();
    const token = await ai.authTokens.create({
      config: {
        uses: 1, // one Live session
        expireTime: new Date(now + 30 * 60 * 1000).toISOString(),
        newSessionExpireTime: new Date(now + 60 * 1000).toISOString(),
      },
    });
    res.json({ token: token.name }); // only the short-lived token leaves the server
  } catch (e) {
    console.error('token error:', e.message);
    res.status(502).json({ error: 'Could not mint a Gemini token. Check the server log.' });
  }
});

/** index.html gets the origin-trial token from .env. No token means no meta tag. */
const withToken = (html) =>
  otToken
    ? html.replace('__ORIGIN_TRIAL_TOKEN__', otToken)
    : html.replace(/\s*<meta http-equiv="origin-trial"[^>]*>/, '');

if (prod) {
  const dist = path.join(root, 'dist');
  app.use(express.static(dist, { index: false }));
  if (!existsSync(path.join(dist, 'index.html'))) {
    console.error('dist/ is missing. Run `npm run build` first, or use `npm run dev`.');
    process.exit(1);
  }
  app.use(async (_req, res, next) => {
    try {
      res.type('html').send(withToken(await readFile(path.join(dist, 'index.html'), 'utf8')));
    } catch (e) {
      next(e);
    }
  });
} else {
  const { createServer } = await import('vite');
  const vite = await createServer({
    configFile: false,
    root: path.join(root, 'web'),
    server: { middlewareMode: true },
    appType: 'custom',
  });
  app.use(vite.middlewares);
  app.use(async (req, res, next) => {
    try {
      const html = await readFile(path.join(root, 'web', 'index.html'), 'utf8');
      res.type('html').send(await vite.transformIndexHtml(req.originalUrl, withToken(html)));
    } catch (e) {
      vite.ssrFixStacktrace(e);
      next(e);
    }
  });
}

app.listen(port, host, () => {
  console.log(`DevFest Seats on http://${host}:${port}  ·  ${demo ? 'DEMO MODE (offline)' : key ? 'Gemini token route ready' : 'no GEMINI_API_KEY: voice falls back to Web Speech + demo brain'}`);
});

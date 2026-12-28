import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { applyCorsHeaders, applySecurityHeaders, type ApiRequestLike, type ApiResponseLike } from '../api/_security.ts';
import { subscribeEvents } from './events.ts';
import { startBackgroundWatcher } from './watcher.ts';
import healthHandler from '../api/health.ts';
import analyzeHandler from '../api/analyze.ts';
import scansHandler from '../api/scans.ts';
import monitorsHandler from '../api/monitors.ts';
import policiesHandler from '../api/policies.ts';
import alertsHandler from '../api/alerts.ts';
import statsHandler from '../api/stats.ts';

const MAX_BODY_BYTES = 1_048_576; // 1 MiB

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

function readRawBody(req: http.IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let total = 0;

    req.on('data', (chunk: Buffer) => {
      total += chunk.length;
      if (total > MAX_BODY_BYTES) {
        reject(new Error('PAYLOAD_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function createApiResponseAdapter(res: http.ServerResponse): ApiResponseLike {
  let statusCode = 200;
  const adapter: ApiResponseLike = {
    setHeader(name: string, value: string) {
      res.setHeader(name, value);
    },
    status(code: number) {
      statusCode = code;
      return adapter;
    },
    json(body: unknown) {
      if (!res.headersSent) {
        res.statusCode = statusCode;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
      }
      res.end(JSON.stringify(body));
      return adapter;
    },
    end() {
      if (!res.headersSent) {
        res.statusCode = statusCode;
      }
      res.end();
      return adapter;
    },
  };
  return adapter;
}

function serveStaticSpa(distDir: string, pathname: string, res: http.ServerResponse): void {
  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, '');
  const candidate = path.join(distDir, safePath === '/' ? 'index.html' : safePath);

  // Prevent path traversal outside distDir
  const resolved = path.resolve(candidate);
  const resolvedDist = path.resolve(distDir);
  if (resolved !== resolvedDist && !resolved.startsWith(`${resolvedDist}${path.sep}`)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  let filePath = resolved;
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    // Only fall back to index.html for navigation routes without file extensions
    const fallback = path.join(resolvedDist, 'index.html');
    if (fs.existsSync(fallback) && !path.extname(pathname)) {
      filePath = fallback;
    } else {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Not Found');
      return;
    }
  }

  const ext = path.extname(filePath).toLowerCase();
  const mime = MIME_TYPES[ext] ?? 'application/octet-stream';
  res.statusCode = 200;
  res.setHeader('Content-Type', mime);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Cache-Control',
    pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache'
  );
  fs.createReadStream(filePath).pipe(res);
}

export interface FullstackServerOptions {
  distDir?: string;
}

export function createFullstackServer(options: FullstackServerOptions = {}): http.Server {
  const distDir = options.distDir ?? path.resolve(process.cwd(), 'dist');

  return http.createServer(async (req, res) => {
    const rawUrl = req.url ?? '/';
    const parsedUrl = new URL(rawUrl, 'http://localhost');
    const pathname = parsedUrl.pathname.replace(/\/+$/, '') || '/';

    if (pathname === '/api/events') {
      const apiRes = createApiResponseAdapter(res);
      applySecurityHeaders(apiRes);
      const originAllowed = applyCorsHeaders(
        { method: req.method, headers: req.headers, socket: { remoteAddress: req.socket.remoteAddress } },
        apiRes,
        'GET, OPTIONS'
      );

      if (req.method === 'OPTIONS') {
        if (originAllowed) apiRes.status(204).end();
        else apiRes.status(403).json({ error: 'Origin not allowed.' });
        return;
      }
      if (!originAllowed) {
        apiRes.status(403).json({ error: 'Origin not allowed by CORS policy.' });
        return;
      }
      if (req.method !== 'GET') {
        apiRes.status(405).json({ error: 'Method not allowed. Use GET.' });
        return;
      }

      res.statusCode = 200;
      res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-transform');
      res.setHeader('Connection', 'keep-alive');
      res.setHeader('X-Accel-Buffering', 'no');
      res.write(`event: connected\ndata: ${JSON.stringify({ timestamp: new Date().toISOString() })}\n\n`);

      const unsubscribe = subscribeEvents((event) => {
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      });

      const heartbeat = setInterval(() => {
        res.write(': heartbeat\n\n');
      }, 25_000);

      const cleanup = () => {
        clearInterval(heartbeat);
        unsubscribe();
      };
      req.on('close', cleanup);
      res.on('close', cleanup);
      return;
    }

    if (pathname.startsWith('/api/')) {
      const apiRes = createApiResponseAdapter(res);
      let rawBody = '';

      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        try {
          rawBody = await readRawBody(req);
        } catch (err) {
          const tooLarge = err instanceof Error && err.message === 'PAYLOAD_TOO_LARGE';
          apiRes.status(tooLarge ? 413 : 400).json({
            error: tooLarge ? 'Request body exceeds 1 MiB limit.' : 'Failed to read request body.',
          });
          return;
        }
      }

      const query: Record<string, string | string[]> = {};
      for (const [k, v] of parsedUrl.searchParams.entries()) {
        query[k] = v;
      }

      // Support dynamic REST path segments (/api/scans/:id, /api/monitors/:id, /api/policies/:id)
      let routeHandler: ((r: ApiRequestLike, w: ApiResponseLike) => unknown) | null = null;
      if (pathname === '/api/health') {
        routeHandler = healthHandler;
      } else if (pathname === '/api/analyze') {
        routeHandler = analyzeHandler;
      } else if (pathname === '/api/stats') {
        routeHandler = statsHandler;
      } else if (pathname === '/api/alerts') {
        routeHandler = alertsHandler;
      } else if (pathname === '/api/scans' || pathname.startsWith('/api/scans/')) {
        if (pathname.startsWith('/api/scans/')) {
          query.id = decodeURIComponent(pathname.slice('/api/scans/'.length));
        }
        routeHandler = scansHandler;
      } else if (pathname === '/api/monitors' || pathname.startsWith('/api/monitors/')) {
        if (pathname.startsWith('/api/monitors/')) {
          query.id = decodeURIComponent(pathname.slice('/api/monitors/'.length));
        }
        routeHandler = monitorsHandler;
      } else if (pathname === '/api/policies' || pathname.startsWith('/api/policies/')) {
        if (pathname.startsWith('/api/policies/')) {
          query.id = decodeURIComponent(pathname.slice('/api/policies/'.length));
        }
        routeHandler = policiesHandler;
      }

      if (!routeHandler) {
        apiRes.status(404).json({ error: `Unknown API route: ${pathname}` });
        return;
      }

      const apiReq: ApiRequestLike = {
        method: req.method,
        body: rawBody || undefined,
        query,
        url: rawUrl,
        headers: req.headers,
        socket: { remoteAddress: req.socket.remoteAddress },
      };

      try {
        await routeHandler(apiReq, apiRes);
      } catch {
        if (!res.headersSent) {
          apiRes.status(500).json({ error: 'Internal server error.' });
        }
      }
      return;
    }

    serveStaticSpa(distDir, pathname, res);
  });
}

const isDirectExecution = process.argv[1]?.endsWith(path.join('server', 'index.ts'))
  || process.argv[1]?.includes('server/index');

if (isDirectExecution) {
  const port = Number(process.env.PORT) || 3001;
  const host = process.env.HOST || '0.0.0.0';
  const server = createFullstackServer();

  server.listen(port, host, () => {
    console.log(`GuardianX Fullstack Server listening on http://${host}:${port}`);
    console.log('API endpoints: /api/health, /api/analyze, /api/scans, /api/monitors, /api/policies, /api/alerts, /api/stats, /api/events');
  });

  const watcherEnabled = process.env.GUARDIANX_WATCHER_ENABLED === 'true'
    || (process.env.GUARDIANX_WATCHER_ENABLED !== 'false' && Boolean(process.env.ETH_RPC_URL?.trim()));
  const stopWatcher = watcherEnabled ? startBackgroundWatcher() : () => {};
  if (watcherEnabled) {
    console.log('GuardianX background monitor watcher started.');
  }

  const shutdown = () => {
    stopWatcher();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

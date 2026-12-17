import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import { fileURLToPath } from 'url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function apiRoutesPlugin(): Plugin {
  return {
    name: 'local-api-routes',
    configureServer(server) {
      server.middlewares.use(async (req, res, next) => {
        const reqUrl = req.url ?? '';
        const pathname = reqUrl.split('?')[0];
        if (pathname !== '/api/leaderboard' && pathname !== '/api/signal') {
          next();
          return;
        }
        try {
          const mod = await server.ssrLoadModule(
            pathname === '/api/leaderboard' ? '/api/leaderboard.ts' : '/api/signal.ts'
          );
          const handler = mod.default as (
            r: { method?: string; url?: string; body?: unknown },
            s: {
              status: (code: number) => unknown;
              setHeader: (name: string, value: string) => void;
              json: (payload: unknown) => void;
            }
          ) => void;

          let rawBody = '';
          if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
            rawBody = await new Promise<string>((resolve) => {
              const chunks: Buffer[] = [];
              req.on('data', (chunk: Buffer) => chunks.push(chunk));
              req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
            });
          }

          let statusCode = 200;
          const resLike = {
            status(code: number) {
              statusCode = code;
              return resLike;
            },
            setHeader(name: string, value: string) {
              res.setHeader(name, value);
            },
            json(payload: unknown) {
              res.statusCode = statusCode;
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify(payload));
            },
          };

          handler({ method: req.method, url: reqUrl, body: rawBody || undefined }, resLike);
        } catch (err) {
          res.statusCode = 500;
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ ok: false, error: err instanceof Error ? err.message : 'API error' }));
        }
      });
    },
  };
}

export default defineConfig(() => {
  return {
    plugins: [react(), tailwindcss(), apiRoutesPlugin()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    worker: {
      format: 'es',
    },
    build: {
      chunkSizeWarningLimit: 950,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.includes('node_modules/three')) {
              return 'three-vendor';
            }
            if (id.includes('node_modules/react-dom') || id.includes('node_modules/react/')) {
              return 'react-vendor';
            }
            if (id.includes('node_modules/lucide-react')) {
              return 'icons-vendor';
            }
            return undefined;
          },
        },
      },
    },
    server: {
      host: '0.0.0.0',
      port: 3000,
      allowedHosts: true,
      hmr: process.env.DISABLE_HMR !== 'true',
      watch: process.env.DISABLE_HMR === 'true' ? null : {},
    },
  };
});

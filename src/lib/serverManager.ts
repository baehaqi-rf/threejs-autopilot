import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import net from 'node:net';
import path from 'node:path';

export interface ManagedServer {
  url: string;
  kind: 'static' | 'vite';
  close(): Promise<void>;
}

const MIME_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.htm': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.cjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.bin': 'application/octet-stream',
  '.hdr': 'application/octet-stream',
  '.exr': 'application/octet-stream',
  '.tza': 'application/octet-stream',
  '.wasm': 'application/wasm',
  '.ktx2': 'image/ktx2',
};

const activeCleanups = new Set<() => void>();

function registerGlobalCleanup() {
  if ((registerGlobalCleanup as any)._installed) return;
  (registerGlobalCleanup as any)._installed = true;

  const cleanupAll = () => {
    for (const fn of Array.from(activeCleanups)) {
      try {
        fn();
      } catch {
        // Ignore teardown errors on exit
      }
    }
  };
  process.once('exit', cleanupAll);
  process.once('SIGINT', () => {
    cleanupAll();
    process.exit(130);
  });
  process.once('SIGTERM', () => {
    cleanupAll();
    process.exit(143);
  });
}

function killProcessTree(child: ChildProcess): void {
  if (!child.pid || child.killed) return;
  try {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F'], {
        stdio: 'ignore',
        windowsHide: true,
      });
    } else {
      try {
        process.kill(-child.pid, 'SIGTERM');
      } catch {
        child.kill('SIGTERM');
      }
    }
  } catch {
    try {
      child.kill('SIGKILL');
    } catch {
      // Already exited
    }
  }
}

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.on('error', reject);
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      if (!addr || typeof addr === 'string') {
        srv.close(() => reject(new Error('Could not determine ephemeral port.')));
        return;
      }
      const { port } = addr;
      srv.close(() => resolve(port));
    });
  });
}

async function waitForHttp200(url: string, timeoutMs = 20000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  let lastErr = '';
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(2000) });
      if (res.status >= 200 && res.status < 400) return;
      lastErr = `HTTP ${res.status}`;
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error(`Timed out waiting for ephemeral server at ${url} (${lastErr})`);
}

function hasInstalledVite(projectDir: string): boolean {
  const pkgPath = path.join(projectDir, 'package.json');
  const viteBin = path.join(
    projectDir,
    'node_modules',
    '.bin',
    process.platform === 'win32' ? 'vite.cmd' : 'vite'
  );
  if (!fs.existsSync(pkgPath) || !fs.existsSync(viteBin)) return false;
  try {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    return Boolean(pkg.dependencies?.vite || pkg.devDependencies?.vite);
  } catch {
    return false;
  }
}

/**
 * Starts an auto-managed ephemeral HTTP server (Vite when installed, otherwise zero-dep static server)
 * bound strictly to 127.0.0.1 on an ephemeral port with guaranteed zero-orphan teardown.
 */
export async function startEphemeralServer(
  projectDir: string,
  entryHtml = 'index.html'
): Promise<ManagedServer> {
  registerGlobalCleanup();
  const rootDir = path.resolve(projectDir);
  const port = await getFreePort();
  const cleanEntry = entryHtml.replace(/^\/+/, '');
  const targetUrl = `http://127.0.0.1:${port}/${cleanEntry}`;

  if (hasInstalledVite(rootDir)) {
    const viteBin = path.join(
      rootDir,
      'node_modules',
      '.bin',
      process.platform === 'win32' ? 'vite.cmd' : 'vite'
    );
    const child = spawn(viteBin, ['--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
      cwd: rootDir,
      stdio: 'ignore',
      detached: process.platform !== 'win32',
      windowsHide: true,
      shell: process.platform === 'win32',
    });

    const cleanup = () => killProcessTree(child);
    activeCleanups.add(cleanup);

    try {
      await waitForHttp200(targetUrl, 25000);
    } catch (err) {
      cleanup();
      activeCleanups.delete(cleanup);
      throw err;
    }

    return {
      url: targetUrl,
      kind: 'vite',
      async close() {
        cleanup();
        activeCleanups.delete(cleanup);
      },
    };
  }

  // Zero-dependency static HTTP server
  const server = http.createServer((req, res) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      let relPath = decodeURIComponent(reqUrl.pathname).replace(/^\/+/, '');
      if (!relPath) relPath = cleanEntry;

      const absPath = path.resolve(rootDir, relPath);
      if (!absPath.startsWith(rootDir)) {
        res.writeHead(403);
        res.end('Forbidden');
        return;
      }

      let filePath = absPath;
      if (fs.existsSync(filePath) && fs.statSync(filePath).isDirectory()) {
        filePath = path.join(filePath, 'index.html');
      }

      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        if (relPath === 'favicon.ico') {
          res.writeHead(204);
          res.end();
          return;
        }
        res.writeHead(404);
        res.end('Not Found');
        return;
      }

      const ext = path.extname(filePath).toLowerCase();
      res.writeHead(200, {
        'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
        'Cache-Control': 'no-store',
        'Access-Control-Allow-Origin': '*',
      });
      fs.createReadStream(filePath).pipe(res);
    } catch {
      res.writeHead(500);
      res.end('Internal Server Error');
    }
  });

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve());
  });

  const cleanup = () => {
    try {
      server.close();
    } catch {
      // Ignore
    }
  };
  activeCleanups.add(cleanup);

  return {
    url: targetUrl,
    kind: 'static',
    async close() {
      activeCleanups.delete(cleanup);
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}

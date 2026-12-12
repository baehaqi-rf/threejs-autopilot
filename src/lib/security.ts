import fs from 'node:fs';
import path from 'node:path';

export class SecurityViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityViolationError';
  }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);

function normalizeForCompare(p: string): string {
  const resolved = path.resolve(p);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/**
 * Resolves the nearest existing ancestor via realpathSync to prevent symlink escape attacks
 * even when the final target file/folder does not yet exist.
 */
function resolveRealWithNonExistentTail(targetPath: string): string {
  const absolute = path.resolve(targetPath);
  const missingSegments: string[] = [];
  let cursor = absolute;

  while (!fs.existsSync(cursor)) {
    const parent = path.dirname(cursor);
    if (parent === cursor) break;
    missingSegments.unshift(path.basename(cursor));
    cursor = parent;
  }

  let realBase = cursor;
  try {
    if (fs.existsSync(cursor)) {
      realBase = fs.realpathSync(cursor);
    }
  } catch {
    realBase = cursor;
  }
  return path.join(realBase, ...missingSegments);
}

/**
 * Returns the active workspace root used as the filesystem jail boundary.
 * Respects `THREEJS_AUTOPILOT_WORKSPACE` env override, otherwise `process.cwd()`.
 */
export function getWorkspaceRoot(explicitRoot?: string): string {
  const candidate = explicitRoot || process.env.THREEJS_AUTOPILOT_WORKSPACE || process.cwd();
  return resolveRealWithNonExistentTail(candidate);
}

/**
 * Enforces Workspace Path Jail: rejects path traversal (`../`), prefix collisions
 * (`/workspace-evil`), Windows drive escapes, and symlink escapes outside `workspaceRoot`.
 */
export function assertWithinWorkspace(targetPath: string, workspaceRoot?: string): string {
  if (!targetPath || typeof targetPath !== 'string') {
    throw new SecurityViolationError('Path argument must be a non-empty string.');
  }
  if (targetPath.includes('\0')) {
    throw new SecurityViolationError('Null byte detected in path argument.');
  }

  const rootReal = getWorkspaceRoot(workspaceRoot);
  const candidateAbs = path.isAbsolute(targetPath)
    ? targetPath
    : path.resolve(rootReal, targetPath);
  const candidateReal = resolveRealWithNonExistentTail(candidateAbs);

  const rootCmp = normalizeForCompare(rootReal);
  const candCmp = normalizeForCompare(candidateReal);
  const rel = path.relative(rootCmp, candCmp);

  if (rel.startsWith('..') || path.isAbsolute(rel)) {
    throw new SecurityViolationError(
      `Access denied: "${targetPath}" resolves outside active workspace root "${rootReal}".`
    );
  }
  return candidateReal;
}

/**
 * Enforces Loopback-Only SSRF Allowlist for headless browser audits.
 * Only permits `http:` or `https:` to `localhost`, `127.0.0.1`, or `[::1]` with no embedded credentials.
 */
export function assertLoopbackUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new SecurityViolationError(`Invalid audit URL: "${rawUrl}"`);
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new SecurityViolationError(
      `Blocked URL protocol "${parsed.protocol}". Only http: and https: loopback URLs are allowed.`
    );
  }

  if (parsed.username || parsed.password) {
    throw new SecurityViolationError('Blocked URL containing embedded credentials.');
  }

  const host = parsed.hostname.toLowerCase();
  if (!LOOPBACK_HOSTS.has(host)) {
    throw new SecurityViolationError(
      `SSRF Guard: Host "${parsed.hostname}" is not permitted. Only localhost, 127.0.0.1, or [::1] are allowed.`
    );
  }

  return parsed;
}

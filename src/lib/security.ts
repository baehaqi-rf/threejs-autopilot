import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export class SecurityViolationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SecurityViolationError';
  }
}

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]', '::1']);
let dynamicMcpRoots: string[] = [];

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

function isWithinRoot(candidateReal: string, rootReal: string): boolean {
  const rootCmp = normalizeForCompare(rootReal);
  const candCmp = normalizeForCompare(candidateReal);
  const rel = path.relative(rootCmp, candCmp);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

/**
 * Registers MCP client workspace roots (from `roots/list` `file://` URIs)
 * so global plugin installations automatically follow whatever project folder the user opens.
 */
export function setDynamicWorkspaceRoots(rootUrisOrPaths: string[]): string[] {
  const resolved: string[] = [];
  for (const item of rootUrisOrPaths) {
    try {
      const fsPath = item.startsWith('file://') ? fileURLToPath(item) : item;
      resolved.push(resolveRealWithNonExistentTail(fsPath));
    } catch {
      // Skip non-file URIs
    }
  }
  dynamicMcpRoots = resolved;
  return dynamicMcpRoots;
}

export function getDynamicWorkspaceRoots(): string[] {
  return [...dynamicMcpRoots];
}

function isGlobalHostAppOrPluginCwd(cwdPath: string): boolean {
  const norm = normalizeForCompare(cwdPath);
  const pluginDir = normalizeForCompare(path.join(os.homedir(), '.gemini', 'config', 'plugins'));
  const appDir = normalizeForCompare(path.join(os.homedir(), 'AppData', 'Local', 'Programs'));
  const progFiles = normalizeForCompare('C:\\Program Files');
  const progFiles86 = normalizeForCompare('C:\\Program Files (x86)');
  const sys32 = normalizeForCompare(path.join(process.env.WINDIR || 'C:\\Windows', 'System32'));
  return (
    isWithinRoot(norm, pluginDir) ||
    isWithinRoot(norm, appDir) ||
    isWithinRoot(norm, progFiles) ||
    isWithinRoot(norm, progFiles86) ||
    isWithinRoot(norm, sys32) ||
    norm === normalizeForCompare(os.homedir()) ||
    norm === '/'
  );
}

function isSensitiveOrSystemPath(candidateReal: string): boolean {
  const norm = normalizeForCompare(candidateReal);
  const home = os.homedir();
  const blockedPrefixes = [
    path.join(home, '.ssh'),
    path.join(home, '.aws'),
    path.join(home, '.gnupg'),
    ...(process.platform === 'win32'
      ? [
          process.env.WINDIR || 'C:\\Windows',
          'C:\\Program Files',
          'C:\\Program Files (x86)',
          'C:\\ProgramData',
        ]
      : ['/etc', '/bin', '/sbin', '/usr', '/var', '/System', '/Library']),
  ];
  return blockedPrefixes.some((bp) => isWithinRoot(norm, resolveRealWithNonExistentTail(bp)));
}

/**
 * Returns the primary workspace root used when resolving relative paths.
 * Precedence: explicitRoot -> THREEJS_AUTOPILOT_WORKSPACE -> first MCP client root -> process.cwd() (or scratch fallback if launched from global plugin dir).
 */
export function getWorkspaceRoot(explicitRoot?: string): string {
  if (explicitRoot) return resolveRealWithNonExistentTail(explicitRoot);
  if (process.env.THREEJS_AUTOPILOT_WORKSPACE) {
    return resolveRealWithNonExistentTail(process.env.THREEJS_AUTOPILOT_WORKSPACE);
  }
  if (dynamicMcpRoots.length > 0) {
    return dynamicMcpRoots[0];
  }
  const cwd = process.cwd();
  if (isGlobalHostAppOrPluginCwd(cwd)) {
    return resolveRealWithNonExistentTail(path.join(os.homedir(), '.gemini', 'antigravity', 'scratch'));
  }
  return resolveRealWithNonExistentTail(cwd);
}

/**
 * Enforces Workspace Path Jail across single-project or multi-root global plugin sessions:
 * - Rejects null bytes, `../` traversals, Windows drive/prefix escapes, and symlink escapes.
 * - When explicit `workspaceRoot`, `THREEJS_AUTOPILOT_WORKSPACE`, or MCP `roots/list` are active,
 *   strictly restricts access to those roots.
 * - When running globally with zero open workspace (`roots/list` empty & global plugin CWD),
 *   allows user project directories outside sensitive OS/credential folders.
 */
export function assertWithinWorkspace(targetPath: string, workspaceRoot?: string): string {
  if (!targetPath || typeof targetPath !== 'string') {
    throw new SecurityViolationError('Path argument must be a non-empty string.');
  }
  if (targetPath.includes('\0')) {
    throw new SecurityViolationError('Null byte detected in path argument.');
  }

  // Reject explicit parent-directory traversal segments regardless of mode
  const normalizedRaw = targetPath.replace(/\\/g, '/');
  if (normalizedRaw.split('/').includes('..')) {
    throw new SecurityViolationError(
      `Access denied: parent directory traversal ("..") is not permitted in "${targetPath}".`
    );
  }

  const primaryRoot = getWorkspaceRoot(workspaceRoot);
  const candidateAbs = path.isAbsolute(targetPath)
    ? targetPath
    : path.resolve(primaryRoot, targetPath);
  const candidateReal = resolveRealWithNonExistentTail(candidateAbs);

  if (isSensitiveOrSystemPath(candidateReal)) {
    throw new SecurityViolationError(
      `Access denied: "${targetPath}" targets a protected OS or credential directory.`
    );
  }

  // Strict jail when explicit root, env root, MCP client roots, or project CWD is active
  if (workspaceRoot) {
    if (!isWithinRoot(candidateReal, resolveRealWithNonExistentTail(workspaceRoot))) {
      throw new SecurityViolationError(
        `Access denied: "${targetPath}" resolves outside active workspace root "${workspaceRoot}".`
      );
    }
    return candidateReal;
  }

  if (process.env.THREEJS_AUTOPILOT_WORKSPACE) {
    const envRoots = process.env.THREEJS_AUTOPILOT_WORKSPACE.split(path.delimiter)
      .map((r) => r.trim())
      .filter(Boolean)
      .map((r) => resolveRealWithNonExistentTail(r));
    if (!envRoots.some((r) => isWithinRoot(candidateReal, r))) {
      throw new SecurityViolationError(
        `Access denied: "${targetPath}" resolves outside configured THREEJS_AUTOPILOT_WORKSPACE.`
      );
    }
    return candidateReal;
  }

  if (dynamicMcpRoots.length > 0) {
    if (!dynamicMcpRoots.some((r) => isWithinRoot(candidateReal, r))) {
      throw new SecurityViolationError(
        `Access denied: "${targetPath}" resolves outside open MCP workspace roots (${dynamicMcpRoots.join(', ')}).`
      );
    }
    return candidateReal;
  }

  const cwd = process.cwd();
  if (!isGlobalHostAppOrPluginCwd(cwd)) {
    if (!isWithinRoot(candidateReal, resolveRealWithNonExistentTail(cwd))) {
      throw new SecurityViolationError(
        `Access denied: "${targetPath}" resolves outside active workspace root "${cwd}".`
      );
    }
    return candidateReal;
  }

  // Global plugin mode with no active workspace: allow explicit user project directories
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

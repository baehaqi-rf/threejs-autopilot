import fs from 'node:fs';
import { chromium, type Browser, type Page } from 'playwright-core';

export interface SystemBrowserCandidate {
  label: string;
  executablePath?: string;
  channel?: 'chrome' | 'msedge';
}

export interface GpuCapabilities {
  browserLabel: string;
  webgpuAvailable: boolean;
  webgpuAdapterInfo?: string;
  webglRenderer: string;
  isSoftwareFallback: boolean;
  webgpuUnavailableInHeadless: boolean;
}

const WINDOWS_BROWSER_PATHS: Array<{ label: string; path: string }> = [
  { label: 'Google Chrome', path: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe' },
  { label: 'Google Chrome (x86)', path: 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe' },
  { label: 'Microsoft Edge', path: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe' },
  { label: 'Microsoft Edge (64)', path: 'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe' },
  { label: 'Brave Browser', path: 'C:\\Program Files\\BraveSoftware\\Brave-Browser\\Application\\brave.exe' },
];

const MAC_BROWSER_PATHS: Array<{ label: string; path: string }> = [
  { label: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
  { label: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
  { label: 'Brave Browser', path: '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser' },
];

const LINUX_BROWSER_PATHS: Array<{ label: string; path: string }> = [
  { label: 'Google Chrome', path: '/usr/bin/google-chrome' },
  { label: 'Google Chrome Stable', path: '/usr/bin/google-chrome-stable' },
  { label: 'Chromium', path: '/usr/bin/chromium' },
  { label: 'Chromium Browser', path: '/usr/bin/chromium-browser' },
  { label: 'Microsoft Edge', path: '/usr/bin/microsoft-edge' },
  { label: 'Brave Browser', path: '/usr/bin/brave-browser' },
];

/**
 * Discovers installed system Chromium-family browsers (zero 300MB forced Playwright download).
 */
export function detectSystemBrowsers(): SystemBrowserCandidate[] {
  const results: SystemBrowserCandidate[] = [];

  const envPath = process.env.THREEJS_AUTOPILOT_BROWSER_PATH || process.env.CHROME_PATH;
  if (envPath && fs.existsSync(envPath)) {
    results.push({ label: 'Custom Browser (ENV)', executablePath: envPath });
  }

  const list =
    process.platform === 'win32'
      ? WINDOWS_BROWSER_PATHS
      : process.platform === 'darwin'
        ? MAC_BROWSER_PATHS
        : LINUX_BROWSER_PATHS;

  for (const item of list) {
    if (fs.existsSync(item.path)) {
      results.push({ label: item.label, executablePath: item.path });
    }
  }

  // Fallback channel probes managed by playwright-core
  results.push({ label: 'Playwright Channel: chrome', channel: 'chrome' });
  results.push({ label: 'Playwright Channel: msedge', channel: 'msedge' });

  return results;
}

export async function launchAuditBrowser(): Promise<{ browser: Browser; browserLabel: string }> {
  const candidates = detectSystemBrowsers();
  const launchArgs = [
    '--enable-unsafe-webgpu',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--use-gl=angle',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--no-default-browser-check',
  ];

  const errors: string[] = [];
  for (const cand of candidates) {
    try {
      const browser = await chromium.launch({
        headless: true,
        ...(cand.executablePath ? { executablePath: cand.executablePath } : {}),
        ...(cand.channel ? { channel: cand.channel } : {}),
        args: launchArgs,
      });
      return { browser, browserLabel: cand.label };
    } catch (err) {
      errors.push(`${cand.label}: ${err instanceof Error ? err.message.split('\n')[0] : String(err)}`);
    }
  }

  throw new Error(
    `Unable to launch a system Chromium/Chrome/Edge browser for visual audit.\n` +
      `Install Chrome or Edge, or set THREEJS_AUTOPILOT_BROWSER_PATH.\n` +
      `Attempts:\n${errors.map((e) => `  - ${e}`).join('\n')}`
  );
}

/**
 * Probes live WebGPU adapter & WebGL renderer strings inside the headless browser
 * to distinguish real hardware acceleration from SwiftShader / software fallback.
 */
export async function probeGpuCapabilities(
  page: Page,
  browserLabel: string
): Promise<GpuCapabilities> {
  const raw = await page.evaluate(async () => {
    let webgpuAvailable = false;
    let webgpuAdapterInfo: string | undefined;

    try {
      const navGpu = (navigator as any).gpu;
      if (navGpu && typeof navGpu.requestAdapter === 'function') {
        const adapter = await navGpu.requestAdapter();
        if (adapter) {
          webgpuAvailable = true;
          const info = adapter.info || (await adapter.requestAdapterInfo?.());
          if (info) {
            webgpuAdapterInfo = [info.vendor, info.architecture, info.device, info.description]
              .filter(Boolean)
              .join(' ');
          }
        }
      }
    } catch {
      webgpuAvailable = false;
    }

    let webglRenderer = 'unavailable';
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
      if (gl) {
        const ext = gl.getExtension('WEBGL_debug_renderer_info');
        webglRenderer = ext
          ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL))
          : String(gl.getParameter(gl.RENDERER));
      }
    } catch {
      webglRenderer = 'error';
    }

    return { webgpuAvailable, webgpuAdapterInfo, webglRenderer };
  });

  const lower = `${raw.webglRenderer} ${raw.webgpuAdapterInfo || ''}`.toLowerCase();
  const isSoftwareFallback =
    lower.includes('swiftshader') ||
    lower.includes('llvmpipe') ||
    lower.includes('microsoft basic render') ||
    lower.includes('software');

  return {
    browserLabel,
    webgpuAvailable: raw.webgpuAvailable,
    ...(raw.webgpuAdapterInfo ? { webgpuAdapterInfo: raw.webgpuAdapterInfo } : {}),
    webglRenderer: raw.webglRenderer,
    isSoftwareFallback,
    webgpuUnavailableInHeadless: !raw.webgpuAvailable,
  };
}

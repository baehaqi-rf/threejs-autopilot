import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { detectSystemBrowsers, launchAuditBrowser, probeGpuCapabilities } from './browserPool.js';
import { CACHE_ROOT, loadLockedVersions, PACKAGE_ROOT } from './versions.js';

export interface DoctorCheckResult {
  name: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
}

export interface DoctorReport {
  ok: boolean;
  nodeVersion: string;
  platform: string;
  packageRoot: string;
  cacheRoot: string;
  lockedVersions: {
    three: string;
    bvh: string;
    pathtracer: string;
    oidn: string;
    r3f: string;
    drei: string;
  };
  checks: DoctorCheckResult[];
}

export async function runDoctor(options?: { probeGpu?: boolean }): Promise<DoctorReport> {
  const checks: DoctorCheckResult[] = [];
  const nodeMajor = Number(process.versions.node.split('.')[0]);
  checks.push({
    name: 'node_version',
    status: nodeMajor >= 20 ? 'PASS' : 'FAIL',
    detail: `Node.js v${process.versions.node} (requires >= 20.0.0)`,
  });

  const versions = loadLockedVersions();
  checks.push({
    name: 'versions_lock',
    status: 'PASS',
    detail: `three@${versions.three}, bvh@${versions['three-mesh-bvh']}, pathtracer@${versions['three-gpu-pathtracer']}, r3f@${versions['@react-three/fiber']}`,
  });

  const browsers = detectSystemBrowsers().filter((b) => Boolean(b.executablePath));
  checks.push({
    name: 'system_browser',
    status: browsers.length > 0 ? 'PASS' : 'WARN',
    detail:
      browsers.length > 0
        ? `Found ${browsers.map((b) => `${b.label} (${b.executablePath})`).join('; ')}`
        : 'No explicit OS Chrome/Edge binary found; will fall back to playwright-core channel lookup.',
  });

  // Check Antigravity plugin installation status
  const agyPluginDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'threejs-autopilot');
  const agyInstalled = fs.existsSync(path.join(agyPluginDir, 'plugin.json'));
  checks.push({
    name: 'antigravity_plugin',
    status: agyInstalled ? 'PASS' : 'WARN',
    detail: agyInstalled
      ? `Installed at ${agyPluginDir}`
      : `Not yet linked at ${agyPluginDir} (run install.ps1 / install.sh or 'npx threejs-autopilot init')`,
  });

  // Check OIDN weights local cache
  const oidnWeightPath = path.join(CACHE_ROOT, 'weights', versions.oidnWeights.defaultModel);
  checks.push({
    name: 'oidn_weights_cache',
    status: 'PASS',
    detail: fs.existsSync(oidnWeightPath)
      ? `Cached locally (${oidnWeightPath})`
      : 'Not cached yet (downloaded lazily only when includeOidnWeights=true)',
  });

  if (options?.probeGpu) {
    try {
      const { browser, browserLabel } = await launchAuditBrowser();
      try {
        const page = await browser.newPage();
        await page.setContent('<html><body>probe</body></html>');
        const caps = await probeGpuCapabilities(page, browserLabel);
        checks.push({
          name: 'headless_gpu_probe',
          status: caps.isSoftwareFallback ? 'WARN' : 'PASS',
          detail: `Browser=${caps.browserLabel}, WebGPU=${caps.webgpuAvailable}, WebGL="${caps.webglRenderer}", SoftwareFallback=${caps.isSoftwareFallback}`,
        });
      } finally {
        await browser.close();
      }
    } catch (err) {
      checks.push({
        name: 'headless_gpu_probe',
        status: 'WARN',
        detail: `Probe failed: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return {
    ok: checks.every((c) => c.status !== 'FAIL'),
    nodeVersion: process.versions.node,
    platform: `${process.platform}-${process.arch}`,
    packageRoot: PACKAGE_ROOT,
    cacheRoot: CACHE_ROOT,
    lockedVersions: {
      three: versions.three,
      bvh: versions['three-mesh-bvh'],
      pathtracer: versions['three-gpu-pathtracer'],
      oidn: versions['oidn-webgpu'],
      r3f: versions['@react-three/fiber'],
      drei: versions['@react-three/drei'],
    },
    checks,
  };
}

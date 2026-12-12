import fs from 'node:fs';
import path from 'node:path';
import { launchAuditBrowser, probeGpuCapabilities, type GpuCapabilities } from '../lib/browserPool.js';
import {
  analyzeShotImage,
  buildContactSheetWebP,
  type ContactSheetShot,
  type ShotImageHeuristics,
} from '../lib/imageAnalyzer.js';
import { writeAuditHtmlReport } from '../lib/reportHtml.js';
import { assertLoopbackUrl, assertWithinWorkspace, getWorkspaceRoot } from '../lib/security.js';
import { startEphemeralServer, type ManagedServer } from '../lib/serverManager.js';
import { loadLockedVersions } from '../lib/versions.js';

export interface CameraShotSpec {
  name: string;
  position: [number, number, number];
  target: [number, number, number];
}

export interface SceneAuditVisualInput {
  url?: string;
  projectDir?: string;
  entryHtml?: string;
  mode?: 'raster' | 'pathtrace';
  heroObjectName?: string;
  floorY?: number;
  waitSamples?: number;
  viewport?: { width: number; height: number };
  shots?: CameraShotSpec[];
  workspaceRoot?: string;
}

export interface SceneAuditVisualOutput {
  iteration: number;
  overallStatus: 'PASS' | 'WARN' | 'FAIL';
  earlyStopRecommended: boolean;
  earlyStopReason?: string;
  auditUrl: string;
  reportHtmlPath: string;
  savedFullResPaths: string[];
  contactSheetBytes: number;
  contactSheetWebpBase64: string;
  gpuCapabilities: GpuCapabilities;
  consoleErrors: string[];
  webgpuValidationErrors: string[];
  failedNetworkRequests: string[];
  rendererInfo: Record<string, unknown>;
  framingAudit: Record<string, unknown>;
  imageHeuristics: Record<string, ShotImageHeuristics>;
  budgetVerdicts: Array<{ metric: string; actual: number; limit: number; status: 'PASS' | 'WARN' }>;
}

const DEFAULT_SHOTS: CameraShotSpec[] = [
  { name: 'hero', position: [1.85, 1.15, 2.35], target: [0, 0.38, 0] },
  { name: 'closeup', position: [0.85, 0.72, 1.05], target: [0, 0.36, 0] },
  { name: 'overview', position: [0, 3.2, 3.4], target: [0, 0.3, 0] },
];

function computeNextIteration(auditDir: string): number {
  if (!fs.existsSync(auditDir)) return 1;
  let maxIter = 0;
  for (const name of fs.readdirSync(auditDir)) {
    const m = /^iter-(\d+)-/.exec(name);
    if (m) {
      maxIter = Math.max(maxIter, Number(m[1]));
    }
  }
  return maxIter + 1;
}

export async function sceneAuditVisual(
  input: SceneAuditVisualInput
): Promise<SceneAuditVisualOutput> {
  if (!input.url && !input.projectDir) {
    throw new Error('Either "url" (loopback) or "projectDir" (for auto ephemeral server) is required.');
  }

  let managedServer: ManagedServer | null = null;
  let targetUrlObj: URL;
  let auditBaseDir: string;

  if (input.url) {
    targetUrlObj = assertLoopbackUrl(input.url);
    auditBaseDir = input.projectDir
      ? assertWithinWorkspace(input.projectDir, input.workspaceRoot)
      : getWorkspaceRoot(input.workspaceRoot);
  } else {
    const projectAbs = assertWithinWorkspace(input.projectDir!, input.workspaceRoot);
    auditBaseDir = projectAbs;
    managedServer = await startEphemeralServer(projectAbs, input.entryHtml || 'index.html');
    targetUrlObj = assertLoopbackUrl(managedServer.url);
  }

  // Append portable ?__audit=1 query parameter
  targetUrlObj.searchParams.set('__audit', '1');
  const auditUrl = targetUrlObj.toString();

  const auditDir = path.join(auditBaseDir, '.threejs-audit');
  fs.mkdirSync(auditDir, { recursive: true });
  const iteration = computeNextIteration(auditDir);

  const viewport = input.viewport ?? { width: 1280, height: 720 };
  const shots = input.shots && input.shots.length > 0 ? input.shots : DEFAULT_SHOTS;
  const heroObjectName = input.heroObjectName || 'HeroSubject';
  const floorY = input.floorY ?? 0;
  const mode = input.mode ?? 'raster';
  const waitSamples = input.waitSamples ?? 24;

  const consoleErrors: string[] = [];
  const webgpuValidationErrors: string[] = [];
  const failedNetworkRequests: string[] = [];

  let browserLabel = 'unknown';
  let gpuCapabilities: GpuCapabilities = {
    browserLabel: 'unknown',
    webgpuAvailable: false,
    webglRenderer: 'unknown',
    isSoftwareFallback: false,
    webgpuUnavailableInHeadless: true,
  };
  let rendererInfo: Record<string, unknown> = { backend: 'unknown' };
  let framingAudit: Record<string, unknown> = {
    heroFound: false,
    status: 'WARN_BRIDGE_MISSING',
  };

  const savedFullResPaths: string[] = [];
  const shotBuffers: ContactSheetShot[] = [];
  const imageHeuristics: Record<string, ShotImageHeuristics> = {};

  try {
    const launched = await launchAuditBrowser();
    browserLabel = launched.browserLabel;
    const { browser } = launched;

    try {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
      });
      const page = await context.newPage();

      page.on('console', (msg) => {
        if (msg.type() === 'error') {
          const locUrl = msg.location()?.url || '';
          const text = msg.text();
          if (locUrl.endsWith('/favicon.ico') && /404/.test(text)) {
            return;
          }
          if (/webgpu|wgpu|wgsl|gpuvalidation/i.test(text)) {
            webgpuValidationErrors.push(text);
          } else {
            consoleErrors.push(text);
          }
        }
      });
      page.on('pageerror', (err) => {
        consoleErrors.push(`PageError: ${err.message}`);
      });
      page.on('requestfailed', (req) => {
        failedNetworkRequests.push(`${req.method()} ${req.url()} (${req.failure()?.errorText || 'failed'})`);
      });
      page.on('response', (res) => {
        if (res.status() >= 400 && !res.url().endsWith('/favicon.ico')) {
          failedNetworkRequests.push(`HTTP ${res.status()} ${res.url()}`);
        }
      });

      await page.goto(auditUrl, { waitUntil: 'networkidle', timeout: 30000 }).catch(async () => {
        // Fallback for Vite HMR long-lived websockets that never reach networkidle
        await page.goto(auditUrl, { waitUntil: 'load', timeout: 30000 });
      });

      // Wait briefly for scene module bootstrap & canvas creation
      await page.waitForSelector('canvas', { timeout: 12000 }).catch(() => {});
      await page.waitForFunction(() => Boolean((window as any).__THREE_AUDIT__), {
        timeout: 8000,
      }).catch(() => {});

      gpuCapabilities = await probeGpuCapabilities(page, browserLabel);

      const hasBridge = await page.evaluate(() => Boolean((window as any).__THREE_AUDIT__));

      if (hasBridge) {
        // Switch render mode if requested and WebGPU/PathTracer is available
        const effectiveMode =
          mode === 'pathtrace' && gpuCapabilities.webgpuUnavailableInHeadless ? 'raster' : mode;
        await page.evaluate(
          async ({ m, samples }) => {
            const bridge = (window as any).__THREE_AUDIT__;
            if (typeof bridge.setRenderMode === 'function') {
              bridge.setRenderMode(m);
            }
            if (typeof bridge.waitForReady === 'function') {
              await bridge.waitForReady({
                minSamples: m === 'pathtrace' ? samples : 0,
                timeoutMs: 9000,
              });
            }
          },
          { m: effectiveMode, samples: waitSamples }
        );
      } else {
        await page.waitForTimeout(600);
      }

      // Capture each camera shot deterministically
      for (let i = 0; i < shots.length; i++) {
        const shot = shots[i];
        if (hasBridge) {
          await page.evaluate(
            async ({ pos, target, samples, m }) => {
              const bridge = (window as any).__THREE_AUDIT__;
              bridge.setCamera(pos, target);
              if (typeof bridge.waitForReady === 'function') {
                await bridge.waitForReady({
                  minSamples: m === 'pathtrace' ? Math.min(samples, 16) : 0,
                  timeoutMs: 7000,
                });
              }
            },
            {
              pos: shot.position,
              target: shot.target,
              samples: waitSamples,
              m: mode === 'pathtrace' && !gpuCapabilities.webgpuUnavailableInHeadless ? 'pathtrace' : 'raster',
            }
          );

          // Measure framing on the primary (first / hero) shot
          if (i === 0) {
            framingAudit = await page.evaluate(
              ({ heroName, fy }) => {
                const bridge = (window as any).__THREE_AUDIT__;
                return bridge.getFramingAudit({ heroObjectName: heroName, floorY: fy });
              },
              { heroName: heroObjectName, fy: floorY }
            );
            rendererInfo = await page.evaluate(async () => {
              const bridge = (window as any).__THREE_AUDIT__;
              return await bridge.getMetrics();
            });
          }
        }

        const pngBuffer = await page.screenshot({ type: 'png' });
        const safeShotName = shot.name.replace(/[^a-zA-Z0-9_-]/g, '_');
        const outPngPath = path.join(auditDir, `iter-${iteration}-${safeShotName}.png`);
        fs.writeFileSync(outPngPath, pngBuffer);
        savedFullResPaths.push(
          path.relative(auditBaseDir, outPngPath).replace(/\\/g, '/')
        );

        const prevIterPath =
          iteration > 1
            ? path.join(auditDir, `iter-${iteration - 1}-${safeShotName}.png`)
            : undefined;
        imageHeuristics[shot.name] = await analyzeShotImage(pngBuffer, prevIterPath);
        shotBuffers.push({ name: shot.name, pngBuffer });
      }

      await context.close();
    } finally {
      await browser.close();
    }
  } finally {
    if (managedServer) {
      await managedServer.close();
    }
  }

  // Budget checks against locked Tier-1 budgets
  const versions = loadLockedVersions();
  const budgetVerdicts: SceneAuditVisualOutput['budgetVerdicts'] = [];
  if (typeof rendererInfo.drawCalls === 'number') {
    budgetVerdicts.push({
      metric: 'drawCalls',
      actual: rendererInfo.drawCalls,
      limit: versions.budgets.tier1.maxDrawCalls,
      status: rendererInfo.drawCalls <= versions.budgets.tier1.maxDrawCalls ? 'PASS' : 'WARN',
    });
  }
  if (typeof rendererInfo.triangles === 'number') {
    budgetVerdicts.push({
      metric: 'triangles',
      actual: rendererInfo.triangles,
      limit: versions.budgets.tier1.maxTriangles,
      status: rendererInfo.triangles <= versions.budgets.tier1.maxTriangles ? 'PASS' : 'WARN',
    });
  }
  if (typeof rendererInfo.textures === 'number') {
    budgetVerdicts.push({
      metric: 'textures',
      actual: rendererInfo.textures,
      limit: versions.budgets.tier1.maxTextures,
      status: rendererInfo.textures <= versions.budgets.tier1.maxTextures ? 'PASS' : 'WARN',
    });
  }

  const sheet = await buildContactSheetWebP(shotBuffers);
  const contactSheetWebpBase64 = sheet.buffer.toString('base64');

  const hasFatalErrors =
    consoleErrors.length > 0 ||
    webgpuValidationErrors.length > 0 ||
    failedNetworkRequests.length > 0;
  const anyBlank = Object.values(imageHeuristics).some((h) => h.status === 'FAIL_BLANK');
  const allImagesPass = Object.values(imageHeuristics).every((h) => h.status === 'PASS');
  const framingPass = framingAudit.status === 'PASS';

  let overallStatus: 'PASS' | 'WARN' | 'FAIL' = 'PASS';
  if (hasFatalErrors || anyBlank) {
    overallStatus = 'FAIL';
  } else if (!framingPass || !allImagesPass || budgetVerdicts.some((b) => b.status !== 'PASS')) {
    overallStatus = 'WARN';
  }

  // Early-stop protocol check
  let earlyStopRecommended = false;
  let earlyStopReason: string | undefined;

  if (overallStatus === 'PASS') {
    earlyStopRecommended = true;
    earlyStopReason = 'All visual, NDC framing, lighting histogram, and runtime error checks passed.';
  } else if (iteration >= 3) {
    earlyStopRecommended = true;
    earlyStopReason = 'Reached maximum 3-iteration self-healing budget; report remaining diagnostics honestly.';
  } else if (iteration >= 2) {
    const diffs = Object.values(imageHeuristics)
      .map((h) => h.pixelDiffFromPrevIterPercent)
      .filter((d): d is number => d !== null);
    if (diffs.length > 0 && diffs.every((d) => d < 2.0)) {
      earlyStopRecommended = true;
      earlyStopReason = 'Visual output converged (< 2% pixel diff vs previous iteration).';
    }
  }

  const reportHtmlPath = writeAuditHtmlReport(auditDir, {
    iteration,
    url: auditUrl,
    timestamp: new Date().toISOString(),
    overallStatus,
    contactSheetBase64: contactSheetWebpBase64,
    gpuCapabilities: gpuCapabilities as unknown as Record<string, unknown>,
    rendererInfo,
    framingAudit,
    imageHeuristics: imageHeuristics as unknown as Record<string, unknown>,
    budgetVerdicts,
    consoleErrors,
    webgpuValidationErrors,
    failedNetworkRequests,
    savedFullResPaths,
  });

  // Save latest iteration metadata JSON for regression baseline tool
  fs.writeFileSync(
    path.join(auditDir, 'latest.json'),
    JSON.stringify(
      {
        iteration,
        overallStatus,
        savedFullResPaths,
        rendererInfo,
        framingAudit,
        imageHeuristics,
        timestamp: new Date().toISOString(),
      },
      null,
      2
    ),
    'utf8'
  );

  return {
    iteration,
    overallStatus,
    earlyStopRecommended,
    ...(earlyStopReason ? { earlyStopReason } : {}),
    auditUrl,
    reportHtmlPath: path.relative(auditBaseDir, reportHtmlPath).replace(/\\/g, '/'),
    savedFullResPaths,
    contactSheetBytes: sheet.bytes,
    contactSheetWebpBase64,
    gpuCapabilities,
    consoleErrors,
    webgpuValidationErrors,
    failedNetworkRequests,
    rendererInfo,
    framingAudit,
    imageHeuristics,
    budgetVerdicts,
  };
}

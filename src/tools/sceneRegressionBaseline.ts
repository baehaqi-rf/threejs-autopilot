import fs from 'node:fs';
import path from 'node:path';
import { computeImageDiffPercent } from '../lib/imageAnalyzer.js';
import { assertWithinWorkspace } from '../lib/security.js';

export interface RegressionBaselineInput {
  action: 'save' | 'compare';
  projectDir: string;
  maxPixelDiffPercent?: number;
  workspaceRoot?: string;
}

interface BaselineManifest {
  savedAt: string;
  sourceIteration: number;
  shots: Record<string, string>;
  rendererInfo: Record<string, unknown>;
  framingAudit: Record<string, unknown>;
}

/**
 * Inspired by brain-autopilot zero-LLM regressions:
 * Locks visually verified 3D renders as golden references and compares subsequent
 * iterations deterministically to catch silent framing, lighting, or draw-call regressions.
 */
export async function sceneRegressionBaseline(input: RegressionBaselineInput) {
  const projectAbs = assertWithinWorkspace(input.projectDir, input.workspaceRoot);
  const auditDir = path.join(projectAbs, '.threejs-audit');
  const latestPath = path.join(auditDir, 'latest.json');
  const baselineDir = path.join(auditDir, 'baseline');
  const manifestPath = path.join(baselineDir, 'baseline.json');

  if (!fs.existsSync(latestPath)) {
    throw new Error(
      `No visual audit results found at "${latestPath}". Run scene_audit_visual first.`
    );
  }

  const latest = JSON.parse(fs.readFileSync(latestPath, 'utf8')) as {
    iteration: number;
    savedFullResPaths: string[];
    rendererInfo: Record<string, unknown>;
    framingAudit: Record<string, unknown>;
  };

  if (input.action === 'save') {
    fs.mkdirSync(baselineDir, { recursive: true });
    const shots: Record<string, string> = {};

    for (const relPng of latest.savedFullResPaths) {
      const srcAbs = path.resolve(projectAbs, relPng);
      if (!fs.existsSync(srcAbs)) continue;
      const baseName = path.basename(srcAbs);
      const shotKey = baseName.replace(/^iter-\d+-/, '').replace(/\.png$/i, '');
      const destFile = `${shotKey}.png`;
      fs.copyFileSync(srcAbs, path.join(baselineDir, destFile));
      shots[shotKey] = destFile;
    }

    const manifest: BaselineManifest = {
      savedAt: new Date().toISOString(),
      sourceIteration: latest.iteration,
      shots,
      rendererInfo: latest.rendererInfo,
      framingAudit: latest.framingAudit,
    };
    fs.writeFileSync(manifestPath, JSON.stringify(manifest, null, 2), 'utf8');

    return {
      action: 'save',
      status: 'SAVED',
      baselineDir: path.relative(projectAbs, baselineDir).replace(/\\/g, '/'),
      shotCount: Object.keys(shots).length,
      shots: Object.keys(shots),
      sourceIteration: latest.iteration,
    };
  }

  // action === 'compare'
  if (!fs.existsSync(manifestPath)) {
    throw new Error(
      `No golden baseline found at "${manifestPath}". Run scene_regression_baseline with action="save" first.`
    );
  }

  const threshold = input.maxPixelDiffPercent ?? 3.5;
  const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8')) as BaselineManifest;
  const comparisons: Array<{
    shot: string;
    pixelDiffPercent: number;
    threshold: number;
    status: 'PASS' | 'REGRESSION_DETECTED' | 'MISSING_LATEST';
  }> = [];

  for (const [shotKey, goldenFile] of Object.entries(manifest.shots)) {
    const goldenPath = path.join(baselineDir, goldenFile);
    const matchingRel = latest.savedFullResPaths.find((p) =>
      path.basename(p).endsWith(`-${shotKey}.png`)
    );

    if (!matchingRel || !fs.existsSync(path.resolve(projectAbs, matchingRel))) {
      comparisons.push({
        shot: shotKey,
        pixelDiffPercent: 100,
        threshold,
        status: 'MISSING_LATEST',
      });
      continue;
    }

    const diff = await computeImageDiffPercent(
      fs.readFileSync(goldenPath),
      fs.readFileSync(path.resolve(projectAbs, matchingRel))
    );
    comparisons.push({
      shot: shotKey,
      pixelDiffPercent: diff,
      threshold,
      status: diff <= threshold ? 'PASS' : 'REGRESSION_DETECTED',
    });
  }

  const drawCallsBefore = Number(manifest.rendererInfo.drawCalls ?? 0);
  const drawCallsNow = Number(latest.rendererInfo.drawCalls ?? 0);
  const drawCallDelta = drawCallsNow - drawCallsBefore;
  const anyRegression = comparisons.some((c) => c.status !== 'PASS');

  return {
    action: 'compare',
    status: anyRegression ? 'REGRESSION_DETECTED' : 'PASS',
    baselineSavedAt: manifest.savedAt,
    latestIteration: latest.iteration,
    thresholdPercent: threshold,
    drawCallDelta,
    comparisons,
  };
}

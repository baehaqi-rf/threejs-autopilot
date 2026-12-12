import fs from 'node:fs';
import path from 'node:path';
import { assertWithinWorkspace } from '../lib/security.js';
import {
  CACHE_ROOT,
  getTemplateTokens,
  loadLockedVersions,
  TEMPLATES_DIR,
} from '../lib/versions.js';

export type SceneTier = 'tier1_r3f' | 'tier2_webgpu' | 'tier3_pathtrace';
export type ScaffoldMode = 'vite' | 'single-html';

export interface ScaffoldSceneInput {
  targetDir: string;
  tier: SceneTier;
  mode: ScaffoldMode;
  includeOidnWeights?: boolean;
  typescript?: boolean;
  workspaceRoot?: string;
}

export interface ScaffoldSceneResult {
  targetDir: string;
  tier: SceneTier;
  mode: ScaffoldMode;
  templateUsed: string;
  createdFiles: string[];
  oidnWeightsStatus: 'skipped' | 'installed_from_cache' | 'downloaded' | 'fallback_unavailable';
  lockedVersions: Record<string, string>;
  nextSteps: string[];
}

const TEXT_EXTENSIONS = new Set([
  '.json',
  '.html',
  '.ts',
  '.tsx',
  '.js',
  '.jsx',
  '.mjs',
  '.css',
  '.md',
]);

function resolveTemplateDir(tier: SceneTier, mode: ScaffoldMode): string {
  if (mode === 'single-html') {
    return tier === 'tier3_pathtrace' ? 'tier3-pathtracer-single-html' : 'tier1-single-html';
  }
  switch (tier) {
    case 'tier1_r3f':
      return 'tier1-r3f-vite';
    case 'tier2_webgpu':
      return 'tier2-webgpu-tsl';
    case 'tier3_pathtrace':
      return 'tier3-webgpu-pathtracer';
  }
}

function copyTemplateTree(
  srcDir: string,
  destDir: string,
  tokens: Record<string, string>,
  created: string[],
  baseDest: string
) {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const srcPath = path.join(srcDir, entry.name);
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTemplateTree(srcPath, destPath, tokens, created, baseDest);
    } else {
      const ext = path.extname(entry.name).toLowerCase();
      if (TEXT_EXTENSIONS.has(ext)) {
        let content = fs.readFileSync(srcPath, 'utf8');
        for (const [key, val] of Object.entries(tokens)) {
          content = content.split(key).join(val);
        }
        fs.writeFileSync(destPath, content, 'utf8');
      } else {
        fs.copyFileSync(srcPath, destPath);
      }
      created.push(path.relative(baseDest, destPath).replace(/\\/g, '/'));
    }
  }
}

async function ensureOidnWeights(
  targetDir: string
): Promise<'installed_from_cache' | 'downloaded' | 'fallback_unavailable'> {
  const versions = loadLockedVersions();
  const weightName = versions.oidnWeights.defaultModel;
  const cacheDir = path.join(CACHE_ROOT, 'weights');
  const cacheFile = path.join(cacheDir, weightName);
  const publicDest = path.join(targetDir, 'public', 'weights', weightName);

  try {
    fs.mkdirSync(cacheDir, { recursive: true });
    let status: 'installed_from_cache' | 'downloaded' = 'installed_from_cache';
    if (!fs.existsSync(cacheFile)) {
      const url = `${versions.oidnWeights.sourceRepo}${weightName}`;
      const res = await fetch(url, {
        headers: { 'User-Agent': 'ThreeJS-Autopilot-MCP/3.0' },
        signal: AbortSignal.timeout(45000),
      });
      if (!res.ok) return 'fallback_unavailable';
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(cacheFile, buf);
      status = 'downloaded';
    }
    fs.mkdirSync(path.dirname(publicDest), { recursive: true });
    fs.copyFileSync(cacheFile, publicDest);
    return status;
  } catch {
    return 'fallback_unavailable';
  }
}

export async function scaffoldSceneTier(input: ScaffoldSceneInput): Promise<ScaffoldSceneResult> {
  const destDir = assertWithinWorkspace(input.targetDir, input.workspaceRoot);
  const versions = loadLockedVersions();
  const templateName = resolveTemplateDir(input.tier, input.mode);
  const srcTemplateDir = path.join(TEMPLATES_DIR, templateName);

  if (!fs.existsSync(srcTemplateDir)) {
    throw new Error(`Template directory missing: ${srcTemplateDir}`);
  }

  let oidnWeightsStatus: ScaffoldSceneResult['oidnWeightsStatus'] = 'skipped';
  let oidnWeightsUrl = 'none';

  if (input.tier === 'tier3_pathtrace' && input.includeOidnWeights) {
    oidnWeightsStatus = await ensureOidnWeights(destDir);
    if (oidnWeightsStatus === 'installed_from_cache' || oidnWeightsStatus === 'downloaded') {
      oidnWeightsUrl = `/weights/${versions.oidnWeights.defaultModel}`;
    }
  }

  const tokens = getTemplateTokens(versions, oidnWeightsUrl);
  const createdFiles: string[] = [];
  copyTemplateTree(srcTemplateDir, destDir, tokens, createdFiles, destDir);

  // Copy portable auditBridge.js to the expected import location for each mode
  const sharedBridgeSrc = path.join(TEMPLATES_DIR, 'shared', 'auditBridge.js');
  const bridgeDest =
    input.mode === 'single-html'
      ? path.join(destDir, 'auditBridge.js')
      : path.join(destDir, 'src', 'auditBridge.js');
  fs.mkdirSync(path.dirname(bridgeDest), { recursive: true });
  fs.copyFileSync(sharedBridgeSrc, bridgeDest);
  createdFiles.push(path.relative(destDir, bridgeDest).replace(/\\/g, '/'));

  const nextSteps =
    input.mode === 'single-html'
      ? [
          `Edit ${path.join(input.targetDir, 'index.html')} with your custom 3D scene.`,
          `Run scene_static_audit on "${input.targetDir}".`,
          `Run scene_audit_visual with projectDir="${input.targetDir}" and heroObjectName="HeroSubject".`,
        ]
      : [
          `Run "npm install" inside "${input.targetDir}".`,
          `Customize the scene and run scene_static_audit on "${input.targetDir}".`,
          `Run scene_audit_visual with projectDir="${input.targetDir}" and heroObjectName="HeroSubject".`,
        ];

  return {
    targetDir: destDir,
    tier: input.tier,
    mode: input.mode,
    templateUsed: templateName,
    createdFiles: createdFiles.sort(),
    oidnWeightsStatus,
    lockedVersions: {
      three: versions.three,
      'three-mesh-bvh': versions['three-mesh-bvh'],
      'three-gpu-pathtracer': versions['three-gpu-pathtracer'],
      'oidn-webgpu': versions['oidn-webgpu'],
      '@react-three/fiber': versions['@react-three/fiber'],
      '@react-three/drei': versions['@react-three/drei'],
    },
    nextSteps,
  };
}

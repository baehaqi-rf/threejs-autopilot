import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export interface LockedVersions {
  three: string;
  'three-mesh-bvh': string;
  'three-gpu-pathtracer': string;
  'oidn-webgpu': string;
  '@react-three/fiber': string;
  '@react-three/drei': string;
  react: string;
  'react-dom': string;
  '@types/react': string;
  '@types/react-dom': string;
  '@types/three': string;
  vite: string;
  '@vitejs/plugin-react': string;
  typescript: string;
  cdnBase: string;
  oidnWeights: {
    defaultModel: string;
    sourceRepo: string;
  };
  budgets: {
    tier1: {
      maxDrawCalls: number;
      maxTriangles: number;
      maxTextures: number;
      maxGlbMb: number;
      targetFps: number;
    };
    tier2: {
      maxDrawCalls: number;
      maxTriangles: number;
      maxTextures: number;
      targetFps: number;
    };
    tier3: {
      minSamples: number;
      recommendedRenderScale: number;
      lowResScale: number;
    };
  };
}

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/** Resolves the repository/package root whether running from `src/` or compiled `dist/`. */
export const PACKAGE_ROOT = path.resolve(__dirname, '..', '..');
export const TEMPLATES_DIR = path.join(PACKAGE_ROOT, 'templates');
export const CACHE_ROOT = path.join(os.homedir(), '.cache', 'threejs-autopilot');

let cachedVersions: LockedVersions | null = null;

export function loadLockedVersions(): LockedVersions {
  if (cachedVersions) return cachedVersions;
  const versionsPath = path.join(TEMPLATES_DIR, 'versions.json');
  const raw = fs.readFileSync(versionsPath, 'utf8');
  cachedVersions = JSON.parse(raw) as LockedVersions;
  return cachedVersions;
}

export function getTemplateTokens(versions: LockedVersions, oidnWeightsUrl = 'none'): Record<string, string> {
  return {
    '{{CDN_BASE}}': versions.cdnBase,
    '{{THREE_VERSION}}': versions.three,
    '{{BVH_VERSION}}': versions['three-mesh-bvh'],
    '{{PATHTRACER_VERSION}}': versions['three-gpu-pathtracer'],
    '{{OIDN_VERSION}}': versions['oidn-webgpu'],
    '{{R3F_VERSION}}': versions['@react-three/fiber'],
    '{{DREI_VERSION}}': versions['@react-three/drei'],
    '{{REACT_VERSION}}': versions.react,
    '{{REACT_DOM_VERSION}}': versions['react-dom'],
    '{{TYPES_REACT_VERSION}}': versions['@types/react'],
    '{{TYPES_REACT_DOM_VERSION}}': versions['@types/react-dom'],
    '{{TYPES_THREE_VERSION}}': versions['@types/three'],
    '{{VITE_VERSION}}': versions.vite,
    '{{VITE_REACT_VERSION}}': versions['@vitejs/plugin-react'],
    '{{TS_VERSION}}': versions.typescript,
    '{{OIDN_WEIGHTS_URL}}': oidnWeightsUrl,
  };
}

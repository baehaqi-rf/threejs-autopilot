import fs from 'node:fs';
import path from 'node:path';
import { assertWithinWorkspace } from '../lib/security.js';

export interface StaticAuditFinding {
  ruleId: string;
  severity: 'error' | 'warn' | 'info';
  file: string;
  line: number;
  message: string;
  fix: string;
}

export interface StaticAuditResult {
  projectDir: string;
  filesScanned: number;
  score: number;
  status: 'PASS' | 'WARN' | 'FAIL';
  summary: {
    errors: number;
    warnings: number;
    infos: number;
  };
  findings: StaticAuditFinding[];
}

const SOURCE_EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.html']);
const IGNORED_DIRS = new Set(['node_modules', 'dist', 'build', '.git', '.threejs-audit', '.next']);

function collectSourceFiles(dir: string, out: string[]): void {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectSourceFiles(full, out);
    } else if (SOURCE_EXTENSIONS.has(path.extname(entry.name).toLowerCase())) {
      out.push(full);
    }
  }
}

function lineOfIndex(content: string, index: number): number {
  let line = 1;
  for (let i = 0; i < index && i < content.length; i++) {
    if (content.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

/**
 * Instant (<50ms) static anti-slop, API lock, Tier-3 guardrail, and memory safety linter
 * for Three.js / R3F / WebGPU projects.
 */
export function runSceneStaticAudit(input: {
  projectDir: string;
  workspaceRoot?: string;
}): StaticAuditResult {
  const root = assertWithinWorkspace(input.projectDir, input.workspaceRoot);
  if (!fs.existsSync(root)) {
    throw new Error(`Project directory not found: ${root}`);
  }

  const files: string[] = [];
  if (fs.statSync(root).isFile()) {
    files.push(root);
  } else {
    collectSourceFiles(root, files);
  }

  const findings: StaticAuditFinding[] = [];
  let combinedSource = '';
  let hasRenderer = false;
  let hasPathTracer = false;
  let hasTslOrNodeMat = false;
  let hasAuditBridge = false;
  let hasAgX = false;
  let hasContextLossHandler = false;
  let hasDispose = false;
  let usesR3F = false;

  for (const file of files) {
    // Skip auditBridge.js itself from scene-level heuristics
    if (path.basename(file) === 'auditBridge.js') {
      hasAuditBridge = true;
      continue;
    }

    const rel = path.relative(root, file).replace(/\\/g, '/') || path.basename(file);
    const content = fs.readFileSync(file, 'utf8');
    combinedSource += `\n${content}`;

    if (/@react-three\/fiber|<Canvas\b/.test(content)) usesR3F = true;
    if (/WebGLRenderer|WebGPURenderer|<Canvas\b/.test(content)) hasRenderer = true;
    if (/three-gpu-pathtracer|WebGPUPathTracer|WebGLPathTracer/.test(content)) hasPathTracer = true;
    if (/['"]three\/tsl['"]|MeshStandardNodeMaterial|MeshPhysicalNodeMaterial/.test(content)) {
      hasTslOrNodeMat = true;
    }
    if (/__THREE_AUDIT__|installAuditBridge|AuditBridgeR3F/.test(content)) hasAuditBridge = true;
    if (/AgXToneMapping/.test(content)) hasAgX = true;
    if (/webglcontextlost|device\.lost/.test(content)) hasContextLossHandler = true;
    if (/\.dispose\s*\(/.test(content)) hasDispose = true;

    // 1. Deprecated Three.js APIs
    const deprecatedPatterns: Array<{ re: RegExp; name: string; fix: string }> = [
      {
        re: /\b(?:outputEncoding|sRGBEncoding)\b/g,
        name: 'outputEncoding / sRGBEncoding',
        fix: 'Use renderer.outputColorSpace = THREE.SRGBColorSpace (or texture.colorSpace = THREE.SRGBColorSpace).',
      },
      {
        re: /\b(?:physicallyCorrectLights|useLegacyLights)\b/g,
        name: 'physicallyCorrectLights / useLegacyLights',
        fix: 'Removed in modern Three.js; physical lights are enabled by default.',
      },
      {
        re: /\bnew\s+THREE\.Geometry\s*\(/g,
        name: 'new THREE.Geometry()',
        fix: 'Use THREE.BufferGeometry instead.',
      },
      {
        re: /\bnew\s+THREE\.OrbitControls\s*\(/g,
        name: 'new THREE.OrbitControls()',
        fix: "Import OrbitControls from 'three/addons/controls/OrbitControls.js'.",
      },
    ];

    for (const pat of deprecatedPatterns) {
      let m: RegExpExecArray | null;
      while ((m = pat.re.exec(content)) !== null) {
        findings.push({
          ruleId: 'DEPRECATED_API',
          severity: 'error',
          file: rel,
          line: lineOfIndex(content, m.index),
          message: `Deprecated/removed Three.js API detected: ${pat.name}.`,
          fix: pat.fix,
        });
      }
    }

    // 2. Wide-angle FOV > 60 deg slop
    const fovRegexes = [
      /new\s+(?:THREE\.)?PerspectiveCamera\s*\(\s*(\d+(?:\.\d+)?)/g,
      /\bfov\s*:\s*(\d+(?:\.\d+)?)/g,
    ];
    for (const re of fovRegexes) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(content)) !== null) {
        const fov = Number(m[1]);
        if (fov > 60) {
          findings.push({
            ruleId: 'WIDE_FOV_SLOP',
            severity: 'warn',
            file: rel,
            line: lineOfIndex(content, m.index),
            message: `Camera FOV=${fov}° causes wide-angle perspective distortion.`,
            fix: 'Use photography lens FOV between 30° and 45° for product/archviz scenes.',
          });
        }
      }
    }

    // 3. Overpowered AmbientLight (> 0.15)
    const ambRegexes = [
      /new\s+(?:THREE\.)?AmbientLight\s*\([^,]+,\s*(\d+(?:\.\d+)?)\s*\)/g,
      /<ambientLight[^>]*intensity=\{\s*(\d+(?:\.\d+)?)\s*\}/g,
    ];
    for (const re of ambRegexes) {
      let m: RegExpExecArray | null;
      while ((m = re.exec(content)) !== null) {
        const intensity = Number(m[1]);
        if (intensity > 0.15) {
          findings.push({
            ruleId: 'AMBIENT_LIGHT_OVERPOWERED',
            severity: 'warn',
            file: rel,
            line: lineOfIndex(content, m.index),
            message: `AmbientLight intensity (${intensity}) exceeds 0.15 and flattens shadows.`,
            fix: 'Reduce AmbientLight <= 0.15 and rely on HDRI/PMREM/Lightformer IBL + motivated key/rim lights.',
          });
        }
      }
    }

    // 4. DirectX normal map (nor_dx) inversion bug
    const norDx = /(?:^|[^a-z])nor_dx(?:[^a-z]|$)/gi;
    let nd: RegExpExecArray | null;
    while ((nd = norDx.exec(content)) !== null) {
      findings.push({
        ruleId: 'DIRECTX_NORMAL_MAP',
        severity: 'error',
        file: rel,
        line: lineOfIndex(content, nd.index),
        message: 'DirectX normal map (nor_dx) detected — green channel is inverted in Three.js/OpenGL.',
        fix: 'Use OpenGL normal map (nor_gl) via polyhaven_fetch_asset.',
      });
    }

    // 5. Unbounded devicePixelRatio
    const dprRe = /setPixelRatio\s*\(\s*window\.devicePixelRatio\s*\)/g;
    let dm: RegExpExecArray | null;
    while ((dm = dprRe.exec(content)) !== null) {
      findings.push({
        ruleId: 'UNBOUNDED_DPR',
        severity: 'warn',
        file: rel,
        line: lineOfIndex(content, dm.index),
        message: 'Unclamped window.devicePixelRatio tanks FPS on 3x–4x HiDPI mobile/Retina displays.',
        fix: 'Clamp to renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2)).',
      });
    }

    // 6. R3F setState inside useFrame
    const useFrameRe = /useFrame\s*\([\s\S]{0,400}?\bset[A-Z]\w*\s*\(/g;
    let ufm: RegExpExecArray | null;
    while ((ufm = useFrameRe.exec(content)) !== null) {
      findings.push({
        ruleId: 'R3F_SETSTATE_IN_USEFRAME',
        severity: 'error',
        file: rel,
        line: lineOfIndex(content, ufm.index),
        message: 'Potential React setState() call inside useFrame() 60fps loop.',
        fix: 'Mutate useRef.current or transient Zustand store instead of triggering React re-renders per frame.',
      });
    }
  }

  // Cross-file architectural checks
  if (hasPathTracer && hasTslOrNodeMat) {
    findings.push({
      ruleId: 'TIER3_TSL_CONFLICT',
      severity: 'error',
      file: '(project)',
      line: 1,
      message: 'Tier-2 TSL / NodeMaterial detected in a Tier-3 PathTracer project.',
      fix: 'Tier 3 WebGPUPathTracer / WebGLPathTracer supports only MeshStandardMaterial and MeshPhysicalMaterial.',
    });
  }

  if (hasRenderer && !hasAgX) {
    findings.push({
      ruleId: 'MISSING_AGX_TONEMAPPING',
      severity: 'warn',
      file: '(project)',
      line: 1,
      message: 'THREE.AgXToneMapping not detected on renderer.',
      fix: 'Configure renderer.toneMapping = THREE.AgXToneMapping and outputColorSpace = THREE.SRGBColorSpace.',
    });
  }

  if (hasRenderer && !hasContextLossHandler) {
    findings.push({
      ruleId: 'MISSING_CONTEXT_LOSS_HANDLER',
      severity: 'warn',
      file: '(project)',
      line: 1,
      message: 'No webglcontextlost / device.lost safety handler detected.',
      fix: 'Add webglcontextlost event listener (or WebGPU device.lost.then handler).',
    });
  }

  if (hasRenderer && !usesR3F && !hasDispose) {
    findings.push({
      ruleId: 'MISSING_DISPOSE',
      severity: 'warn',
      file: '(project)',
      line: 1,
      message: 'No resource .dispose() cleanup detected in vanilla Three.js scene.',
      fix: 'Dispose geometries, materials, textures, controls, and renderer on teardown.',
    });
  }

  if (hasRenderer && !hasAuditBridge) {
    findings.push({
      ruleId: 'MISSING_AUDIT_BRIDGE',
      severity: 'info',
      file: '(project)',
      line: 1,
      message: 'Portable ?__audit=1 bridge (window.__THREE_AUDIT__) not wired.',
      fix: 'Install auditBridge.js so scene_audit_visual can measure NDC framing and renderer telemetry.',
    });
  }

  if (hasRenderer && !/HeroSubject|\.name\s*=|name=["']/.test(combinedSource)) {
    findings.push({
      ruleId: 'MISSING_HERO_NAME',
      severity: 'info',
      file: '(project)',
      line: 1,
      message: 'No named hero mesh/group detected for framing audit.',
      fix: 'Set hero.name = "HeroSubject" (or name="HeroSubject" in R3F) for deterministic NDC framing checks.',
    });
  }

  const errors = findings.filter((f) => f.severity === 'error').length;
  const warnings = findings.filter((f) => f.severity === 'warn').length;
  const infos = findings.filter((f) => f.severity === 'info').length;
  const score = Math.max(0, 100 - errors * 25 - warnings * 8 - infos * 2);
  const status: StaticAuditResult['status'] =
    errors > 0 ? 'FAIL' : warnings > 0 ? 'WARN' : 'PASS';

  return {
    projectDir: root,
    filesScanned: files.length,
    score,
    status,
    summary: { errors, warnings, infos },
    findings,
  };
}

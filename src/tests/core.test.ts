import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { Document, NodeIO } from '@gltf-transform/core';
import sharp from 'sharp';
import { analyzeShotImage, buildContactSheetWebP, computeImageDiffPercent } from '../lib/imageAnalyzer.js';
import {
  assertLoopbackUrl,
  assertWithinWorkspace,
  SecurityViolationError,
  setDynamicWorkspaceRoots,
} from '../lib/security.js';
import { glbInspectAndOptimize } from '../tools/glbInspectOptimize.js';
import { scaffoldSceneTier } from '../tools/scaffoldScene.js';
import { sceneRegressionBaseline } from '../tools/sceneRegressionBaseline.js';
import { runSceneStaticAudit } from '../tools/sceneStaticAudit.js';

function makeTempDir(prefix: string): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

test('security.ts: workspace path jail blocks traversal, prefix attacks, and null bytes', () => {
  const root = makeTempDir('threejs-sec-');
  try {
    const inside = assertWithinWorkspace('sub/file.ts', root);
    assert.ok(inside.startsWith(fs.realpathSync(root)));

    assert.throws(() => assertWithinWorkspace('../outside.txt', root), SecurityViolationError);
    assert.throws(
      () => assertWithinWorkspace(`${root}-evil/escape.txt`, root),
      SecurityViolationError
    );
    assert.throws(() => assertWithinWorkspace('bad\0path', root), SecurityViolationError);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('security.ts: dynamic MCP roots/list allows external website/motion workspaces and blocks outside escapes', () => {
  const siteA = makeTempDir('threejs-site-a-');
  const siteB = makeTempDir('threejs-site-b-');
  try {
    setDynamicWorkspaceRoots([`file:///${siteA.replace(/\\/g, '/')}`]);
    const okPath = assertWithinWorkspace(path.join(siteA, 'src', 'Scene.tsx'));
    assert.ok(okPath.startsWith(fs.realpathSync(siteA)));

    assert.throws(
      () => assertWithinWorkspace(path.join(siteB, 'secret.txt')),
      SecurityViolationError
    );
    assert.throws(() => assertWithinWorkspace('../outside.txt'), SecurityViolationError);
  } finally {
    setDynamicWorkspaceRoots([]);
    fs.rmSync(siteA, { recursive: true, force: true });
    fs.rmSync(siteB, { recursive: true, force: true });
  }
});

test('security.ts: loopback SSRF allowlist allows localhost only and rejects external/file/cred URLs', () => {
  assert.equal(assertLoopbackUrl('http://localhost:5173/index.html').hostname, 'localhost');
  assert.equal(assertLoopbackUrl('http://127.0.0.1:4173/?a=1').hostname, '127.0.0.1');
  assert.equal(assertLoopbackUrl('http://[::1]:8080/').hostname, '[::1]');

  assert.throws(() => assertLoopbackUrl('https://example.com'), SecurityViolationError);
  assert.throws(() => assertLoopbackUrl('http://169.254.169.254/latest/meta-data/'), SecurityViolationError);
  assert.throws(() => assertLoopbackUrl('file:///etc/passwd'), SecurityViolationError);
  assert.throws(() => assertLoopbackUrl('http://user:pass@localhost:3000'), SecurityViolationError);
});

test('scaffold_scene_tier + scene_static_audit: all 5 locked templates scaffold cleanly and pass static audit', async () => {
  const root = makeTempDir('threejs-scaffold-');
  try {
    const matrix: Array<{ dir: string; tier: 'tier1_r3f' | 'tier2_webgpu' | 'tier3_pathtrace'; mode: 'vite' | 'single-html' }> = [
      { dir: 't1-vite', tier: 'tier1_r3f', mode: 'vite' },
      { dir: 't1-html', tier: 'tier1_r3f', mode: 'single-html' },
      { dir: 't2-vite', tier: 'tier2_webgpu', mode: 'vite' },
      { dir: 't3-vite', tier: 'tier3_pathtrace', mode: 'vite' },
      { dir: 't3-html', tier: 'tier3_pathtrace', mode: 'single-html' },
    ];

    for (const item of matrix) {
      const target = path.join(root, item.dir);
      const res = await scaffoldSceneTier({
        targetDir: target,
        tier: item.tier,
        mode: item.mode,
        workspaceRoot: root,
      });
      assert.ok(res.createdFiles.length >= 2, `Expected files for ${item.dir}`);
      assert.ok(
        res.createdFiles.some((f) => f.endsWith('auditBridge.js')),
        `Missing auditBridge.js in ${item.dir}`
      );

      // Verify zero unresolved template placeholders
      for (const rel of res.createdFiles) {
        const content = fs.readFileSync(path.join(target, rel), 'utf8');
        assert.ok(!content.includes('{{THREE_VERSION}}'), `Unresolved token in ${item.dir}/${rel}`);
      }

      const audit = runSceneStaticAudit({ projectDir: target, workspaceRoot: root });
      assert.equal(audit.summary.errors, 0, `Unexpected static errors in ${item.dir}: ${JSON.stringify(audit.findings)}`);
      assert.equal(audit.status, 'PASS', `Expected PASS for ${item.dir}, got ${audit.status}`);
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('scene_static_audit: catches deprecated APIs, wide FOV, high AmbientLight, nor_dx, Tier-3 TSL conflict, and useFrame setState', () => {
  const root = makeTempDir('threejs-lint-');
  try {
    fs.writeFileSync(
      path.join(root, 'badScene.tsx'),
      `
      import * as THREE from 'three';
      import { color } from 'three/tsl';
      import { WebGLPathTracer } from 'three-gpu-pathtracer';
      const renderer = new THREE.WebGLRenderer();
      renderer.outputEncoding = THREE.sRGBEncoding;
      renderer.setPixelRatio(window.devicePixelRatio);
      const cam = new THREE.PerspectiveCamera(75, 1.77, 0.1, 100);
      const amb = new THREE.AmbientLight(0xffffff, 0.8);
      const normalUrl = '/textures/wood_nor_dx_1k.jpg';
      useFrame(() => { setCount(c => c + 1); });
      `,
      'utf8'
    );

    const res = runSceneStaticAudit({ projectDir: root, workspaceRoot: root });
    assert.equal(res.status, 'FAIL');
    const ruleIds = new Set(res.findings.map((f) => f.ruleId));
    assert.ok(ruleIds.has('DEPRECATED_API'));
    assert.ok(ruleIds.has('WIDE_FOV_SLOP'));
    assert.ok(ruleIds.has('AMBIENT_LIGHT_OVERPOWERED'));
    assert.ok(ruleIds.has('DIRECTX_NORMAL_MAP'));
    assert.ok(ruleIds.has('UNBOUNDED_DPR'));
    assert.ok(ruleIds.has('R3F_SETSTATE_IN_USEFRAME'));
    assert.ok(ruleIds.has('TIER3_TSL_CONFLICT'));
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('glb_inspect_and_optimize: preserves named nodes and computes exact World-Matrix suggestedGroundOffsetY', async () => {
  const root = makeTempDir('threejs-glb-');
  try {
    const doc = new Document();
    const buffer = doc.createBuffer();

    // Unit cube triangle positions y in [0, 1]
    const positions = new Float32Array([
      0, 0, 0,  1, 0, 0,  1, 1, 0,
      0, 0, 0,  1, 1, 0,  0, 1, 0,
    ]);
    const posAccessor = doc.createAccessor().setType('VEC3').setArray(positions).setBuffer(buffer);
    const prim = doc.createPrimitive().setAttribute('POSITION', posAccessor);
    const mesh = doc.createMesh('BoxMesh').addPrimitive(prim);

    // Parent node scales by 2x and translates Y by +1.5 -> World min.y = 1.5, max.y = 3.5!
    const child = doc.createNode('AnimatedLid').setMesh(mesh);
    const parent = doc.createNode('HeroRoot').setScale([2, 2, 2]).setTranslation([0, 1.5, 0]).addChild(child);
    doc.createScene('MainScene').addChild(parent);

    const glbPath = path.join(root, 'synthetic.glb');
    await new NodeIO().write(glbPath, doc);

    const report = await glbInspectAndOptimize({
      filePath: glbPath,
      optimize: true,
      preserveNamedNodes: true,
      textureCompression: 'none',
      geometryCompression: 'none',
      workspaceRoot: root,
    });

    assert.ok(report.stats.namedNodes.includes('AnimatedLid'), 'Named node AnimatedLid must be preserved');
    assert.equal(report.spatial.boundingBox.min[1], 1.5);
    assert.equal(report.spatial.boundingBox.max[1], 3.5);
    assert.equal(report.spatial.suggestedGroundOffsetY, -1.5);
    assert.equal(report.budgets.status, 'PASS');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('imageAnalyzer & scene_regression_baseline: detects blank/normal renders, keeps contact sheet < 250 KB, and compares baselines', async () => {
  const root = makeTempDir('threejs-img-');
  try {
    // Black image -> FAIL_BLANK
    const blackPng = await sharp({
      create: { width: 320, height: 180, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const blackStats = await analyzeShotImage(blackPng);
    assert.equal(blackStats.isBlankOrBlack, true);
    assert.equal(blackStats.status, 'FAIL_BLANK');

    // Balanced studio render SVG -> PASS
    const studioPng = await sharp(
      Buffer.from(
        `<svg width="640" height="360" xmlns="http://www.w3.org/2000/svg">
          <rect width="640" height="360" fill="#1e293b"/>
          <circle cx="320" cy="180" r="95" fill="#94a3b8"/>
          <circle cx="290" cy="150" r="35" fill="#e2e8f0"/>
        </svg>`
      )
    )
      .png()
      .toBuffer();

    const studioStats = await analyzeShotImage(studioPng);
    assert.equal(studioStats.isBlankOrBlack, false);
    assert.equal(studioStats.status, 'PASS');

    // Contact sheet size strictly under 250 KB
    const sheet = await buildContactSheetWebP([
      { name: 'hero', pngBuffer: studioPng },
      { name: 'closeup', pngBuffer: studioPng },
      { name: 'overview', pngBuffer: studioPng },
    ]);
    assert.ok(sheet.bytes > 0 && sheet.bytes < 250 * 1024, `Contact sheet too large: ${sheet.bytes} bytes`);

    // Pixel diff: identical = 0%, different > 5%
    assert.equal(await computeImageDiffPercent(studioPng, studioPng), 0);
    assert.ok((await computeImageDiffPercent(studioPng, blackPng)) > 50);

    // Regression baseline save + compare workflow
    const auditDir = path.join(root, '.threejs-audit');
    fs.mkdirSync(auditDir, { recursive: true });
    fs.writeFileSync(path.join(auditDir, 'iter-1-hero.png'), studioPng);
    fs.writeFileSync(
      path.join(auditDir, 'latest.json'),
      JSON.stringify({
        iteration: 1,
        savedFullResPaths: ['.threejs-audit/iter-1-hero.png'],
        rendererInfo: { drawCalls: 12, triangles: 24000 },
        framingAudit: { status: 'PASS' },
      })
    );

    const saved = await sceneRegressionBaseline({ action: 'save', projectDir: root, workspaceRoot: root });
    assert.equal(saved.status, 'SAVED');

    const cmpPass = await sceneRegressionBaseline({ action: 'compare', projectDir: root, workspaceRoot: root });
    assert.equal(cmpPass.status, 'PASS');

    // Simulate visual regression (blank render on iter-2)
    fs.writeFileSync(path.join(auditDir, 'iter-2-hero.png'), blackPng);
    fs.writeFileSync(
      path.join(auditDir, 'latest.json'),
      JSON.stringify({
        iteration: 2,
        savedFullResPaths: ['.threejs-audit/iter-2-hero.png'],
        rendererInfo: { drawCalls: 12, triangles: 24000 },
        framingAudit: { status: 'PASS' },
      })
    );
    const cmpFail = await sceneRegressionBaseline({ action: 'compare', projectDir: root, workspaceRoot: root });
    assert.equal(cmpFail.status, 'REGRESSION_DETECTED');
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

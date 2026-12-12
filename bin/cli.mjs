#!/usr/bin/env node
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PKG_ROOT = path.resolve(__dirname, '..');
const DIST_INDEX = path.join(PKG_ROOT, 'dist', 'index.js');

function printHelp() {
  console.log(`
Three.js Autopilot v3.0 — Closed-Loop 3D Engineering Kit & MCP Server

Usage:
  threejs-autopilot init [--host antigravity|claude|cursor|windsurf|codex|all]
  threejs-autopilot mcp
  threejs-autopilot doctor [--probe-gpu]
  threejs-autopilot static-audit <projectDir>
  threejs-autopilot audit --project <dir> [--hero HeroSubject] [--url <localhost-url>]
  threejs-autopilot bench
  threejs-autopilot --help
`);
}

function copyDirRecursive(src, dest) {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) copyDirRecursive(s, d);
    else fs.copyFileSync(s, d);
  }
}

function upsertMcpJson(configPath, serverName, serverConfig) {
  let doc = {};
  if (fs.existsSync(configPath)) {
    try {
      doc = JSON.parse(fs.readFileSync(configPath, 'utf8'));
    } catch {
      doc = {};
    }
  }
  if (!doc.mcpServers || typeof doc.mcpServers !== 'object') {
    doc.mcpServers = {};
  }
  doc.mcpServers[serverName] = serverConfig;
  fs.mkdirSync(path.dirname(configPath), { recursive: true });
  fs.writeFileSync(configPath, JSON.stringify(doc, null, 2) + '\n', 'utf8');
}

function installAntigravityPlugin() {
  const targetDir = path.join(os.homedir(), '.gemini', 'config', 'plugins', 'threejs-autopilot');
  fs.mkdirSync(path.dirname(targetDir), { recursive: true });

  // Clean existing symlink/junction/dir
  if (fs.existsSync(targetDir)) {
    const stat = fs.lstatSync(targetDir);
    if (stat.isSymbolicLink()) {
      fs.unlinkSync(targetDir);
    } else {
      const existingNm = path.join(targetDir, 'node_modules');
      if (fs.existsSync(existingNm) && fs.lstatSync(existingNm).isSymbolicLink()) {
        fs.unlinkSync(existingNm);
      }
      fs.rmSync(targetDir, { recursive: true, force: true });
    }
  }

  // Materialize a real directory at plugins/threejs-autopilot so Antigravity's
  // plugin scanner discovers plugin.json reliably on Windows & POSIX alike.
  fs.mkdirSync(targetDir, { recursive: true });
  for (const item of [
    'plugin.json',
    'mcp_config.json',
    'package.json',
    'README.md',
    'LICENSE',
    'assets',
    'skills',
    'agents',
    'rules',
    'templates',
    'dist',
    'bin',
  ]) {
    const src = path.join(PKG_ROOT, item);
    if (!fs.existsSync(src)) continue;
    const dst = path.join(targetDir, item);
    if (fs.statSync(src).isDirectory()) copyDirRecursive(src, dst);
    else fs.copyFileSync(src, dst);
  }

  const srcNm = path.join(PKG_ROOT, 'node_modules');
  const dstNm = path.join(targetDir, 'node_modules');
  if (fs.existsSync(srcNm)) {
    fs.symlinkSync(srcNm, dstNm, process.platform === 'win32' ? 'junction' : 'dir');
  }
  console.log(`[antigravity] Installed native plugin at: ${targetDir}`);
}

function installGenericHost(hostName, baseDir, mcpFileName = 'mcp.json') {
  const skillSrc = path.join(PKG_ROOT, 'skills', 'threejs-autopilot');
  const skillDst = path.join(baseDir, 'skills', 'threejs-autopilot');
  copyDirRecursive(skillSrc, skillDst);

  const mcpPath = path.join(baseDir, mcpFileName);
  upsertMcpJson(mcpPath, 'threejs-autopilot', {
    command: process.execPath,
    args: [DIST_INDEX],
  });
  console.log(`[${hostName}] Installed skill -> ${skillDst} & MCP entry -> ${mcpPath}`);
}

async function cmdInit(args) {
  if (!fs.existsSync(DIST_INDEX)) {
    console.error('Compiled dist/index.js not found. Run "npm run build" first.');
    process.exit(1);
  }

  const hostIdx = args.indexOf('--host');
  const hostArg = hostIdx >= 0 ? (args[hostIdx + 1] || 'auto') : 'auto';
  const home = os.homedir();
  const cwd = process.cwd();

  const targets = new Set();
  if (hostArg === 'all') {
    targets.add('antigravity');
    targets.add('claude');
    targets.add('cursor');
    targets.add('windsurf');
  } else if (hostArg !== 'auto') {
    targets.add(hostArg);
  } else {
    // Auto-detect installed agent hosts
    if (fs.existsSync(path.join(home, '.gemini'))) targets.add('antigravity');
    if (fs.existsSync(path.join(home, '.claude')) || fs.existsSync(path.join(cwd, '.claude'))) {
      targets.add('claude');
    }
    if (fs.existsSync(path.join(home, '.cursor')) || fs.existsSync(path.join(cwd, '.cursor'))) {
      targets.add('cursor');
    }
    if (fs.existsSync(path.join(home, '.windsurf')) || fs.existsSync(path.join(cwd, '.windsurf'))) {
      targets.add('windsurf');
    }
    if (targets.size === 0) targets.add('antigravity');
  }

  for (const host of targets) {
    if (host === 'antigravity') {
      installAntigravityPlugin();
    } else if (host === 'claude') {
      installGenericHost('claude', path.join(cwd, '.claude'), 'mcp.json');
    } else if (host === 'cursor') {
      installGenericHost('cursor', path.join(cwd, '.cursor'), 'mcp.json');
    } else if (host === 'windsurf') {
      installGenericHost('windsurf', path.join(cwd, '.windsurf'), 'mcp_config.json');
    } else if (host === 'codex') {
      installGenericHost('codex', path.join(cwd, '.agents'), 'mcp.json');
    } else {
      console.warn(`Unknown host "${host}" — supported: antigravity, claude, cursor, windsurf, codex, all`);
    }
  }

  // Fast <3s preflight check
  const { runDoctor } = await import(new URL('../dist/lib/doctor.js', import.meta.url).href);
  const report = await runDoctor({ probeGpu: false });
  console.log('\nPreflight Doctor Summary:');
  for (const c of report.checks) {
    console.log(`  [${c.status}] ${c.name}: ${c.detail}`);
  }
  console.log('\nReady! Restart or open Google Antigravity Customizations to verify the plugin.');
}

async function cmdBench() {
  const { scaffoldSceneTier } = await import(new URL('../dist/tools/scaffoldScene.js', import.meta.url).href);
  const { runSceneStaticAudit } = await import(new URL('../dist/tools/sceneStaticAudit.js', import.meta.url).href);
  const { sceneAuditVisual } = await import(new URL('../dist/tools/sceneAuditVisual.js', import.meta.url).href);
  const { sceneRegressionBaseline } = await import(
    new URL('../dist/tools/sceneRegressionBaseline.js', import.meta.url).href
  );

  const benchRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'threejs-autopilot-bench-'));
  console.log(`Running Three.js Autopilot v3.0 Day-1 Benchmark Suite in ${benchRoot}\n`);

  const results = [];
  try {
    // Benchmark A: Tier 1 Studio Interactive (Single-HTML + live browser visual audit + baseline lock)
    const dirA = path.join(benchRoot, 'bench-a-tier1');
    await scaffoldSceneTier({
      targetDir: dirA,
      tier: 'tier1_r3f',
      mode: 'single-html',
      workspaceRoot: benchRoot,
    });
    const staticA = runSceneStaticAudit({ projectDir: dirA, workspaceRoot: benchRoot });
    const visualA = await sceneAuditVisual({
      projectDir: dirA,
      heroObjectName: 'HeroSubject',
      floorY: 0,
      workspaceRoot: benchRoot,
    });
    const saveA = await sceneRegressionBaseline({
      action: 'save',
      projectDir: dirA,
      workspaceRoot: benchRoot,
    });
    const cmpA = await sceneRegressionBaseline({
      action: 'compare',
      projectDir: dirA,
      workspaceRoot: benchRoot,
    });
    const passA =
      staticA.status === 'PASS' &&
      visualA.overallStatus === 'PASS' &&
      visualA.contactSheetBytes < 250 * 1024 &&
      saveA.status === 'SAVED' &&
      cmpA.status === 'PASS';
    results.push({
      name: 'Benchmark A (Tier 1 Studio Interactive + Visual Audit + Regression)',
      pass: passA,
      detail: `static=${staticA.score}/100, visual=${visualA.overallStatus}, framing=${visualA.framingAudit.status}, payload=${Math.round(visualA.contactSheetBytes / 1024)}KB, baseline=${cmpA.status}`,
    });

    // Benchmark B: Tier 2 WebGPU + TSL Vite scaffold + static audit
    const dirB = path.join(benchRoot, 'bench-b-tier2');
    await scaffoldSceneTier({
      targetDir: dirB,
      tier: 'tier2_webgpu',
      mode: 'vite',
      workspaceRoot: benchRoot,
    });
    const staticB = runSceneStaticAudit({ projectDir: dirB, workspaceRoot: benchRoot });
    results.push({
      name: 'Benchmark B (Tier 2 WebGPU + TSL Scaffold & Guardrail Audit)',
      pass: staticB.status === 'PASS',
      detail: `static=${staticB.score}/100, findings=${staticB.findings.length}`,
    });

    // Benchmark C: Tier 3 Photoreal Window Desk Single-HTML + static + live visual audit
    const dirC = path.join(benchRoot, 'bench-c-tier3');
    await scaffoldSceneTier({
      targetDir: dirC,
      tier: 'tier3_pathtrace',
      mode: 'single-html',
      workspaceRoot: benchRoot,
    });
    const staticC = runSceneStaticAudit({ projectDir: dirC, workspaceRoot: benchRoot });
    const visualC = await sceneAuditVisual({
      projectDir: dirC,
      mode: 'pathtrace',
      heroObjectName: 'HeroSubject',
      floorY: 0,
      waitSamples: 8,
      workspaceRoot: benchRoot,
    });
    const passC =
      staticC.status === 'PASS' &&
      visualC.consoleErrors.length === 0 &&
      visualC.framingAudit.status === 'PASS' &&
      visualC.contactSheetBytes < 250 * 1024;
    results.push({
      name: 'Benchmark C (Tier 3 Photoreal Window Desk Single-HTML + Audit)',
      pass: passC,
      detail: `static=${staticC.score}/100, visual=${visualC.overallStatus}, framing=${visualC.framingAudit.status}, webgpu=${visualC.gpuCapabilities.webgpuAvailable}, payload=${Math.round(visualC.contactSheetBytes / 1024)}KB`,
    });
  } finally {
    fs.rmSync(benchRoot, { recursive: true, force: true });
  }

  let passed = 0;
  for (const r of results) {
    if (r.pass) passed += 1;
    console.log(`${r.pass ? '[PASS]' : '[FAIL]'} ${r.name}\n       ${r.detail}`);
  }
  console.log(`\nBenchmark Suite Score: ${passed}/${results.length}`);
  process.exit(passed === results.length ? 0 : 1);
}

async function main() {
  const args = process.argv.slice(2);
  const cmd = args[0];

  if (!cmd || cmd === '--help' || cmd === '-h') {
    printHelp();
    return;
  }

  if (cmd === 'init') {
    await cmdInit(args.slice(1));
    return;
  }

  if (cmd === 'mcp') {
    const child = spawn(process.execPath, [DIST_INDEX], { stdio: 'inherit' });
    child.on('exit', (code) => process.exit(code ?? 0));
    return;
  }

  if (cmd === 'doctor') {
    const probeGpu = args.includes('--probe-gpu');
    const { runDoctor } = await import(new URL('../dist/lib/doctor.js', import.meta.url).href);
    const report = await runDoctor({ probeGpu });
    console.log(JSON.stringify(report, null, 2));
    process.exit(report.ok ? 0 : 1);
  }

  if (cmd === 'static-audit') {
    const target = args[1] || '.';
    const { runSceneStaticAudit } = await import(
      new URL('../dist/tools/sceneStaticAudit.js', import.meta.url).href
    );
    const result = runSceneStaticAudit({ projectDir: target });
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.status === 'FAIL' ? 1 : 0);
  }

  if (cmd === 'audit') {
    const getFlag = (name) => {
      const idx = args.indexOf(name);
      return idx >= 0 ? args[idx + 1] : undefined;
    };
    const { sceneAuditVisual } = await import(
      new URL('../dist/tools/sceneAuditVisual.js', import.meta.url).href
    );
    const result = await sceneAuditVisual({
      projectDir: getFlag('--project'),
      url: getFlag('--url'),
      heroObjectName: getFlag('--hero') || 'HeroSubject',
      mode: getFlag('--mode') === 'pathtrace' ? 'pathtrace' : 'raster',
    });
    const { contactSheetWebpBase64: _img, ...summary } = result;
    console.log(JSON.stringify(summary, null, 2));
    process.exit(result.overallStatus === 'FAIL' ? 1 : 0);
  }

  if (cmd === 'bench') {
    await cmdBench();
    return;
  }

  console.error(`Unknown command: ${cmd}`);
  printHelp();
  process.exit(1);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exit(1);
});

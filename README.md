# Three.js Autopilot v3.0 (`threejs-autopilot`)

[![Google Antigravity](https://img.shields.io/badge/Google%20Antigravity-Native%20Plugin%20%2B%20MCP-38bdf8.svg)](https://antigravity.google)
[![CI](https://github.com/baehaqi-rf/threejs-autopilot/actions/workflows/ci.yml/badge.svg)](https://github.com/baehaqi-rf/threejs-autopilot/actions/workflows/ci.yml)
[![Version](https://img.shields.io/badge/Version-3.0.0-10b981.svg)](package.json)
[![License](https://img.shields.io/badge/License-MIT-818cf8.svg)](LICENSE)

**Three.js Autopilot v3.0** is a production-hardened **Google Antigravity Plugin**, **Agent Persona**, **Multi-Host CLI**, and **7-Tool MCP Server** that eliminates blind 3D coding for **Three.js (`0.187.0`)**, **React Three Fiber (`v9`) + Drei (`v10`)**, **Native WebGPU + TSL Compute Shaders**, and **Photorealistic WebGPU/WebGL Path Tracing**.

Built in the same autonomous closed-loop engineering ecosystem as [`baehaqi-rf/brain-autopilot`](https://github.com/baehaqi-rf/brain-autopilot) and `rea`, it pairs a concise **Brain Layer** (`SKILL.md` + 6 progressive-disclosure playbooks + `agents/threejs-autopilot.md` + `rules/AGENTS.md`) with a deterministic **Eyes & Hands MCP Runtime** that scaffolds locked-version scenes, fetches verified CC0 Poly Haven PBR/HDRI assets (`nor_gl` + packed `arm`), optimizes `.glb` files with exact World-Matrix grounding, catches anti-slop bugs statically in `<50 ms`, visually verifies every render across 3 camera angles in headless System Chrome/Edge, and locks golden visual regression baselines.

---

## What Changed in v3.0 (Upgrades Over v2.0 Spec)

| Area | v2.0 Spec | v3.0 Production Engine |
| :--- | :--- | :--- |
| **Antigravity Packaging** | Generic skill copy + manual MCP entry | **First-class Antigravity Plugin** (`plugin.json`, `mcp_config.json`, `skills/`, `agents/threejs-autopilot.md`, `rules/AGENTS.md`, `assets/logo.svg`) + `install.ps1` / `install.sh` + `npx threejs-autopilot init` |
| **Locked Versions (`versions.json`)** | Older lock (`three-mesh-bvh@0.9.17`, `pathtracer@0.0.28`, `oidn@0.1.3`) | **Verified live npm peer-dep lock**: `three@0.187.0`, `three-mesh-bvh@0.10.1`, `three-gpu-pathtracer@0.0.31`, `oidn-webgpu@0.7.1`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9` |
| **MCP Toolset** | 4 tools | **7 deterministic tools**: adds `scene_static_audit` (<50ms anti-slop AST/pattern gate), `scene_regression_baseline` (golden screenshot/draw-call diff), and `autopilot_doctor` (preflight + GPU probe) |
| **Visual & Framing Audit** | Basic NDC clip + coverage + 3 histogram fields | Adds `cameraInsideHero`, `centerOffsetNdc`, `crushedBlackPercent`, `contrastStdDev`, draw-call/triangle/texture budget verdicts, and self-contained dark-mode **`.threejs-audit/audit-report.html`** |
| **Security & Zero Orphans** | Conceptual path/SSRF checks | Symlink-aware & Windows drive/prefix-hardened `assertWithinWorkspace()`, strict loopback `assertLoopbackUrl()`, and cross-platform process-tree teardown (`taskkill /T /F` on Windows, negative-PID group kill on POSIX) |
| **Testing & Benchmarks** | Conceptual roadmap | Executable native `node:test` unit/integration suite, `threejs-autopilot bench` (Day-1 Benchmarks A/B/C), and GitHub Actions CI |

---

## System Architecture

```mermaid
flowchart LR
    brain["Layer 1: The Brain<br/>SKILL.md + references/01-06<br/>agents/threejs-autopilot.md + rules/"] --> static["Static Anti-Slop Gate<br/>(scene_static_audit < 50ms)"]
    brain --> scaffold["Locked Scaffold & Assets<br/>(scaffold_scene_tier, polyhaven_fetch_asset,<br/>glb_inspect_and_optimize)"]
    scaffold --> static
    static --> visual["Layer 2: Visual & NDC Auditor<br/>(scene_audit_visual: Ephemeral Server +<br/>System Chrome + GPU Probe + <250KB WebP)"]
    visual -->|Max 3 Self-Heal Iterations| brain
    visual --> report["Dark-Mode audit-report.html +<br/>Golden Regression Baseline<br/>(scene_regression_baseline)"]
```

### 3-Tier Rendering Decision Router

| Tier | Stack (Single Source of Truth: `templates/versions.json`) | Ideal Use Cases |
| :--- | :--- | :--- |
| **Tier 1: Universal Interactive** | Three.js `0.187.0` WebGL2 or R3F `9.8.2` + Drei `10.7.9` (`vite` or `single-html`) | Landing pages, SaaS 3D, product configurators, mobile-safe 60 FPS |
| **Tier 2: Real-Time Cinematic** | Native `WebGPURenderer` + `three/tsl` Node Materials + WebGL2 Auto-Fallback | GPU compute particles, procedural TSL shaders, real-time cinematic looks |
| **Tier 3: Photoreal Static / Product Shot** | `three-gpu-pathtracer@0.0.31` + `three-mesh-bvh@0.10.1` + opt-in `oidn-webgpu@0.7.1` (`vite` or `single-html`) | Studio product photography, archviz stills, glass/water caustics (`P` key raster toggle) |

---

## 7 Built-in Deterministic MCP Tools

| MCP Tool | Purpose |
| :--- | :--- |
| `scaffold_scene_tier` | Scaffolds Tier 1/2/3 (`vite` or `single-html`) from `templates/versions.json`, installs portable `?__audit=1` `auditBridge.js`, and optionally caches OIDN `.tza` neural weights. |
| `polyhaven_fetch_asset` | Searches & downloads CC0 HDRIs, PBR textures (**guaranteed `nor_gl` OpenGL normals + packed `arm` maps**), and `.gltf` models with complete `include` dependencies + 12h local cache. |
| `glb_inspect_and_optimize` | Pure Node.js **WebP (`sharp`) + Meshopt** optimizer (zero external OS binaries), preserves named animated nodes, and computes exact **World-Matrix `Box3` + `suggestedGroundOffsetY`**. |
| `scene_static_audit` | Instant `<50 ms` linter catching deprecated APIs (`sRGBEncoding`, `useLegacyLights`, `Geometry`), wide-angle `FOV > 60°`, `AmbientLight > 0.15`, `nor_dx`, Tier-3 TSL leaks, unbounded DPR, and `setState` inside `useFrame`. |
| `scene_audit_visual` | Launches auto-managed ephemeral Vite/static server + System Chrome/Edge (`?__audit=1`), probes WebGPU/WebGL, captures 3 camera shots, audits NDC framing & exposure histograms, writes `.threejs-audit/audit-report.html`, and returns a `<250 KB` WebP contact sheet. |
| `scene_regression_baseline` | Saves visually verified shots & draw-call counts as a golden baseline (`save`) and diffs future edits deterministically (`compare`) to prevent silent visual regressions. |
| `autopilot_doctor` | Diagnoses Node >= 20, locked versions, system Chrome/Edge/Brave paths, Antigravity plugin linkage, OIDN cache, and optional live headless GPU capability probe. |

---

## Installation for Google Antigravity (Like `brain-autopilot` / `rea`)

### Option 1: Windows PowerShell (One-Command Native Antigravity Plugin)

```powershell
git clone https://github.com/baehaqi-rf/threejs-autopilot.git "$HOME\.gemini\threejs-autopilot"
& "$HOME\.gemini\threejs-autopilot\install.ps1"
```

This builds the TypeScript MCP server and links `~/.gemini/config/plugins/threejs-autopilot` via a Windows Directory Junction (no admin rights required). Antigravity automatically loads:
- **Plugin Manifest & Icon** (`plugin.json`, `assets/logo.svg`)
- **7-Tool MCP Server** (`mcp_config.json`)
- **Skill + 6 Tier Playbooks** (`skills/threejs-autopilot/`)
- **Autonomous Agent Persona** (`agents/threejs-autopilot.md`)
- **Always-On 3D Guardrails** (`rules/AGENTS.md`)

### Option 2: Linux / macOS / Cloud Shell

```bash
git clone https://github.com/baehaqi-rf/threejs-autopilot.git ~/.gemini/threejs-autopilot
bash ~/.gemini/threejs-autopilot/install.sh
```

### Option 3: Multi-Host CLI Installer (Antigravity, Claude Code, Cursor, Windsurf, Codex)

```bash
node bin/cli.mjs init --host antigravity
# or auto-detect all installed hosts:
node bin/cli.mjs init
```

---

## CLI & Verification Commands

```bash
# Run environment & Antigravity plugin health check (+ live GPU probe)
node bin/cli.mjs doctor --probe-gpu

# Run instant static anti-slop audit on any Three.js / R3F project
node bin/cli.mjs static-audit ./my-3d-scene

# Run full closed-loop visual + NDC framing audit with ephemeral server
node bin/cli.mjs audit --project ./my-3d-scene --hero HeroSubject

# Run the Day-1 Benchmark Suite (Tier 1 + Tier 2 + Tier 3 live verification)
npm run bench

# Run TypeScript typecheck + build + unit/integration test suite
npm run check
```

---

## Security Boundaries

- **Workspace Path Jail (`src/lib/security.ts`):** All filesystem inputs (`targetDir`, `destDir`, `filePath`, `projectDir`) are canonicalized via `path.resolve` + `fs.realpathSync` and strictly verified within the active workspace root (blocking `../`, prefix collisions, Windows drive escapes, and symlink escapes).
- **Loopback SSRF Guard:** `scene_audit_visual` strictly permits `http:` / `https:` to `localhost`, `127.0.0.1`, or `[::1]` with zero embedded credentials.
- **Zero Orphan Processes:** Ephemeral Vite/static servers bind to random `127.0.0.1` ports and register cross-platform process-tree teardown hooks (`taskkill /T /F` on Windows, process-group `SIGTERM` on POSIX).

---

## License

MIT © 2026 [baehaqi-rf](https://github.com/baehaqi-rf)

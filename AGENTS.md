# AGENTS.md — Three.js Autopilot v3.0

## Repository Overview
`threejs-autopilot` is a production-hardened Google Antigravity plugin, multi-host CLI (`npx threejs-autopilot init`), and 7-tool MCP server implementing a closed-loop Three.js / React Three Fiber / WebGPU+TSL / WebGPU Path-Tracing workflow.

## Architecture & Module Boundaries
- `skills/threejs-autopilot/` — **Layer 1 (The Brain):** Master router (`SKILL.md`, <= 250 lines) + progressive-disclosure `references/01`–`06`.
- `agents/threejs-autopilot.md` — Dedicated autonomous 3D Architect & Visual QA Agent persona (`mainAgent: true`, `subagent: true`).
- `rules/AGENTS.md` — Always-on plugin guardrails active while the plugin is enabled in Antigravity.
- `templates/` — **Single Source of Truth (`versions.json`)**, portable `shared/auditBridge.js`, and 5 locked-version scene templates (Tier 1 R3F Vite, Tier 1 Single-HTML, Tier 2 WebGPU+TSL, Tier 3 WebGPU PathTracer Vite & Single-HTML).
- `src/` — **Layer 2 (The Eyes & Hands, TypeScript ESM):**
  - `src/index.ts` — Stdio MCP server bootstrap registering all 7 deterministic tools.
  - `src/lib/` — Cross-platform hardened infrastructure (`security.ts`, `versions.ts`, `serverManager.ts`, `browserPool.ts`, `imageAnalyzer.ts`, `polyhavenClient.ts`, `reportHtml.ts`, `doctor.ts`).
  - `src/tools/` — The 7 MCP tool implementations (`scaffoldScene.ts`, `polyhavenFetch.ts`, `glbInspectOptimize.ts`, `sceneAuditVisual.ts`, `sceneStaticAudit.ts`, `sceneRegressionBaseline.ts`, `autopilotDoctor.ts`).
  - `src/tests/` — Native `node:test` verification suite.
- `bin/cli.mjs` — Cross-platform CLI (`init`, `mcp`, `doctor`, `audit`, `static-audit`, `bench`).
- `install.ps1` / `install.sh` — One-command installers wiring `threejs-autopilot` into Antigravity (`~/.gemini/config/plugins/threejs-autopilot`).

## Non-Negotiable Engineering Conventions
1. **Single Version Lock:** Never hardcode Three.js/R3F/BVH/PathTracer/OIDN versions outside `templates/versions.json`.
2. **Strict Security Boundaries:** Every filesystem path passed to MCP tools must go through `assertWithinWorkspace()` in `src/lib/security.ts`; every audit URL must go through `assertLoopbackUrl()`.
3. **Zero Native-Binary Friction:** Default GLB compression uses pure Node.js (`sharp` WebP + `meshoptimizer`), and browser automation uses `playwright-core` targeting system Chrome/Edge/Brave first.
4. **Closed-Loop Verification:** Always run `npm run check` (`typecheck` + `build` + `test`) after edits before committing.

---
name: threejs-autopilot
description: >-
  Production-hardened Three.js, React Three Fiber (R3F), WebGPU/TSL, and
  WebGPU Path-Tracing autopilot skill with a 3-Tier Rendering Router, strict
  photoreal art-direction guardrails, static anti-slop linting, Poly Haven PBR
  fetching, zero-native-binary GLB optimization, and closed-loop visual/NDC
  framing verification. Use whenever building, debugging, optimizing, or
  auditing any 3D web scene, product configurator, shader, or photoreal render.
metadata:
  version: "3.0.0"
---

# Three.js Autopilot v3.0 — Closed-Loop 3D Engineering Skill

> **Zero Blind Coding:** Never claim a 3D scene is complete before passing `scene_static_audit` and `scene_audit_visual` (zero console/WebGPU errors, `framingAudit.status === "PASS"`, valid lighting/histogram, and visual inspection of the returned WebP contact sheet).

---

## 1. 3-Tier Rendering Decision Router

Map every request to **one Tier** + **output mode (`vite` | `single-html`)**, then load **only** the 2–3 relevant files from `references/`:

| Tier | Stack (Locked in `templates/versions.json`) | When to Choose | Performance & Visual Target | Load References |
| :--- | :--- | :--- | :--- | :--- |
| **Tier 1: Universal Interactive** | Three.js `0.187.0` WebGL2 or R3F `9.8.2` + Drei `10.7.9` | Landing pages, SaaS 3D, product configurators, mobile web, integrated GPUs. | 60 FPS everywhere; studio realism via `AgX` + `Lightformer` + `ContactShadows`. | `01`, `02`, `03` |
| **Tier 2: Real-Time Cinematic** | Native `WebGPURenderer` + TSL (`three/tsl`) + `RenderPipeline` | GPU particle/fluid compute shaders, procedural TSL materials, real-time `SSGI`/`GTAO`/`Bloom`. | 30–60 FPS on WebGPU + clean auto-fallback to WebGL2. | `01`, `02`, `04` |
| **Tier 3: Photoreal Static / Product Shot** | `WebGPUPathTracer` (`0.0.31`) + `three-mesh-bvh` (`0.10.1`) + `adaptiveDynamicRes` + `FSRUpscaler` (+ `oidn-webgpu` `0.7.1` opt-in) | Studio product shots, interior archviz, browser alternative to Blender Cycles stills. | Smooth camera navigation (`lowResScale` / `frameBudget`) converging to photoreal output on rest. | `01`, `02`, `05` |

Load `references/06-asset-pipeline-and-notes.md` whenever working with `.glb`/`.gltf`, Poly Haven assets, KTX2/WebP budgets, or evaluating optional engines like `threepipe`.

---

## 2. Non-Negotiable Art Direction & Hard Guardrails

1. **Photography Lens Standard:** Never leave default `FOV = 75` for product/archviz scenes. Use **`FOV` 30°–45°** (35mm–50mm lens equivalent) to avoid perspective warping.
2. **Color Management & Lighting:** Always set `THREE.AgXToneMapping`, `outputColorSpace = THREE.SRGBColorSpace`, and `toneMappingExposure` in **`0.9`–`1.2`**. Never use `AmbientLight` intensity `> 0.15`; rely on IBL (`PMREMGenerator` / HDRI / `Lightformer`) + motivated key/rim/fill lighting.
3. **Beveled Hard Surfaces:** Every procedural hard-surface mesh (desks, frames, enclosures, plinths) MUST have bevels/chamfers (`RoundedBoxGeometry` or `ExtrudeGeometry({ bevelEnabled: true })`) so edges catch physical specular highlights.
4. **Physical PBR + IOR:** Never use flat untextured single-value `roughness` across hero objects. Prefer Poly Haven **`arm`** (AO/Roughness/Metalness packed) or procedural micro-roughness, **`nor_gl`** (+Y OpenGL normals, NEVER `nor_dx`), and real IOR values: water `1.33`, glass `1.50`, plastic `1.45`, polished metal `metalness: 1.0`.
5. **Cross-Tier Prohibitions:**
   - **NEVER** use Tier-2 TSL custom node materials inside a **Tier-3** `WebGPUPathTracer` scene (`WebGPUPathTracer` requires `MeshStandardMaterial` or `MeshPhysicalMaterial`).
   - On **Tier 3**, initialize one `WebGPURenderer({ trackTimestamp: true })`, enable `adaptiveDynamicRes` + `lowResScale` to prevent camera-stop visual pop, and call `setScene()` only when geometry actually changes.
   - On **Tier 1 (R3F)**, never call React `setState` inside `useFrame()`; mutate refs or transient Zustand state.
6. **Hardware & Memory Safety Net:** Clamp DPR to `Math.min(window.devicePixelRatio, 2)`, wire `webglcontextlost` / `device.lost`, and implement full `dispose()` teardown.
7. **Audit Bridge Contract:** Always tag the main subject with a clear `.name` (e.g. `"HeroSubject"`) and expose `window.__THREE_AUDIT__` only when `?__audit=1` is present in the URL.

---

## 3. 7-Tool Closed-Loop Execution Protocol

When MCP server `threejs-autopilot` is active, execute this exact closed loop:

1. **Preflight (optional on new machines):** `autopilot_doctor` to verify Node >= 20, System Chrome/Edge, GPU/WebGPU, and caches.
2. **Scaffold:** `scaffold_scene_tier` (`tier`, `mode`, `targetDir`, `includeOidnWeights`) — stamps locked versions from `templates/versions.json` and installs `auditBridge.js`.
3. **Assets:**
   - `polyhaven_fetch_asset` (`search` -> `download`) for CC0 HDRIs, `nor_gl` + `arm` PBR textures, and `.gltf` models with complete `include` dependencies.
   - `glb_inspect_and_optimize` (WebP + Meshopt, `preserveNamedNodes: true`) to get exact World-Matrix `boundingBox` and `suggestedGroundOffsetY` before placing any `.glb`.
4. **Implement + Static Gate:** Write the scene adhering to `references/` -> run **`scene_static_audit`** (< 50 ms) to catch deprecated APIs, FOV/lighting slop, Tier-3 TSL leaks, or missing `dispose()` BEFORE launching a browser.
5. **Visual & Mathematical Audit:** Run **`scene_audit_visual`** (ephemeral local server + System Chrome/Edge + `?__audit=1` + 3 camera angles: `hero`, `closeup`, `overview`). Inspect:
   - `consoleErrors`, `webgpuValidationErrors`, `failedNetworkRequests`
   - `framingAudit` (NDC clipping, `12%–92%` viewport coverage, `groundContactDeltaY`, `cameraInsideHero`, `centerOffsetNdc`)
   - `imageHeuristics` (`isBlankOrBlack`, `crushedBlackPercent`, `clippedWhitePercent`, `meanLuminance`, `contrastStdDev`, `pixelDiffFromPrevIterPercent`)
   - The returned `< 250 KB` **WebP contact sheet** and generated `.threejs-audit/audit-report.html`.
6. **Self-Healing Patch (Max 3 Iterations):** Fix only the diagnosed root causes (camera distance/FOV, `groundOffsetY`, exposure/HDRI intensity, draw calls, shader error) and re-run `scene_audit_visual`.
7. **Regression Lock (Optional/Recommended):** Once visually verified, call **`scene_regression_baseline`** (`action: "save"`) to pin golden shots + metrics, and `action: "compare"` on future edits for zero-blind-regression guarantees.

---

## 4. Early-Stop Budget (Strict Anti-Looping)

Stop the visual repair loop immediately (maximum **3 iterations**) once ALL criteria hold:

1. `consoleErrors.length === 0`, `webgpuValidationErrors.length === 0`, and `failedNetworkRequests.length === 0`.
2. `framingAudit.status === "PASS"` (not clipped, not inside hero, `12% <= coverage <= 92%`, `|groundContactDeltaY| <= 0.015`).
3. Every shot has `imageHeuristics[shot].status === "PASS"` (not blank/crushed/blown-out).
4. On iteration >= 2, `pixelDiffFromPrevIterPercent < 2.0` (converged) OR all checks already passed.
5. If `gpuCapabilities.webgpuUnavailableInHeadless === true` on Tier 3, accept verified raster fallback and report the headless WebGPU hardware limitation honestly — never loop trying to "fix" headless GPU driver absence.

---

## 5. Graceful Degradation (No MCP Mode)

If the MCP server is disabled, follow Steps 1–2 manually using `templates/versions.json` and the `references/` playbooks, or run the CLI directly:

```bash
npx threejs-autopilot doctor
npx threejs-autopilot static-audit ./path-to-project
npx threejs-autopilot audit --project ./path-to-project --hero HeroSubject
```

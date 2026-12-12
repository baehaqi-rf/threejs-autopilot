# Reference 05 — Tier 3: Photoreal Static / Product Shot (`WebGPUPathTracer`)

Use Tier 3 for physically accurate path-traced stills, jewelry/glass caustics, architectural window lighting, and browser-native studio product shots rivaling offline Cycles renders.

## 1. Locked Peer-Dependency Stack (`templates/versions.json`)
- `three`: `0.187.0`
- `three-mesh-bvh`: `0.10.1`
- `three-gpu-pathtracer`: `0.0.31`
- `oidn-webgpu`: `0.7.1` (optional neural denoiser)

> **Never downgrade `three-mesh-bvh` below `0.10.1` with `three-gpu-pathtracer@0.0.31`** — BVH serialization structs will crash at runtime.

## 2. Hard Material Compatibility Rules
- **ALLOWED:** `THREE.MeshStandardMaterial`, `THREE.MeshPhysicalMaterial` (transmission, IOR, clearcoat, sheen, dispersion, iridescence, emissive).
- **FORBIDDEN:** Custom TSL `*NodeMaterial`, raw `ShaderMaterial`, `RawShaderMaterial`, or un-indexed custom attributes without normals.
- All hero glass (`ior: 1.50`, `transmission: 0.96`, `roughness: 0.03`) and water (`ior: 1.333`, `transmission: 0.98`, `thickness: 0.05`) should have realistic wall thickness (solidified/lathe geometry, not single-sided open planes).

## 3. Smooth Interaction Strategy (`adaptiveDynamicRes` + `FSRUpscaler`)
1. Initialize a single `WebGPURenderer` with **`trackTimestamp: true`** (required for GPU `frameTime` timing feedback).
2. Configure `WebGPUPathTracer` with:
   - `lowResScale = 0.15` (fast interactive camera orbit without stutter)
   - `adaptiveDynamicRes = true` + `frameBudget = 16` ms (eliminates jarring visual pop when releasing camera controls)
   - `renderScale = 0.65` paired with `FSRUpscaler` for crisp rapid convergence.
3. Call `pathTracer.setScene(scene, camera)` **ONLY** when geometry/material topology actually changes (BVH build is synchronous and expensive). When the camera moves, call `pathTracer.updateCamera()`.
4. Wire hotkey **`P`** so reviewers can toggle between standard raster preview and path-traced output.

## 4. Opt-In Neural Denoising (`oidn-webgpu` + `.tza` Weights)
- Pass `includeOidnWeights: true` to `scaffold_scene_tier` to cache `rt_hdr_alb_nrm_small.tza` under `~/.cache/threejs-autopilot/weights/` and copy it into `public/weights/`.
- Load via `initUNetFromURL('/weights/rt_hdr_alb_nrm_small.tza')` inside a `try/catch` block so offline/blocked environments automatically fall back to `FSRUpscaler` + path tracer without crashing.

## 5. Headless / Non-WebGPU Graceful Fallback
When `navigator.gpu` is unavailable (e.g., headless CI or older laptops without a WebGPU adapter):
- Automatically fall back to `WebGLRenderer` with `AgXToneMapping` + soft shadows + `PMREMGenerator` HDRI reflections.
- Expose `backend: 'WebGL2'` and `pathtraceSamples: 0` through `window.__THREE_AUDIT__`.
- In `scene_audit_visual`, if `gpuCapabilities.webgpuUnavailableInHeadless === true`, verify framing/materials/lighting on the raster fallback and report cleanly without triggering a false self-healing loop.

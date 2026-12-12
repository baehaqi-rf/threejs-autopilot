# Reference 04 — Tier 2: Real-Time Cinematic (`WebGPURenderer` + TSL + Compute)

Use Tier 2 when you need GPU Compute Shaders (particles, cloth, waves, boids), node-based procedural materials (TSL — Three.js Shading Language), or native WebGPU post-processing (`RenderPipeline` / `Bloom` / `GTAO` / `SSGI`) with automatic WebGL2 fallback.

## 1. Canonical Imports (`three@0.187.0`)
```js
import * as THREE from 'three/webgpu';
import {
  color, float, vec3, mix, sin, cos, time,
  positionLocal, positionWorld, normalWorld, uv,
  mx_noise_float, smoothstep, uniform
} from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
```

> **CRITICAL:** In `three@0.187.0`, always import `WebGPURenderer` and `*NodeMaterial` from `'three/webgpu'`, and TSL nodes from `'three/tsl'`. Never mix `'three'` and `'three/webgpu'` class instances into the same renderer!

## 2. Initialization & Seamless WebGL2 Auto-Fallback
`WebGPURenderer` automatically falls back to its built-in WebGL2 node backend when `navigator.gpu` is unavailable (e.g. older browsers or headless CI):

```js
const renderer = new THREE.WebGPURenderer({
  antialias: true,
  powerPreference: 'high-performance',
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.toneMapping = THREE.AgXToneMapping;
renderer.toneMappingExposure = 1.05;
renderer.outputColorSpace = THREE.SRGBColorSpace;

await renderer.init();
const backendName = renderer.backend?.isWebGPUBackend ? 'WebGPU' : 'WebGL2';
```

## 3. Device-Loss Recovery Guardrail
Always register a handler when running on the native WebGPU backend:
```js
if (renderer.backend?.device?.lost) {
  renderer.backend.device.lost.then((info) => {
    console.warn('[WebGPU] Device lost:', info.reason, info.message);
    // Surface non-destructive reload banner or fall back gracefully
  });
}
```

## 4. TSL Procedural PBR Material Pattern
Build physical node materials with `MeshPhysicalNodeMaterial` so they still obey AgX, HDRI reflections, and IOR:
```js
const mat = new THREE.MeshPhysicalNodeMaterial({
  roughness: 0.25,
  metalness: 0.15,
  ior: 1.48,
  clearcoat: 0.85,
  clearcoatRoughness: 0.1,
});

const uSpeed = uniform(0.8);
const n = mx_noise_float(positionWorld.mul(2.4).add(vec3(0, time.mul(uSpeed), 0)));
mat.colorNode = mix(color('#0f4c81'), color('#38bdf8'), smoothstep(-0.35, 0.45, n));
mat.roughnessNode = mix(float(0.14), float(0.42), n.mul(0.5).add(0.5));
```

## 5. Compute Shaders & Fallback Guard
- Check `renderer.backend?.isWebGPUBackend` before invoking `renderer.computeAsync(computeNode)`.
- On WebGL2 fallback, drive equivalent animation via lightweight vertex TSL node displacement so the scene stays 100% functional and error-free in headless audits and non-WebGPU browsers.

## 6. Hard Cross-Tier Prohibition
Never pass `MeshStandardNodeMaterial` / `MeshPhysicalNodeMaterial` / TSL graphs into a **Tier 3** `WebGPUPathTracer` scene — Tier 3 requires standard `MeshStandardMaterial` or `MeshPhysicalMaterial`.

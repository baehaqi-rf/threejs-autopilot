# Reference 01 — Core API Lock, Memory Disposal & Common Pitfalls

> **Single Source of Truth:** Always read versions from `templates/versions.json`. Never mix mismatched `three`, `three-mesh-bvh`, and `three-gpu-pathtracer` versions.

## 1. Locked Versions (v3.0 Verified Live)
- `three`: `0.187.0`
- `three-mesh-bvh`: `0.10.1`
- `three-gpu-pathtracer`: `0.0.31`
- `oidn-webgpu`: `0.7.1`
- `@react-three/fiber`: `9.8.2`
- `@react-three/drei`: `10.7.9`

## 2. Removed / Deprecated Three.js APIs (NEVER USE)
| Legacy / Hallucinated API | Correct Modern API (`three@0.187.0`) |
| :--- | :--- |
| `renderer.outputEncoding = THREE.sRGBEncoding` | `renderer.outputColorSpace = THREE.SRGBColorSpace` |
| `texture.encoding = THREE.sRGBEncoding` | `texture.colorSpace = THREE.SRGBColorSpace` (albedo/emissive only; leave data maps linear!) |
| `renderer.physicallyCorrectLights = true` | Enabled by default since r155 (`useLegacyLights` removed). Use physical intensities (candela/lux or calibrated studio ranges). |
| `THREE.Geometry` | `THREE.BufferGeometry` |
| `new THREE.OrbitControls(...)` | `import { OrbitControls } from 'three/addons/controls/OrbitControls.js'` |
| `three/examples/jsm/...` | `three/addons/...` (canonical import map alias) |
| `THREE.PlaneBufferGeometry` / `BoxBufferGeometry` | `THREE.PlaneGeometry` / `THREE.BoxGeometry` |
| `material.needsUpdate = true` inside `requestAnimationFrame` | Set only once after mutating shader/map topology; never per-frame! |
| `renderer.setPixelRatio(window.devicePixelRatio)` | `renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))` |

## 3. Texture Color Space Rule (Critical for Photorealism)
- **sRGB (`THREE.SRGBColorSpace`):** `map` (baseColor/albedo), `emissiveMap`, `sheenColorMap`, `specularColorMap`.
- **Linear (`THREE.NoColorSpace`, default):** `normalMap`, `roughnessMap`, `metalnessMap`, `aoMap`, `bumpMap`, `displacementMap`, `transmissionMap`, `alphaMap`.
- Marking a `normalMap` or `arm` map as sRGB destroys shading and makes roughness/metalness mathematically wrong!

## 4. Mandatory Resource Disposal Pattern
Every vanilla Three.js scene MUST expose a clean `dispose()` function wired to teardown / HMR / component unmount:

```js
export function disposeScene(scene, renderer, controls) {
  controls?.dispose();
  scene.traverse((obj) => {
    if (obj.geometry) obj.geometry.dispose();
    if (obj.material) {
      const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
      for (const mat of mats) {
        for (const val of Object.values(mat)) {
          if (val && typeof val === 'object' && 'isTexture' in val && val.isTexture) {
            val.dispose();
          }
        }
        mat.dispose();
      }
    }
  });
  scene.environment?.dispose?.();
  renderer?.dispose?.();
}
```

## 5. Context Loss & Resize Handling
- Always attach `canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); ... })` on WebGL2 and `device.lost.then(...)` on WebGPU.
- Resize via `ResizeObserver` on the mount container (not just `window.resize`) so embedded split panes and responsive layouts stay crisp.
- Never allocate `new THREE.Vector3()`, `new THREE.Matrix4()`, or `new THREE.Color()` inside the animation loop; hoist scratch objects to module/component scope.

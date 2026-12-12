# Reference 06 — Asset Pipeline, Poly Haven PBR, GLB Budgets & Ecosystem Notes

## 1. Poly Haven PBR & HDRI Pipeline (`polyhaven_fetch_asset`)
Never guess or hallucinate `dl.polyhaven.org` URLs — CDN paths vary by resolution and format, and hotlinking can break CORS. Always use `polyhaven_fetch_asset`:
1. **`action: "search"`** with concise keywords (e.g. `"warm window studio"`, `"oak wood"`, `"ceramic vase"`).
2. **`action: "download"`** with chosen `assetId`, `resolution: "1k"` (default for interactive web) or `"2k"` (hero product / Tier 3 path tracing).
3. **Automatic Three.js Correctness Guarantees:**
   - Sends compliant `User-Agent: ThreeJS-Autopilot-MCP/3.0` and caches API metadata locally for 12 hours (`~/.cache/threejs-autopilot/polyhaven/`).
   - For PBR textures, downloads **`nor_gl`** (OpenGL `+Y` normal map — NEVER DirectX `nor_dx`) and prefers packed **`arm`** (R=AO, G=Roughness, B=Metalness) to cut VRAM & texture units by 3x.
   - For `.gltf` models, recursively downloads all `include` sidecar files (`.bin`, textures) preserving exact relative subpaths.

### Wiring a Packed Poly Haven `arm` Texture in Three.js
```js
const armMap = texLoader.load('/assets/textures/oak/oak_arm_1k.jpg');
armMap.colorSpace = THREE.NoColorSpace; // Linear!
// Ensure mesh geometry has uv1 (or copy uv -> uv1) if aoMap is bound:
geometry.setAttribute('uv1', geometry.attributes.uv);

const mat = new THREE.MeshStandardMaterial({
  map: diffuseMap,          // SRGBColorSpace!
  normalMap: norGlMap,      // NoColorSpace!
  aoMap: armMap,            // Reads R channel
  roughnessMap: armMap,     // Reads G channel (set roughness: 1.0!)
  metalnessMap: armMap,     // Reads B channel (set metalness: 1.0 if metallic, 0.0 if dielectric!)
  roughness: 1.0,
  metalness: 0.0,
});
```

## 2. GLB Inspection & Zero-Native-Binary Optimization (`glb_inspect_and_optimize`)
Run `glb_inspect_and_optimize` on EVERY `.glb` before placing it in code:
- **Zero OS Binary Friction:** Defaults to pure Node.js **WebP (`sharp`) + Meshopt (`meshoptimizer`)** — works on Windows, macOS, and Linux with zero `ktx` CLI installation.
- **Named Node Preservation (`preserveNamedNodes: true`):** Prevents `flatten`/`join` from collapsing named animated parts (`WheelLeft`, `Lid`, `LampShade`) so `scene.getObjectByName(...)` stays intact.
- **Exact World-Matrix Spatial Grounding:** Computes post-optimization `boundingBox`, `dimensions`, `center`, and **`suggestedGroundOffsetY = -worldBox.min.y`** so placing `model.position.y = suggestedGroundOffsetY` snaps the asset flush to `floorY = 0` regardless of Blender Z-up exports or 100x FBX unit scales.

### Asset Production Budgets
| Metric | Tier 1 Ideal | Tier 1 Hard Cap | Action When Exceeded |
| :--- | :---: | :---: | :--- |
| Compressed `.glb` Size | `<= 1.5 MB` | `4.0 MB` | Downscale textures to `1024px`, enable WebP + Meshopt |
| Triangles per Scene | `30k–80k` | `150k` | Simplify (`@gltf-transform` weld/simplify) or bake normal maps |
| Draw Calls | `<= 30` | `60` | Merge static meshes or use `InstancedMesh` |
| Texture Dimensions | `1024px` | `2048px` (hero only) | Set `targetMaxTextureSize: 1024` |

## 3. Advanced Ecosystem Note: `threepipe`
`threepipe` (WebGI successor) is a compelling all-in-one viewer framework for turnkey product configurators with built-in progressive shadows, ground reflection, and glTF extensions. It is intentionally **not** a separate Autopilot Tier to avoid premature abstraction and opaque plugin lock-in; consider it only if the user explicitly requests a turnkey configurator viewer shell rather than custom Three.js/R3F/WebGPU architecture.

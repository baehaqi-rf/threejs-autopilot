# Reference 02 — Photoreal Art Direction & Anti-Slop Playbook

> AI-generated 3D scenes usually look "toy-like" because of 5 predictable mistakes: wide-angle 75° FOV, razor-sharp 90° box edges, uniform flat roughness, washed-out `AmbientLight`, and floating objects. Eliminate all 5 by default.

## 1. Camera & Lens Composition
- **Hero Product / Archviz FOV:** `32°–42°` (equivalent to 35mm–50mm prime lens).
- **Macro / Watch / Jewelry Closeup FOV:** `24°–32°` (85mm portrait/macro compression).
- **Wide Environment / Interior Walkthrough:** `45°–55°` max. **Never `75°`** unless explicitly building an FPS game.
- **Three-Quarter Hero Angle:** Place hero camera slightly above subject midline (`y` ~ 1.1x–1.6x hero height), azimuth ~ 30°–42° off-axis, looking slightly above `Box3` center so the silhouette reads cleanly with ground shadow visible.
- **Framing Coverage Target:** Hero 2D screen area between **22% and 68%** (hard pass band `12%–92%`), zero frustum corner clipping, and `|groundContactDeltaY| <= 0.005` m.

## 2. Color Management & Studio Lighting
- **Tone Mapping:** `THREE.AgXToneMapping` + `THREE.SRGBColorSpace`.
- **Exposure:** Start at `1.0` (`0.9–1.2` valid band). Adjust exposure rather than blasting light intensities to `50`.
- **Ambient Light Cap:** Keep `AmbientLight` at `0.0` (preferred with HDRI/IBL) or `<= 0.15` max.
- **Three-Point + IBL Studio Formula:**
  1. **IBL Environment:** Poly Haven studio/window HDRI (`.hdr`/`.exr`, `1k` or `2k`) or procedural `RoomEnvironment` / Drei `<Lightformer>` panels (`environmentIntensity: 0.7–1.1`).
  2. **Key Light:** Warm-neutral (`#fff4e6` / `5500K–6000K`), elevated 35°–45°, soft shadow map (`2048x2048`, tight orthographic shadow camera frustum around the hero, `shadow.bias = -0.0003`, `shadow.normalBias = 0.02`).
  3. **Rim / Back Light:** Cool-tinted (`#cfe4ff`) behind subject to carve silhouette separation against darker backdrops.
  4. **Ground Contact:** Real shadow receiver plane (`ShadowMaterial` / matte floor) or Drei `<ContactShadows>` so the hero feels physically heavy and grounded.

## 3. Geometry Realism (Mandatory Bevels & Scale)
- **Real-World Units (1 unit = 1 meter):**
  - Mug: `0.095 m` tall, `0.08 m` wide
  - Laptop: `0.31 m x 0.22 m x 0.015 m`
  - Desk surface height: `0.74 m`
  - Sneaker: `0.29 m` long
- **No Knife-Edge Primitives:** Replace `BoxGeometry` with `RoundedBoxGeometry(w, h, d, 4, radius)` (`three/addons/geometries/RoundedBoxGeometry.js`) or `ExtrudeGeometry` with `bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 3`.
- **Subtle Grounding Details:** Add feet, rubber pads, gaskets, collars, or thin baseboards where surfaces meet.

## 4. Physical PBR & IOR Reference Table
| Material | `roughness` | `metalness` | `ior` | Extra Physical Properties |
| :--- | :---: | :---: | :---: | :--- |
| Clear Water | `0.02` | `0.0` | `1.333` | `transmission: 0.98`, `thickness: 0.06`, `attenuationColor: '#d9f2f7'` |
| Architectural / Drinking Glass | `0.03–0.06` | `0.0` | `1.50` | `transmission: 0.96`, `thickness: 0.015`, `envMapIntensity: 1.4` |
| Brushed Aluminum / Steel | `0.22–0.38` | `1.0` | `1.5` | Subtle anisotropic / micro-roughness map (`anisotropy: 0.4`) |
| Satin Painted Metal / Car Coat | `0.25–0.35` | `0.15–0.85` | `1.5` | `clearcoat: 0.9`, `clearcoatRoughness: 0.08` |
| Molded Matte Plastic / ABS | `0.38–0.55` | `0.0` | `1.45` | Micro-grain roughness variation (`0.38–0.48`) |
| Natural Satin Wood | `0.42–0.62` | `0.0` | `1.5` | Poly Haven `arm` + `nor_gl` (`normalScale: 0.4–0.7`) |
| Matte Ceramic / Plaster | `0.65–0.88` | `0.0` | `1.48` | Subtle surface bump `<= 0.004` |
| Fabric / Velvet | `0.85–0.98` | `0.0` | `1.4` | `sheen: 0.65`, `sheenRoughness: 0.6`, `sheenColor` |

## 5. Histogram & Visual Quality Checkpoints
When reading `scene_audit_visual` output:
- `meanLuminance` ideal band: `0.18–0.72` (below `0.08` is too dark; above `0.88` is washed out).
- `clippedWhitePercent` must stay `< 12%` (highlight roll-off under AgX).
- `crushedBlackPercent` should stay `< 55%` unless intentionally dark-studio moody (check `contrastStdDev >= 0.06` so the hero is readable against the backdrop).

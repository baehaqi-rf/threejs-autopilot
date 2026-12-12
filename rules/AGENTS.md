# Three.js Autopilot Plugin Guardrails

When creating, editing, or reviewing Three.js, React Three Fiber (R3F), WebGPU/TSL, or WebGL 3D web projects:

1. **Read the Skill First:** Consult the `threejs-autopilot` skill (`SKILL.md`) to pick the right rendering tier (Tier 1 R3F/WebGL2, Tier 2 WebGPU+TSL, Tier 3 WebGPU PathTracer) and load only its matching references.
2. **Zero Blind Coding:** Before claiming a 3D scene is complete, run `scene_static_audit` and `scene_audit_visual` (from the `threejs-autopilot` MCP server) to verify zero console/WebGPU errors, valid NDC framing (`PASS`), ground contact, and studio lighting on the rendered contact sheet (max 3 repair iterations).
3. **Art Direction & API Baseline:** Use `THREE.AgXToneMapping`, `THREE.SRGBColorSpace`, product/archviz FOV `30°–45°`, `AmbientLight <= 0.15`, beveled hard-surface meshes, `nor_gl` + `arm` textures, `devicePixelRatio` capped at `2`, and never mix Tier-2 TSL node materials into a Tier-3 `WebGPUPathTracer` scene.
4. **Single Version Lock:** Never invent Three.js / `three-mesh-bvh` / `three-gpu-pathtracer` / R3F version combinations; use `scaffold_scene_tier` or read `templates/versions.json`.

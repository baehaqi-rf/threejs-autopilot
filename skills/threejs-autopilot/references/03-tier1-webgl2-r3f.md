# Reference 03 — Tier 1: Universal Interactive (WebGL2 & R3F v9 + Drei v10)

Use Tier 1 for 90% of interactive web experiences: marketing hero sections, product configurators, interactive portfolios, and mobile-safe 60 FPS WebGL2 scenes.

## 1. React Three Fiber v9 + Drei v10 Essentials
```tsx
<Canvas
  shadows="percentage"
  dpr={[1, 2]}
  camera={{ position: [2.2, 1.35, 2.8], fov: 36, near: 0.05, far: 100 }}
  gl={{
    antialias: true,
    powerPreference: 'high-performance',
    toneMapping: THREE.AgXToneMapping,
    toneMappingExposure: 1.05,
    outputColorSpace: THREE.SRGBColorSpace,
  }}
>
```

## 2. Studio Lighting Without Heavy HDRI Downloads (`Lightformer` + `ContactShadows`)
Drei's `<Environment resolution={256}>` with `<Lightformer>` panels creates studio softbox reflections with zero network latency:

```tsx
<Environment resolution={256} frames={1} environmentIntensity={0.85}>
  <Lightformer form="rect" intensity={2.4} position={[0, 5, 2]} rotation={[Math.PI / 2.2, 0, 0]} scale={[6, 3, 1]} color="#fff7ed" />
  <Lightformer form="rect" intensity={1.6} position={[-5, 2, -2]} rotation={[0, Math.PI / 2, 0]} scale={[5, 3, 1]} color="#dbeafe" />
  <Lightformer form="ring" intensity={1.2} position={[4, 1.8, -3]} scale={2.5} color="#fde68a" />
</Environment>

<ContactShadows
  position={[0, 0.001, 0]}
  opacity={0.45}
  scale={8}
  blur={2.1}
  far={2.5}
  resolution={512}
  frames={1}
/>
```
> Set `frames={1}` on static `<Environment>` and `<ContactShadows>` so they bake once at startup instead of re-rendering every frame!

## 3. Zero-Re-Render Animation Rule
- **NEVER** call React `useState` setter inside `useFrame`.
- Mutate `meshRef.current.rotation.y += delta * 0.4` or read `useStore.getState()` transiently.
- Always clamp frame delta (`const dt = Math.min(delta, 0.05)`) to prevent teleporting after browser tab switches.

## 4. R3F Audit Bridge Integration (`?__audit=1`)
Mount `<AuditBridgeR3F heroObjectName="HeroSubject" floorY={0} />` inside `<Canvas>`. It only attaches `window.__THREE_AUDIT__` when `?__audit=1` is present in `window.location.search`, keeping production overhead at zero.

## 5. Performance Budget (Tier 1 Hard Caps)
- Draw calls: `<= 30` ideal (`<= 60` max) — use `<Instances>` / `InstancedMesh` for repeated bolts, trees, chairs, or tiles.
- Triangles: `30k–80k` ideal (`<= 150k` max).
- Compressed hero `.glb`: `<= 1.5 MB` ideal (`<= 4.0 MB` max).
- Wrap `<Canvas>` in a React `ErrorBoundary` + `webglcontextlost` recovery fallback UI.

## 6. Single-HTML Zero-Build Mode (`tier1-single-html`)
When `mode === "single-html"`, use native `<script type="importmap">` pinned to `templates/versions.json` (`esm.sh/three@0.187.0`), `RoomEnvironment` via `PMREMGenerator`, `RoundedBoxGeometry`, and inline `auditBridge` activation on `?__audit=1`.

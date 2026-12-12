/**
 * Three.js Autopilot v3.0 — Portable Runtime Audit Bridge
 * Activates ONLY when `?__audit=1` is present in the URL query string.
 * Compatible with Vite, Next.js, R3F, vanilla Three.js, WebGL2, WebGPU, and WebGPUPathTracer.
 */

export function isAuditModeEnabled() {
  if (typeof window === 'undefined') return false;
  try {
    return new URLSearchParams(window.location.search).get('__audit') === '1';
  } catch {
    return false;
  }
}

/**
 * Attach deterministic camera, metrics, and NDC framing bridge to `window.__THREE_AUDIT__`.
 *
 * @param {object} ctx
 * @param {import('three')} ctx.THREE
 * @param {import('three').Scene} ctx.scene
 * @param {import('three').Camera} ctx.camera
 * @param {any} ctx.renderer
 * @param {any} [ctx.controls]
 * @param {any} [ctx.pathTracer]
 * @param {string} [ctx.defaultHeroName='HeroSubject']
 * @param {number} [ctx.defaultFloorY=0]
 * @param {(mode: 'raster' | 'pathtrace') => void} [ctx.setRenderMode]
 * @param {() => void} [ctx.forceRender]
 * @param {() => number} [ctx.getLastFrameTimeMs]
 */
export function installAuditBridge(ctx) {
  if (!isAuditModeEnabled()) return () => {};

  const {
    THREE,
    scene,
    camera,
    renderer,
    controls,
    pathTracer,
    defaultHeroName = 'HeroSubject',
    defaultFloorY = 0,
    setRenderMode,
    forceRender,
    getLastFrameTimeMs,
  } = ctx;

  const waitFrames = (count = 2) =>
    new Promise((resolve) => {
      let remaining = Math.max(1, count);
      const tick = () => {
        remaining -= 1;
        if (remaining <= 0) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });

  const round4 = (n) => Math.round(n * 10000) / 10000;

  const bridge = {
    version: '3.0.0',

    setCamera(position, target) {
      if (Array.isArray(position) && position.length === 3) {
        camera.position.set(position[0], position[1], position[2]);
      }
      if (Array.isArray(target) && target.length === 3) {
        if (controls && controls.target && typeof controls.target.set === 'function') {
          controls.target.set(target[0], target[1], target[2]);
          controls.update?.();
        } else {
          camera.lookAt(target[0], target[1], target[2]);
        }
      }
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix?.();
      if (pathTracer && typeof pathTracer.updateCamera === 'function') {
        try {
          pathTracer.updateCamera();
        } catch {
          // Ignore if pathTracer is not initialized in raster fallback
        }
      }
      if (typeof forceRender === 'function') {
        forceRender();
      } else if (renderer && typeof renderer.render === 'function') {
        try {
          renderer.render(scene, camera);
        } catch {
          // WebGPU async render loop handles next tick
        }
      }
    },

    ...(typeof setRenderMode === 'function' ? { setRenderMode } : {}),

    async waitForReady(options = {}) {
      const minSamples = options.minSamples ?? 0;
      const timeoutMs = options.timeoutMs ?? 8000;
      const start = performance.now();

      await waitFrames(3);

      if (pathTracer && minSamples > 0) {
        while (performance.now() - start < timeoutMs) {
          let samples = 0;
          try {
            if (typeof pathTracer.getSampleCountsAsync === 'function') {
              const counts = await pathTracer.getSampleCountsAsync();
              samples = typeof counts === 'number' ? counts : (counts?.samples ?? counts?.[0] ?? 0);
            } else if (typeof pathTracer.samples === 'number') {
              samples = pathTracer.samples;
            }
          } catch {
            break;
          }
          if (samples >= minSamples) break;
          await new Promise((r) => setTimeout(r, 80));
        }
      }
      await waitFrames(2);
    },

    async getMetrics() {
      const isWebGPU = Boolean(
        renderer?.isWebGPURenderer && renderer?.backend?.isWebGPUBackend
      );
      const info = renderer?.info ?? {};
      const renderInfo = info.render ?? {};
      const memoryInfo = info.memory ?? {};

      let pathtraceSamples;
      if (pathTracer) {
        try {
          if (typeof pathTracer.getSampleCountsAsync === 'function') {
            const counts = await pathTracer.getSampleCountsAsync();
            pathtraceSamples = typeof counts === 'number' ? counts : (counts?.samples ?? counts?.[0] ?? 0);
          } else if (typeof pathTracer.samples === 'number') {
            pathtraceSamples = pathTracer.samples;
          }
        } catch {
          pathtraceSamples = 0;
        }
      }

      const frameTimeMs =
        typeof getLastFrameTimeMs === 'function'
          ? round4(getLastFrameTimeMs())
          : undefined;

      return {
        backend: isWebGPU ? 'WebGPU' : 'WebGL2',
        drawCalls: renderInfo.calls ?? renderInfo.drawCalls ?? 0,
        triangles: renderInfo.triangles ?? 0,
        geometries: memoryInfo.geometries ?? 0,
        textures: memoryInfo.textures ?? 0,
        ...(pathtraceSamples !== undefined ? { pathtraceSamples } : {}),
        ...(frameTimeMs !== undefined ? { frameTimeMs } : {}),
      };
    },

    getFramingAudit(options = {}) {
      const heroName = options.heroObjectName || defaultHeroName;
      const floorY = options.floorY ?? defaultFloorY;

      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      camera.updateProjectionMatrix?.();

      const hero = heroName ? scene.getObjectByName(heroName) : null;
      if (!hero) {
        return {
          heroFound: false,
          frustumClipped: false,
          cameraInsideHero: false,
          viewportCoveragePercent: 0,
          centerOffsetNdc: [0, 0],
          groundContactDeltaY: 0,
          status: 'WARN_HERO_NOT_FOUND',
        };
      }

      const box = new THREE.Box3().setFromObject(hero);
      if (box.isEmpty()) {
        return {
          heroFound: false,
          frustumClipped: false,
          cameraInsideHero: false,
          viewportCoveragePercent: 0,
          centerOffsetNdc: [0, 0],
          groundContactDeltaY: 0,
          status: 'WARN_HERO_NOT_FOUND',
        };
      }

      const cameraInsideHero = box.containsPoint(camera.position);

      const corners = [
        new THREE.Vector3(box.min.x, box.min.y, box.min.z),
        new THREE.Vector3(box.min.x, box.min.y, box.max.z),
        new THREE.Vector3(box.min.x, box.max.y, box.min.z),
        new THREE.Vector3(box.min.x, box.max.y, box.max.z),
        new THREE.Vector3(box.max.x, box.min.y, box.min.z),
        new THREE.Vector3(box.max.x, box.min.y, box.max.z),
        new THREE.Vector3(box.max.x, box.max.y, box.min.z),
        new THREE.Vector3(box.max.x, box.max.y, box.max.z),
      ];

      let minX = Infinity;
      let maxX = -Infinity;
      let minY = Infinity;
      let maxY = -Infinity;
      let frustumClipped = false;

      for (const c of corners) {
        c.project(camera);
        if (c.x < -1 || c.x > 1 || c.y < -1 || c.y > 1 || c.z < -1 || c.z > 1) {
          frustumClipped = true;
        }
        minX = Math.min(minX, c.x);
        maxX = Math.max(maxX, c.x);
        minY = Math.min(minY, c.y);
        maxY = Math.max(maxY, c.y);
      }

      const clampedMinX = Math.max(-1, Math.min(1, minX));
      const clampedMaxX = Math.max(-1, Math.min(1, maxX));
      const clampedMinY = Math.max(-1, Math.min(1, minY));
      const clampedMaxY = Math.max(-1, Math.min(1, maxY));

      const widthFrac = Math.max(0, (clampedMaxX - clampedMinX) / 2);
      const heightFrac = Math.max(0, (clampedMaxY - clampedMinY) / 2);
      const viewportCoveragePercent = Math.round(widthFrac * heightFrac * 1000) / 10;

      const center = new THREE.Vector3();
      box.getCenter(center);
      center.project(camera);
      const centerOffsetNdc = [round4(center.x), round4(center.y)];

      const groundContactDeltaY = round4(box.min.y - floorY);
      const size = new THREE.Vector3();
      box.getSize(size);

      let status = 'PASS';
      if (cameraInsideHero) {
        status = 'WARN_CAMERA_INSIDE';
      } else if (frustumClipped) {
        status = 'WARN_CLIPPED';
      } else if (viewportCoveragePercent < 12) {
        status = 'WARN_TOO_SMALL';
      } else if (viewportCoveragePercent > 92) {
        status = 'WARN_TOO_CLOSE';
      } else if (groundContactDeltaY > 0.015) {
        status = 'WARN_FLOATING';
      } else if (groundContactDeltaY < -0.02) {
        status = 'WARN_SUNK';
      }

      return {
        heroFound: true,
        frustumClipped,
        cameraInsideHero,
        viewportCoveragePercent,
        centerOffsetNdc,
        groundContactDeltaY,
        boundingBox: {
          min: [round4(box.min.x), round4(box.min.y), round4(box.min.z)],
          max: [round4(box.max.x), round4(box.max.y), round4(box.max.z)],
          size: [round4(size.x), round4(size.y), round4(size.z)],
        },
        status,
      };
    },
  };

  window.__THREE_AUDIT__ = bridge;
  return () => {
    if (window.__THREE_AUDIT__ === bridge) {
      delete window.__THREE_AUDIT__;
    }
  };
}

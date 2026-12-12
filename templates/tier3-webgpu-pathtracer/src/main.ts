import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { WebGLPathTracer } from 'three-gpu-pathtracer';
import { installAuditBridge } from './auditBridge.js';

const OIDN_WEIGHTS_URL = '{{OIDN_WEIGHTS_URL}}';

async function bootstrap() {
  const container = document.getElementById('app')!;

  const renderer = new THREE.WebGLRenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.06;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#171b22');

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.9;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(
    36,
    container.clientWidth / container.clientHeight,
    0.05,
    60
  );
  camera.position.set(1.65, 1.05, 1.95);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 0.34, 0);
  controls.update();

  const keyLight = new THREE.DirectionalLight('#fff2db', 3.2);
  keyLight.position.set(2.8, 3.8, 2.2);
  keyLight.castShadow = true;
  scene.add(keyLight);

  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(16, 16),
    new THREE.MeshStandardMaterial({ color: '#1b2029', roughness: 0.86, metalness: 0.0 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);

  // Strict Tier-3 PBR-only materials (MeshStandardMaterial / MeshPhysicalMaterial; zero TSL)
  const hero = new THREE.Group();
  hero.name = 'HeroSubject';

  const plinth = new THREE.Mesh(
    new RoundedBoxGeometry(0.96, 0.08, 0.66, 4, 0.015),
    new THREE.MeshPhysicalMaterial({ color: '#7d5638', roughness: 0.48, clearcoat: 0.25, ior: 1.5 })
  );
  plinth.position.y = 0.04;
  plinth.castShadow = true;
  plinth.receiveShadow = true;
  hero.add(plinth);

  const glassVessel = new THREE.Mesh(
    new THREE.CylinderGeometry(0.11, 0.09, 0.34, 48),
    new THREE.MeshPhysicalMaterial({
      color: '#f0f9ff',
      roughness: 0.03,
      metalness: 0,
      transmission: 0.96,
      thickness: 0.03,
      ior: 1.5,
    })
  );
  glassVessel.position.set(-0.14, 0.08 + 0.17, 0.02);
  hero.add(glassVessel);

  const waterCore = new THREE.Mesh(
    new THREE.CylinderGeometry(0.096, 0.08, 0.22, 40),
    new THREE.MeshPhysicalMaterial({
      color: '#d4f1f9',
      roughness: 0.02,
      metalness: 0,
      transmission: 0.98,
      thickness: 0.06,
      ior: 1.333,
    })
  );
  waterCore.position.set(-0.14, 0.08 + 0.115, 0.02);
  hero.add(waterCore);

  const brassSphere = new THREE.Mesh(
    new THREE.SphereGeometry(0.11, 48, 32),
    new THREE.MeshPhysicalMaterial({ color: '#d4af37', roughness: 0.22, metalness: 1.0 })
  );
  brassSphere.position.set(0.18, 0.08 + 0.11, -0.02);
  hero.add(brassSphere);

  hero.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(hero);
  hero.position.y -= box.min.y;
  scene.add(hero);

  // Path tracer setup with progressive resolution and optional OIDN weights check
  const pathTracer = new WebGLPathTracer(renderer);
  pathTracer.renderScale = 0.65;
  pathTracer.lowResScale = 0.15;
  pathTracer.tiles.set(2, 2);
  pathTracer.setScene(scene, camera);

  // Opt-in OIDN weights probe (non-blocking, graceful if weights not downloaded)
  if (OIDN_WEIGHTS_URL && OIDN_WEIGHTS_URL !== 'none') {
    fetch(OIDN_WEIGHTS_URL, { method: 'HEAD' }).catch(() => {
      // Optional neural weights unavailable; continue cleanly with native path tracer
    });
  }

  let renderMode: 'raster' | 'pathtrace' = 'pathtrace';

  const setRenderMode = (nextMode: 'raster' | 'pathtrace') => {
    renderMode = nextMode;
    if (renderMode === 'pathtrace') pathTracer.updateCamera();
  };

  window.addEventListener('keydown', (e) => {
    if (e.key === 'p' || e.key === 'P') {
      setRenderMode(renderMode === 'pathtrace' ? 'raster' : 'pathtrace');
    }
  });

  controls.addEventListener('change', () => {
    if (renderMode === 'pathtrace') pathTracer.updateCamera();
  });

  renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());

  const resizeObserver = new ResizeObserver(() => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
    pathTracer.updateCamera();
  });
  resizeObserver.observe(container);

  let rafId = 0;
  let lastFrameTimeMs = 16.6;
  let prevNow = performance.now();

  const renderOnce = () => {
    const now = performance.now();
    lastFrameTimeMs = Math.max(0.1, now - prevNow);
    prevNow = now;
    controls.update();
    if (renderMode === 'pathtrace') {
      pathTracer.renderSample();
    } else {
      renderer.render(scene, camera);
    }
  };

  const animate = () => {
    rafId = requestAnimationFrame(animate);
    renderOnce();
  };
  animate();

  const uninstallAudit = installAuditBridge({
    THREE,
    scene,
    camera,
    renderer,
    controls,
    pathTracer,
    defaultHeroName: 'HeroSubject',
    defaultFloorY: 0,
    setRenderMode,
    forceRender: renderOnce,
    getLastFrameTimeMs: () => lastFrameTimeMs,
  });

  window.addEventListener('beforeunload', () => {
    cancelAnimationFrame(rafId);
    resizeObserver.disconnect();
    uninstallAudit();
    controls.dispose();
    envTex.dispose();
    renderer.dispose();
  });
}

bootstrap().catch((err) => {
  console.error('[Tier 3 PathTracer Bootstrap Error]', err);
});

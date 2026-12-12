import * as THREE from 'three/webgpu';
import {
  color,
  float,
  mix,
  mx_noise_float,
  positionLocal,
  positionWorld,
  smoothstep,
  time,
  uniform,
  vec3,
} from 'three/tsl';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { installAuditBridge } from './auditBridge.js';

async function bootstrap() {
  const container = document.getElementById('app')!;

  const renderer = new THREE.WebGPURenderer({
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(container.clientWidth, container.clientHeight);
  renderer.toneMapping = THREE.AgXToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  container.appendChild(renderer.domElement);

  await renderer.init();

  // WebGPU device-loss recovery guardrail
  const backendDevice = (renderer.backend as any)?.device;
  if (backendDevice?.lost) {
    backendDevice.lost.then((info: { reason?: string; message?: string }) => {
      console.warn('[WebGPU] Device lost:', info.reason, info.message);
    });
  }
  renderer.domElement.addEventListener('webglcontextlost', (e) => e.preventDefault());

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#0f1624');

  const pmrem = new THREE.PMREMGenerator(renderer as any);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.85;
  pmrem.dispose();

  const camera = new THREE.PerspectiveCamera(
    38,
    container.clientWidth / container.clientHeight,
    0.05,
    80
  );
  camera.position.set(1.9, 1.25, 2.35);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.target.set(0, 0.48, 0);
  controls.update();

  const keyLight = new THREE.DirectionalLight('#fff4e4', 2.6);
  keyLight.position.set(3.4, 4.8, 3.0);
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#7dd3fc', 1.4);
  rimLight.position.set(-3.2, 2.6, -2.8);
  scene.add(rimLight);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(14, 64),
    new THREE.MeshStandardNodeMaterial({ color: '#161e2e', roughness: 0.84, metalness: 0.08 })
  );
  floor.rotation.x = -Math.PI / 2;
  scene.add(floor);

  // TSL procedural physical sculpture (works on both native WebGPU and WebGL2 node fallback)
  const hero = new THREE.Group();
  hero.name = 'HeroSubject';

  const uSpeed = uniform(0.65);
  const noiseField = mx_noise_float(positionWorld.mul(2.4).add(vec3(0, time.mul(uSpeed), 0)));

  const tslMat = new THREE.MeshPhysicalNodeMaterial({
    roughness: 0.24,
    metalness: 0.35,
    clearcoat: 0.9,
    clearcoatRoughness: 0.08,
    ior: 1.5,
  });
  tslMat.colorNode = mix(color('#1d4ed8'), color('#38bdf8'), smoothstep(-0.35, 0.45, noiseField));
  tslMat.roughnessNode = mix(float(0.12), float(0.45), noiseField.mul(0.5).add(0.5));
  tslMat.positionNode = positionLocal.add(
    positionLocal.normalize().mul(noiseField.mul(0.035))
  );

  const sculpture = new THREE.Mesh(new THREE.TorusKnotGeometry(0.36, 0.11, 180, 32), tslMat);
  sculpture.position.y = 0.56;
  hero.add(sculpture);

  const pedestal = new THREE.Mesh(
    new THREE.CylinderGeometry(0.42, 0.48, 0.1, 48),
    new THREE.MeshPhysicalNodeMaterial({ color: '#1e293b', roughness: 0.42, metalness: 0.65 })
  );
  pedestal.position.y = 0.05;
  hero.add(pedestal);

  hero.updateMatrixWorld(true);
  const heroBox = new THREE.Box3().setFromObject(hero);
  hero.position.y -= heroBox.min.y;
  scene.add(hero);

  const resizeObserver = new ResizeObserver(() => {
    const w = Math.max(1, container.clientWidth);
    const h = Math.max(1, container.clientHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  });
  resizeObserver.observe(container);

  let lastFrameTimeMs = 16.6;
  let prevNow = performance.now();

  const renderFrame = () => {
    const now = performance.now();
    lastFrameTimeMs = Math.max(0.1, now - prevNow);
    prevNow = now;
    controls.update();
    renderer.render(scene, camera);
  };

  renderer.setAnimationLoop(renderFrame);

  const uninstallAudit = installAuditBridge({
    THREE,
    scene,
    camera,
    renderer,
    controls,
    defaultHeroName: 'HeroSubject',
    defaultFloorY: 0,
    forceRender: renderFrame,
    getLastFrameTimeMs: () => lastFrameTimeMs,
  });

  window.addEventListener('beforeunload', () => {
    renderer.setAnimationLoop(null);
    resizeObserver.disconnect();
    uninstallAudit();
    controls.dispose();
    envTex.dispose();
    renderer.dispose();
  });
}

bootstrap().catch((err) => {
  console.error('[Tier 2 WebGPU Bootstrap Error]', err);
});

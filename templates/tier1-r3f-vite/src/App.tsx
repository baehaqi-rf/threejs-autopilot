import { Suspense } from 'react';
import { Canvas } from '@react-three/fiber';
import * as THREE from 'three';
import { StudioScene } from './components/StudioScene';
import { WebGLErrorBoundary } from './components/WebGLErrorBoundary';

export default function App() {
  return (
    <WebGLErrorBoundary>
      <div style={{ position: 'relative', width: '100vw', height: '100vh', background: '#141923' }}>
        <Canvas
          shadows="percentage"
          dpr={[1, 2]}
          camera={{ position: [1.9, 1.2, 2.4], fov: 36, near: 0.05, far: 80 }}
          gl={{
            antialias: true,
            powerPreference: 'high-performance',
            toneMapping: THREE.AgXToneMapping,
            toneMappingExposure: 1.05,
            outputColorSpace: THREE.SRGBColorSpace,
          }}
        >
          <color attach="background" args={['#141923']} />
          <Suspense fallback={null}>
            <StudioScene />
          </Suspense>
        </Canvas>
      </div>
    </WebGLErrorBoundary>
  );
}

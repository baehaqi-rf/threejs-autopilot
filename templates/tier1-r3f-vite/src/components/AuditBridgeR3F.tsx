import { useEffect, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { installAuditBridge } from '../auditBridge.js';

interface Props {
  heroObjectName?: string;
  floorY?: number;
  controlsRef?: React.RefObject<any>;
}

export function AuditBridgeR3F({
  heroObjectName = 'HeroSubject',
  floorY = 0,
  controlsRef,
}: Props) {
  const { scene, camera, gl, invalidate } = useThree();
  const lastFrameMsRef = useRef(16.6);

  useFrame((_state, delta) => {
    lastFrameMsRef.current = Math.max(0.1, delta * 1000);
  });

  useEffect(() => {
    return installAuditBridge({
      THREE,
      scene,
      camera,
      renderer: gl,
      controls: controlsRef?.current,
      defaultHeroName: heroObjectName,
      defaultFloorY: floorY,
      forceRender: () => {
        invalidate();
        gl.render(scene, camera);
      },
      getLastFrameTimeMs: () => lastFrameMsRef.current,
    });
  }, [scene, camera, gl, invalidate, heroObjectName, floorY, controlsRef]);

  return null;
}

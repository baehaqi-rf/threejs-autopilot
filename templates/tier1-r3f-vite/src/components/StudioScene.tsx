import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { ContactShadows, Environment, Lightformer, OrbitControls, RoundedBox } from '@react-three/drei';
import { AuditBridgeR3F } from './AuditBridgeR3F';

export function StudioScene() {
  const controlsRef = useRef<any>(null);
  const { gl } = useThree();

  useEffect(() => {
    const canvas = gl.domElement;
    const onLost = (e: Event) => e.preventDefault();
    canvas.addEventListener('webglcontextlost', onLost);
    return () => canvas.removeEventListener('webglcontextlost', onLost);
  }, [gl]);

  return (
    <>
      <Environment resolution={256} frames={1} environmentIntensity={0.85}>
        <Lightformer form="rect" intensity={2.6} position={[0, 5, 2]} rotation={[Math.PI / 2.2, 0, 0]} scale={[6, 3, 1]} color="#fff7ed" />
        <Lightformer form="rect" intensity={1.5} position={[-5, 2, -2]} rotation={[0, Math.PI / 2, 0]} scale={[5, 3, 1]} color="#dbeafe" />
        <Lightformer form="ring" intensity={1.2} position={[4, 1.8, -3]} scale={2.5} color="#fde68a" />
      </Environment>

      <directionalLight
        position={[3.2, 4.6, 3.0]}
        intensity={2.4}
        color="#fff5e6"
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0003}
        shadow-normalBias={0.02}
      />
      <directionalLight position={[-3.0, 2.5, -2.5]} intensity={1.1} color="#c5e0ff" />

      {/* Grounded HeroSubject resting flush at y = 0 */}
      <group name="HeroSubject" position={[0, 0, 0]}>
        <RoundedBox args={[0.92, 0.08, 0.68]} radius={0.02} smoothness={4} position={[0, 0.04, 0]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#1f2530" roughness={0.48} metalness={0.12} clearcoat={0.3} ior={1.48} />
        </RoundedBox>
        <RoundedBox args={[0.82, 0.56, 0.54]} radius={0.045} smoothness={5} position={[0, 0.36, 0]} castShadow receiveShadow>
          <meshPhysicalMaterial color="#2a3242" roughness={0.38} metalness={0.22} clearcoat={0.45} clearcoatRoughness={0.2} ior={1.48} />
        </RoundedBox>
        <mesh position={[0, 0.36, 0.275]} castShadow>
          <torusGeometry args={[0.17, 0.024, 24, 64]} />
          <meshPhysicalMaterial color="#dce3ec" roughness={0.26} metalness={1.0} anisotropy={0.35} />
        </mesh>
        <mesh position={[0, 0.36, 0.26]} scale={[1, 1, 0.42]}>
          <sphereGeometry args={[0.14, 48, 32]} />
          <meshPhysicalMaterial color="#e6f5ff" roughness={0.04} metalness={0} transmission={0.94} thickness={0.08} ior={1.5} />
        </mesh>
      </group>

      <ContactShadows position={[0, 0.001, 0]} opacity={0.48} scale={7} blur={2.2} far={2.4} resolution={512} frames={1} />

      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0, 0]} receiveShadow>
        <circleGeometry args={[14, 64]} />
        <meshStandardMaterial color="#1c2330" roughness={0.86} metalness={0.04} />
      </mesh>

      <OrbitControls ref={controlsRef} makeDefault enableDamping dampingFactor={0.06} target={[0, 0.36, 0]} maxPolarAngle={Math.PI * 0.49} />
      <AuditBridgeR3F heroObjectName="HeroSubject" floorY={0} controlsRef={controlsRef} />
    </>
  );
}

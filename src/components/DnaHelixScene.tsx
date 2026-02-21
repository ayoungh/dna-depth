"use client";

import { useMemo, useRef } from "react";
import { Canvas, useFrame } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";

type Segment = {
  start: THREE.Vector3;
  end: THREE.Vector3;
  color: string;
  radius: number;
};

type Node = {
  position: THREE.Vector3;
  color: string;
};

function CylinderBetween({
  start,
  end,
  color,
  radius
}: {
  start: THREE.Vector3;
  end: THREE.Vector3;
  color: string;
  radius: number;
}) {
  const data = useMemo(() => {
    const direction = new THREE.Vector3().subVectors(end, start);
    const length = direction.length();
    const midpoint = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const quat = new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0, 1, 0),
      direction.clone().normalize()
    );

    return {
      midpoint,
      length,
      quaternion: [quat.x, quat.y, quat.z, quat.w] as [
        number,
        number,
        number,
        number
      ]
    };
  }, [start, end]);

  return (
    <mesh position={data.midpoint} quaternion={data.quaternion}>
      <cylinderGeometry args={[radius, radius, data.length, 10]} />
      <meshStandardMaterial color={color} emissive={color} emissiveIntensity={0.2} />
    </mesh>
  );
}

function HelixModel() {
  const groupRef = useRef<THREE.Group>(null);
  const pulseRef = useRef<THREE.Group>(null);

  const { leftNodes, rightNodes, basePairSegments, backboneSegments } = useMemo(() => {
    const pairs = 48;
    const radius = 1.45;
    const rise = 0.34;
    const bpPerTurn = 10.5;
    const left: Node[] = [];
    const right: Node[] = [];
    const pairSegments: Segment[] = [];
    const backbones: Segment[] = [];
    const baseColors = [
      { left: "#6de2ff", right: "#ffa96e" },
      { left: "#90f7c7", right: "#ff88bb" },
      { left: "#7dd8ff", right: "#ffc177" },
      { left: "#7ff2d0", right: "#ff93a8" }
    ];

    for (let i = 0; i < pairs; i += 1) {
      const angle = i * ((Math.PI * 2) / bpPerTurn);
      const y = (i - pairs / 2) * rise;
      const leftPos = new THREE.Vector3(
        Math.cos(angle) * radius,
        y,
        Math.sin(angle) * radius
      );
      const rightPos = new THREE.Vector3(
        Math.cos(angle + Math.PI) * radius,
        y,
        Math.sin(angle + Math.PI) * radius
      );
      const palette = baseColors[i % baseColors.length];

      left.push({ position: leftPos, color: palette.left });
      right.push({ position: rightPos, color: palette.right });
      pairSegments.push({
        start: leftPos,
        end: rightPos,
        color: "#d9ecff",
        radius: 0.03
      });
    }

    for (let i = 0; i < pairs - 1; i += 1) {
      backbones.push({
        start: left[i].position,
        end: left[i + 1].position,
        color: "#74dfff",
        radius: 0.045
      });
      backbones.push({
        start: right[i].position,
        end: right[i + 1].position,
        color: "#86ffd5",
        radius: 0.045
      });
    }

    return {
      leftNodes: left,
      rightNodes: right,
      basePairSegments: pairSegments,
      backboneSegments: backbones
    };
  }, []);

  useFrame(({ clock }) => {
    const elapsed = clock.getElapsedTime();
    if (groupRef.current) {
      groupRef.current.rotation.y = elapsed * 0.22;
      groupRef.current.rotation.x = Math.sin(elapsed * 0.22) * 0.08;
    }
    if (pulseRef.current) {
      pulseRef.current.position.y = ((elapsed * 1.8) % 8) - 4;
    }
  });

  return (
    <group ref={groupRef}>
      {backboneSegments.map((segment, index) => (
        <CylinderBetween
          key={`backbone-${index}`}
          start={segment.start}
          end={segment.end}
          color={segment.color}
          radius={segment.radius}
        />
      ))}

      {basePairSegments.map((segment, index) => (
        <CylinderBetween
          key={`pair-${index}`}
          start={segment.start}
          end={segment.end}
          color={segment.color}
          radius={segment.radius}
        />
      ))}

      {leftNodes.map((node, index) => (
        <mesh key={`left-node-${index}`} position={node.position}>
          <sphereGeometry args={[0.085, 16, 16]} />
          <meshStandardMaterial
            color={node.color}
            emissive={node.color}
            emissiveIntensity={0.45}
            roughness={0.2}
            metalness={0.5}
          />
        </mesh>
      ))}

      {rightNodes.map((node, index) => (
        <mesh key={`right-node-${index}`} position={node.position}>
          <sphereGeometry args={[0.085, 16, 16]} />
          <meshStandardMaterial
            color={node.color}
            emissive={node.color}
            emissiveIntensity={0.45}
            roughness={0.2}
            metalness={0.5}
          />
        </mesh>
      ))}

      <group ref={pulseRef} position={[0, -4, 0]}>
        <mesh>
          <torusGeometry args={[1.72, 0.04, 12, 48]} />
          <meshBasicMaterial color="#7ee4ff" transparent opacity={0.85} />
        </mesh>
      </group>
    </group>
  );
}

export default function DnaHelixScene() {
  return (
    <Canvas
      camera={{ position: [0, 0.35, 7.8], fov: 36 }}
      dpr={[1, 2]}
      gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
    >
      <color attach="background" args={["#020712"]} />
      <fog attach="fog" args={["#020712", 7, 14]} />
      <ambientLight intensity={0.6} />
      <directionalLight position={[3, 4, 5]} intensity={1} color="#b8ebff" />
      <pointLight position={[-4, -2, 3]} intensity={0.65} color="#85ffd0" />
      <HelixModel />
      <OrbitControls
        enablePan={false}
        minDistance={5.6}
        maxDistance={11}
        maxPolarAngle={Math.PI * 0.7}
        minPolarAngle={Math.PI * 0.3}
      />
    </Canvas>
  );
}

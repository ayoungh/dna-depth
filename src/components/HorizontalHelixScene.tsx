"use client";

import { useMemo, useRef, useState, useCallback } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { EffectComposer, Bloom } from "@react-three/postprocessing";
import * as THREE from "three";

// ─── Constants ────────────────────────────────────────────────────────────────
const PAIRS = 160;
const RISE = 0.18;
const RADIUS = 1.3;
const BP_PER_TURN = 10.5;
const TOTAL_WIDTH = PAIRS * RISE;

// ─── Types ────────────────────────────────────────────────────────────────────
export type RiskLevel = "high" | "moderate" | "low" | "none";

export type VariantBin = {
  index: number;
  riskLevel: RiskLevel;
  count: number;
  chromosome: string;
};

const RISK_COLORS: Record<RiskLevel, string> = {
  high: "#ff2040",
  moderate: "#ffaa00",
  low: "#00ffaa",
  none: "#40d0ff",
};
const RISK_EMISSIVE: Record<RiskLevel, number> = {
  high: 2.5, moderate: 1.8, low: 1.4, none: 0.2,
};

type HoverInfo = { binIndex: number; clientX: number; clientY: number };

// ─── Geometry helpers ─────────────────────────────────────────────────────────
function buildHelixPositions() {
  const left: THREE.Vector3[] = [];
  const right: THREE.Vector3[] = [];
  for (let i = 0; i < PAIRS; i++) {
    const x = (i - PAIRS / 2) * RISE;
    const angle = i * (Math.PI * 2 / BP_PER_TURN);
    left.push(new THREE.Vector3(x, Math.cos(angle) * RADIUS, Math.sin(angle) * RADIUS));
    right.push(new THREE.Vector3(x, Math.cos(angle + Math.PI) * RADIUS, Math.sin(angle + Math.PI) * RADIUS));
  }
  return { left, right };
}

// ─── Smooth TubeGeometry Backbone ─────────────────────────────────────────────
function BackboneStrand({ positions, color }: { positions: THREE.Vector3[]; color: string }) {
  const { geometry } = useMemo(() => {
    const curve = new THREE.CatmullRomCurve3(positions);
    const geometry = new THREE.TubeGeometry(curve, PAIRS * 2, 0.044, 9, false);
    return { geometry };
  }, [positions]);

  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial
        color={color}
        emissive={color}
        emissiveIntensity={0.55}
        roughness={0.15}
        metalness={0.8}
      />
    </mesh>
  );
}

// ─── Base pair connector (thin glowing rung) ──────────────────────────────────
function BasePair({
  start, end, color, opacity,
}: {
  start: THREE.Vector3; end: THREE.Vector3;
  color: string; opacity: number;
}) {
  const data = useMemo(() => {
    const dir = new THREE.Vector3().subVectors(end, start);
    const length = dir.length();
    const mid = new THREE.Vector3().addVectors(start, end).multiplyScalar(0.5);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
    return { mid, length, q: [q.x, q.y, q.z, q.w] as [number, number, number, number] };
  }, [start, end]);

  return (
    <mesh position={data.mid} quaternion={data.q}>
      <cylinderGeometry args={[0.022, 0.022, data.length, 6]} />
      <meshStandardMaterial
        color={color} emissive={color}
        emissiveIntensity={0.8} roughness={0.3} metalness={0.5}
        transparent opacity={opacity}
      />
    </mesh>
  );
}

// ─── Glowing helix node ───────────────────────────────────────────────────────
function HelixNode({
  position, color, size, emissive,
  binIndex, hasBin, onHover, onClick,
}: {
  position: THREE.Vector3; color: string; size: number; emissive: number;
  binIndex: number; hasBin: boolean;
  onHover: (info: HoverInfo | null) => void;
  onClick: (i: number) => void;
}) {
  return (
    <mesh
      position={position}
      onPointerEnter={hasBin ? (e) => { e.stopPropagation(); onHover({ binIndex, clientX: e.nativeEvent.clientX, clientY: e.nativeEvent.clientY }); } : undefined}
      onPointerLeave={hasBin ? () => onHover(null) : undefined}
      onClick={hasBin ? (e) => { e.stopPropagation(); onClick(binIndex); } : undefined}
    >
      <sphereGeometry args={[size, 14, 14]} />
      <meshStandardMaterial
        color={color} emissive={color}
        emissiveIntensity={emissive} roughness={0.1} metalness={0.6}
      />
    </mesh>
  );
}

// ─── Pulsing risk ring around variant nodes ───────────────────────────────────
function VariantRing({ position, riskLevel, delay }: { position: THREE.Vector3; riskLevel: RiskLevel; delay: number }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const color = RISK_COLORS[riskLevel];
  useFrame(({ clock }) => {
    if (!meshRef.current) return;
    const t = clock.getElapsedTime() + delay;
    const pulse = 1 + Math.sin(t * 2.4) * 0.3;
    meshRef.current.scale.setScalar(pulse);
    (meshRef.current.material as THREE.MeshBasicMaterial).opacity = 0.25 + Math.abs(Math.sin(t * 2.4)) * 0.5;
  });
  return (
    <mesh ref={meshRef} position={position}>
      <torusGeometry args={[0.24, 0.016, 8, 40]} />
      <meshBasicMaterial color={color} transparent opacity={0.5} />
    </mesh>
  );
}

// ─── Background particle field ────────────────────────────────────────────────
function ParticleField() {
  const count = 400;
  const ref = useRef<THREE.Points>(null);
  const positions = useMemo(() => {
    const arr = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      arr[i * 3]     = (Math.random() - 0.5) * TOTAL_WIDTH * 1.3;
      arr[i * 3 + 1] = (Math.random() - 0.5) * 7;
      arr[i * 3 + 2] = (Math.random() - 0.5) * 7;
    }
    return arr;
  }, []);

  useFrame(({ clock }) => {
    if (!ref.current) return;
    ref.current.rotation.y = clock.getElapsedTime() * 0.018;
    ref.current.rotation.z = Math.sin(clock.getElapsedTime() * 0.06) * 0.04;
  });

  return (
    <points ref={ref}>
      <bufferGeometry>
        <bufferAttribute attach="attributes-position" array={positions} count={count} itemSize={3} />
      </bufferGeometry>
      <pointsMaterial size={0.028} color="#4cd8ff" transparent opacity={0.45} sizeAttenuation />
    </points>
  );
}

// ─── Animated scan light ──────────────────────────────────────────────────────
function ScanLight() {
  const ref = useRef<THREE.PointLight>(null);
  useFrame(({ clock }) => {
    if (!ref.current) return;
    const t = clock.getElapsedTime() * 0.35;
    ref.current.position.set(Math.sin(t) * (TOTAL_WIDTH * 0.42), Math.cos(t * 0.7) * 0.6, 2.8);
  });
  return <pointLight ref={ref} color="#80d8ff" intensity={6} distance={8} decay={2} />;
}

// ─── Camera controller with gentle breathing ──────────────────────────────────
function CameraController({ scrollX }: { scrollX: number }) {
  const { camera } = useThree();
  const targetRef = useRef(0);
  targetRef.current = scrollX;
  useFrame(({ clock }) => {
    const t = clock.getElapsedTime();
    camera.position.x += (targetRef.current - camera.position.x) * 0.07;
    camera.position.y = Math.sin(t * 0.17) * 0.14;
    camera.position.z = 7.8 + Math.sin(t * 0.13) * 0.35;
    camera.lookAt(camera.position.x, 0, 0);
  });
  return null;
}

// ─── Main Helix Content ───────────────────────────────────────────────────────
function HelixContent({
  bins, onBinHover, onBinClick,
}: {
  bins: VariantBin[];
  onBinHover: (info: HoverInfo | null) => void;
  onBinClick: (i: number) => void;
}) {
  const groupRef = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (groupRef.current) groupRef.current.rotation.x = clock.getElapsedTime() * 0.14;
  });

  const { left, right } = useMemo(buildHelixPositions, []);

  const basePairs = useMemo(() =>
    left.map((l, i) => ({ start: l, end: right[i] })),
    [left, right]
  );

  const binMap = useMemo(() => {
    const m = new Map<number, VariantBin>();
    bins.forEach(b => m.set(b.index, b));
    return m;
  }, [bins]);

  return (
    <group ref={groupRef}>
      {/* Smooth tube backbones */}
      <BackboneStrand positions={left} color="#3ab8ff" />
      <BackboneStrand positions={right} color="#30ffc0" />

      {/* Base-pair rungs */}
      {basePairs.map((bp, i) => {
        const bin = binMap.get(i);
        return (
          <BasePair
            key={`bp${i}`}
            start={bp.start}
            end={bp.end}
            color={bin ? RISK_COLORS[bin.riskLevel] : "#a0d8f0"}
            opacity={bin ? 0.95 : 0.28}
          />
        );
      })}

      {/* Left-strand nodes */}
      {left.map((pos, i) => {
        const bin = binMap.get(i);
        return (
          <HelixNode
            key={`ln${i}`}
            position={pos}
            color={bin ? RISK_COLORS[bin.riskLevel] : "#3ab8ff"}
            size={bin ? 0.112 : 0.058}
            emissive={bin ? RISK_EMISSIVE[bin.riskLevel] : 0.18}
            binIndex={i}
            hasBin={!!bin}
            onHover={onBinHover}
            onClick={onBinClick}
          />
        );
      })}

      {/* Right-strand nodes */}
      {right.map((pos, i) => {
        const bin = binMap.get(i);
        return (
          <HelixNode
            key={`rn${i}`}
            position={pos}
            color={bin ? RISK_COLORS[bin.riskLevel] : "#30ffc0"}
            size={bin ? 0.1 : 0.058}
            emissive={bin ? RISK_EMISSIVE[bin.riskLevel] * 0.75 : 0.14}
            binIndex={i}
            hasBin={false}
            onHover={onBinHover}
            onClick={onBinClick}
          />
        );
      })}

      {/* Pulsing rings on variant nodes */}
      {bins.map((bin, i) => (
        <VariantRing
          key={`ring${bin.index}`}
          position={left[bin.index]}
          riskLevel={bin.riskLevel}
          delay={i * 0.4}
        />
      ))}
    </group>
  );
}

// ─── Exported Scene ───────────────────────────────────────────────────────────
export default function HorizontalHelixScene({
  bins = [],
  onBinClick,
}: {
  bins?: VariantBin[];
  onBinClick?: (binIndex: number) => void;
}) {
  const [scrollX, setScrollX] = useState(0);
  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const maxScroll = (PAIRS / 2 - 10) * RISE;

  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    setScrollX(prev => Math.max(-maxScroll, Math.min(maxScroll, prev + (e.deltaX + e.deltaY) * 0.014)));
  }, [maxScroll]);

  const hoveredBin = hoverInfo ? bins.find(b => b.index === hoverInfo.binIndex) : null;

  return (
    <div style={{ position: "relative", width: "100%", height: "100%" }} onWheel={handleWheel}>
      <Canvas
        camera={{ position: [0, 0, 7.8], fov: 40 }}
        dpr={[1, 2]}
        gl={{ antialias: true, powerPreference: "high-performance" }}
      >
        <color attach="background" args={["#010912"]} />
        <fog attach="fog" args={["#010912", 11, 22]} />

        {/* Ambient scene lighting */}
        <ambientLight intensity={0.25} />
        <directionalLight position={[0, 8, 6]} intensity={0.9} color="#c0e8ff" />
        <pointLight position={[-8, 0, 3]} intensity={1.2} color="#3ab8ff" distance={18} decay={2} />
        <pointLight position={[8, 0, 3]} intensity={1.0} color="#30ffc0" distance={18} decay={2} />

        <CameraController scrollX={scrollX} />
        <ScanLight />
        <ParticleField />
        <HelixContent bins={bins} onBinHover={setHoverInfo} onBinClick={onBinClick ?? (() => {})} />

        {/* Bloom post-processing */}
        <EffectComposer>
          <Bloom
            luminanceThreshold={0.05}
            luminanceSmoothing={0.85}
            intensity={1.8}
            mipmapBlur
          />
        </EffectComposer>
      </Canvas>

      {/* Hover tooltip */}
      {hoverInfo && hoveredBin && (
        <div className="helix-tooltip" style={{ left: hoverInfo.clientX + 14, top: hoverInfo.clientY - 72 }}>
          <div className="tooltip-chr">CHR {hoveredBin.chromosome}</div>
          <div className={`risk-pill risk-pill-${hoveredBin.riskLevel}`} style={{ marginBottom: "0.3rem" }}>
            {hoveredBin.riskLevel.toUpperCase()}
          </div>
          <div className="tooltip-count">{hoveredBin.count} VARIANT{hoveredBin.count !== 1 ? "S" : ""}</div>
        </div>
      )}
      <div className="helix-axis-label">GENOMIC AXIS // SCROLL TO TRAVERSE</div>
      <div className="helix-scroll-hint">← SCROLL TO EXPLORE →</div>
      <div className="helix-overlay" />
    </div>
  );
}

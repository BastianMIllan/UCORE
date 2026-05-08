// Real-deal 3D die using three.js. The cube tumbles on roll, decays its angular velocity,
// and lerps in the last leg of the animation to a quaternion that puts the resolved face
// up. The roll is fully deterministic — given a target value, the die ALWAYS lands on it.
// No physics simulation; we don't need it for a die-on-table feel and avoiding a physics
// engine keeps the bundle small.

import { useEffect, useRef } from "react";
import * as THREE from "three";

export type DiceProps = {
  /// The face value the die should land on (1..6). When this changes while `rolling=true`
  /// the die tumbles for ROLL_DURATION_MS then settles oriented to show this face up.
  value: number;
  /// Set to true to start the roll. Setting back to false while in the air is allowed but
  /// the die will continue its current settle animation; pulse a new (false → true) to roll
  /// again.
  rolling: boolean;
  /// Called once the settle animation completes. Useful for chaining UI ("show result").
  onSettled?: () => void;
  /// Side affects color: creator gets gold, opponent gets cooler steel. Pure cosmetics.
  side?: "creator" | "opponent";
  /// Pixel size of the canvas. The die fills ~70% of the canvas at rest.
  size?: number;
};

const ROLL_DURATION_MS = 1700;
const SETTLE_PHASE_FRACTION = 0.32; // last 32% of the roll lerps to the target orientation

// Face value → Euler rotation that places that face on +Z (toward camera, since the camera
// looks down -Z onto the cube). Material order on the BoxGeometry is [+X=1, -X=6, +Y=2,
// -Y=5, +Z=3, -Z=4], so we rotate whichever axis the value lives on around so it points +Z.
//
// Right-hand rule (three.js conventions, looking down each positive axis from the positive end):
//   rotX(+90°) sends +Y → +Z and -Y → -Z
//   rotX(-90°) sends +Y → -Z and -Y → +Z
//   rotY(+90°) sends +X → -Z and -X → +Z
//   rotY(-90°) sends +X → +Z and -X → -Z
//
// Earlier this map had the X rotations inverted for values 2 and 5, so rolling a 5
// would show a 2 on the front face (and vice-versa). Fixed below.
const FACE_ORIENTATIONS: Record<number, [number, number, number]> = {
  1: [0, -Math.PI / 2, 0], // +X face → +Z (rotY -90°)
  2: [Math.PI / 2, 0, 0],  // +Y face → +Z (rotX +90°)
  3: [0, 0, 0],             // +Z face → +Z (already facing camera)
  4: [Math.PI, 0, 0],       // -Z face → +Z (180° flip around X)
  5: [-Math.PI / 2, 0, 0], // -Y face → +Z (rotX -90°)
  6: [0, Math.PI / 2, 0],  // -X face → +Z (rotY +90°)
};

function quaternionForFace(value: number): THREE.Quaternion {
  const e = FACE_ORIENTATIONS[value] ?? FACE_ORIENTATIONS[1];
  const q = new THREE.Quaternion();
  q.setFromEuler(new THREE.Euler(e[0], e[1], e[2], "XYZ"));
  return q;
}

// Build a canvas texture for a single die face: numbered, gradient-filled, with rounded
// edge highlight. Two color schemes — gold (player) and steel (opponent) — for visual
// differentiation across the table.
function makeFaceTexture(value: number, scheme: "gold" | "steel"): THREE.CanvasTexture {
  const SIZE = 320;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const ctx = canvas.getContext("2d")!;

  // Background gradient — diagonal so each face catches the light differently.
  const bg = ctx.createLinearGradient(0, 0, SIZE, SIZE);
  if (scheme === "gold") {
    bg.addColorStop(0, "#ffe27a");
    bg.addColorStop(0.55, "#f3b72f");
    bg.addColorStop(1, "#a8780f");
  } else {
    bg.addColorStop(0, "#dfe4ea");
    bg.addColorStop(0.55, "#9aa3ae");
    bg.addColorStop(1, "#5b6573");
  }
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, SIZE, SIZE);

  // Inner panel — recessed look
  const inset = 22;
  const r = 36;
  ctx.beginPath();
  ctx.roundRect(inset, inset, SIZE - inset * 2, SIZE - inset * 2, r);
  const inner = ctx.createLinearGradient(inset, inset, SIZE - inset, SIZE - inset);
  if (scheme === "gold") {
    inner.addColorStop(0, "#fff0a8");
    inner.addColorStop(1, "#d8a020");
  } else {
    inner.addColorStop(0, "#f0f3f7");
    inner.addColorStop(1, "#7c8694");
  }
  ctx.fillStyle = inner;
  ctx.fill();
  ctx.strokeStyle = "rgba(0, 0, 0, 0.32)";
  ctx.lineWidth = 4;
  ctx.stroke();

  // Number
  ctx.fillStyle = scheme === "gold" ? "#1a1505" : "#0c1118";
  ctx.font = "900 200px 'Inter', ui-sans-serif, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(String(value), SIZE / 2, SIZE / 2 + 12);

  // Subtle underline for 6 and 9 disambiguation (we only have 1-6 but kept for safety).
  if (value === 6 || value === 9) {
    ctx.strokeStyle = scheme === "gold" ? "#1a1505" : "#0c1118";
    ctx.lineWidth = 8;
    ctx.beginPath();
    ctx.moveTo(SIZE / 2 - 32, SIZE / 2 + 70);
    ctx.lineTo(SIZE / 2 + 32, SIZE / 2 + 70);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// Faces in BoxGeometry material order: +X, -X, +Y, -Y, +Z, -Z. We map values such that
// opposite faces sum to 7 (like a real die): 1↔6, 2↔5, 3↔4.
const FACE_VALUES: number[] = [1, 6, 2, 5, 3, 4];

function buildDie(scheme: "gold" | "steel"): THREE.Mesh {
  const geo = new THREE.BoxGeometry(1, 1, 1, 1, 1, 1);
  // Bevel illusion via segment count is overkill — instead we just keep a tight cube and
  // rely on lighting + texture for the polished look. This stays cheap on GPU.
  const materials = FACE_VALUES.map(
    (v) =>
      new THREE.MeshStandardMaterial({
        map: makeFaceTexture(v, scheme),
        roughness: 0.32,
        metalness: 0.45,
        envMapIntensity: 0.6,
      }),
  );
  const mesh = new THREE.Mesh(geo, materials);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

// Smoothstep easing — accelerate, hold, decelerate. Good for the settle leg.
function smoothstep(t: number): number {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
}

export function Dice3D({ value, rolling, onSettled, side = "creator", size = 140 }: DiceProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const stateRef = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    die?: THREE.Mesh;
    rafId?: number;
    rollStartTime?: number;
    targetQuat?: THREE.Quaternion;
    startQuat?: THREE.Quaternion;
    angularVel?: THREE.Vector3; // radians/sec applied during the tumble phase
    isRolling?: boolean;
    onSettledCb?: () => void;
  }>({});

  // Mount/unmount the three.js scene once per component lifetime.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const scene = new THREE.Scene();
    scene.background = null;

    // Camera tuned tight so the cube fills ~80% of the canvas at rest. Wider FOV makes the
    // perspective feel chunkier (helps the die read as 3D at small canvas sizes).
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0.4, 2.6);
    camera.lookAt(0, 0, 0);

    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(size, size, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.width = `${size}px`;
    renderer.domElement.style.height = `${size}px`;
    renderer.domElement.style.display = "block";

    // Lighting: a key light from upper front-right, a soft fill, and a warm back-rim.
    const ambient = new THREE.AmbientLight(0xffffff, 0.55);
    scene.add(ambient);
    const key = new THREE.DirectionalLight(0xffffff, 1.4);
    key.position.set(2.5, 3.5, 2.5);
    scene.add(key);
    const rim = new THREE.DirectionalLight(side === "creator" ? 0xffd95a : 0x9ab4ff, 0.55);
    rim.position.set(-2, 0.5, -2);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.35);
    fill.position.set(-1.5, -1, 1.5);
    scene.add(fill);

    const die = buildDie(side === "creator" ? "gold" : "steel");
    scene.add(die);

    stateRef.current.scene = scene;
    stateRef.current.camera = camera;
    stateRef.current.renderer = renderer;
    stateRef.current.die = die;
    stateRef.current.angularVel = new THREE.Vector3(0, 0, 0);

    // Initial pose: face 1 up, slight tilt for showing 3 visible faces (the "presentation" angle).
    die.quaternion.copy(quaternionForFace(1));
    die.rotateY(Math.PI / 7);
    die.rotateX(Math.PI / 9);

    const animate = () => {
      const st = stateRef.current;
      if (!st.die || !st.renderer || !st.scene || !st.camera) return;

      if (st.isRolling && st.rollStartTime !== undefined && st.targetQuat && st.startQuat && st.angularVel) {
        const elapsed = performance.now() - st.rollStartTime;
        const t = Math.min(1, elapsed / ROLL_DURATION_MS);

        if (t < 1 - SETTLE_PHASE_FRACTION) {
          // Tumble phase — apply angular velocity, decay over time so it slows naturally.
          const dt = 1 / 60;
          const decay = Math.pow(0.985, elapsed / 16); // gentle decay per frame
          st.die.rotateX(st.angularVel.x * dt * decay);
          st.die.rotateY(st.angularVel.y * dt * decay);
          st.die.rotateZ(st.angularVel.z * dt * decay);
        } else {
          // Settle phase — slerp from current quaternion to target. We snapshot the start
          // quaternion at the moment we entered settle so the lerp stays smooth.
          const settleT = (t - (1 - SETTLE_PHASE_FRACTION)) / SETTLE_PHASE_FRACTION;
          if (st.startQuat.equals(new THREE.Quaternion()) || !st.die.userData.settleSnap) {
            st.die.userData.settleSnap = st.die.quaternion.clone();
          }
          const eased = smoothstep(settleT);
          // Target: rolled face dead-on toward camera + a tiny isometric-style tilt so the
          // cube reads as a 3D object instead of a flat square. Tilt small enough that the
          // number stays large and centered.
          const presentationTilt = new THREE.Quaternion();
          presentationTilt.setFromEuler(new THREE.Euler(-0.16, 0.22, 0));
          const finalTarget = presentationTilt.clone().multiply(st.targetQuat);
          st.die.quaternion.copy(st.die.userData.settleSnap).slerp(finalTarget, eased);
        }

        if (t >= 1) {
          st.isRolling = false;
          st.die.userData.settleSnap = null;
          if (st.onSettledCb) {
            const cb = st.onSettledCb;
            st.onSettledCb = undefined;
            // Defer to next tick so the final frame renders before the consumer transitions UI.
            setTimeout(cb, 0);
          }
        }
      }

      st.renderer.render(st.scene, st.camera);
      st.rafId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      const st = stateRef.current;
      if (st.rafId) cancelAnimationFrame(st.rafId);
      if (st.renderer) {
        st.renderer.dispose();
        if (st.renderer.domElement.parentElement === container) {
          container.removeChild(st.renderer.domElement);
        }
      }
      // Dispose textures and geometries to release GPU memory.
      if (st.die) {
        const mats = Array.isArray(st.die.material) ? st.die.material : [st.die.material];
        mats.forEach((m) => {
          const mat = m as THREE.MeshStandardMaterial;
          mat.map?.dispose();
          mat.dispose();
        });
        st.die.geometry.dispose();
      }
      stateRef.current = {};
    };
    // size and side are baked into the renderer at mount; changing them would require a
    // remount which we deliberately avoid (would re-allocate textures every state flip).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the callback fresh without using it as a roll trigger. The parent re-renders when
  // either die settles; if callback identity restarted this effect, the first settled die
  // could begin a second roll before the other one finished.
  useEffect(() => {
    stateRef.current.onSettledCb = onSettled;
  }, [onSettled]);

  // Kick off a roll whenever `rolling` flips to true. The animation runs to completion.
  useEffect(() => {
    const st = stateRef.current;
    if (!rolling) {
      st.onSettledCb = undefined;
      return;
    }
    if (!st.die || st.isRolling) return;

    st.rollStartTime = performance.now();
    st.targetQuat = quaternionForFace(value);
    st.startQuat = st.die.quaternion.clone();
    // Random angular velocity — much more aggressive than before so the tumble reads as a
    // real throw, not a wobble. Each axis independently signed.
    const sign = () => (Math.random() < 0.5 ? -1 : 1);
    st.angularVel = new THREE.Vector3(
      sign() * (28 + Math.random() * 18),
      sign() * (28 + Math.random() * 18),
      sign() * (22 + Math.random() * 14),
    );
    st.isRolling = true;
    st.onSettledCb = onSettled;
  }, [rolling, value]);

  return (
    <div
      ref={containerRef}
      className={`arena-dice3d arena-dice3d-${side}${rolling ? " is-rolling" : ""}`}
      style={{ width: size, height: size }}
      aria-label={`d6 die · ${rolling ? "rolling" : `showing ${value}`}`}
    />
  );
}

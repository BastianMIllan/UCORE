// Real three.js Pokemon-style card. The card front is a single plane mesh whose texture
// is composited at runtime: art image + rarity-tinted frame + name banner,
// rarity stars, and card number, all drawn into a 512×720 canvas which is then used as
// a CanvasTexture. The frame ring and back face are separate planes for proper depth.
//
// Interaction: mouse-tracked tilt (rotateX/Y based on cursor position relative to card
// center), gentle idle float, click-to-select with a satisfying lift. Rare and Mythic cards
// get an animated holographic overlay via a custom ShaderMaterial — rainbow gradient that
// shifts with mouse tilt and time, intentionally cheap (no expensive texture lookups).

import { useEffect, useRef } from "react";
import * as THREE from "three";

// Card dimensions — 3:4.4 ratio matches a real TCG card.
const CARD_W = 2.4;
const CARD_H = 3.36;
const TEX_W = 512;
const TEX_H = Math.round(TEX_W * (CARD_H / CARD_W)); // 716

const RARITY_FRAME: Record<number, { hex: string; rgb: [number, number, number]; label: string }> = {
  1: { hex: "#5a564f", rgb: [0.35, 0.34, 0.31], label: "COMMON" },
  2: { hex: "#6fc2a4", rgb: [0.43, 0.76, 0.64], label: "UNCOMMON" },
  3: { hex: "#7a8cff", rgb: [0.48, 0.55, 1.0], label: "RARE" },
  4: { hex: "#ff5b7e", rgb: [1.0, 0.36, 0.49], label: "MYTHIC" },
};

const RARITY_STAR_COLOR: Record<number, string> = {
  1: "#c9c2b3",
  2: "#98e0c0",
  3: "#b3c1ff",
  4: "#ffb3c2",
};

export type Card3DProps = {
  artUrl: string;
  rarity: number; // 1..4
  bonus: number; // attack bonus (0..3)
  cardId: bigint;
  selected?: boolean;
  isHolo?: boolean; // forced holo (defaults to rarity >= 3)
  onClick?: () => void;
  size?: number; // pixel width; height auto-computed from card aspect
};

export function Card3D({
  artUrl,
  rarity,
  bonus,
  cardId,
  selected = false,
  isHolo,
  onClick,
  size = 168,
}: Card3DProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  // Per-instance state stays in a ref so React re-renders don't blow away the three.js
  // scene. We re-key off artUrl/rarity inside the effect when those change.
  const stateRef = useRef<{
    renderer?: THREE.WebGLRenderer;
    scene?: THREE.Scene;
    camera?: THREE.PerspectiveCamera;
    cardGroup?: THREE.Group;
    cardMaterial?: THREE.MeshStandardMaterial;
    holoMaterial?: THREE.ShaderMaterial;
    canvasTexture?: THREE.CanvasTexture;
    rafId?: number;
    targetRotX: number;
    targetRotY: number;
    targetLift: number;
    selected: boolean;
    isPointerInside: boolean;
  }>({ targetRotX: 0, targetRotY: 0, targetLift: 0, selected: false, isPointerInside: false });

  // Mount the scene exactly once. All visual updates happen via material/texture mutation
  // or the animation loop reading from stateRef.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const aspect = CARD_W / CARD_H;
    const w = size;
    const h = Math.round(size / aspect);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(28, aspect, 0.1, 100);
    camera.position.set(0, 0, 7.6);

    const renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: true,
      powerPreference: "high-performance",
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    renderer.setSize(w, h, false);
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.05;
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    renderer.domElement.style.display = "block";
    renderer.domElement.style.cursor = onClick ? "pointer" : "default";

    // ---------- Lighting ----------
    const ambient = new THREE.AmbientLight(0xffffff, 0.5);
    scene.add(ambient);
    const key = new THREE.DirectionalLight(0xffffff, 1.3);
    key.position.set(2, 3, 4);
    scene.add(key);
    const frameRgb = RARITY_FRAME[rarity].rgb;
    const rim = new THREE.DirectionalLight(new THREE.Color(...frameRgb), 0.7);
    rim.position.set(-3, 1, 2);
    scene.add(rim);
    const fill = new THREE.DirectionalLight(0xffffff, 0.25);
    fill.position.set(-1, -2, 3);
    scene.add(fill);

    // ---------- Card group (rotates as a unit on tilt) ----------
    const cardGroup = new THREE.Group();
    scene.add(cardGroup);

    // ---------- Frame mesh (slightly larger plane behind the card, rarity-colored) ----------
    const frameGeo = new THREE.PlaneGeometry(CARD_W * 1.06, CARD_H * 1.05);
    const frameMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(RARITY_FRAME[rarity].hex),
      roughness: 0.35,
      metalness: 0.55,
      emissive: new THREE.Color(RARITY_FRAME[rarity].hex),
      emissiveIntensity: rarity === 4 ? 0.35 : rarity === 3 ? 0.22 : 0.1,
    });
    const frame = new THREE.Mesh(frameGeo, frameMat);
    frame.position.z = -0.04;
    cardGroup.add(frame);

    // ---------- Front face (plane with composited canvas texture) ----------
    const compositeCanvas = document.createElement("canvas");
    compositeCanvas.width = TEX_W;
    compositeCanvas.height = TEX_H;
    const ctx = compositeCanvas.getContext("2d")!;
    paintCardCanvas(ctx, { rarity, bonus, cardId, imgEl: null });

    const canvasTexture = new THREE.CanvasTexture(compositeCanvas);
    canvasTexture.colorSpace = THREE.SRGBColorSpace;
    canvasTexture.anisotropy = 4;
    canvasTexture.generateMipmaps = true;
    canvasTexture.minFilter = THREE.LinearMipmapLinearFilter;

    const cardGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const cardMat = new THREE.MeshStandardMaterial({
      map: canvasTexture,
      roughness: 0.42,
      metalness: 0.05,
    });
    const card = new THREE.Mesh(cardGeo, cardMat);
    cardGroup.add(card);

    // ---------- Back face (visible if card flips — placeholder for now) ----------
    const backCanvas = document.createElement("canvas");
    backCanvas.width = backCanvas.height = 256;
    const bctx = backCanvas.getContext("2d")!;
    paintBackCanvas(bctx);
    const backTex = new THREE.CanvasTexture(backCanvas);
    backTex.colorSpace = THREE.SRGBColorSpace;
    const backGeo = new THREE.PlaneGeometry(CARD_W, CARD_H);
    const backMat = new THREE.MeshStandardMaterial({ map: backTex, roughness: 0.6, metalness: 0.1 });
    const back = new THREE.Mesh(backGeo, backMat);
    back.rotation.y = Math.PI;
    back.position.z = -0.005;
    cardGroup.add(back);

    // ---------- Holographic shader overlay (Rare + Mythic) ----------
    let holoMat: THREE.ShaderMaterial | undefined;
    const wantsHolo = isHolo ?? rarity >= 3;
    if (wantsHolo) {
      holoMat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uTime: { value: 0 },
          uTilt: { value: new THREE.Vector2(0, 0) },
          uIntensity: { value: rarity === 4 ? 0.65 : 0.45 },
        },
        vertexShader: `
          varying vec2 vUv;
          void main() {
            vUv = uv;
            gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
          }
        `,
        fragmentShader: `
          varying vec2 vUv;
          uniform float uTime;
          uniform vec2  uTilt;
          uniform float uIntensity;
          // Cheap rainbow band that drifts with time and shifts with tilt.
          vec3 spectrum(float t) {
            return 0.5 + 0.5 * cos(6.28318 * (t + vec3(0.00, 0.33, 0.67)));
          }
          void main() {
            float diag = (vUv.x + vUv.y) * 1.4 + uTime * 0.18 + uTilt.x * 0.5 - uTilt.y * 0.5;
            vec3 c = spectrum(diag) * uIntensity;
            // Soft mask: stronger near edges/corners, gentler in the center
            float edge = smoothstep(0.0, 0.45, abs(vUv.x - 0.5)) + smoothstep(0.0, 0.45, abs(vUv.y - 0.5));
            float a = clamp(0.45 + edge * 0.5, 0.0, 1.0) * uIntensity;
            gl_FragColor = vec4(c, a);
          }
        `,
      });
      const holoGeo = new THREE.PlaneGeometry(CARD_W * 0.96, CARD_H * 0.96);
      const holoMesh = new THREE.Mesh(holoGeo, holoMat);
      holoMesh.position.z = 0.012;
      cardGroup.add(holoMesh);
    }

    stateRef.current.renderer = renderer;
    stateRef.current.scene = scene;
    stateRef.current.camera = camera;
    stateRef.current.cardGroup = cardGroup;
    stateRef.current.cardMaterial = cardMat;
    stateRef.current.holoMaterial = holoMat;
    stateRef.current.canvasTexture = canvasTexture;

    // ---------- Async load the actual art and re-paint the texture once it arrives ----------
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      paintCardCanvas(ctx, { rarity, bonus, cardId, imgEl: img });
      canvasTexture.needsUpdate = true;
    };
    img.onerror = () => {
      // Keep the gradient placeholder that paintCardCanvas drew at mount time.
      paintCardCanvas(ctx, { rarity, bonus, cardId, imgEl: null });
      canvasTexture.needsUpdate = true;
    };
    img.src = artUrl;

    // ---------- Pointer interaction (tilt + lift) ----------
    const onMove = (clientX: number, clientY: number) => {
      const rect = container.getBoundingClientRect();
      const px = (clientX - rect.left) / rect.width - 0.5; // -0.5..0.5
      const py = (clientY - rect.top) / rect.height - 0.5;
      stateRef.current.targetRotY = px * 0.7;
      stateRef.current.targetRotX = -py * 0.55;
    };
    const onPointerMove = (e: PointerEvent) => onMove(e.clientX, e.clientY);
    const onPointerEnter = () => {
      stateRef.current.isPointerInside = true;
      stateRef.current.targetLift = 0.18;
    };
    const onPointerLeave = () => {
      stateRef.current.isPointerInside = false;
      stateRef.current.targetRotX = 0;
      stateRef.current.targetRotY = 0;
      stateRef.current.targetLift = 0;
    };

    container.addEventListener("pointermove", onPointerMove);
    container.addEventListener("pointerenter", onPointerEnter);
    container.addEventListener("pointerleave", onPointerLeave);
    if (onClick) {
      container.addEventListener("click", onClick);
    }

    // ---------- Animation loop ----------
    const startedAt = performance.now();
    const animate = () => {
      const elapsed = (performance.now() - startedAt) / 1000;
      const st = stateRef.current;
      // Lerp rotation toward target with a smooth easing
      cardGroup.rotation.x += (st.targetRotX - cardGroup.rotation.x) * 0.13;
      cardGroup.rotation.y += (st.targetRotY - cardGroup.rotation.y) * 0.13;
      // Idle float: gentle vertical breathe + slight z lift on hover/select
      const floatY = Math.sin(elapsed * 1.1) * 0.025;
      const targetZ = (st.selected ? 0.35 : 0) + st.targetLift;
      cardGroup.position.y = floatY;
      cardGroup.position.z += (targetZ - cardGroup.position.z) * 0.13;
      // Update holo uniforms
      if (holoMat) {
        holoMat.uniforms.uTime.value = elapsed;
        holoMat.uniforms.uTilt.value.set(cardGroup.rotation.y, cardGroup.rotation.x);
      }
      renderer.render(scene, camera);
      st.rafId = requestAnimationFrame(animate);
    };
    animate();

    return () => {
      const st = stateRef.current;
      if (st.rafId) cancelAnimationFrame(st.rafId);
      container.removeEventListener("pointermove", onPointerMove);
      container.removeEventListener("pointerenter", onPointerEnter);
      container.removeEventListener("pointerleave", onPointerLeave);
      if (onClick) container.removeEventListener("click", onClick);
      cardMat.dispose();
      cardGeo.dispose();
      backMat.dispose();
      backGeo.dispose();
      backTex.dispose();
      frameMat.dispose();
      frameGeo.dispose();
      canvasTexture.dispose();
      holoMat?.dispose();
      renderer.dispose();
      if (renderer.domElement.parentElement === container) {
        container.removeChild(renderer.domElement);
      }
      stateRef.current = { targetRotX: 0, targetRotY: 0, targetLift: 0, selected: false, isPointerInside: false };
    };
    // Mount-once intentionally; prop updates are handled below via separate effects.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reflect `selected` state in the animation target without remounting the scene.
  useEffect(() => {
    stateRef.current.selected = selected;
    stateRef.current.targetLift = selected ? 0.25 : (stateRef.current.isPointerInside ? 0.18 : 0);
  }, [selected]);

  // If the art URL or rarity changes, re-paint the canvas texture in place.
  useEffect(() => {
    const st = stateRef.current;
    if (!st.canvasTexture) return;
    const ctx = (st.canvasTexture.image as HTMLCanvasElement).getContext("2d");
    if (!ctx) return;
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      paintCardCanvas(ctx, { rarity, bonus, cardId, imgEl: img });
      st.canvasTexture!.needsUpdate = true;
    };
    img.onerror = () => {
      paintCardCanvas(ctx, { rarity, bonus, cardId, imgEl: null });
      st.canvasTexture!.needsUpdate = true;
    };
    img.src = artUrl;
  }, [artUrl, rarity, bonus, cardId]);

  return (
    <div
      ref={containerRef}
      className={`arena-card3d-container${selected ? " is-selected" : ""}`}
      style={{ width: size, height: Math.round(size / (CARD_W / CARD_H)) }}
      data-rarity={RARITY_FRAME[rarity].label}
    >
      {selected ? (
        <span className="arena-card3d-particles" aria-hidden="true">
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} />
          ))}
        </span>
      ) : null}
    </div>
  );
}

// =============================================================================================
// Canvas painter — composites a TCG-style card face into the supplied 2D context. Called
// once at mount with no image (placeholder gradient), then again after the art loads.
// =============================================================================================

function paintCardCanvas(
  ctx: CanvasRenderingContext2D,
  opts: { rarity: number; bonus: number; cardId: bigint; imgEl: HTMLImageElement | null },
) {
  const { rarity, cardId, imgEl } = opts;
  const w = TEX_W;
  const h = TEX_H;
  const frame = RARITY_FRAME[rarity];

  // ---------- Background ----------
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, "#1c1c22");
  bg.addColorStop(1, "#0a0a0e");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Rarity wash overlay
  ctx.fillStyle = frame.hex;
  ctx.globalAlpha = rarity === 4 ? 0.18 : rarity === 3 ? 0.13 : rarity === 2 ? 0.1 : 0.04;
  ctx.fillRect(0, 0, w, h);
  ctx.globalAlpha = 1;

  // ---------- Header bar ----------
  const headerH = 54;
  const padX = 24;
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(padX, 24, w - padX * 2, headerH);
  // Header bottom border
  ctx.strokeStyle = frame.hex;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(padX, 24 + headerH);
  ctx.lineTo(w - padX, 24 + headerH);
  ctx.stroke();

  // Header text — keep gameplay math out of the card art.
  ctx.fillStyle = "#f5f3ee";
  ctx.font = "bold 22px Inter, system-ui, sans-serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.fillText("UNICORE", padX + 14, 24 + headerH / 2);

  // ---------- Art window (rounded clip) ----------
  const artTop = 24 + headerH + 12;
  const artBot = h - 110;
  const artL = padX;
  const artR = w - padX;
  const artW = artR - artL;
  const artH2 = artBot - artTop;

  // Art frame stroke (rarity-colored)
  ctx.strokeStyle = frame.hex;
  ctx.lineWidth = 3;
  roundRectPath(ctx, artL - 2, artTop - 2, artW + 4, artH2 + 4, 14);
  ctx.stroke();

  // Clip region for the image
  ctx.save();
  roundRectPath(ctx, artL, artTop, artW, artH2, 12);
  ctx.clip();
  // Background inside the clip in case image fails or has transparency
  const innerBg = ctx.createLinearGradient(0, artTop, 0, artBot);
  innerBg.addColorStop(0, "#2a2a30");
  innerBg.addColorStop(1, "#0e0e14");
  ctx.fillStyle = innerBg;
  ctx.fillRect(artL, artTop, artW, artH2);

  if (imgEl && imgEl.naturalWidth > 0) {
    // Cover-fit the loaded image
    const imgAspect = imgEl.naturalWidth / imgEl.naturalHeight;
    const winAspect = artW / artH2;
    let dw: number, dh: number, dx: number, dy: number;
    if (imgAspect > winAspect) {
      dh = artH2;
      dw = dh * imgAspect;
      dx = artL - (dw - artW) / 2;
      dy = artTop;
    } else {
      dw = artW;
      dh = dw / imgAspect;
      dx = artL;
      dy = artTop - (dh - artH2) / 2;
    }
    try {
      ctx.drawImage(imgEl, dx, dy, dw, dh);
    } catch {
      // Cross-origin canvas taint — fall back to letter
      drawFallbackLetter(ctx, frame.label[0], artL, artTop, artW, artH2);
    }
  } else {
    drawFallbackLetter(ctx, frame.label[0], artL, artTop, artW, artH2);
  }
  ctx.restore();

  // ---------- Footer (rarity stars + card number) ----------
  const footerY = h - 80;
  const footerH = 56;
  ctx.fillStyle = "rgba(0, 0, 0, 0.55)";
  ctx.fillRect(padX, footerY, w - padX * 2, footerH);

  // Rarity stars (1..4 dots)
  const starColor = RARITY_STAR_COLOR[rarity] ?? "#ffffff";
  for (let i = 0; i < rarity; i++) {
    const sx = padX + 18 + i * 30;
    const sy = footerY + footerH / 2;
    drawStar(ctx, sx, sy, 9, 4, starColor);
  }

  // Card number (last 4 of id)
  ctx.fillStyle = "rgba(255,255,255,0.65)";
  ctx.font = "600 16px Inter, system-ui, sans-serif";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillText(`#${cardId.toString().slice(-4)}`, w - padX - 14, footerY + footerH / 2);

  // ---------- Outer frame border ----------
  ctx.strokeStyle = frame.hex;
  ctx.lineWidth = 5;
  ctx.globalAlpha = 0.85;
  roundRectPath(ctx, 6, 6, w - 12, h - 12, 18);
  ctx.stroke();
  ctx.globalAlpha = 1;

  // Rarity label centered on top
  ctx.fillStyle = frame.hex;
  ctx.font = "bold 11px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(frame.label, w / 2, 14);
}

function drawFallbackLetter(
  ctx: CanvasRenderingContext2D,
  letter: string,
  x: number,
  y: number,
  w: number,
  h: number,
) {
  ctx.font = "900 200px Inter, system-ui, sans-serif";
  ctx.fillStyle = "rgba(255, 255, 255, 0.18)";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(letter, x + w / 2, y + h / 2);
}

function drawStar(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outer: number,
  inner: number,
  color: string,
) {
  ctx.fillStyle = color;
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? outer : inner;
    const a = (Math.PI * 2 * i) / 10 - Math.PI / 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.closePath();
  ctx.fill();
  // Soft glow
  ctx.shadowColor = color;
  ctx.shadowBlur = 8;
  ctx.fill();
  ctx.shadowBlur = 0;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

function paintBackCanvas(ctx: CanvasRenderingContext2D) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const bg = ctx.createRadialGradient(w / 2, h / 2, 20, w / 2, h / 2, w * 0.7);
  bg.addColorStop(0, "#2a2410");
  bg.addColorStop(1, "#0d0a05");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = "rgba(243, 183, 47, 0.5)";
  ctx.lineWidth = 4;
  ctx.strokeRect(8, 8, w - 16, h - 16);
  ctx.fillStyle = "#ffd95a";
  ctx.font = "bold 140px Inter, system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("U", w / 2, h / 2 + 8);
}

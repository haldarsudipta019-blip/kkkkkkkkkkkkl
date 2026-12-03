import React, { useEffect, useRef } from "react";
import * as THREE from "three";

declare global {
  interface Window {
    triggerParticleRipple?: (e?: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent | any) => void;
  }
}

/* ------------------------------------------------------------------ */
/* Design: high-visibility, static-viewport live wallpaper backdrop   */
/* ------------------------------------------------------------------ */
/* Rigid 3D constellation group: rotates and hovers slowly in true 3D */
/* space as a single unified structure. Vertices never warp, wrap, or */
/* detach, guaranteeing the background NEVER restructures.            */
/* ------------------------------------------------------------------ */

// Seeded PRNG ensures 100% deterministic, permanent node coordinates
function createPrng(seed: number) {
  let s = seed >>> 0;
  return function () {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const POINT_COLOR = new THREE.Color(0x9d4edd); // Electric Purple #9D4EDD
const LINE_COLOR = new THREE.Color(0x8b5cf6);  // Electric Purple #8B5CF6
const BASE_OPACITY_POINTS = 0.88;
const BASE_OPACITY_LINES = 0.20; // Subtle mesh sitting in deep dark backdrop

type ParticleRole = "desktop" | "tablet" | "mobile";

function getRole(): ParticleRole {
  const w = typeof window !== "undefined" ? window.innerWidth : 1024;
  if (w < 640) return "mobile";
  if (w < 1024) return "tablet";
  return "desktop";
}

function isPcDevice(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return true;
  const ua = navigator.userAgent || "";
  // Check common mobile and tablet OS signatures
  if (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|mobile|CriOS/i.test(ua)) {
    return false;
  }
  // Coarse pointer without fine mouse cursor indicates touch-only mobile device
  if (window.matchMedia && window.matchMedia("(pointer: coarse) and not (pointer: fine)").matches) {
    return false;
  }
  return true;
}

function isLowPower(): boolean {
  try {
    const hc = (navigator as any).hardwareConcurrency;
    const mem = (navigator as any).deviceMemory;
    if (typeof hc === "number" && hc <= 4) return true;
    if (typeof mem === "number" && mem <= 4) return true;
  } catch {}
  return false;
}

// Keep desktop initialization light enough to render reliably on integrated GPUs.
// The previous 36,000-particle build could spend long enough building the spatial
// graph that the canvas appeared blank on PC while the mobile budget rendered.
function particleBudget(isPc: boolean, role: ParticleRole): number {
  if (isPc) {
    return isLowPower() ? 4200 : 9000;
  }
  const base = { desktop: 12000, tablet: 1350, mobile: 700 }[role];
  return isLowPower() ? Math.round(base * 0.5) : base;
}

function dprCap(role: ParticleRole): number {
  if (isLowPower() || role === "mobile") return 1;
  return 1.5;
}

export const ParticleBackground: React.FC<{ interactive?: boolean }> = React.memo(({ interactive = true }) => {
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!containerRef.current) return;
    const container = containerRef.current;

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const isPc = isPcDevice();
    const role = getRole();
    const numParticles = particleBudget(isPc, role);
    const ratio = Math.min(window.devicePixelRatio || 1, dprCap(role));

    // Viewport bounding volume
    const boxWidth = isPc || role === "desktop" ? 200 : role === "tablet" ? 280 : 200;
    const boxHeight = isPc || role === "desktop" ? 130 : role === "tablet" ? 170 : 130;
    const boxDepth = isPc || role === "desktop" ? 180 : role === "tablet" ? 180 : 140;

    let renderer: THREE.WebGLRenderer | null = null;
    let scene: THREE.Scene | null = null;
    let camera: THREE.PerspectiveCamera | null = null;
    let group: THREE.Group | null = null;
    let points: THREE.Points | null = null;
    let lines: THREE.LineSegments | null = null;
    let pointMat: THREE.ShaderMaterial | null = null;
    let lineMat: THREE.ShaderMaterial | null = null;
    let animFrameId = -1;
    let visibilityPaused = false;
    const startTime = performance.now();

    try {
      scene = new THREE.Scene();
      group = new THREE.Group();
      scene.add(group);

      camera = new THREE.PerspectiveCamera(
        55,
        window.innerWidth / window.innerHeight,
        0.1,
        450
      );
      camera.position.set(0, 0, 110);
      camera.lookAt(0, 0, 0);

      renderer = new THREE.WebGLRenderer({
        antialias: false,
        alpha: true,
        preserveDrawingBuffer: false,
        powerPreference: "high-performance",
      });

      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(ratio);
      renderer.setClearColor(0x000000, 0);

      // Force canvas element strictly absolute inside strictly contained fixed parent
      renderer.domElement.style.position = "absolute";
      renderer.domElement.style.top = "0";
      renderer.domElement.style.left = "0";
      renderer.domElement.style.width = "100%";
      renderer.domElement.style.height = "100%";
      renderer.domElement.style.pointerEvents = "none";
      renderer.domElement.style.display = "block";
      renderer.domElement.style.filter = "blur(0.35px)";
      renderer.domElement.style.opacity = "0.92";

      container.appendChild(renderer.domElement);

      /* ------------------------------------------------------------------ */
      /* Deterministic 3D particle positions using seeded PRNG              */
      /* ------------------------------------------------------------------ */
      const rng = createPrng(42069);
      const positions = new Float32Array(numParticles * 3);
      for (let i = 0; i < numParticles; i++) {
        positions[i * 3] = (rng() - 0.5) * boxWidth;
        positions[i * 3 + 1] = (rng() - 0.5) * boxHeight;
        positions[i * 3 + 2] = (rng() - 0.5) * boxDepth;
      }

      /* ------------------------------------------------------------------ */
      /* Constellation mesh lines via spatial grid                          */
      /* ------------------------------------------------------------------ */
      const connectRadius = isPc || role === "desktop" ? 28 : role === "tablet" ? 32 : 26;
      const cellSize = connectRadius;
      const cellOf = (v: number) => Math.floor(v / cellSize);
      const grid = new Map<string, number[]>();
      for (let i = 0; i < numParticles; i++) {
        const key = `${cellOf(positions[i * 3])},${cellOf(positions[i * 3 + 1])},${cellOf(positions[i * 3 + 2])}`;
        const bucket = grid.get(key);
        if (bucket) bucket.push(i);
        else grid.set(key, [i]);
      }

      const maxConnectionsPerParticle = isPc || role === "desktop" ? 3 : 2;
      const maxEdges = isPc ? 10000 : role === "desktop" ? 5000 : numParticles * maxConnectionsPerParticle;
      const edgeIndices: number[] = [];
      const radiusSq = connectRadius * connectRadius;
      const offsets = [-1, 0, 1];

      for (let i = 0; i < numParticles && edgeIndices.length < maxEdges * 2; i++) {
        const cx = cellOf(positions[i * 3]);
        const cy = cellOf(positions[i * 3 + 1]);
        const cz = cellOf(positions[i * 3 + 2]);
        const xi = positions[i * 3];
        const yi = positions[i * 3 + 1];
        const zi = positions[i * 3 + 2];

        const candidates: { j: number; d: number }[] = [];
        for (const ox of offsets) {
          for (const oy of offsets) {
            for (const oz of offsets) {
              const bucket = grid.get(`${cx + ox},${cy + oy},${cz + oz}`);
              if (!bucket) continue;
              for (const j of bucket) {
                if (j <= i) continue;
                const dx = positions[j * 3] - xi;
                const dy = positions[j * 3 + 1] - yi;
                const dz = positions[j * 3 + 2] - zi;
                const d = dx * dx + dy * dy + dz * dz;
                if (d < radiusSq) candidates.push({ j, d });
              }
            }
          }
        }
        candidates.sort((a, b) => a.d - b.d);
        for (
          let k = 0;
          k < Math.min(candidates.length, maxConnectionsPerParticle) &&
          edgeIndices.length < maxEdges * 2;
          k++
        ) {
          edgeIndices.push(i, candidates[k].j);
        }
      }

      const linePositions = new Float32Array(edgeIndices.length * 3);
      for (let e = 0; e < edgeIndices.length / 2; e++) {
        const a = edgeIndices[e * 2];
        const b = edgeIndices[e * 2 + 1];
        linePositions[e * 6] = positions[a * 3];
        linePositions[e * 6 + 1] = positions[a * 3 + 1];
        linePositions[e * 6 + 2] = positions[a * 3 + 2];
        linePositions[e * 6 + 3] = positions[b * 3];
        linePositions[e * 6 + 4] = positions[b * 3 + 1];
        linePositions[e * 6 + 5] = positions[b * 3 + 2];
      }

      /* ---------------------------------------------------------------- */
      /* Points: luminous electric cyan dots                              */
      /* ---------------------------------------------------------------- */
      const pointGeo = new THREE.BufferGeometry();
      pointGeo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      pointMat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uReduceMotion: { value: prefersReduced ? 1 : 0 },
          uColor: { value: POINT_COLOR },
          uOpacity: { value: BASE_OPACITY_POINTS },
        },
        vertexShader: `
          uniform float uTime;
          uniform float uReduceMotion;
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vAlpha;
          varying float vDepth;
          void main() {
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vec4 clip = projectionMatrix * mv;
            gl_Position = clip;

            // Normalized screen-space distance from center (reading corridor attenuation)
            vec2 ndc = clip.xy / max(clip.w, 0.001);
            float distCenter = length(ndc * vec2(1.0, 1.25));
            float centerClearMask = smoothstep(0.12, 0.75, distCenter);

            float depthSize = 240.0 / -mv.z;
            float pulse = uReduceMotion > 0.5 ? 1.0 : (1.0 + 0.12 * sin(uTime * 1.2 + position.x * 0.1 + position.z * 0.05));
            
            // Soften particle size in center reading zone for crisp text contrast
            float sizeDamp = mix(0.58, 1.0, centerClearMask);
            gl_PointSize = clamp(depthSize * pulse * sizeDamp, 2.5, 7.5);

            // Attenuate alpha in center to keep landing page text clean
            float alphaDamp = mix(0.40, 1.0, centerClearMask);
            vAlpha = (uReduceMotion > 0.5 ? 1.0 : (0.85 + 0.15 * sin(uTime * 0.9 + position.x * 0.07 + position.y * 0.07))) * alphaDamp;
            vDepth = -mv.z;
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vAlpha;
          varying float vDepth;
          void main() {
            vec2 c = gl_PointCoord - vec2(0.5);
            float d = length(c);
            float a = smoothstep(0.5, 0.05, d);
            if (a < 0.02) discard;

            // Luminous Electric Purple core blending into brilliant white-violet highlight
            float core = smoothstep(0.20, 0.0, d) * 0.85;
            vec3 finalColor = mix(uColor, vec3(0.95, 0.90, 1.0), core);

            float depthBoost = 1.0 + smoothstep(140.0, 60.0, vDepth) * 0.35;
            float finalAlpha = min(1.0, a * uOpacity * vAlpha * depthBoost);
            gl_FragColor = vec4(finalColor, finalAlpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      points = new THREE.Points(pointGeo, pointMat);
      group.add(points);

      /* ---------------------------------------------------------------- */
      /* Lines: synchronized constellation mesh                           */
      /* ---------------------------------------------------------------- */
      const lineGeo = new THREE.BufferGeometry();
      lineGeo.setAttribute("position", new THREE.BufferAttribute(linePositions, 3));
      lineMat = new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: LINE_COLOR },
          uOpacity: { value: BASE_OPACITY_LINES },
        },
        vertexShader: `
          varying float vLineAlpha;
          void main() {
            vec4 clip = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
            gl_Position = clip;

            // Soft center falloff for lines to prevent clutter under words and sentences
            vec2 ndc = clip.xy / max(clip.w, 0.001);
            float distCenter = length(ndc * vec2(1.0, 1.25));
            vLineAlpha = mix(0.35, 1.0, smoothstep(0.12, 0.78, distCenter));
          }
        `,
        fragmentShader: `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying float vLineAlpha;
          void main() {
            gl_FragColor = vec4(uColor, uOpacity * vLineAlpha);
          }
        `,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      lines = new THREE.LineSegments(lineGeo, lineMat);
      group.add(lines);

      /* ---------------------------------------------------------------- */
      /* Ripple trigger                                                   */
      /* ---------------------------------------------------------------- */
      window.triggerParticleRipple = () => {
        const start = performance.now();
        const duration = 700;
        const tick = () => {
          const t = Math.min(1, (performance.now() - start) / duration);
          if (t < 1) {
            const lift = Math.sin(t * Math.PI);
            if (pointMat) (pointMat.uniforms as any).uOpacity.value = BASE_OPACITY_POINTS + 0.05 * lift;
            if (lineMat) (lineMat.uniforms as any).uOpacity.value = BASE_OPACITY_LINES * (1 - 0.4 * lift);
            requestAnimationFrame(tick);
          } else {
            if (pointMat) (pointMat.uniforms as any).uOpacity.value = BASE_OPACITY_POINTS;
            if (lineMat) (lineMat.uniforms as any).uOpacity.value = BASE_OPACITY_LINES;
          }
        };
        requestAnimationFrame(tick);
      };

      /* ---------------------------------------------------------------- */
      /* Google Earth-style 3D globe mouse rotation (PC / Desktop only)   */
      /* ---------------------------------------------------------------- */
      let targetRotY = 0;
      let targetRotX = 0;
      let currentRotY = 0;
      let currentRotX = 0;
      let velY = 0;
      let velX = 0;
      let isDragging = false;
      let lastX = 0;
      let lastY = 0;
      let lastMoveTime = 0;
      let lastFrameTime = performance.now();

      const canDrag = interactive && isPc;

      const onMouseDown = (e: MouseEvent) => {
        if (!canDrag) return; // Inner rooms intentionally keep the backdrop fixed
        if (e.button !== 0) return; // Left mouse button only

        const target = e.target as HTMLElement | null;
        if (target) {
          const isInteractive = target.closest(
            "button, a, input, textarea, select, [role='button'], [role='dialog'], [role='menuitem'], [data-no-drag], label, video, audio, .no-drag"
          );
          if (isInteractive) return;
        }

        isDragging = true;
        lastX = e.clientX;
        lastY = e.clientY;
        lastMoveTime = performance.now();
        velX = 0;
        velY = 0;
        document.body.style.cursor = "grabbing";
      };

      const onMouseMove = (e: MouseEvent) => {
        if (!canDrag || !isDragging) return;

        const now = performance.now();
        const dx = e.clientX - lastX;
        const dy = e.clientY - lastY;
        lastX = e.clientX;
        lastY = e.clientY;

        const sensitivity = 0.0075; // Immediate, responsive Google Earth tracking
        targetRotY += dx * sensitivity;
        targetRotX += dy * sensitivity;
        // Pitch clamping between -80 and +80 degrees
        targetRotX = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.46, targetRotX));

        velY = dx * sensitivity;
        velX = dy * sensitivity;
        lastMoveTime = now;
      };

      const onMouseUp = () => {
        if (!canDrag || !isDragging) return;
        isDragging = false;
        document.body.style.cursor = "";

        // If mouse held still before release, cancel throw inertia
        if (performance.now() - lastMoveTime > 100) {
          velX = 0;
          velY = 0;
        }
      };

      if (canDrag) {
        window.addEventListener("mousedown", onMouseDown, { capture: true, passive: true });
        window.addEventListener("mousemove", onMouseMove, { capture: true, passive: true });
        window.addEventListener("mouseup", onMouseUp, { capture: true, passive: true });
        window.addEventListener("blur", onMouseUp);
      }

      /* ---------------------------------------------------------------- */
      /* Render loop: cohesive 3D celestial motion + globe drag rotation   */
      /* Entire group rotates and hovers as one rigid structure:           */
      /* Constellations never warp, tear, or restructure.                 */
      /* ---------------------------------------------------------------- */
      const animate = () => {
        if (!visibilityPaused) {
          const now = performance.now();
          const dt = Math.min(0.1, (now - lastFrameTime) / 1000);
          lastFrameTime = now;
          const elapsed = (now - startTime) / 1000;

          if (group) {
            const motionScale = prefersReduced ? 0.2 : 1.0;

            if (!isDragging) {
              // Gentle idle ambient spin
              targetRotY += dt * 0.016 * motionScale;

              // Apply inertia momentum after release
              if (Math.abs(velY) > 0.00001 || Math.abs(velX) > 0.00001) {
                targetRotY += velY;
                targetRotX += velX;
                velY *= 0.93;
                velX *= 0.93;
              }
            }

            // Clamp pitch on target
            targetRotX = Math.max(-Math.PI * 0.46, Math.min(Math.PI * 0.46, targetRotX));

            // Instant responsive 1:1 tracking while dragging; smooth damping on coast
            const lerpFactor = isDragging ? 0.75 : 0.15;
            currentRotY += (targetRotY - currentRotY) * lerpFactor;
            currentRotX += (targetRotX - currentRotX) * lerpFactor;

            group.rotation.y = currentRotY;
            group.rotation.x = currentRotX;
            // Gentle hovering
            group.position.y = Math.sin(elapsed * 0.018) * 2.0 * motionScale;
          }

          if (pointMat) (pointMat.uniforms as any).uTime.value = elapsed;
          if (renderer && scene && camera) renderer.render(scene, camera);
        }
        animFrameId = requestAnimationFrame(animate);
      };
      animFrameId = requestAnimationFrame(animate);

      /* ---------------------------------------------------------------- */
      /* Window resize ONLY with threshold to ignore scrollbar/URL bar jitter */
      /* ---------------------------------------------------------------- */
      let lastW = window.innerWidth;
      let lastH = window.innerHeight;

      const handleResize = () => {
        if (!renderer || !camera) return;
        const width = window.innerWidth;
        const height = window.innerHeight;
        // Ignore minor jitter or mobile address bar scroll resizes
        if (Math.abs(width - lastW) < 4 && Math.abs(height - lastH) < 80) return;
        lastW = width;
        lastH = height;

        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        renderer.setSize(width, height);
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, dprCap(role)));
      };
      window.addEventListener("resize", handleResize);

      const onVisibilityChange = () => {
        visibilityPaused = document.hidden;
      };
      document.addEventListener("visibilitychange", onVisibilityChange);

      return () => {
        visibilityPaused = true;
        cancelAnimationFrame(animFrameId);
        window.removeEventListener("resize", handleResize);
        document.removeEventListener("visibilitychange", onVisibilityChange);
        if (canDrag) {
          window.removeEventListener("mousedown", onMouseDown, { capture: true });
          window.removeEventListener("mousemove", onMouseMove, { capture: true });
          window.removeEventListener("mouseup", onMouseUp, { capture: true });
          window.removeEventListener("blur", onMouseUp);
          document.body.style.cursor = "";
        }
        window.triggerParticleRipple = undefined;
        if (renderer && container.contains(renderer.domElement)) {
          container.removeChild(renderer.domElement);
        }
        if (renderer) renderer.dispose();
        if (points) {
          points.geometry.dispose();
          if (Array.isArray(points.material)) {
            points.material.forEach((m) => m.dispose());
          } else {
            points.material.dispose();
          }
        }
        if (lines) {
          lines.geometry.dispose();
          if (Array.isArray(lines.material)) {
            lines.material.forEach((m) => m.dispose());
          } else {
            lines.material.dispose();
          }
        }
      };
    } catch (err) {
      console.warn("[ParticleBackground] WebGL initialization skipped or unsupported:", err);
      if (renderer) {
        try {
          if (container.contains(renderer.domElement)) container.removeChild(renderer.domElement);
          renderer.dispose();
        } catch {}
      }
      return () => {
        window.triggerParticleRipple = undefined;
      };
    }
  }, [interactive]);

  return (
    <div
      ref={containerRef}
      id="wave-particle-canvas-container"
      className="fixed inset-0 w-full h-full z-0 pointer-events-none overflow-hidden select-none"
      style={{
        position: "fixed",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%",
        pointerEvents: "none",
        contain: "strict",
      }}
    />
  );
});

export default ParticleBackground;

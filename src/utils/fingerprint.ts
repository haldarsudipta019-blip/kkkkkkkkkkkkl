/**
 * NullState Safety Shield — Layer 2: Client WebGL & Canvas Hash Generator
 * 
 * Generates an ephemeral cryptographic hardware telemetry hash using WebGL context
 * parameters and 2D canvas subpixel rasterization nuances.
 * 
 * Zero-Persistence Guarantee:
 * - Computed in volatile browser memory.
 * - Cached strictly in `sessionStorage` (wiped on tab close).
 * - Never stored in localStorage, cookies, or persistent database tables.
 */

const SESSION_STORAGE_KEY = "phantom_canvas_hash";

/**
 * Computes SHA-256 hex string using browser Web Crypto API
 */
async function sha256(data: string): Promise<string> {
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const encoder = new TextEncoder();
    const dataBuffer = encoder.encode(data);
    const hashBuffer = await crypto.subtle.digest("SHA-256", dataBuffer);
    const hashArray = Array.from(new Uint8Array(hashBuffer));
    return hashArray.map((b) => b.toString(16).padStart(2, "0")).join("");
  }
  
  // Deterministic fallback if Web Crypto is unavailable in non-secure context
  let hash = 0;
  for (let i = 0; i < data.length; i++) {
    hash = (hash << 5) - hash + data.charCodeAt(i);
    hash |= 0;
  }
  return "poly_" + Math.abs(hash).toString(16).padStart(16, "0");
}

/**
 * Extracts WebGL rendering pipeline telemetry
 */
function getWebGLTelemetry(): string {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 16;
    canvas.height = 16;
    const gl =
      (canvas.getContext("webgl") as WebGLRenderingContext | null) ||
      (canvas.getContext("experimental-webgl") as WebGLRenderingContext | null);

    if (!gl) {
      return "webgl_unsupported";
    }

    const debugInfo = gl.getExtension("WEBGL_debug_renderer_info");
    const vendor = debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_VENDOR_WEBGL)
      : gl.getParameter(gl.VENDOR);
    const renderer = debugInfo
      ? gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)
      : gl.getParameter(gl.RENDERER);

    const maxTextureSize = gl.getParameter(gl.MAX_TEXTURE_SIZE);
    const maxRenderbufferSize = gl.getParameter(gl.MAX_RENDERBUFFER_SIZE);
    const colorBits = gl.getParameter(gl.RED_BITS) + gl.getParameter(gl.GREEN_BITS) + gl.getParameter(gl.BLUE_BITS);
    const depthBits = gl.getParameter(gl.DEPTH_BITS);
    const stencilBits = gl.getParameter(gl.STENCIL_BITS);
    const supportedExtensionsCount = (gl.getSupportedExtensions() || []).length;

    return [
      vendor,
      renderer,
      maxTextureSize,
      maxRenderbufferSize,
      colorBits,
      depthBits,
      stencilBits,
      supportedExtensionsCount,
    ].join("|");
  } catch {
    return "webgl_telemetry_error";
  }
}

/**
 * Draws complex 2D geometric and typographic shapes to capture GPU subpixel anti-aliasing variations
 */
function getCanvasSubpixelSignature(): string {
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 240;
    canvas.height = 60;
    const ctx = canvas.getContext("2d");

    if (!ctx) {
      return "2d_context_unsupported";
    }

    // Background gradient
    const gradient = ctx.createLinearGradient(0, 0, 240, 60);
    gradient.addColorStop(0, "#00f0ff");
    gradient.addColorStop(0.5, "#ff007f");
    gradient.addColorStop(1, "#39ff14");
    ctx.fillStyle = gradient;
    ctx.fillRect(0, 0, 240, 60);

    // Text rendering with emojis and fonts
    ctx.textBaseline = "top";
    ctx.font = "14px 'JetBrains Mono', 'Space Grotesk', monospace";
    ctx.fillStyle = "#ffffff";
    ctx.fillText("NullState⚡Shield//v5.0-🛡️", 4, 4);

    // Subpixel bezier curve with alpha blending
    ctx.strokeStyle = "rgba(255, 255, 0, 0.75)";
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(10, 45);
    ctx.bezierCurveTo(40, 10, 120, 55, 230, 25);
    ctx.stroke();

    // Composite operation to trigger platform blending
    ctx.globalCompositeOperation = "xor";
    ctx.fillStyle = "rgba(0, 255, 255, 0.85)";
    ctx.beginPath();
    ctx.arc(120, 30, 18, 0, Math.PI * 2, true);
    ctx.closePath();
    ctx.fill();

    return canvas.toDataURL();
  } catch {
    return "canvas_signature_error";
  }
}

/**
 * Generates an ephemeral WebGL/Canvas fingerprint for NullState TLS & isolation checks.
 * Caches in `sessionStorage` for the active tab only.
 */
export async function getEphemeralCanvasFingerprint(): Promise<string> {
  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      const cached = window.sessionStorage.getItem(SESSION_STORAGE_KEY);
      if (cached) {
        return cached;
      }
    }
  } catch {}

  const webglData = getWebGLTelemetry();
  const canvasData = getCanvasSubpixelSignature();
  const rawSignature = `nullstate_telemetry::${webglData}::${canvasData}`;
  const computedHash = await sha256(rawSignature);

  try {
    if (typeof window !== "undefined" && window.sessionStorage) {
      window.sessionStorage.setItem(SESSION_STORAGE_KEY, computedHash);
    }
  } catch {}

  return computedHash;
}

/**
 * Computes full composite FingerprintHash = SHA-256(ja4 + ":" + WebGLCanvasHash)
 */
export async function computeCompositeFingerprint(ja4OrTlsFingerprint: string, canvasHash?: string): Promise<string> {
  const cHash = canvasHash || (await getEphemeralCanvasFingerprint());
  const combined = `${ja4OrTlsFingerprint || "std_ja4_client"}:${cHash}`;
  return sha256(combined);
}

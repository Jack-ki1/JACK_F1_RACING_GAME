export interface WebGpuSpikeReport {
  timestampIso: string;
  webgpuSupported: boolean;
  adapterDescription: string;
  limitsMaxTexture2D: number | '[Unknown]';
  webgpuMiniPassMs: number | '[Unknown]';
  webgl2Supported: boolean;
  webgl2MiniPassMs: number | '[Unknown]';
  parityGaps: string[];
  bundleDeltaNote: string;
  recommendation: string;
}

interface GpuAdapterLike {
  info?: { vendor?: string; architecture?: string; description?: string };
  limits?: { maxTextureDimension2D?: number };
  requestDevice: () => Promise<GpuDeviceLike>;
}

interface GpuDeviceLike {
  createShaderModule: (desc: { code: string }) => unknown;
  createBuffer: (desc: { size: number; usage: number }) => unknown;
  createCommandEncoder: () => { finish: () => unknown };
  queue: { submit: (cmdBufs: unknown[]) => void };
  destroy?: () => void;
}

const WGSL_TRIANGLE_PROBE = /* wgsl */ `
@vertex
fn vsMain(@builtin(vertex_index) idx : u32) -> @builtin(position) vec4<f32> {
  var pos = array<vec2<f32>, 3>(
    vec2<f32>(0.0, 0.5),
    vec2<f32>(-0.5, -0.5),
    vec2<f32>(0.5, -0.5)
  );
  let p = pos[idx];
  return vec4<f32>(p.x, p.y, 0.0, 1.0);
}

@fragment
fn fsMain() -> @location(0) vec4<f32> {
  return vec4<f32>(0.86, 0.15, 0.15, 1.0);
}
`;

export async function runWebGpuSpike(): Promise<WebGpuSpikeReport> {
  const nav = typeof navigator !== 'undefined'
    ? (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<GpuAdapterLike | null> } })
    : undefined;

  let webgpuSupported = false;
  let adapterDescription = 'Unavailable in current runtime';
  let limitsMaxTexture2D: number | '[Unknown]' = '[Unknown]';
  let webgpuMiniPassMs: number | '[Unknown]' = '[Unknown]';

  if (nav?.gpu) {
    try {
      const adapter = await nav.gpu.requestAdapter();
      if (adapter) {
        webgpuSupported = true;
        const info = adapter.info;
        adapterDescription =
          info?.description ||
          [info?.vendor, info?.architecture].filter(Boolean).join(' / ') ||
          'WebGPU Adapter Present';
        limitsMaxTexture2D = adapter.limits?.maxTextureDimension2D ?? '[Unknown]';

        const device = await adapter.requestDevice();
        const t0 = performance.now();
        device.createShaderModule({ code: WGSL_TRIANGLE_PROBE });
        const encoder = device.createCommandEncoder();
        device.queue.submit([encoder.finish()]);
        webgpuMiniPassMs = Number((performance.now() - t0).toFixed(3));
        device.destroy?.();
      }
    } catch {
      adapterDescription = '[Unknown] Adapter request failed';
    }
  }

  let webgl2Supported = false;
  let webgl2MiniPassMs: number | '[Unknown]' = '[Unknown]';
  if (typeof document !== 'undefined') {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 64;
      const gl = canvas.getContext('webgl2');
      if (gl) {
        webgl2Supported = true;
        const t0 = performance.now();
        gl.viewport(0, 0, 64, 64);
        gl.clearColor(0.1, 0.12, 0.15, 1);
        gl.clear(gl.COLOR_BUFFER_BIT);
        gl.finish();
        webgl2MiniPassMs = Number((performance.now() - t0).toFixed(3));
      }
    } catch {
      webgl2MiniPassMs = '[Unknown]';
    }
  }

  return {
    timestampIso: new Date().toISOString(),
    webgpuSupported,
    adapterDescription,
    limitsMaxTexture2D,
    webgpuMiniPassMs,
    webgl2Supported,
    webgl2MiniPassMs,
    parityGaps: [
      'Custom GLSL EffectComposer post-passes (LensAtmosphereShader rain refraction, bloom) require TSL node-material rewrites for WebGPURenderer.',
      'Dual-viewport Rear-View Mirror scissor pass + PMREM environment map sharing differ between WebGLRenderer and WebGPURenderer in Three r183.',
      'KTX2 / Basis Universal texture transcoding targets BC7/ASTC compression layouts across desktop & mobile adapters.',
    ],
    bundleDeltaNote:
      'Statically importing three/webgpu adds ~380-460 KB gzipped over current WebGL2 bundle budgets unless asynchronously code-split behind runtime adapter detection.',
    recommendation:
      'Keep WebGLRenderer active for Phase 3 reliability across iOS Safari, Firefox, and budget Android GPUs; revisit opt-in async WebGPURenderer once EffectComposer TSL parity and Safari WebGPU coverage stabilize.',
  };
}

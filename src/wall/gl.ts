// Minimal WebGL2 helpers. The whole site is two instanced draw calls, so there
// is no 3D library underneath.

/**
 * Compiles and links without blocking the main thread: the driver compiles in
 * the background and we poll for completion instead of forcing a stall.
 */
export async function createProgram(gl: WebGL2RenderingContext, vertexSource: string, fragmentSource: string) {
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  const program = gl.createProgram();
  const vertex = gl.createShader(gl.VERTEX_SHADER);
  const fragment = gl.createShader(gl.FRAGMENT_SHADER);
  if (!program || !vertex || !fragment) throw new Error("WebGL objects unavailable");
  gl.shaderSource(vertex, vertexSource);
  gl.shaderSource(fragment, fragmentSource);
  gl.compileShader(vertex);
  gl.compileShader(fragment);
  gl.attachShader(program, vertex);
  gl.attachShader(program, fragment);
  gl.linkProgram(program);

  if (parallel) {
    while (!gl.isContextLost() && !gl.getProgramParameter(program, parallel.COMPLETION_STATUS_KHR)) {
      await new Promise((resolve) => setTimeout(resolve, 12));
    }
  }
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    const log = [vertex, fragment].map((shader) => gl.getShaderInfoLog(shader)).join("\n") + gl.getProgramInfoLog(program);
    throw new Error(`Shader failed: ${log}`);
  }
  gl.deleteShader(vertex);
  gl.deleteShader(fragment);
  return program;
}

export function uniformMap(gl: WebGL2RenderingContext, program: WebGLProgram) {
  const map: Record<string, WebGLUniformLocation | null> = {};
  const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i += 1) {
    const info = gl.getActiveUniform(program, i);
    if (info) map[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(program, info.name);
  }
  return map;
}

/**
 * Contexts the wall should not run on: CPU rasterisers (VMs, remote desktops,
 * blocklisted drivers) are far too slow, and Mesa's Direct3D 12 bridge (Linux
 * browsers under WSL) ignores depth clears. They get the flat page instead.
 */
export function isUnfit(gl: WebGL2RenderingContext) {
  const info = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
  return /swiftshader|llvmpipe|softpipe|software|basic render|D3D12 \(/i.test(name);
}

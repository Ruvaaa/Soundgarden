import type { GLBackend, MeshDescriptor, UniformValue } from '../types';

interface UniformSlot {
  name: string;
  loc: WebGLUniformLocation;
  type: number;
  size: number;
}

interface GpuMesh {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  buffers: WebGLBuffer[];
  indexBuffer: WebGLBuffer | null;
  slots: UniformSlot[];
}

const BLEND_NONE = 'none';

/**
 * A small raw WebGL2 backend that draws the same MeshDescriptors as the Three.js
 * backend. It is the automatic fallback when Three.js cannot start, and it lets
 * the shaders be exercised without any dependency.
 */
class WebGL2Backend implements GLBackend {
  readonly kind = 'webgl2' as const;
  readonly error: string | null = null;
  private readonly gl: WebGL2RenderingContext;
  private readonly canvas: HTMLCanvasElement;
  private readonly gpu = new Map<MeshDescriptor, GpuMesh>();
  private lost = false;
  private readonly onLost = (e: Event): void => {
    e.preventDefault();
    this.lost = true;
  };
  private readonly onRestored = (): void => {
    // every GPU object died with the context: rebuild lazily on the next frame
    this.gpu.clear();
    this.lost = false;
  };

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext('webgl2', { antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL2 is not available in this browser.');
    this.gl = gl;
    this.canvas = canvas;
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    const w = Math.max(1, Math.round(width * pixelRatio));
    const h = Math.max(1, Math.round(height * pixelRatio));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.gl.viewport(0, 0, w, h);
  }

  private compile(type: number, source: string, label: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type);
    if (!sh) throw new Error('Could not create a shader.');
    gl.shaderSource(sh, `#version 300 es\n${source}`);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh) ?? '';
      gl.deleteShader(sh);
      throw new Error(`Shader compile failed (${label}): ${log}`);
    }
    return sh;
  }

  private build(mesh: MeshDescriptor): GpuMesh {
    const gl = this.gl;
    const vs = this.compile(gl.VERTEX_SHADER, mesh.vertex, `${mesh.name} vertex`);
    const fs = this.compile(gl.FRAGMENT_SHADER, mesh.fragment, `${mesh.name} fragment`);
    const program = gl.createProgram();
    if (!program) throw new Error('Could not create a program.');
    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    const names = Object.keys(mesh.attributes);
    names.forEach((n, i) => gl.bindAttribLocation(program, i, n));
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(program) ?? '';
      gl.deleteProgram(program);
      throw new Error(`Program link failed (${mesh.name}): ${log}`);
    }

    const vao = gl.createVertexArray();
    if (!vao) throw new Error('Could not create a vertex array.');
    gl.bindVertexArray(vao);
    const buffers: WebGLBuffer[] = [];
    names.forEach((n, i) => {
      const attr = mesh.attributes[n];
      if (!attr) return;
      const buf = gl.createBuffer();
      if (!buf) throw new Error('Could not create a buffer.');
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, attr.array, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, attr.itemSize, gl.FLOAT, false, 0, 0);
      buffers.push(buf);
    });
    let indexBuffer: WebGLBuffer | null = null;
    if (mesh.index) {
      indexBuffer = gl.createBuffer();
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, mesh.index, gl.STATIC_DRAW);
    }
    gl.bindVertexArray(null);

    const slots: UniformSlot[] = [];
    const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(program, i);
      if (!info) continue;
      const name = info.name.replace(/\[0\]$/, '');
      const loc = gl.getUniformLocation(program, info.name);
      if (loc) slots.push({ name, loc, type: info.type, size: info.size });
    }
    return { program, vao, buffers, indexBuffer, slots };
  }

  private setUniform(slot: UniformSlot, value: UniformValue): void {
    const gl = this.gl;
    if (typeof value === 'number') {
      gl.uniform1f(slot.loc, value);
      return;
    }
    switch (slot.type) {
      case gl.FLOAT:
        gl.uniform1fv(slot.loc, value);
        break;
      case gl.FLOAT_VEC2:
        gl.uniform2fv(slot.loc, value);
        break;
      case gl.FLOAT_VEC3:
        gl.uniform3fv(slot.loc, value);
        break;
      case gl.FLOAT_VEC4:
        gl.uniform4fv(slot.loc, value);
        break;
      default:
        break;
    }
  }

  render(meshes: readonly MeshDescriptor[]): void {
    if (this.lost) return;
    const gl = this.gl;
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    let blendState = '';
    for (const mesh of meshes) {
      if (!mesh.visible || mesh.draw.count <= 0) continue;
      let g = this.gpu.get(mesh);
      if (!g) {
        g = this.build(mesh);
        this.gpu.set(mesh, g);
      }
      gl.useProgram(g.program);
      for (const slot of g.slots) {
        const u = mesh.uniforms[slot.name];
        if (u) this.setUniform(slot, u.value);
      }
      if (mesh.blending !== blendState) {
        blendState = mesh.blending;
        if (mesh.blending === BLEND_NONE) {
          gl.disable(gl.BLEND);
        } else {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.SRC_ALPHA, mesh.blending === 'additive' ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA);
        }
      }
      gl.bindVertexArray(g.vao);
      if (mesh.mode === 'points') gl.drawArrays(gl.POINTS, 0, mesh.draw.count);
      else if (mesh.index) gl.drawElements(gl.TRIANGLES, mesh.draw.count, gl.UNSIGNED_SHORT, 0);
      else gl.drawArrays(gl.TRIANGLES, 0, mesh.draw.count);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const gl = this.gl;
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    for (const g of this.gpu.values()) {
      gl.deleteProgram(g.program);
      gl.deleteVertexArray(g.vao);
      g.buffers.forEach((b) => gl.deleteBuffer(b));
      if (g.indexBuffer) gl.deleteBuffer(g.indexBuffer);
    }
    this.gpu.clear();
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

export function createWebGL2Backend(canvas: HTMLCanvasElement): GLBackend {
  return new WebGL2Backend(canvas);
}

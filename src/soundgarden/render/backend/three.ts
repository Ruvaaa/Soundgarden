import type { GLBackend, MeshDescriptor } from '../types';

/**
 * The Three.js backend.
 *
 * It draws the same MeshDescriptors as the raw WebGL2 backend: each descriptor
 * becomes a RawShaderMaterial (GLSL ES 3.00, no Three.js built-ins), drawn as a
 * Mesh or Points object through an orthographic camera. The shaders place
 * their own vertices, so the camera and model matrices are never used.
 *
 * `three` is imported lazily so the (sizeable) library is its own chunk.
 */
type ThreeModule = typeof import('three');

interface Entry {
  mesh: MeshDescriptor;
  object: import('three').Object3D;
  geometry: import('three').BufferGeometry;
  material: import('three').RawShaderMaterial;
}

class ThreeBackend implements GLBackend {
  readonly kind = 'three' as const;
  error: string | null = null;
  private readonly THREE: ThreeModule;
  private readonly renderer: import('three').WebGLRenderer;
  private readonly scene: import('three').Scene;
  private readonly camera: import('three').OrthographicCamera;
  private readonly entries = new Map<MeshDescriptor, Entry>();

  constructor(THREE: ThreeModule, canvas: HTMLCanvasElement) {
    this.THREE = THREE;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.debug.onShaderError = (gl, _program, vertexShader, fragmentShader) => {
      // Three.js logs shader errors instead of throwing, so surface them to the runtime (which then falls back to WebGL2).
      const log = (s: WebGLShader): string => gl.getShaderInfoLog(s) ?? '';
      this.error = `Three.js shader error: ${log(vertexShader) || log(fragmentShader) || 'unknown'}`;
    };
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.autoClear = true;
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false); // false: the canvas CSS size is controlled by the page
  }

  private blending(b: MeshDescriptor['blending']): import('three').Blending {
    const T = this.THREE;
    return b === 'additive' ? T.AdditiveBlending : b === 'normal' ? T.NormalBlending : T.NoBlending;
  }

  private create(mesh: MeshDescriptor): Entry {
    const T = this.THREE;
    const geometry = new T.BufferGeometry();
    for (const [name, attr] of Object.entries(mesh.attributes)) {
      geometry.setAttribute(name, new T.BufferAttribute(attr.array, attr.itemSize));
    }
    if (mesh.index) geometry.setIndex(new T.BufferAttribute(mesh.index, 1));
    const material = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      vertexShader: mesh.vertex,
      fragmentShader: mesh.fragment,
      uniforms: mesh.uniforms, // shared by reference: the renderer mutates these every frame
      blending: this.blending(mesh.blending),
      transparent: mesh.blending !== 'none',
      depthTest: false,
      depthWrite: false,
    });
    const object = mesh.mode === 'points' ? new T.Points(geometry, material) : new T.Mesh(geometry, material);
    object.frustumCulled = false; // vertices are placed by the shader, not by a model transform
    object.renderOrder = mesh.order;
    this.scene.add(object);
    return { mesh, object, geometry, material };
  }

  render(meshes: readonly MeshDescriptor[]): void {
    const seen = new Set<MeshDescriptor>();
    for (const mesh of meshes) {
      let e = this.entries.get(mesh);
      if (!e) {
        e = this.create(mesh);
        this.entries.set(mesh, e);
      }
      seen.add(mesh);
      e.object.visible = mesh.visible && mesh.draw.count > 0;
      e.geometry.setDrawRange(0, mesh.draw.count);
    }
    for (const [mesh, e] of this.entries) if (!seen.has(mesh)) e.object.visible = false;
    this.renderer.render(this.scene, this.camera);
  }

  dispose(): void {
    for (const e of this.entries.values()) {
      this.scene.remove(e.object);
      e.geometry.dispose();
      e.material.dispose();
    }
    this.entries.clear();
    this.renderer.dispose();
  }
}

export async function createThreeBackend(canvas: HTMLCanvasElement): Promise<GLBackend> {
  const THREE = await import('three');
  return new ThreeBackend(THREE, canvas);
}

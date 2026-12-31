import * as THREE from 'three';
import { QUALITY, ENV, COLORS, DESIGN } from '../config/visualConfig';

/**
 * SceneManager — 渲染器 / 相机 / 渲染目标 / 坐标换算
 *
 * 渲染管线（每帧）:
 *   1. scene        → rtScene (WebGLRenderTarget)
 *   2. rtScene      → 全屏 ASCII 后处理四边形（直出屏幕）
 *   3. overlayScene → 叠加锐利线条/辉光（裂隙边缘、流星核心、光束）
 */
export class SceneManager {
  renderer: THREE.WebGLRenderer;
  scene = new THREE.Scene();
  overlayScene = new THREE.Scene();
  camera: THREE.PerspectiveCamera;
  rt: THREE.WebGLRenderTarget;

  postScene = new THREE.Scene();
  postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  postQuad: THREE.Mesh;

  viewW = 1;
  viewH = 1;
  zoom = 1;
  targetZoom = 1;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      alpha: false,
      powerPreference: 'high-performance',
    });
    if (!this.renderer.getContext()) throw new Error('WebGL unavailable');
    this.renderer.setClearColor(new THREE.Color(COLORS.void), 1);
    this.renderer.autoClear = true;
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(45, 1, 0.1, 100);
    this.camera.position.z = 12;

    this.rt = new THREE.WebGLRenderTarget(2, 2, {
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
    });

    this.postQuad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.postQuad.frustumCulled = false;
    this.postScene.add(this.postQuad);

    this.resize();
  }

  get aspect(): number {
    return this.viewW / this.viewH;
  }

  resize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, QUALITY.dprCap);

    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h);
    this.rt.setSize(Math.round(w * dpr), Math.round(h * dpr));

    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();

    // z=0 平面上的可视世界尺寸（受 zoom 影响，resize 时按当前 zoom 计算）
    this.updateView();
  }

  /** 相机 z 变化后重新计算可视范围 */
  updateView(): void {
    const dist = this.camera.position.z;
    this.viewH = 2 * Math.tan((this.camera.fov * Math.PI) / 360) * dist;
    this.viewW = this.viewH * this.camera.aspect;
  }

  /** 视口分数坐标 → z=0 平面世界坐标（y 轴向下为正的屏幕系 → 世界系） */
  fractionToWorld(fx: number, fy: number): THREE.Vector3 {
    return new THREE.Vector3((fx - 0.5) * this.viewW, (0.5 - fy) * this.viewH, 0);
  }

  worldToUV(v: THREE.Vector3): THREE.Vector2 {
    const p = v.clone().project(this.camera);
    return new THREE.Vector2(p.x * 0.5 + 0.5, p.y * 0.5 + 0.5);
  }

  /** 指针屏幕像素 → uv */
  pointerToUV(clientX: number, clientY: number): THREE.Vector2 {
    return new THREE.Vector2(clientX / window.innerWidth, 1 - clientY / window.innerHeight);
  }

  /** uv → z=0 平面世界坐标 */
  uvToWorld(uv: THREE.Vector2): THREE.Vector3 {
    const ndc = new THREE.Vector3(uv.x * 2 - 1, uv.y * 2 - 1, 0.5);
    ndc.unproject(this.camera);
    const dir = ndc.sub(this.camera.position).normalize();
    const t = -this.camera.position.z / dir.z;
    return this.camera.position.clone().add(dir.multiplyScalar(t));
  }

  /** 世界长度 → aspect 修正 uv（"square"空间，y 单位 = 视口高度） */
  worldLenToSq(len: number): number {
    return len / this.viewH;
  }

  /** 每帧渲染：场景 → ASCII 后处理 → 叠加层 */
  render(postMaterial: THREE.Material): void {
    const r = this.renderer;
    this.postQuad.material = postMaterial;

    r.setRenderTarget(this.rt);
    r.clear();
    r.render(this.scene, this.camera);

    r.setRenderTarget(null);
    r.clear();
    r.render(this.postScene, this.postCamera);

    r.autoClear = false;
    r.clearDepth();
    r.render(this.overlayScene, this.camera);
    r.autoClear = true;
  }

  dispose(): void {
    this.rt.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}

/** 设计基准宽高比：用于在小屏时保持构图关系的换算 */
export const DESIGN_ASPECT = DESIGN.width / DESIGN.height;
export const IS_MOBILE = ENV.mobile;

import * as THREE from 'three';
import { MOON_VERT, MOON_FRAG } from '../shaders/moon';
import { LAYOUT } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/** 自转速度（rad/s）：一圈约 2 分钟，肉眼可辨但保持沉静 */
const ROTATION_SPEED = 0.08; // rad/s：肉眼可辨的自转（约 79s 一圈）

/**
 * Moon — 月球（LUNAR MATRIX 的"灰度基底"）
 * 程序化月面（噪声 + 陨石坑）以灰度渲染进场景目标，再由 ASCII 引擎映射为字符矩阵。
 * 颜色永远不在月面着色器中产生；共振态仅在射线命中区域提升亮度（克制的晕染）。
 */
export class Moon {
  readonly mesh: THREE.Mesh;
  readonly material: THREE.ShaderMaterial;
  readonly group = new THREE.Group();

  constructor(private sm: SceneManager) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: MOON_VERT,
      fragmentShader: MOON_FRAG,
      uniforms: {
        uTime: { value: 0 },
        uIntro: { value: 0 },
        uBeamDir: { value: new THREE.Vector3(-1, 0.3, 0) },
        uBeamLevel: { value: 0 },
        uPulseDir: { value: new THREE.Vector3(0, 0, 1) },
        uPulseTime: { value: -1 },
        uModel: { value: new THREE.Matrix4() },
        uRayOrigin: { value: new THREE.Vector3() },
        uRayDir: { value: new THREE.Vector2(1, 0) },
        uConeSpread: { value: 0.14 },
        uConePx: { value: 0.25 },
        uResLevel: { value: 0 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.SphereGeometry(1, 128, 80), this.material);
    this.material.uniforms.uModel.value = this.mesh.matrixWorld;
    this.group.add(this.mesh);
    this.group.position.z = -0.5;
    this.sm.scene.add(this.group);
    this.layout();
  }

  get radius(): number {
    return this.mesh.scale.x;
  }

  get center(): THREE.Vector3 {
    return this.group.position;
  }

  /** 根据当前视口重新定位/缩放（中心 ≈ 78% X, 91% Y，直径 ≈ 70% 视口高） */
  layout(): void {
    const c = this.sm.fractionToWorld(LAYOUT.moon.x, LAYOUT.moon.y);
    this.group.position.set(c.x, c.y, -0.5);
    const r = (LAYOUT.moon.diameter / 2) * this.sm.viewH;
    this.mesh.scale.setScalar(r);
  }

  /** @returns 点击点在物体空间的单位方向（用于脉冲）或 null */
  hitTest(raycaster: THREE.Raycaster): THREE.Vector3 | null {
    const hit = raycaster.intersectObject(this.mesh, false)[0];
    if (!hit) return null;
    return this.mesh.worldToLocal(hit.point.clone()).normalize();
  }

  pulse(dirObject: THREE.Vector3): void {
    this.material.uniforms.uPulseDir.value.copy(dirObject);
    this.material.uniforms.uPulseTime.value = 0;
  }

  /**
   * 设置共振彩光射线参数（世界系）
   * @param coneSpread 半宽斜率（sq 单位，与后处理一致）
   * @param conePxWorld 24px 对应的世界长度
   */
  setRay(origin: THREE.Vector3, angle: number, coneSpread: number, conePxWorld: number, resLevel: number): void {
    const u = this.material.uniforms;
    (u.uRayOrigin.value as THREE.Vector3).copy(origin);
    (u.uRayDir.value as THREE.Vector2).set(Math.cos(angle), Math.sin(angle));
    u.uConeSpread.value = coneSpread;
    u.uConePx.value = conePxWorld;
    u.uResLevel.value = resLevel;
  }

  tick(dt: number, beamDir: THREE.Vector3, beamLevel: number, introTime: number): void {
    const u = this.material.uniforms;
    this.mesh.rotation.y += dt * ROTATION_SPEED;
    if (u.uPulseTime.value >= 0) u.uPulseTime.value += dt;
    const k = THREE.MathUtils.clamp((introTime - 0.5) / 2.2, 0, 1);
    u.uIntro.value = k * k * (3 - 2 * k);
    u.uBeamDir.value.copy(beamDir);
    u.uBeamLevel.value = beamLevel;
    u.uTime.value += dt;
  }

  dispose(): void {
    this.sm.scene.remove(this.group);
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

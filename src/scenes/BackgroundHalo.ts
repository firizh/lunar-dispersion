import * as THREE from 'three';
import { HALO_VERT, HALO_FRAG } from '../shaders/atmosphere';
import { visual } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/**
 * BackgroundHalo — 背景呼吸光晕
 * 位于星点之后的远景平面：左上角多色（青绿/靛蓝/灰紫/洋红/暖金/翠绿）低频呼吸，亮度克制。
 */
export class BackgroundHalo {
  private mesh: THREE.Mesh;
  private mat: THREE.ShaderMaterial;

  constructor(private sm: SceneManager) {
    this.mat = new THREE.ShaderMaterial({
      vertexShader: HALO_VERT,
      fragmentShader: HALO_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: false,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uTime: { value: 0 },
        uAspect: { value: 1 },
        uIntro: { value: 0 },
        uSpeed: { value: 1 },
      },
    });
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.mat);
    this.mesh.renderOrder = -10;
    this.mesh.frustumCulled = false;
    this.sm.scene.add(this.mesh);
    this.layout();
  }

  layout(): void {
    const W = this.sm.viewW;
    const H = this.sm.viewH;
    this.mesh.position.set(0, 0, -9);
    // 覆盖 z=0 平面的可视范围（相机 z=12，平面在 z=-9 → 距离比 21/12）
    const k = 21 / 12;
    this.mesh.scale.set(W * k, H * k, 1);
    this.mat.uniforms.uAspect.value = W / H;
  }

  tick(t: number, introTime: number): void {
    const k = THREE.MathUtils.clamp(introTime / 3, 0, 1);
    this.mat.uniforms.uIntro.value = k * k * (3 - 2 * k);
    this.mat.uniforms.uTime.value = t;
    this.mat.uniforms.uSpeed.value = visual.starfieldSpeed;
  }

  dispose(): void {
    this.sm.scene.remove(this.mesh);
    this.mesh.geometry.dispose();
    this.mat.dispose();
  }
}

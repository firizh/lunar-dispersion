import * as THREE from 'three';
import { ASCII_VERT, ASCII_FRAG } from '../shaders/ascii';
import { CharacterMapper } from './CharacterMapper';
import { modeToUniform } from './SpectrumMapper';
import { COLORS, visual, QUALITY, CONE } from '../config/visualConfig';
import type { SceneManager } from '../core/SceneManager';

/** 每帧由 main 注入的帧态（UV 为 0..1；半径/半宽为 aspect 修正单位） */
export interface FrameState {
  anomalyUV: THREE.Vector2;
  anomalyRadiusSq: number;
  anomalyAngle: number;
  anomalyState: number;
  /** 共振态强度 0..1：仅 RESONANCE 时 > 0，驱动不可见光锥的逐字符染色 */
  resLevel: number;
  meteorUV: THREE.Vector2;
  meteorIntensity: number;
  intro: number;
}

/**
 * ASCIIEngine — 全屏 ASCII 后处理
 * 由 SceneManager.postQuad 使用；把场景渲染目标重采样为字符矩阵，
 * 并在此施加裂隙扭曲、边缘色差、共振光锥染色与流星扰动。
 */
export class ASCIIEngine {
  material: THREE.ShaderMaterial;
  readonly mapper = new CharacterMapper();
  private lastCharset = -1;
  private lastMode = -1;
  private sizeBuf = new THREE.Vector2();

  constructor(private sm: SceneManager) {
    this.material = new THREE.ShaderMaterial({
      vertexShader: ASCII_VERT,
      fragmentShader: ASCII_FRAG,
      depthTest: false,
      depthWrite: false,
      uniforms: {
        tScene: { value: this.sm.rt.texture },
        tGlyphs: { value: this.mapper.texture },
        uRes: { value: new THREE.Vector2(1, 1) },
        uCell: { value: 7 },
        uGlyphCount: { value: this.mapper.glyphCount },
        uTime: { value: 0 },
        uAscii: { value: 1 },
        uMode: { value: 1 },
        uGrid: { value: 0 },
        uIntro: { value: 0 },
        uBg: { value: new THREE.Color(COLORS.void) },
        uDispersion: { value: 0.5 },
        uDistortion: { value: 1 },
        uAnomaly: { value: new THREE.Vector2(0.5, 0.66) },
        uAnomalyR: { value: 0.13 },
        uAnomalyAngle: { value: 0 },
        uAnomalyState: { value: 0 },
        uResLevel: { value: 0 },
        uConeSpread: { value: CONE.spreadBase },
        uConePx: { value: 24 / 900 },
        uMeteor: { value: new THREE.Vector2(-10, -10) },
        uMeteorInt: { value: 0 },
      },
    });
  }

  /** 光锥半宽参数（sq 单位）：along * (0.14 + dispersion * 0.24) + 24px */
  get coneSpread(): number {
    return CONE.spreadBase + visual.dispersion * CONE.spreadDisp;
  }

  /** 每帧同步所有视觉参数 → uniforms */
  update(t: number, st: FrameState): void {
    const u = this.material.uniforms;
    u.uTime.value = t;

    // 字符集 / 模式变更
    if (visual.charsetIndex !== this.lastCharset) {
      this.lastCharset = visual.charsetIndex;
      this.mapper.build(visual.charsetIndex);
      u.uGlyphCount.value = this.mapper.glyphCount;
      u.tGlyphs.value = this.mapper.texture;
    }
    const mu = modeToUniform(visual.mode);
    if (mu !== this.lastMode) {
      this.lastMode = mu;
      u.uMode.value = mu;
    }

    // 分辨率与字符密度（cell 尺寸 = 基准 / 密度，单位：设备像素）
    this.sm.renderer.getDrawingBufferSize(this.sizeBuf);
    u.uRes.value.copy(this.sizeBuf);
    const dpr = this.sm.renderer.getPixelRatio();
    u.uCell.value = (QUALITY.cell * dpr) / visual.asciiDensity;

    u.uAscii.value = visual.asciiEnabled ? 1 : 0;
    u.uGrid.value = visual.gridVisible ? 1 : 0;
    u.uIntro.value = st.intro;
    u.uDispersion.value = visual.dispersion;
    u.uDistortion.value = visual.distortionStrength;

    u.uAnomaly.value.copy(st.anomalyUV);
    u.uAnomalyR.value = st.anomalyRadiusSq;
    u.uAnomalyAngle.value = st.anomalyAngle;
    u.uAnomalyState.value = st.anomalyState;
    u.uResLevel.value = st.resLevel;
    u.uConeSpread.value = this.coneSpread;
    u.uConePx.value = CONE.px / this.sizeBuf.y; // 24px → sq 单位
    u.uMeteor.value.copy(st.meteorUV);
    u.uMeteorInt.value = st.meteorIntensity;
  }
}

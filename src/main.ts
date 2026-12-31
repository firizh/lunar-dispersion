import * as THREE from 'three';
import { SceneManager } from './core/SceneManager';
import { AnimationManager } from './core/AnimationManager';
import { InteractionManager } from './core/InteractionManager';
import { events } from './core/EventManager';
import { ASCIIEngine } from './ascii/ASCIIEngine';
import { lightPhase } from './ascii/SpectrumMapper';
import { StarField } from './scenes/StarField';
import { Nebula } from './scenes/Nebula';
import { Moon } from './scenes/Moon';
import { LunarDust } from './scenes/LunarDust';
import { SpatialAnomaly } from './scenes/SpatialAnomaly';
import { MeteorSystem } from './scenes/Meteor';
import { HUD } from './ui/HUD';
import { ControlPanel } from './ui/ControlPanel';
import { visual, COLORS, ENV } from './config/visualConfig';
import { showFallback } from './fallback';

/**
 * LUNAR DISPERSION — 入口
 * 组装：场景 → ASCII 后处理 → 叠加层 → 交互 → HUD，并驱动揭幕序列。
 */
function boot(): void {
  const stage = document.getElementById('stage') as HTMLElement;
  const hudRoot = document.getElementById('hud') as HTMLElement;

  let sm: SceneManager;
  try {
    sm = new SceneManager(stage);
  } catch (err) {
    console.warn('[LUNAR DISPERSION] WebGL unavailable, falling back to Canvas 2D:', err);
    stage.remove();
    showFallback();
    runLoaderSequence(() => void 0);
    return;
  }

  // ---- 模块 ----
  const anim = new AnimationManager();
  anim.pauseFlag = () => visual.paused;
  const ascii = new ASCIIEngine(sm);
  const moon = new Moon(sm);
  const stars = new StarField(sm);
  const nebula = new Nebula(sm);
  const anomaly = new SpatialAnomaly(sm);
  anomaly.beamTarget = moon.center;
  const dust = new LunarDust(sm, moon, ascii.mapper);
  const meteors = new MeteorSystem(sm);
  const hud = new HUD(hudRoot);
  const panel = new ControlPanel(hudRoot, {
    spawnMeteor: () => meteors.spawnNow(),
    reset: () => interaction.resetAll(),
  });
  const interaction = new InteractionManager(sm, anim, anomaly, moon, meteors);
  interaction.onReset = () => panel.apply();
  // 调试/验证钩子（无头验证脚本使用）
  (window as unknown as { __ld: unknown }).__ld = {
    spawnMeteor: () => meteors.spawnNow(),
    hoverAnomaly: (on: boolean) => anomaly.setHover(on),
    state: () => ({
      prism: anomaly.label,
      beam: anomaly.beamLevel,
      fps: anim.fps,
      uMode: ascii.material.uniforms.uMode.value,
      uIntro: ascii.material.uniforms.uIntro.value,
      uCell: ascii.material.uniforms.uCell.value,
      uRes: [ascii.material.uniforms.uRes.value.x, ascii.material.uniforms.uRes.value.y],
      charset: ascii.mapper.chars,
    }),
    raw: (on: boolean) => { visual.asciiEnabled = !on; },
    /** 验证用：场景累计时钟（暂停时应冻结） */
    clock: () => anim.time,
    /** 验证用：点击当前活动流星的头部（触发 METEOR COLLAPSE） */
    clickMeteor: async () => {
      const m = meteors.active();
      if (!m) return false;
      const uv = m.headUV;
      const x = uv.x * window.innerWidth;
      const y = (1 - uv.y) * window.innerHeight;
      const el = sm.renderer.domElement;
      const target = el as unknown as { setPointerCapture?: (id: number) => void };
      for (const type of ['pointerdown', 'pointerup']) {
        el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0 }));
      }
      void target;
      return true;
    },
  };

  events.on('charset:change', () => dust.rebuildGlyphs(ascii.mapper));
  events.on('meteor:collapse', () => {
    anomaly.resonance(2.2);
    hud.toast('AN EVENT HAS BEEN RECORDED.');
  });
  events.on('moon:pulse', () => dust.burst());

  sm.renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    hud.toast('RENDERER CONTEXT LOST — SWITCHING TO FALLBACK.');
    setTimeout(() => {
      anim.stop();
      [stars, nebula, moon, dust, anomaly, meteors].forEach((o) => o.dispose());
      sm.dispose();
      stage.remove();
      showFallback();
    }, 1200);
  });

  // ---- 揭幕 ----
  let introStart = -1;
  const INTRO_DONE = 6;
  void INTRO_DONE;
  runLoaderSequence(() => {
    stage.classList.add('on');
    introStart = 0; // 在第一帧设为 clock
    anim.start();
  });

  // ---- 主循环 ----
  let hudAccum = 0;
  let lastProx = 0;
  const moonUV = new THREE.Vector2();
  const push = new THREE.Vector3();

  anim.add((dt, t) => {
    if (introStart < 0) introStart = t;
    const introT = t - introStart;

    interaction.tick(dt);
    stars.tick(t, interaction.parallax, introT);
    nebula.tick(t, interaction.parallax, introT);
    anomaly.tick(dt, t, introT);

    moonUV.copy(sm.worldToUV(moon.center));
    const moonRSq = moon.radius / sm.viewH;
    const m = meteors.tick(introT > 3, dt, t, anomaly.center, anomaly.radius, moonUV, moonRSq, introT);
    if (m.proximity > 0) {
      interaction.noteMeteorProximity(m.proximity, 1.5);
      if (m.proximity > 0.5 && lastProx <= 0.5) anomaly.resonance(1.5);
    } else if (lastProx > 0) {
      interaction.noteMeteorProximity(0);
    }
    lastProx = m.proximity;
    push.copy(m.push);

    const beamDir = anomaly.center.clone().sub(moon.center).normalize();
    moon.tick(dt, beamDir, anomaly.beamLevel, introT);
    dust.tick(t, dt, interaction.parallax, push, introT);

    // 后处理帧态
    ascii.update(t, {
      anomalyUV: anomaly.uv,
      anomalyRadiusSq: anomaly.radiusSq,
      anomalyAngle: anomaly.angle,
      anomalyState: anomaly.state,
      beamA: anomaly.uv,
      beamB: moonUV,
      beamWidth: anomaly.beamWidthSq,
      beamLevel: anomaly.beamLevel,
      meteorUV: meteors.active()?.headUV ?? new THREE.Vector2(-10, -10),
      meteorIntensity: m.moonDisturb,
      intro: THREE.MathUtils.clamp(introT / 2.5, 0, 1),
    });

    sm.render(ascii.material);

    // HUD 节流刷新
    hudAccum += dt;
    if (hudAccum > 0.5) {
      hudAccum = 0;
      hud.refresh(anim.fps, lightPhase(anomaly.beamLevel, visual.dispersion, anomaly.label === 'RESONANCE'), anomaly.beamLevel);
      panel.tick();
    }
  });

  // ---- 尺寸变化 ----
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    sm.resize();
    moon.layout();
    anomaly.layout();
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      stars.rebuild();
      nebula.rebuild();
    }, 250) as unknown as number;
    events.emit('resize');
  });

  // 清理（页面隐藏时暂停已由 AnimationManager 处理）
  window.addEventListener('pagehide', () => {
    anim.stop();
    [stars, nebula, moon, dust, anomaly, meteors].forEach((o) => o.dispose());
    sm.dispose();
  });

  void COLORS;
  void ENV;
  void visual;
}

/** 启动序列：逐行显示 [OK]，随后 OPTICAL SYSTEM READY. */
function runLoaderSequence(onDone: () => void): void {
  const loader = document.getElementById('loader') as HTMLElement;
  const lines = Array.from(loader.querySelectorAll('.loader-line')) as HTMLElement[];
  const ready = loader.querySelector('.loader-ready') as HTMLElement;
  const step = ENV.reducedMotion ? 120 : 320;
  lines.forEach((l, i) => {
    setTimeout(() => {
      l.classList.add('show');
      (l.querySelector('.ok') as HTMLElement).textContent = '[OK]';
    }, step * (i + 1));
  });
  setTimeout(() => ready.classList.add('show'), step * 5);
  setTimeout(() => {
    loader.classList.add('done');
    onDone();
    setTimeout(() => loader.remove(), 1000);
  }, step * 6);
}

boot();

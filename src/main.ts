import * as THREE from 'three';
import { SceneManager } from './core/SceneManager';
import { AnimationManager } from './core/AnimationManager';
import { InteractionManager } from './core/InteractionManager';
import { events } from './core/EventManager';
import { ASCIIEngine } from './ascii/ASCIIEngine';
import { lightPhase } from './ascii/SpectrumMapper';
import { StarField } from './scenes/StarField';
import { Nebula, type NebulaInput } from './scenes/Nebula';
import { BackgroundHalo } from './scenes/BackgroundHalo';
import { Moon } from './scenes/Moon';
import { LunarDust } from './scenes/LunarDust';
import { SpatialAnomaly } from './scenes/SpatialAnomaly';
import { MeteorSystem } from './scenes/Meteor';
import { HUD } from './ui/HUD';
import { ControlPanel } from './ui/ControlPanel';
import { visual, ENV, CONE, RESONANCE_SECONDS } from './config/visualConfig';
import { t, applyI18n } from './i18n';
import { showFallback } from './fallback';

/**
 * LUNAR DISPERSION — 入口
 * 组装：场景 → ASCII 后处理 → 叠加层 → 交互 → HUD，并驱动揭幕序列。
 */
function boot(): void {
  applyI18n(document); // 默认中文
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
  const halo = new BackgroundHalo(sm);
  const moon = new Moon(sm);
  const stars = new StarField(sm);
  const nebula = new Nebula(sm);
  const anomaly = new SpatialAnomaly(sm);
  const dust = new LunarDust(sm, moon, ascii.mapper);
  const meteors = new MeteorSystem(sm, ascii.mapper.dustTexture, ascii.mapper.dustCount);
  const hud = new HUD(hudRoot);
  const panel = new ControlPanel(hud.topright, {
    spawnMeteor: () => meteors.spawnNow(),
    resonance: () => anomaly.resonance(RESONANCE_SECONDS),
    reset: () => interaction.resetAll(),
  });
  const interaction = new InteractionManager(sm, anim, anomaly, moon, meteors);
  interaction.onReset = () => panel.apply();

  // 调试 / 验证钩子
  (window as unknown as { __ld: unknown }).__ld = {
    spawnMeteor: () => meteors.spawnNow(),
    hoverAnomaly: (on: boolean) => anomaly.setHover(on),
    resonance: () => anomaly.resonance(RESONANCE_SECONDS),
    vertexScreen: (i: number) => {
      const v = anomaly.vertexWorld(i);
      const uv = sm.worldToUV(v);
      return { x: uv.x * window.innerWidth, y: (1 - uv.y) * window.innerHeight };
    },
    state: () => ({
      prism: anomaly.label,
      res: anomaly.resLevel,
      beam: anomaly.resLevel,
      angle: anomaly.angle,
      hint: anomaly.hintVertex,
      drag: anomaly.dragMode,
      fps: anim.fps,
      lang: document.documentElement.lang,
      uMode: ascii.material.uniforms.uMode.value,
      uResLevel: ascii.material.uniforms.uResLevel.value,
    }),
    clock: () => anim.time,
    /** 验证用：指针 → 世界坐标 与顶点 0 的实际距离 */
    probe: (x: number, y: number) => {
      const uv = sm.pointerToUV(x, y);
      const w = sm.uvToWorld(uv);
      const v = anomaly.vertexWorld(0);
      return { uv: [uv.x, uv.y], w: [w.x, w.y, w.z], v: [v.x, v.y, v.z], hit: anomaly.hitTestVertex(w), rr: anomaly.vertexHitRadius, hint: anomaly.hintVertex };
    },
    /** 验证用：按固定步长推进场景时间 */
    advance: (seconds: number) => {
      const steps = Math.max(1, Math.round(seconds / 0.05));
      for (let i = 0; i < steps; i++) {
        anim.advance(0.05);
        update(0.05, anim.time);
      }
      sm.render(ascii.material);
    },
    meteorInfo: () => meteors.active()?.info() ?? null,
    meteorsActive: () => meteors.activeList().map((m) => m.info()),
    moonRotation: () => moon.mesh.rotation.y,
    anomalyUV: () => { const u = anomaly.uv; return [u.x, u.y]; },
    meteorCount: () => meteors.activeCount(),
    /** 验证用：裂隙中心屏幕 px */
    anomalyPx: () => {
      const uv = anomaly.uv;
      return [Math.round(uv.x * window.innerWidth), Math.round((1 - uv.y) * window.innerHeight)];
    },
    raw: (on: boolean) => { visual.asciiEnabled = !on; },
    countDust: () => {
      // 读取几何顶点数（验证月尘上限）
      return (sm.overlayScene.children.find((o) => (o as THREE.Points).geometry?.getAttribute('aGlyph') && (o as THREE.Points).geometry.getAttribute('aColor')) as THREE.Points | undefined)?.geometry?.getAttribute('position')?.count ?? -1;
    },
    clickMeteor: async () => {
      const m = meteors.active();
      if (!m) return false;
      const uv = m.headUV;
      const x = uv.x * window.innerWidth;
      const y = (1 - uv.y) * window.innerHeight;
      const el = sm.renderer.domElement;
      for (const type of ['pointerdown', 'pointerup']) {
        el.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0 }));
      }
      return true;
    },
  };
  void halo;
  void CONE;

  events.on('charset:change', () => dust.rebuildGlyphs(ascii.mapper));
  events.on('meteor:collapse', () => {
    anomaly.resonance(RESONANCE_SECONDS);
    hud.toast('toast.event');
  });
  events.on('moon:pulse', () => dust.burst());

  sm.renderer.domElement.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    hud.toast('toast.context');
    setTimeout(() => {
      anim.stop();
      [halo, stars, nebula, moon, dust, anomaly, meteors].forEach((o) => o.dispose());
      sm.dispose();
      stage.remove();
      showFallback();
    }, 1200);
  });

  // ---- 揭幕 ----
  let introStart = -1;
  runLoaderSequence(() => {
    stage.classList.add('on');
    introStart = 0;
    anim.start();
  });

  // ---- 主循环 ----
  let hudAccum = 0;
  let lastProx = 0;
  const moonUV = new THREE.Vector2();
  const push = new THREE.Vector3();
  const rayDir3 = new THREE.Vector3();
  const meteorOffUV = new THREE.Vector2(-10, -10);
  let lastRes = 0;
  const nebulaInput: NebulaInput = { pointer: new THREE.Vector2(), anomalyUV: new THREE.Vector2(), anomalyStrength: 0.14 };

  const update = (dt: number, t: number) => {
    if (introStart < 0) introStart = t;
    const introT = t - introStart;

    interaction.tick(dt);
    // 星云 / 背景：指针视差（NDC）+ 裂隙透镜强度（active + resonance×0.8）
    nebulaInput.pointer.copy(interaction.parallax);
    nebulaInput.anomalyUV.copy(anomaly.uv);
    nebulaInput.anomalyStrength = 0.14 + anomaly.state + anomaly.resLevel * 0.8;
    halo.tick(t, introT, nebulaInput);
    stars.tick(t, interaction.parallax, introT);
    nebula.tick(t, introT, nebulaInput);
    anomaly.tick(dt, t, introT);

    moonUV.copy(sm.worldToUV(moon.center));
    const moonRSq = moon.radius / sm.viewH;
    const m = meteors.tick(introT > 3, dt, t, anomaly.center, anomaly.radius, moonUV, moonRSq, introT);
    if (m.proximity > 0) {
      interaction.noteMeteorProximity(m.proximity, 1.5);
    } else if (lastProx > 0) {
      interaction.noteMeteorProximity(0);
    }
    lastProx = m.proximity;
    push.copy(m.push);

    // 月球：共振彩光射线（世界系）+ 命中区域晕染
    const conePxWorld = (CONE.px / Math.max(1, window.innerHeight)) * sm.viewH;
    moon.setRay(anomaly.center, anomaly.angle, ascii.coneSpread, conePxWorld, anomaly.resLevel);
    // 朝向裂隙的亮度加成：仅在共振时
    rayDir3.copy(anomaly.center).sub(moon.center).normalize();
    moon.tick(dt, rayDir3, anomaly.resLevel, introT);
    dust.tick(t, dt, interaction.parallax, push, introT);

    // 后处理帧态：光锥顶点 = 裂隙中心，方向 = 裂隙角
    ascii.update(t, {
      anomalyUV: anomaly.uv,
      anomalyRadiusSq: anomaly.radiusSq,
      anomalyAngle: anomaly.angle,
      anomalyState: anomaly.state,
      resLevel: anomaly.resLevel,
      meteorUV: meteors.active()?.headUV ?? meteorOffUV,
      meteorIntensity: m.moonDisturb,
      intro: THREE.MathUtils.clamp(introT / 2.5, 0, 1),
    });

    // HUD 节流刷新
    hudAccum += dt;
    if (hudAccum > 0.5) {
      hudAccum = 0;
      const rising = anomaly.resLevel >= lastRes - 1e-4;
      lastRes = anomaly.resLevel;
      hud.refresh(anim.fps, lightPhase(anomaly.resLevel, visual.dispersion, rising), anomaly.resLevel);
      panel.tick();
    }
  };

  // 渲染循环：场景更新 + 渲染
  anim.add((dt, t) => {
    update(dt, t);
    sm.render(ascii.material);
  });

  // ---- 尺寸变化 ----
  let resizeTimer = 0;
  const onResize = (): void => {
    sm.resize();
    moon.layout();
    anomaly.layout();
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      stars.rebuild();
      nebula.rebuild();
    }, 250) as unknown as number;
    events.emit('resize');
  };
  window.addEventListener('resize', onResize);

  // 清理（页面隐藏时暂停已由 AnimationManager 处理）
  window.addEventListener('pagehide', () => {
    anim.stop();
    [halo, stars, nebula, moon, dust, anomaly, meteors].forEach((o) => o.dispose());
    sm.dispose();
  });
}

/** 启动序列：逐行显示 [OK]，随后系统就绪。 */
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

/**
 * Corazón 3D: geometría propia (contorno de Bézier extruido con bisel), material con brillo y
 * partículas. Pellizco y arrastre lo giran; dos manos en pellizco lo escalan; mano abierta lo
 * hace estallar en partículas que se vuelven a juntar. Fotos opcionales orbitan como tarjetas.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { MeshSurfaceSampler } from 'three/examples/jsm/math/MeshSurfaceSampler.js';
import { pt, type TrackedHand } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { pickPhrase } from '../../personal/phrases';
import { PhraseBanner } from '../fx/phrase';
import { drawHoldRing, HoldDetector, palmCenter, token } from '../hold';
import type { Experience, ExperienceContext } from '../types';
import { HEART_META } from './meta';

const N_PARTICLES = 2600;
const MAX_CARDS = 6;

/** Contorno del corazón con curvas de Bézier (punta abajo), centrado en el origen. */
function heartShape(): THREE.Shape {
  const s = new THREE.Shape();
  s.moveTo(0, -1.25);
  s.bezierCurveTo(-0.35, -0.95, -1.35, -0.35, -1.35, 0.35);
  s.bezierCurveTo(-1.35, 0.95, -0.85, 1.2, -0.5, 1.2);
  s.bezierCurveTo(-0.2, 1.2, 0, 1.0, 0, 0.75);
  s.bezierCurveTo(0, 1.0, 0.2, 1.2, 0.5, 1.2);
  s.bezierCurveTo(0.85, 1.2, 1.35, 0.95, 1.35, 0.35);
  s.bezierCurveTo(1.35, -0.35, 0.35, -0.95, 0, -1.25);
  return s;
}

function dotTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d')!;
  const g = x.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.3, 'rgba(255,220,235,0.8)');
  g.addColorStop(1, 'rgba(255,122,168,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Phase = 'idle' | 'exploding' | 'returning';

export class HeartExperience implements Experience {
  readonly id = HEART_META.id;
  readonly title = HEART_META.title;
  readonly legend = HEART_META.legend;

  private d = new Disposer();
  private raf = 0;

  mount(ctx: ExperienceContext): void {
    const { stage, engine, personal, hud } = ctx;
    const canvas = stage.createLayer('heart-layer');
    const ui = stage.createLayer('heart-ui');
    const uctx = ui.getContext('2d')!;
    this.d.add(() => {
      canvas.remove();
      ui.remove();
    });

    const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(stage.dpr);
    renderer.setSize(stage.width, stage.height, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.95;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, stage.width / stage.height, 0.1, 100);
    camera.position.set(0, 0, 8);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.55;
    pmrem.dispose();

    scene.add(new THREE.AmbientLight(0xffe0ea, 0.4));
    const key = new THREE.PointLight(0xffc66d, 30, 20);
    key.position.set(3, 3, 4);
    const rim = new THREE.PointLight(0x9d8cff, 24, 20);
    rim.position.set(-4, -1, 2);
    scene.add(key, rim);

    // Geometría propia del corazón.
    const geo = new THREE.ExtrudeGeometry(heartShape(), { depth: 0.5, bevelEnabled: true, bevelThickness: 0.38, bevelSize: 0.3, bevelSegments: 10, curveSegments: 64 });
    geo.center();
    geo.computeVertexNormals();
    const mat = new THREE.MeshPhysicalMaterial({ color: 0xe0245e, emissive: 0x4a0820, emissiveIntensity: 0.5, roughness: 0.28, metalness: 0.08, clearcoat: 1, clearcoatRoughness: 0.06, sheen: 0.35, sheenColor: new THREE.Color(0xff8fb5), transparent: true });
    const heart = new THREE.Mesh(geo, mat);
    const group = new THREE.Group();
    group.add(heart);
    scene.add(group);

    // Partículas: posiciones "de casa" muestreadas sobre la superficie.
    const sampler = new MeshSurfaceSampler(heart).build();
    const home = new Float32Array(N_PARTICLES * 3);
    const pos = new Float32Array(N_PARTICLES * 3);
    const vel = new Float32Array(N_PARTICLES * 3);
    const tmp = new THREE.Vector3();
    for (let i = 0; i < N_PARTICLES; i++) {
      sampler.sample(tmp);
      home.set([tmp.x, tmp.y, tmp.z], i * 3);
    }
    pos.set(home);
    const pgeo = new THREE.BufferGeometry();
    pgeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const dot = dotTexture();
    const pmat = new THREE.PointsMaterial({ size: 0.1, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffb3cc, opacity: 0 });
    const points = new THREE.Points(pgeo, pmat);
    group.add(points);

    // Polvo de estrellas alrededor.
    const N_DUST = 260;
    const dust = new Float32Array(N_DUST * 3);
    for (let i = 0; i < N_DUST; i++) {
      const r = 2.2 + Math.random() * 2.2;
      const a = Math.random() * Math.PI * 2;
      dust.set([Math.cos(a) * r, (Math.random() - 0.5) * 3.2, Math.sin(a) * r * 0.6], i * 3);
    }
    const dgeo = new THREE.BufferGeometry();
    dgeo.setAttribute('position', new THREE.BufferAttribute(dust, 3));
    const dmat = new THREE.PointsMaterial({ size: 0.05, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xffd9a0, opacity: 0.7 });
    const dustPts = new THREE.Points(dgeo, dmat);
    scene.add(dustPts);

    // Chispas lila que orbitan el corazón en dos anillos inclinados (posiciones reutilizadas).
    const N_ORBIT = 72;
    const orbit = new Float32Array(N_ORBIT * 3);
    const orbitSeed = Array.from({ length: N_ORBIT }, (_, i) => ({ a: Math.random() * Math.PI * 2, r: 1.85 + Math.random() * 0.35, ring: i % 2, sp: 0.5 + Math.random() * 0.4 }));
    const ogeo = new THREE.BufferGeometry();
    ogeo.setAttribute('position', new THREE.BufferAttribute(orbit, 3));
    const omat = new THREE.PointsMaterial({ size: 0.09, map: dot, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: 0xc9a2ff, opacity: 0.9 });
    const orbitPts = new THREE.Points(ogeo, omat);
    scene.add(orbitPts);
    const tiltA = new THREE.Euler(1.15, 0, 0.35);
    const tiltB = new THREE.Euler(1.15, 0, -0.35);
    const ov = new THREE.Vector3();

    // Fotos como tarjetas en órbita.
    const loader = new THREE.TextureLoader();
    const cards: THREE.Mesh[] = [];
    const cardGeo = new THREE.PlaneGeometry(1, 1);
    personal.photos.slice(0, MAX_CARDS).forEach((url, i, arr) => {
      const m = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, side: THREE.DoubleSide });
      const card = new THREE.Mesh(cardGeo, m);
      card.userData.angle = (i / arr.length) * Math.PI * 2;
      loader.load(url, (tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        m.map = tex;
        m.needsUpdate = true;
        const img = tex.image as { width: number; height: number };
        const a = img.width / Math.max(1, img.height);
        card.scale.set(0.8 * Math.min(1, a), 0.8 * Math.min(1, 1 / a), 1);
        m.opacity = 0.92;
      });
      cards.push(card);
      scene.add(card);
    });

    this.d.add(() => {
      geo.dispose();
      mat.dispose();
      pgeo.dispose();
      pmat.dispose();
      dgeo.dispose();
      dmat.dispose();
      ogeo.dispose();
      omat.dispose();
      dot.dispose();
      cardGeo.dispose();
      for (const c of cards) {
        const m = c.material as THREE.MeshBasicMaterial;
        m.map?.dispose();
        m.dispose();
      }
      envTex.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
    });
    this.d.add(
      stage.onResize(() => {
        renderer.setPixelRatio(stage.dpr);
        renderer.setSize(stage.width, stage.height, false);
        camera.aspect = stage.width / stage.height;
        camera.updateProjectionMatrix();
      }),
    );

    // Interacción.
    let rotX = 0.15;
    let rotY = 0;
    let velX = 0;
    let velY = 0.35;
    let scale = 1;
    let scaleTarget = 1;
    let dragHand = -1;
    let lastPinch: [number, number] | null = null;
    let twoBaseDist = 0;
    let twoBaseScale = 1;
    let phase: Phase = 'idle';
    let phaseT = 0;
    let meshVis = 1;
    const reduced = prefersReducedMotion();

    const explode = () => {
      if (phase !== 'idle') return;
      phase = 'exploding';
      phaseT = 0;
      for (let i = 0; i < N_PARTICLES; i++) {
        const x = home[i * 3]!, y = home[i * 3 + 1]!, z = home[i * 3 + 2]!;
        const l = Math.hypot(x, y, z) || 1;
        const sp = (reduced ? 0.6 : 1.6) + Math.random() * 1.8;
        vel[i * 3] = (x / l) * sp + (Math.random() - 0.5) * 1.5;
        vel[i * 3 + 1] = (y / l) * sp + (Math.random() - 0.3) * 1.5;
        vel[i * 3 + 2] = (z / l) * sp + (Math.random() - 0.5) * 3;
      }
      pos.set(home);
    };
    const hold = new HoldDetector('open_palm', 350, explode);
    this.d.add(hold.bind(engine));
    const btn = h('button', { class: 'btn btn-ghost btn-sm heart-burst', type: 'button' }, 'Hacer estallar');
    btn.addEventListener('click', explode);
    hud.append(btn);
    this.d.add(() => btn.remove());
    // Deslizar lo hace girar rápido en esa dirección; el aplauso lo hace estallar.
    this.d.add(
      engine.bus.on('swipe', (e) => {
        if (e.label === 'pinch') return;
        if (e.dir === 'left' || e.dir === 'right') velY = e.dir === 'right' ? 9 : -9;
        else velX = e.dir === 'down' ? 6 : -6;
      }),
    );
    this.d.add(engine.bus.on('clap', () => explode()));

    // Corazón con las manos: late más rápido, brilla y dice una frase.
    const banner = new PhraseBanner('heart-phrase');
    hud.append(banner.el);
    this.d.add(() => banner.el.remove());
    let lastPhrase: string | undefined;
    let excited = false;
    let excite = 0;
    let phraseTimer = 0;
    const say = () => {
      lastPhrase = pickPhrase(personal.phrases ?? [], lastPhrase);
      banner.show(lastPhrase);
    };
    this.d.add(
      engine.bus.on('heart', (e) => {
        if (e.phase === 'start') {
          excited = true;
          say();
          window.clearInterval(phraseTimer);
          phraseTimer = window.setInterval(say, 3800);
        } else {
          excited = false;
          window.clearInterval(phraseTimer);
          window.setTimeout(() => {
            if (!excited) banner.hide();
          }, 2500);
        }
      }),
    );
    this.d.add(() => window.clearInterval(phraseTimer));

    const pinchPoint = (hand: TrackedHand): [number, number] => {
      const [ax, ay] = pt(hand, 4);
      const [bx, by] = pt(hand, 8);
      return [(ax + bx) / 2, (ay + by) / 2];
    };

    this.d.add(
      engine.bus.on('frame', (f) => {
        const pinching = f.hands.filter((hh) => hh.label === 'pinch');
        if (pinching.length >= 2) {
          const a = pinchPoint(pinching[0]!);
          const b = pinchPoint(pinching[1]!);
          const dist = Math.hypot(a[0] - b[0], (a[1] - b[1]) / (f.aspect || 1.78));
          if (twoBaseDist === 0) {
            twoBaseDist = Math.max(0.02, dist);
            twoBaseScale = scaleTarget;
          }
          scaleTarget = THREE.MathUtils.clamp((twoBaseScale * dist) / twoBaseDist, 0.45, 2.4);
          dragHand = -1;
          lastPinch = null;
          return;
        }
        twoBaseDist = 0;
        const hand = pinching[0];
        if (hand && (dragHand === -1 || dragHand === hand.slot)) {
          const p = pinchPoint(hand);
          if (lastPinch && dragHand === hand.slot) {
            const dx = p[0] - lastPinch[0];
            const dy = p[1] - lastPinch[1];
            velY = dx * 140;
            velX = dy * 90;
            rotY += dx * 6.5;
            rotX += dy * 4;
          }
          dragHand = hand.slot;
          lastPinch = p;
        } else {
          dragHand = -1;
          lastPinch = null;
        }
      }),
    );

    let last = performance.now();
    let beatPhase = 0;
    const pink = token('--accent');
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      const dragging = dragHand !== -1;
      if (!dragging) {
        rotY += velY * dt;
        rotX += velX * dt;
        velY += (0.35 - velY) * Math.min(1, dt * 1.2);
        velX *= Math.exp(-dt * 2.5);
        rotX += (0.15 - rotX) * Math.min(1, dt * 0.8);
      }
      scale += (scaleTarget - scale) * Math.min(1, dt * 8);
      group.rotation.set(rotX, rotY, 0);
      excite += ((excited ? 1 : 0) - excite) * Math.min(1, dt * 3);
      const bpm = 1.1 + excite * 1.3;
      beatPhase += dt * 2 * Math.PI * bpm;
      // Latido doble (lub-dub): dos picos por ciclo.
      const lub = Math.max(0, Math.sin(beatPhase)) ** 10;
      const dub = Math.max(0, Math.sin(beatPhase - 0.9)) ** 14 * 0.6;
      const beat = reduced ? 1 : 1 + (0.045 + excite * 0.06) * (lub + dub);
      mat.emissiveIntensity = 0.5 + excite * 0.6 + (reduced ? 0 : (lub + dub) * (0.25 + excite * 0.5));
      group.scale.setScalar(scale * beat);

      // Fases del estallido.
      phaseT += dt;
      if (phase === 'exploding') {
        meshVis = Math.max(0, meshVis - dt * 8);
        pmat.opacity = 1;
        const damp = Math.exp(-dt * 2.2);
        for (let i = 0; i < pos.length; i++) {
          vel[i] = vel[i]! * damp;
          pos[i] = pos[i]! + vel[i]! * dt;
        }
        if (phaseT > 1.5) {
          phase = 'returning';
          phaseT = 0;
        }
      } else if (phase === 'returning') {
        const k = Math.min(1, dt * 3.2);
        for (let i = 0; i < pos.length; i++) pos[i] = pos[i]! + (home[i]! - pos[i]!) * k;
        if (phaseT > 1.2) {
          meshVis = Math.min(1, meshVis + dt * 3);
          pmat.opacity = Math.max(0, 1 - meshVis);
          if (meshVis >= 1) {
            phase = 'idle';
            pmat.opacity = 0;
          }
        }
      }
      if (phase !== 'idle') pgeo.attributes.position!.needsUpdate = true;
      mat.opacity = meshVis;
      heart.visible = meshVis > 0.01;
      heart.scale.setScalar(phase === 'returning' ? 0.85 + 0.15 * meshVis : 1);
      points.visible = pmat.opacity > 0.01;

      dustPts.rotation.y += dt * 0.05;
      const ospeed = reduced ? 0.15 : 1 + excite * 1.8;
      for (let i = 0; i < N_ORBIT; i++) {
        const o = orbitSeed[i]!;
        o.a += dt * o.sp * ospeed;
        const r = o.r * scale * (1 + excite * 0.12);
        ov.set(Math.cos(o.a) * r, Math.sin(o.a) * r, Math.sin(o.a * 3 + i) * 0.08).applyEuler(o.ring ? tiltA : tiltB);
        orbit[i * 3] = ov.x;
        orbit[i * 3 + 1] = ov.y;
        orbit[i * 3 + 2] = ov.z;
      }
      ogeo.attributes.position!.needsUpdate = true;
      omat.color.setHex(excite > 0.5 ? 0xff9ec4 : 0xc9a2ff);
      cards.forEach((c, i) => {
        const a = (c.userData.angle as number) + now / 1000 * 0.25;
        const r = 2.6 * Math.max(0.8, scale);
        c.position.set(Math.cos(a) * r, Math.sin(a * 1.3 + i) * 0.5, Math.sin(a) * r * 0.5 - 1.2);
        c.lookAt(camera.position);
      });
      renderer.render(scene, camera);

      // Anillo de "sostén" de la mano abierta.
      uctx.setTransform(1, 0, 0, 1, 0, 0);
      uctx.clearRect(0, 0, ui.width, ui.height);
      if (hold.hand && hold.progress > 0) {
        uctx.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
        const [x, y] = stage.toPx(...palmCenter(hold.hand));
        drawHoldRing(uctx, x, y, 40, hold.progress, pink);
      }
    };
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
  }

  unmount(): void {
    this.d.dispose();
  }
}

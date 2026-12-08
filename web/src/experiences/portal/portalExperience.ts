/**
 * Portal: con dos manos, las puntas de pulgares e índices definen un cuadrilátero. Dentro se
 * ve una foto con perspectiva que sigue a las manos, o un filtro sobre el propio video
 * (térmico, pixelado, duotono rosa). La señal de paz cambia el contenido.
 * Todo se dibuja en un solo pase de WebGL con la homografía inversa en el fragment shader.
 */
import { pt } from '../../core/engine';
import { Disposer, h, prefersReducedMotion } from '../../ui/dom';
import { icon } from '../../ui/icons';
import type { Experience, ExperienceContext } from '../types';
import { invert, isConvex, orderQuad, quadArea, squareToQuad, type Pt } from './homography';

type Content = { kind: 'photo'; index: number } | { kind: 'filter'; mode: 1 | 2 | 3 | 4; name: string };

const FILTERS: Content[] = [
  { kind: 'filter', mode: 1, name: 'Mapa térmico' },
  { kind: 'filter', mode: 2, name: 'Pixelado' },
  { kind: 'filter', mode: 3, name: 'Duotono rosa' },
];
/** Filtro sorpresa: aparece al aplaudir (también está al final de la lista). */
const SURPRISE: Content = { kind: 'filter', mode: 4, name: 'Sorpresa: sueño lila' };
const MAX_SPARKS = 90;

const VERT = `
attribute vec2 a_pos;
void main() { gl_Position = vec4(a_pos, 0.0, 1.0); }
`;

const FRAG = `
precision highp float;
uniform vec2 u_res;        // tamaño del lienzo en px de dispositivo
uniform float u_dpr;
uniform mat3 u_hinv;       // px CSS -> uv del cuadrilátero
uniform float u_open;      // 0..1
uniform float u_time;
uniform vec4 u_cover;      // ox, oy, dw, dh del video en px CSS
uniform float u_mirror;
uniform sampler2D u_video;
uniform sampler2D u_photoA;
uniform sampler2D u_photoB;
uniform vec2 u_scaleA;     // recorte "cover" de cada foto
uniform vec2 u_scaleB;
uniform float u_modeA;     // 0 foto, 1 térmico, 2 pixelado, 3 duotono
uniform float u_modeB;
uniform float u_mix;       // transición A -> B
uniform vec3 u_glow;
uniform float u_flash;     // destello al abrir o cambiar (0..1)

vec2 videoUV(vec2 css) {
  vec2 n = (css - u_cover.xy) / u_cover.zw;
  if (u_mirror > 0.5) n.x = 1.0 - n.x;
  return clamp(n, 0.0, 1.0);
}

vec3 thermal(float t) {
  // Aproximación al mapa "inferno".
  vec3 c0 = vec3(0.0002, 0.0016, -0.0194);
  vec3 c1 = vec3(0.1065, 0.5640, 3.9327);
  vec3 c2 = vec3(11.6025, -3.9728, -15.9424);
  vec3 c3 = vec3(-41.7040, 17.4364, 44.3541);
  vec3 c4 = vec3(77.1629, -33.4023, -81.8073);
  vec3 c5 = vec3(-71.3194, 32.6261, 73.2095);
  vec3 c6 = vec3(25.1311, -12.2426, -23.0703);
  return clamp(c0 + t * (c1 + t * (c2 + t * (c3 + t * (c4 + t * (c5 + t * c6))))), 0.0, 1.0);
}

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }

vec3 content(float mode, sampler2D photo, vec2 scale, vec2 uv, vec2 css) {
  if (mode < 0.5) {
    vec2 p = 0.5 + (uv - 0.5) * scale;
    return texture2D(photo, p).rgb;
  }
  if (mode < 1.5) {
    float l = luma(texture2D(u_video, videoUV(css)).rgb);
    return thermal(clamp(l * 1.15, 0.0, 1.0));
  }
  if (mode < 2.5) {
    float block = 16.0;
    vec2 snapped = (floor(css / block) + 0.5) * block;
    vec3 c = texture2D(u_video, videoUV(snapped)).rgb;
    vec2 f = fract(css / block);
    float edge = step(0.08, f.x) * step(0.08, f.y);
    return c * (0.75 + 0.25 * edge);
  }
  if (mode > 3.5) {
    // Sueño lila: imagen ondulada y posterizada en bandas lila que se mueven.
    vec2 w = css + vec2(sin(css.y * 0.035 + u_time * 2.6), cos(css.x * 0.03 + u_time * 2.1)) * 9.0;
    float lw = luma(texture2D(u_video, videoUV(w)).rgb);
    float band = floor(lw * 5.0) / 5.0;
    float sh = 0.5 + 0.5 * sin(band * 9.0 + u_time * 1.8 + (uv.x + uv.y) * 4.0);
    vec3 deep = vec3(0.22, 0.10, 0.42);
    vec3 lila = vec3(0.79, 0.64, 1.0);
    vec3 blush = vec3(1.0, 0.75, 0.88);
    return mix(mix(deep, lila, band), blush, sh * band * 0.6);
  }
  float l = luma(texture2D(u_video, videoUV(css)).rgb);
  vec3 dark = vec3(0.16, 0.04, 0.20);
  vec3 pink = vec3(1.0, 0.48, 0.66);
  vec3 gold = vec3(1.0, 0.78, 0.43);
  vec3 c = mix(dark, pink, smoothstep(0.05, 0.75, l));
  return mix(c, gold, smoothstep(0.78, 1.0, l));
}

void main() {
  vec2 css = vec2(gl_FragCoord.x, u_res.y - gl_FragCoord.y) / u_dpr;
  vec3 q = u_hinv * vec3(css, 1.0);
  vec2 uv = q.xy / q.z;
  float inside = step(0.0, q.z) * step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
  // Distancia al borde en unidades de uv (negativa afuera).
  float d = min(min(uv.x, 1.0 - uv.x), min(uv.y, 1.0 - uv.y));
  float glow = exp(-abs(d) * 60.0) * u_open;
  vec4 outside = vec4(0.03, 0.01, 0.05, 0.35 * u_open);
  if (inside > 0.5) {
    vec3 a = content(u_modeA, u_photoA, u_scaleA, uv, css);
    vec3 b = content(u_modeB, u_photoB, u_scaleB, uv, css);
    vec3 col = mix(a, b, u_mix);
    // Viñeta suave dentro del marco.
    col *= 0.82 + 0.18 * smoothstep(0.0, 0.18, d);
    col += u_glow * glow * 0.9;
    // Destello que sale del centro y se desvanece.
    float rc = length(uv - 0.5);
    col = mix(col, vec3(1.0, 0.94, 1.0), u_flash * smoothstep(0.75, 0.0, rc - (1.0 - u_flash) * 0.4));
    gl_FragColor = vec4(col * u_open, u_open);
  } else {
    // Solo cerca del marco: la homografía extendida produciría rayos lejos de las esquinas.
    float near = step(-0.06, uv.x) * step(uv.x, 1.06) * step(-0.06, uv.y) * step(uv.y, 1.06) * step(0.0, q.z);
    glow *= near;
    vec3 col = u_glow * glow;
    float a = max(outside.a, glow);
    gl_FragColor = vec4(outside.rgb * outside.a + col, a);
  }
}
`;

export class PortalExperience implements Experience {
  readonly id = 'portal';
  readonly title = 'Portal de recuerdos';
  readonly legend = [
    { gesture: 'point' as const, text: 'Con las dos manos haz una L (índice arriba, pulgar abierto): las puntas de pulgares e índices son las esquinas del marco.' },
    { gesture: 'peace' as const, text: 'Haz la señal de paz para cambiar de foto o de filtro.' },
    { gesture: 'open_palm' as const, special: 'swipe' as const, text: 'También puedes deslizar una mano a un lado para cambiar.' },
    { gesture: 'open_palm' as const, special: 'clap' as const, text: 'Aplaude para un filtro sorpresa.' },
  ];

  private d = new Disposer();
  private canvas!: HTMLCanvasElement;
  private raf = 0;

  mount(ctx: ExperienceContext): void {
    const { stage, engine, personal, hud } = ctx;
    this.canvas = stage.createLayer('portal-layer');
    this.d.add(() => this.canvas.remove());
    const gl = this.canvas.getContext('webgl', { premultipliedAlpha: true, alpha: true, antialias: false });
    if (!gl) {
      hud.append(h('div', { class: 'status-card glass portal-nogl' }, h('h2', {}, 'Tu navegador no tiene WebGL'), h('p', {}, 'El portal necesita aceleración gráfica. Prueba en Chrome o Edge actualizados.')));
      return;
    }
    const prog = link(gl, VERT, FRAG);
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const U = (n: string) => gl.getUniformLocation(prog, n);
    const u = {
      res: U('u_res'), dpr: U('u_dpr'), hinv: U('u_hinv'), open: U('u_open'), time: U('u_time'), cover: U('u_cover'), mirror: U('u_mirror'),
      video: U('u_video'), photoA: U('u_photoA'), photoB: U('u_photoB'), scaleA: U('u_scaleA'), scaleB: U('u_scaleB'), modeA: U('u_modeA'), modeB: U('u_modeB'), mix: U('u_mix'), glow: U('u_glow'), flash: U('u_flash'),
    };
    gl.uniform1i(u.video, 0);
    gl.uniform1i(u.photoA, 1);
    gl.uniform1i(u.photoB, 2);
    gl.uniform3f(u.glow, 1.0, 0.48, 0.66);

    const videoTex = makeTexture(gl);
    // Una textura por foto, cargadas de forma perezosa.
    const photoTex: (WebGLTexture | null)[] = personal.photos.map(() => null);
    const photoAspect: number[] = personal.photos.map(() => 1);
    const blank = makeTexture(gl);
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([40, 20, 50, 255]));
    const loadPhoto = (i: number) => {
      if (photoTex[i] !== null || i >= personal.photos.length) return;
      const tex = makeTexture(gl);
      photoTex[i] = tex;
      const img = new Image();
      img.decoding = 'async';
      img.onload = () => {
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
        photoAspect[i] = img.naturalWidth / Math.max(1, img.naturalHeight);
      };
      img.src = personal.photos[i]!;
    };
    this.d.add(() => {
      for (const t of [...photoTex, videoTex, blank]) if (t) gl.deleteTexture(t);
      gl.deleteBuffer(buf);
      gl.deleteProgram(prog);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    });

    // Contenidos: fotos intercaladas con filtros.
    const contents: Content[] = [];
    const nPhotos = personal.photos.length;
    for (let i = 0; i < Math.max(nPhotos, FILTERS.length); i++) {
      if (i < nPhotos) contents.push({ kind: 'photo', index: i });
      if (i < FILTERS.length) contents.push(FILTERS[i]!);
    }
    contents.push(SURPRISE);
    const surpriseIdx = contents.length - 1;
    let flash = 0;
    let cur = 0;
    let prev = 0;
    let mixT = 1;
    const caption = h('div', { class: 'portal-caption glass', role: 'status', 'aria-live': 'polite' });
    const describe = (c: Content) => (c.kind === 'photo' ? `Foto ${c.index + 1} de ${nPhotos}` : `Filtro: ${c.name}`);
    const go = (delta: number) => goTo(cur + delta);
    const goTo = (idx: number) => {
      prev = cur;
      cur = (idx + contents.length) % contents.length;
      flash = Math.max(flash, 0.55);
      mixT = prefersReducedMotion() ? 1 : 0;
      const c = contents[cur]!;
      if (c.kind === 'photo') {
        loadPhoto(c.index);
        loadPhoto((c.index + 1) % nPhotos);
      }
      caption.textContent = describe(c);
    };
    const first = contents[0]!;
    if (first.kind === 'photo') loadPhoto(first.index);
    loadPhoto(1);
    caption.textContent = describe(first);
    const prevBtn = h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Anterior', html: icon('back', 18) });
    const nextBtn = h('button', { class: 'icon-btn portal-next', type: 'button', 'aria-label': 'Siguiente', html: icon('back', 18) });
    prevBtn.addEventListener('click', () => go(-1));
    nextBtn.addEventListener('click', () => go(1));
    const hint = h('p', { class: 'portal-hint glass' }, 'Muestra las dos manos y separa pulgares e índices para abrir el portal');
    const bar = h('div', { class: 'portal-bar' }, prevBtn, caption, nextBtn);
    hud.append(hint, bar);
    this.d.add(() => {
      hint.remove();
      bar.remove();
    });

    // Paz en cualquier mano cambia el contenido.
    this.d.add(
      engine.bus.on('gesture', (e) => {
        if (e.label === 'peace') go(1);
      }),
    );
    // Aplauso: filtro sorpresa (o de vuelta a la foto donde estaba) con un destello fuerte.
    let beforeSurprise = 0;
    this.d.add(
      engine.bus.on('clap', () => {
        if (cur === surpriseIdx) goTo(beforeSurprise);
        else {
          beforeSurprise = cur;
          goTo(surpriseIdx);
        }
        flash = 1;
        burst = 40;
      }),
    );
    // Deslizar también cambia de contenido: a la izquierda el siguiente, a la derecha el anterior.
    this.d.add(
      engine.bus.on('swipe', (e) => {
        if (e.dir === 'left') go(1);
        else if (e.dir === 'right') go(-1);
      }),
    );

    // Chispas lila que salen del borde del marco (canvas 2D, arreglo fijo reutilizado).
    const sparksCanvas = stage.createLayer('portal-sparks');
    const sctx = sparksCanvas.getContext('2d')!;
    this.d.add(() => sparksCanvas.remove());
    const sparks = Array.from({ length: MAX_SPARKS }, () => ({ x: 0, y: 0, vx: 0, vy: 0, life: 0, max: 1, r: 2, hue: 0 }));
    let sparkCursor = 0;
    let burst = 0;
    const reduced = prefersReducedMotion();
    const spawnSpark = (qs: Pt[], cx: number, cy: number, speed: number) => {
      const s = sparks[sparkCursor]!;
      sparkCursor = (sparkCursor + 1) % MAX_SPARKS;
      const e = Math.floor(Math.random() * 4);
      const a = qs[e]!;
      const b = qs[(e + 1) % 4]!;
      const t = Math.random();
      s.x = a[0] + (b[0] - a[0]) * t;
      s.y = a[1] + (b[1] - a[1]) * t;
      const dx = s.x - cx;
      const dy = s.y - cy;
      const l = Math.hypot(dx, dy) || 1;
      const v = speed * (0.5 + Math.random());
      s.vx = (dx / l) * v + (Math.random() - 0.5) * 30;
      s.vy = (dy / l) * v + (Math.random() - 0.5) * 30 - 20;
      s.max = 0.6 + Math.random() * 0.7;
      s.life = s.max;
      s.r = 1.2 + Math.random() * 2.4;
      s.hue = Math.random();
    };
    let wasOpen = false;

    let open = 0;
    let quad: Pt[] | null = null;
    let last = performance.now();
    const loop = (now: number) => {
      this.raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      if (this.canvas.width !== Math.round(stage.width * stage.dpr)) stage.sizeCanvas(this.canvas);
      const f = engine.last;
      let target: Pt[] | null = null;
      if (f && f.hands.length >= 2) {
        const pts: Pt[] = [];
        for (const hand of f.hands.slice(0, 2)) {
          pts.push(stage.toPx(...pt(hand, 4)), stage.toPx(...pt(hand, 8)));
        }
        const q = orderQuad(pts);
        const minArea = stage.width * stage.height * 0.015;
        if (isConvex(q) && quadArea(q) > minArea) target = q;
      }
      if (target) {
        quad = quad ? quad.map((p, i) => lerp2(p, target![i]!, 0.6)) : target;
      }
      const goal = target ? 1 : 0;
      const speed = prefersReducedMotion() ? 100 : 3.2;
      open += (goal - open) * Math.min(1, dt * speed * (goal > open ? 1.6 : 1));
      if (open < 0.002) open = 0;
      hint.classList.toggle('is-hidden', open > 0.3);
      mixT = Math.min(1, mixT + dt * 2.2);
      flash = Math.max(0, flash - dt * 2.4);
      // Destello al abrir el portal.
      if (open > 0.5 && !wasOpen) {
        wasOpen = true;
        flash = 1;
        burst = 50;
      } else if (open < 0.1) wasOpen = false;

      // Chispas: se mueven siempre; nacen solo con el portal abierto.
      if (sparksCanvas.width !== Math.round(stage.width * stage.dpr)) stage.sizeCanvas(sparksCanvas);
      sctx.setTransform(1, 0, 0, 1, 0, 0);
      sctx.clearRect(0, 0, sparksCanvas.width, sparksCanvas.height);
      if (!reduced) {
        sctx.setTransform(stage.dpr, 0, 0, stage.dpr, 0, 0);
        sctx.globalCompositeOperation = 'lighter';
        for (const sp of sparks) {
          if (sp.life <= 0) continue;
          sp.life -= dt;
          sp.vx *= Math.exp(-dt * 1.5);
          sp.vy = sp.vy * Math.exp(-dt * 1.5) - 12 * dt;
          sp.x += sp.vx * dt;
          sp.y += sp.vy * dt;
          const k = Math.max(0, sp.life / sp.max);
          sctx.fillStyle = sp.hue < 0.65 ? `rgba(201,162,255,${(k * 0.9).toFixed(3)})` : `rgba(255,190,225,${(k * 0.9).toFixed(3)})`;
          sctx.beginPath();
          sctx.arc(sp.x, sp.y, sp.r * (0.5 + k * 0.5), 0, Math.PI * 2);
          sctx.fill();
        }
        sctx.globalCompositeOperation = 'source-over';
      }

      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      if (!quad || open <= 0) return;

      // El marco "crece" desde su centro al abrir.
      const e = easeOutBack(open);
      const cx = (quad[0]![0] + quad[1]![0] + quad[2]![0] + quad[3]![0]) / 4;
      const cy = (quad[0]![1] + quad[1]![1] + quad[2]![1] + quad[3]![1]) / 4;
      const qs = quad.map(([x, y]) => [cx + (x - cx) * e, cy + (y - cy) * e] as Pt);
      if (!reduced && open > 0.2) {
        const n = burst > 0 ? 6 : Math.random() < dt * 26 ? 1 : 0;
        burst = Math.max(0, burst - n);
        for (let k = 0; k < n; k++) spawnSpark(qs, cx, cy, burst > 0 ? 140 : 45);
      }
      // El brillo del borde oscila entre rosa y lila.
      const gm = 0.5 + 0.5 * Math.sin(now / 900);
      gl.uniform3f(u.glow, 1.0 - gm * 0.21, 0.48 + gm * 0.16, 0.66 + gm * 0.34);
      gl.uniform1f(u.flash, reduced ? 0 : flash);
      const H = squareToQuad(qs[0]!, qs[1]!, qs[2]!, qs[3]!);
      const Hi = invert(H);
      // WebGL espera mat3 en orden de columnas.
      gl.uniformMatrix3fv(u.hinv, false, [Hi[0], Hi[3], Hi[6], Hi[1], Hi[4], Hi[7], Hi[2], Hi[5], Hi[8]]);
      gl.uniform2f(u.res, this.canvas.width, this.canvas.height);
      gl.uniform1f(u.dpr, stage.dpr);
      gl.uniform1f(u.open, Math.min(1, open));
      gl.uniform1f(u.time, now / 1000);
      const cv = stage.cover;
      gl.uniform4f(u.cover, cv.ox, cv.oy, cv.dw, cv.dh);
      gl.uniform1f(u.mirror, stage.media?.classList.contains('is-mirrored') ? 1 : 0);

      const media = stage.media;
      const ready = media instanceof HTMLVideoElement ? media.readyState >= 2 : !!media;
      const needsVideo = contents[cur]!.kind === 'filter' || contents[prev]!.kind === 'filter';
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, videoTex);
      if (media && ready && needsVideo) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, media);

      const quadAspect = (dist(qs[0]!, qs[1]!) + dist(qs[3]!, qs[2]!)) / Math.max(1, dist(qs[0]!, qs[3]!) + dist(qs[1]!, qs[2]!));
      const bindContent = (c: Content, unit: number, modeLoc: WebGLUniformLocation | null, scaleLoc: WebGLUniformLocation | null) => {
        gl.activeTexture(gl.TEXTURE0 + unit);
        if (c.kind === 'photo') {
          gl.bindTexture(gl.TEXTURE_2D, photoTex[c.index] ?? blank);
          gl.uniform1f(modeLoc, 0);
          const r = quadAspect / photoAspect[c.index]!;
          gl.uniform2f(scaleLoc, r > 1 ? 1 : r, r > 1 ? 1 / r : 1);
        } else {
          gl.bindTexture(gl.TEXTURE_2D, blank);
          gl.uniform1f(modeLoc, c.mode);
          gl.uniform2f(scaleLoc, 1, 1);
        }
      };
      bindContent(contents[prev]!, 1, u.modeA, u.scaleA);
      bindContent(contents[cur]!, 2, u.modeB, u.scaleB);
      gl.uniform1f(u.mix, mixT);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    this.raf = requestAnimationFrame(loop);
    this.d.add(() => cancelAnimationFrame(this.raf));
  }

  unmount(): void {
    this.d.dispose();
  }
}

function lerp2(a: Pt, b: Pt, t: number): Pt {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
}
function dist(a: Pt, b: Pt): number {
  return Math.hypot(a[0] - b[0], a[1] - b[1]);
}
function easeOutBack(t: number): number {
  const c1 = 1.4;
  const x = Math.min(1, Math.max(0, t));
  return 1 + (c1 + 1) * (x - 1) ** 3 + c1 * (x - 1) ** 2;
}

function makeTexture(gl: WebGLRenderingContext): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}

function link(gl: WebGLRenderingContext, vs: string, fs: string): WebGLProgram {
  const sh = (type: number, src: string) => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader: ${gl.getShaderInfoLog(s)}`);
    return s;
  };
  const p = gl.createProgram()!;
  const v = sh(gl.VERTEX_SHADER, vs);
  const f = sh(gl.FRAGMENT_SHADER, fs);
  gl.attachShader(p, v);
  gl.attachShader(p, f);
  gl.linkProgram(p);
  gl.deleteShader(v);
  gl.deleteShader(f);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Programa: ${gl.getProgramInfoLog(p)}`);
  return p;
}

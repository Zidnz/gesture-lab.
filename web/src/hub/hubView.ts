/**
 * Inicio (tema gift): saludo, contador de tiempo juntos, experiencias, guía de gestos y
 * una bienvenida que explica el uso de la cámara.
 */
import type { App } from '../app';
import { GESTURE_NAMES, type GestureLabel } from '../core/types';
import { timeTogether } from '../personal/loader';
import { Disposer, h } from '../ui/dom';
import { handIcon, icon, SPECIAL_NAMES, specialIcon, type ICONS, type SpecialIcon } from '../ui/icons';
import { mountHandNav } from '../ui/handNav';
import { openModal } from '../ui/modal';
import { mountLoveSecret } from '../ui/loveSecret';
import { href, type RouteName } from '../ui/router';
import { tulip, TULIP_COLORS } from '../ui/tulip';

const WELCOME_KEY = 'gesture-lab.welcome.v1';

type CardGesture = GestureLabel | SpecialIcon;
const isSpecial = (g: CardGesture): g is SpecialIcon => g in SPECIAL_NAMES;
const gestureName = (g: CardGesture) => (isSpecial(g) ? SPECIAL_NAMES[g] : GESTURE_NAMES[g]);
const gestureArt = (g: CardGesture, size: number, title?: string) => (isSpecial(g) ? specialIcon(g, size, title) : handIcon(g, size, title));

/** Degradado propio por tarjeta (dos tonos de la familia lila, rosa y dorado). */
const CARD_TINTS: Record<string, [string, string]> = {
  dibujar: ['#b98cff', '#f0abfc'],
  portal: ['#8b8cff', '#c9a2ff'],
  corazon: ['#ff8cc6', '#b98cff'],
  secreto: ['#ffd27f', '#c9a2ff'],
  manos: ['#ff9fb8', '#e08cff'],
  album: ['#c9a2ff', '#8fd8ff'],
  lluvia: ['#9cc4ff', '#d6b8ff'],
  musica: ['#e08cff', '#ffd27f'],
};

const CARDS: { route: RouteName; title: string; text: string; icon: keyof typeof ICONS; gestures: CardGesture[] }[] = [
  { route: 'dibujar', title: 'Dibujar en el aire', text: 'Con la punta del índice, escribe y dibuja con luz sobre el video.', icon: 'brush', gestures: ['point', 'pinch', 'open_palm'] },
  { route: 'portal', title: 'Portal de recuerdos', text: 'Forma un marco con las dos manos y asómate a nuestras fotos.', icon: 'portal', gestures: ['open_palm', 'peace'] },
  { route: 'corazon', title: 'Un corazón en tus manos', text: 'Gíralo con un pellizco, agrándalo con las dos manos y hazlo estallar.', icon: 'heart', gestures: ['pinch', 'open_palm'] },
  { route: 'secreto', title: 'Mensaje secreto', text: 'Una carta guardada bajo llave. La llave es una secuencia de gestos.', icon: 'letter', gestures: ['peace', 'thumbs_up', 'open_palm'] },
  { route: 'manos', title: 'Corazón con las manos', text: 'Haz un corazón con las dos manos y mira lo que pasa. Aplaude para pedir más.', icon: 'hands', gestures: ['heart_hands', 'clap'] },
  { route: 'album', title: 'Nuestro álbum', text: 'Las fotos como un libro: desliza para pasar de página y pellizca para acercarte.', icon: 'album', gestures: ['swipe', 'pinch', 'peace'] },
  { route: 'lluvia', title: 'Lluvia de frases', text: 'Frases que caen como lluvia. Atrápalas con la mano abierta.', icon: 'rain', gestures: ['open_palm', 'pinch'] },
  { route: 'musica', title: 'Nuestra música', text: 'Un piano en el aire y nuestras canciones, controladas con las manos.', icon: 'music', gestures: ['point', 'peace', 'swipe'] },
];

const GUIDE: CardGesture[] = ['open_palm', 'point', 'pinch', 'peace', 'thumbs_up', 'fist', 'heart_hands', 'swipe', 'clap'];

const GUIDE_TEXT: Partial<Record<CardGesture, string>> = {
  open_palm: 'Los cinco dedos estirados, palma hacia la cámara.',
  point: 'Solo el índice estirado; los demás doblados.',
  pinch: 'Junta las puntas del pulgar y el índice.',
  peace: 'Índice y medio estirados, separados en V.',
  thumbs_up: 'Puño de lado con el pulgar hacia arriba.',
  fist: 'Todos los dedos cerrados, pulgar por fuera.',
  heart_hands: 'Con las dos manos: puntas de índices juntas arriba y de pulgares abajo.',
  swipe: 'Mueve la mano abierta rápido hacia un lado, arriba o abajo.',
  clap: 'Junta las dos palmas con un movimiento rápido.',
};

export function hubView(root: HTMLElement, app: App): () => void {
  const d = new Disposer();
  const p = app.personal;
  const handNav = mountHandNav(app, 'inicio');
  d.add(handNav.dispose);
  // Sorpresa oculta: solo reacciona si la cámara del inicio está activa (llegan cuadros).
  d.add(mountLoveSecret(app.engine, app.personal));
  const name = p.herName.trim();

  const counterMain = h('p', { class: 'counter-main' });
  const counterSub = h('p', { class: 'counter-sub mono' });
  const tick = () => {
    const t = timeTogether(p.startDate);
    const months = `${t.months} ${t.months === 1 ? 'mes' : 'meses'}`;
    counterMain.textContent = t.days === 0 && t.months > 0 ? `Hoy cumplimos ${months}` : `${months} y ${t.days} ${t.days === 1 ? 'día' : 'días'} juntos`;
    const pad = (n: number) => String(n).padStart(2, '0');
    counterSub.textContent = `${t.totalDays} días · ${pad(t.hours)}:${pad(t.minutes)}:${pad(t.seconds)}`;
  };
  tick();
  const timer = window.setInterval(tick, 1000);
  d.add(() => window.clearInterval(timer));

  const sim = app.replay;
  const cardHref = (r: RouteName) => (sim ? app.replayHref(r) : href(r));
  const cards = CARDS.map((c, i) => {
    const [c1, c2] = CARD_TINTS[c.route] ?? ['#c9a2ff', '#ff9fd0'];
    return h(
      'a',
      { class: 'exp-card', href: cardHref(c.route), style: `--i:${i};--c1:${c1};--c2:${c2}` },
      h('span', { class: 'exp-card-shine', 'aria-hidden': 'true' }),
      h('span', { class: 'exp-card-icon', html: icon(c.icon, 26) }),
      h('h3', {}, c.title),
      h('p', {}, c.text),
      h('span', { class: 'exp-card-gestures', 'aria-label': `Gestos: ${c.gestures.map(gestureName).join(', ')}` }, ...c.gestures.map((g) => h('span', { class: 'mini-hand', html: gestureArt(g, 30) }))),
      h('span', { class: 'exp-card-go', 'aria-hidden': 'true', html: `Abrir ${icon('back', 14)}` }),
    );
  });

  const grid = h('div', { class: 'exp-grid' }, ...cards);
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  if (!reduced && finePointer) {
    // Inclinación 3D sutil: el puntero dentro de la tarjeta define --rx/--ry y el brillo.
    const onMove = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest<HTMLElement>('.exp-card');
      if (!card) return;
      const r = card.getBoundingClientRect();
      const x = (e.clientX - r.left) / r.width;
      const y = (e.clientY - r.top) / r.height;
      card.style.setProperty('--rx', `${((0.5 - y) * 8).toFixed(2)}deg`);
      card.style.setProperty('--ry', `${((x - 0.5) * 10).toFixed(2)}deg`);
      card.style.setProperty('--mx', `${(x * 100).toFixed(1)}%`);
      card.style.setProperty('--my', `${(y * 100).toFixed(1)}%`);
    };
    const onOut = (e: PointerEvent) => {
      const card = (e.target as Element | null)?.closest<HTMLElement>('.exp-card');
      if (card && !card.contains(e.relatedTarget as Node | null)) {
        card.style.removeProperty('--rx');
        card.style.removeProperty('--ry');
      }
    };
    grid.addEventListener('pointermove', onMove);
    grid.addEventListener('pointerout', onOut);
    d.add(() => {
      grid.removeEventListener('pointermove', onMove);
      grid.removeEventListener('pointerout', onOut);
    });
  }

  const guide = h(
    'ul',
    { class: 'guide' },
    ...GUIDE.map((g) => h('li', { class: 'guide-item' }, h('span', { class: 'guide-icon', html: gestureArt(g, 72, gestureName(g)) }), h('strong', {}, gestureName(g)), h('span', { class: 'muted small' }, GUIDE_TEXT[g] ?? ''))),
  );

  const originNote =
    p.origin === 'demo'
      ? h('p', { class: 'origin-note' }, 'Estás viendo contenido de demostración. ', h('a', { href: '#/recuerdos' }, 'Carga los recuerdos'), ' para personalizarlo.')
      : null;

  const welcomeBtn = h('button', { class: 'linklike', type: 'button' }, 'Cómo funciona la cámara');
  welcomeBtn.addEventListener('click', () => showWelcome());

  const heroArt = h(
    'div',
    { class: 'hero-art', 'aria-hidden': 'true' },
    h('div', { class: 'hero-art-halo' }),
    h('div', { class: 'hero-art-float' }, h('img', { class: 'hero-penguin', src: `${import.meta.env.BASE_URL}assets/pinguino-tulipanes.webp`, alt: '', width: 879, height: 900, decoding: 'async' })),
    h('span', { class: 'hero-orbit hero-orbit-1' }),
    h('span', { class: 'hero-orbit hero-orbit-2' }),
  );

  const stars = h('div', { class: 'hub-stars', 'aria-hidden': 'true' });
  for (let i = 0; i < 28; i++) {
    // Posiciones deterministas (sin Math.random) para que las capturas sean estables.
    const x = (i * 37.7) % 100;
    const y = (i * 23.3 + (i % 3) * 11) % 64;
    stars.append(h('span', { style: `left:${x.toFixed(1)}%;top:${y.toFixed(1)}%;--d:${(i % 7) * 0.6}s;--s:${1 + (i % 3)}px` }));
  }

  // Jardín de tulipanes que crece desde la base del hero y se mece; posiciones deterministas.
  const garden = h(
    'div',
    { class: 'hero-garden', 'aria-hidden': 'true' },
    ...Array.from({ length: 17 }, (_, i) => {
      const [c1, c2] = TULIP_COLORS[(i * 3) % TULIP_COLORS.length]!;
      // Repartidos con un pequeño desorden para que parezca un jardín y no una fila.
      const x = (i / 16) * 100 + (((i * 37) % 7) - 3) * 0.8;
      const tall = 0.7 + ((i * 7) % 5) * 0.15;
      const size = 130 + ((i * 11) % 4) * 22;
      return h('span', { class: 'garden-tulip', style: `--x:${x.toFixed(1)}%;--g:${(0.15 + (i % 6) * 0.13).toFixed(2)}s;--sw:${(3.4 + (i % 4) * 0.7).toFixed(1)}s;--z:${i % 3}`, html: tulip({ size, petal: c1, light: c2, stem: tall }) });
    }),
  );
  // Pétalos que caen lentamente sobre el hero.
  const petalsFall = h(
    'div',
    { class: 'hero-petals', 'aria-hidden': 'true' },
    ...Array.from({ length: 14 }, (_, i) =>
      h('span', { style: `--x:${((i * 53 + 11) % 100).toFixed(0)}%;--d:${((i * 0.83) % 9).toFixed(2)}s;--t:${(9 + (i % 5) * 1.6).toFixed(1)}s;--w:${8 + (i % 3) * 4}px;--sx:${(i % 2 ? 1 : -1) * (30 + (i % 4) * 18)}px;--c:${TULIP_COLORS[i % TULIP_COLORS.length]![0]}` }),
    ),
  );

  const hero = h(
    'section',
    { class: 'hub-hero' },
    h(
      'div',
      { class: 'hero-copy' },
      h('p', { class: 'eyebrow hero-eyebrow', html: `${icon('heart', 16)}<span>${p.fromName ? `De ${escapeHtml(p.fromName)}, con cariño` : 'Un regalo hecho a mano'}</span>` }),
      name
        ? h('h1', { class: 'hub-title' }, h('span', { class: 'hub-title-hola' }, 'Hola,'), ' ', h('span', { class: 'hub-title-name' }, name))
        : h('h1', { class: 'hub-title' }, h('span', { class: 'hub-title-name' }, 'Hola')),
      h('p', { class: 'hero-lead' }, 'Ocho pequeñas sorpresas que se abren con las manos. Pon la cámara, sonríe y juega.'),
      h('div', { class: 'counter', 'aria-live': 'off' }, h('span', { class: 'counter-dot', 'aria-hidden': 'true' }), h('div', {}, counterMain, counterSub)),
      h('div', { class: 'row hero-actions' }, h('a', { class: 'btn btn-primary btn-glow', href: '#exp-title' }, 'Ver las sorpresas'), h('a', { class: 'btn btn-ghost', href: cardHref('secreto'), html: `${icon('letter', 18)}<span>Mensaje secreto</span>` }), handNav.button),
      originNote,
    ),
    heroArt,
    garden,
    petalsFall,
  );

  if (!reduced && finePointer) {
    let raf = 0;
    const onHeroMove = (e: PointerEvent) => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        const r = hero.getBoundingClientRect();
        hero.style.setProperty('--px', ((e.clientX - r.left) / r.width - 0.5).toFixed(3));
        hero.style.setProperty('--py', ((e.clientY - r.top) / r.height - 0.5).toFixed(3));
      });
    };
    hero.addEventListener('pointermove', onHeroMove);
    d.add(() => {
      hero.removeEventListener('pointermove', onHeroMove);
      cancelAnimationFrame(raf);
    });
  }

  // El enlace del hero baja a las tarjetas sin cambiar la ruta del hash.
  hero.querySelector<HTMLAnchorElement>('a[href="#exp-title"]')?.addEventListener('click', (e) => {
    e.preventDefault();
    document.getElementById('exp-title')?.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  });

  const photos = p.photos.slice(0, 12);
  const photoSection =
    photos.length > 0
      ? h(
          'section',
          { class: 'hub-section hub-photos', 'aria-labelledby': 'photos-title' },
          h('h2', { id: 'photos-title', class: 'section-title' }, 'Nuestras fotos'),
          h(
            'div',
            { class: 'photo-marquee' },
            h(
              'div',
              { class: 'photo-track', style: `--n:${photos.length}` },
              // Se repite la tira para que el desplazamiento sea continuo; la copia no se anuncia.
              ...[0, 1].flatMap((copy) =>
                photos.map((src, i) =>
                  h('figure', { class: 'photo-tile', style: `--t:${(i % 4) - 1.5}`, 'aria-hidden': copy ? 'true' : null }, h('img', { src, alt: copy ? '' : (p.captions?.[i] ?? `Foto ${i + 1}`), loading: 'lazy', decoding: 'async' })),
                ),
              ),
            ),
          ),
          h('p', { class: 'muted small section-lead photos-lead' }, h('a', { href: cardHref('album') }, 'Abrir el álbum'), ' para verlas una por una con las manos.'),
        )
      : null;

  const page = h(
    'main',
    { class: 'hub', 'data-theme': 'gift', id: 'main' },
    h('div', { class: 'hub-aurora', 'aria-hidden': 'true' }, h('span', { class: 'aurora-a' }), h('span', { class: 'aurora-b' }), h('span', { class: 'aurora-c' })),
    stars,
    hero,
    h('section', { class: 'hub-section', 'aria-labelledby': 'exp-title' }, h('h2', { id: 'exp-title', class: 'section-title' }, 'Ocho cosas para hacer con las manos'), grid),
    photoSection,
    h('section', { class: 'hub-section', 'aria-labelledby': 'guide-title' }, h('h2', { id: 'guide-title', class: 'section-title' }, 'Guía de gestos'), h('p', { class: 'muted section-lead' }, 'Funciona mejor con buena luz, la mano completa dentro del cuadro y a medio metro de la cámara.'), guide),
    h(
      'footer',
      { class: 'hub-foot' },
      h('div', { class: 'foot-tulips', 'aria-hidden': 'true', html: [0, 1, 2].map((i) => tulip({ size: 54, petal: TULIP_COLORS[i]![0], light: TULIP_COLORS[i]![1], stem: 0.8 })).join('') }),
      h('p', { html: `${icon('eye', 16)} <span>Todo el video se procesa en este dispositivo. Nada se graba ni se envía.</span>` }),
      h('nav', { class: 'row', 'aria-label': 'Más opciones' }, welcomeBtn, h('a', { href: '#/recuerdos' }, 'Cargar recuerdos'), sim ? h('a', { href: location.pathname + '#/' }, 'Usar la cámara') : h('a', { href: app.replayHref('inicio') }, 'Modo simulación'), h('a', { href: '#/lab' }, 'Laboratorio')),
    ),
  );
  root.replaceChildren(page);

  if (!localStorage.getItem(WELCOME_KEY) && !sim) showWelcome();

  return () => d.dispose();
}

function showWelcome(): void {
  const start = h('button', { class: 'btn btn-primary', type: 'button' }, 'Entendido');
  const body = h(
    'div',
    { class: 'welcome' },
    h('div', { class: 'welcome-hands', 'aria-hidden': 'true', html: handIcon('open_palm', 72) + handIcon('peace', 72) + handIcon('pinch', 72) }),
    h('p', {}, 'Aquí todo se hace con las manos frente a la cámara: dibujar con luz, abrir un portal con fotos, mover un corazón y descubrir una carta.'),
    h(
      'ul',
      { class: 'welcome-list' },
      h('li', { html: `${icon('camera', 20)}<span>Al abrir una experiencia, el navegador te pedirá permiso para usar la cámara.</span>` }),
      h('li', { html: `${icon('lock', 20)}<span>El video se analiza aquí mismo, en tu dispositivo. No se graba ni se envía a ningún servidor.</span>` }),
      h('li', { html: `${icon('sparkle', 20)}<span>La primera vez se descarga un modelo pequeño para reconocer manos; después todo es local.</span>` }),
    ),
    h('div', { class: 'row' }, start),
  );
  const m = openModal('Antes de empezar', body, { onClose: () => localStorage.setItem(WELCOME_KEY, '1') });
  start.addEventListener('click', () => m.close());
  start.focus();
}

function escapeHtml(t: string): string {
  return t.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] ?? c);
}

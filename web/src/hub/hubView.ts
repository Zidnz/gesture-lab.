/**
 * Inicio (tema gift): saludo, contador de tiempo juntos, experiencias, guía de gestos y
 * una bienvenida que explica el uso de la cámara.
 */
import type { App } from '../app';
import { GESTURE_NAMES, type GestureLabel } from '../core/types';
import { timeTogether } from '../personal/loader';
import { Disposer, h } from '../ui/dom';
import { handIcon, icon, SPECIAL_NAMES, specialIcon, type ICONS, type SpecialIcon } from '../ui/icons';
import { openModal } from '../ui/modal';
import { href, type RouteName } from '../ui/router';

const WELCOME_KEY = 'gesture-lab.welcome.v1';

type CardGesture = GestureLabel | SpecialIcon;
const isSpecial = (g: CardGesture): g is SpecialIcon => g in SPECIAL_NAMES;
const gestureName = (g: CardGesture) => (isSpecial(g) ? SPECIAL_NAMES[g] : GESTURE_NAMES[g]);
const gestureArt = (g: CardGesture, size: number, title?: string) => (isSpecial(g) ? specialIcon(g, size, title) : handIcon(g, size, title));

const CARDS: { route: RouteName; title: string; text: string; icon: keyof typeof ICONS; gestures: CardGesture[] }[] = [
  { route: 'dibujar', title: 'Dibujar en el aire', text: 'Con la punta del índice, escribe y dibuja con luz sobre el video.', icon: 'brush', gestures: ['point', 'pinch', 'open_palm'] },
  { route: 'portal', title: 'Portal de recuerdos', text: 'Forma un marco con las dos manos y asómate a nuestras fotos.', icon: 'portal', gestures: ['open_palm', 'peace'] },
  { route: 'corazon', title: 'Un corazón en tus manos', text: 'Gíralo con un pellizco, agrándalo con las dos manos y hazlo estallar.', icon: 'heart', gestures: ['pinch', 'open_palm'] },
  { route: 'secreto', title: 'Mensaje secreto', text: 'Una carta guardada bajo llave. La llave es una secuencia de gestos.', icon: 'letter', gestures: ['peace', 'thumbs_up', 'open_palm'] },
  { route: 'manos', title: 'Corazón con las manos', text: 'Haz un corazón con las dos manos y mira lo que pasa. Aplaude para pedir más.', icon: 'hands', gestures: ['heart_hands', 'clap'] },
  { route: 'album', title: 'Nuestro álbum', text: 'Las fotos como un libro: desliza para pasar de página y pellizca para acercarte.', icon: 'album', gestures: ['swipe', 'pinch', 'peace'] },
  { route: 'lluvia', title: 'Lluvia de frases', text: 'Frases que caen como lluvia. Atrápalas con la mano abierta.', icon: 'rain', gestures: ['open_palm', 'pinch'] },
  { route: 'musica', title: 'Nuestra música', text: 'Nuestras canciones, controladas con las manos.', icon: 'music', gestures: ['open_palm', 'peace'] },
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
  const cards = CARDS.map((c, i) =>
    h(
      'a',
      { class: 'exp-card', href: cardHref(c.route), style: `--i:${i}` },
      h('span', { class: 'exp-card-icon', html: icon(c.icon, 28) }),
      h('h3', {}, c.title),
      h('p', {}, c.text),
      h('span', { class: 'exp-card-gestures', 'aria-label': `Gestos: ${c.gestures.map(gestureName).join(', ')}` }, ...c.gestures.map((g) => h('span', { class: 'mini-hand', html: gestureArt(g, 30) }))),
      h('span', { class: 'exp-card-go', 'aria-hidden': 'true' }, 'Abrir'),
    ),
  );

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

  const page = h(
    'main',
    { class: 'hub', 'data-theme': 'gift', id: 'main' },
    h('div', { class: 'hub-glow', 'aria-hidden': 'true' }),
    h(
      'section',
      { class: 'hub-hero' },
      h('p', { class: 'eyebrow' }, p.fromName ? `De ${p.fromName}, con cariño` : 'Un regalo hecho a mano'),
      h('h1', { class: 'hub-title' }, name ? `Hola, ${name}` : 'Hola'),
      h('div', { class: 'counter', 'aria-live': 'off' }, counterMain, counterSub),
      originNote,
    ),
    h('section', { class: 'hub-section', 'aria-labelledby': 'exp-title' }, h('h2', { id: 'exp-title', class: 'section-title' }, 'Ocho cosas para hacer con las manos'), h('div', { class: 'exp-grid' }, ...cards)),
    h('section', { class: 'hub-section', 'aria-labelledby': 'guide-title' }, h('h2', { id: 'guide-title', class: 'section-title' }, 'Guía de gestos'), h('p', { class: 'muted section-lead' }, 'Funciona mejor con buena luz, la mano completa dentro del cuadro y a medio metro de la cámara.'), guide),
    h(
      'footer',
      { class: 'hub-foot' },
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

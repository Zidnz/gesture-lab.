import '@fontsource/fraunces/latin-400.css';
import '@fontsource/fraunces/latin-600.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';
import '@fontsource/jetbrains-mono/latin-400.css';
import './styles/base.css';
import './styles/gift.css';
import './styles/lab.css';

import { App } from './app';
import { DrawExperience } from './experiences/draw/drawExperience';
import { HEART_META } from './experiences/heart/meta';
import { lazyExperience } from './experiences/lazy';
import { ALBUM_META, HANDS_META, MUSIC_META, RAIN_META } from './experiences/metas';
import { PortalExperience } from './experiences/portal/portalExperience';
import { SecretExperience } from './experiences/secret/secretExperience';
import { recuerdosView } from './personal/recuerdosView';
import { hubView } from './hub/hubView';
import { labView } from './lab/labView';

const root = document.getElementById('app')!;
const app = new App(root, { inicio: hubView, lab: labView, recuerdos: recuerdosView },
  { dibujar: () => new DrawExperience(), secreto: () => new SecretExperience(), portal: () => new PortalExperience(),
    corazon: () => lazyExperience(HEART_META, async () => new (await import('./experiences/heart/heartExperience')).HeartExperience()),
    manos: () => lazyExperience(HANDS_META, async () => new (await import('./experiences/hands/handsExperience')).HandsExperience()),
    album: () => lazyExperience(ALBUM_META, async () => new (await import('./experiences/album/albumExperience')).AlbumExperience()),
    lluvia: () => lazyExperience(RAIN_META, async () => new (await import('./experiences/rain/rainExperience')).RainExperience()),
    musica: () => lazyExperience(MUSIC_META, async () => new (await import('./experiences/music/musicExperience')).MusicExperience()),
  },
);
void app.start();
// Acceso para depurar desde la consola y para las pruebas de humo.
(window as unknown as { __app: App }).__app = app;

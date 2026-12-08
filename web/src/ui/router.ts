/** Router por hash: #/ruta. Funciona en GitHub Pages sin configuración del servidor. */
export type RouteName = 'inicio' | 'dibujar' | 'portal' | 'corazon' | 'secreto' | 'manos' | 'album' | 'lluvia' | 'musica' | 'lab' | 'recuerdos';

const ROUTES: RouteName[] = ['inicio', 'dibujar', 'portal', 'corazon', 'secreto', 'manos', 'album', 'lluvia', 'musica', 'lab', 'recuerdos'];

export function currentRoute(): RouteName {
  const name = location.hash.replace(/^#\/?/, '').split('?')[0] ?? '';
  return (ROUTES as string[]).includes(name) ? (name as RouteName) : 'inicio';
}

export function href(route: RouteName): string {
  return route === 'inicio' ? '#/' : `#/${route}`;
}

export function navigate(route: RouteName): void {
  location.hash = href(route);
}

export function onRouteChange(fn: (r: RouteName) => void): () => void {
  const h = () => fn(currentRoute());
  window.addEventListener('hashchange', h);
  return () => window.removeEventListener('hashchange', h);
}

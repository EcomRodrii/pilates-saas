// La capa global de la app Tentare: el camino nuevo (entrar, Inicio, Buscar, Cuenta).
//
//   (sin variable)                  → ENCENDIDA para todo el mundo (desde el 18-dic-2026, a petición del fundador)
//   NEXT_PUBLIC_APP_CAPA_GLOBAL=off → la apaga para todo el mundo (las e2e del diseño anterior la usan así)
//   /app?nueva=1 · ?nueva=0         → solo en ese móvil; manda sobre lo anterior
//
// La app de iOS carga la web: al fusionar, llega a quien ya la tiene.

export const CLAVE_CAPA_GLOBAL = 'tentare:capa-global';
/** Dijo «No tengo estudio»: no se le vuelve a preguntar el código en este móvil. */
export const CLAVE_SIN_ESTUDIO = 'tentare:sin-estudio';

/** `marca` es lo recordado en el móvil; `param`, el `?nueva=` de ahora, que manda. */
export const encendidaDeSerie = (interruptor: string | undefined): boolean => interruptor?.trim() !== 'off';

export function decidirCapaGlobal(interruptor: string | undefined, param: string | null, marca: string | null): boolean {
  const propia = param === '1' || param === '0' ? param : marca;
  if (propia === '0') return false;
  return propia === '1' || encendidaDeSerie(interruptor);
}

/** Solo en el navegador. Recuerda `?nueva=` en este móvil. */
export function capaGlobalActiva(): boolean {
  const param = new URLSearchParams(window.location.search).get('nueva');
  let marca: string | null = null;
  try {
    if (param === '1' || param === '0') localStorage.setItem(CLAVE_CAPA_GLOBAL, param);
    marca = localStorage.getItem(CLAVE_CAPA_GLOBAL);
  } catch { /* modo privado */ }
  return decidirCapaGlobal(process.env.NEXT_PUBLIC_APP_CAPA_GLOBAL, param, marca);
}

/** Lo mismo antes de pintar, para la app de un estudio: marca el marco que envuelve al script. */
export const scriptCapaEstudio = (interruptor: string | undefined) =>
  `(function(){try{var p=new URLSearchParams(location.search).get('nueva'),k='${CLAVE_CAPA_GLOBAL}';`
  + `if(p==='1'||p==='0')localStorage.setItem(k,p);var m=localStorage.getItem(k),on=${encendidaDeSerie(interruptor)};`
  + `var d=document.currentScript.parentElement;if(m==='1'||(m!=='0'&&on))d.setAttribute('data-capa','nueva');else d.removeAttribute('data-capa');}catch(e){}})();`;

export interface ReservaConSesion {
  studio_id: string;
  sesiones: { inicio: string; tipo_clase_id: string | null; instructor_id: string | null; cancelada: boolean | null };
}

/** Las próximas clases de la cuenta, de todos sus estudios, por hora. */
export function proximasDe<T extends ReservaConSesion>(reservas: readonly T[], ahora: Date, cuantas = 3): T[] {
  return reservas
    .filter((r) => !r.sesiones.cancelada && new Date(r.sesiones.inicio) > ahora)
    .sort((a, b) => Date.parse(a.sesiones.inicio) - Date.parse(b.sesiones.inicio))
    .slice(0, cuantas);
}

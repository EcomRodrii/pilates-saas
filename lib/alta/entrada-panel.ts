// La entrada al panel después del alta: la tarjeta de la bienvenida crece hasta ser el lienzo del panel, con el nombre del
// estudio dentro, y ese mismo dibujo sigue puesto mientras se carga la página siguiente. Así no hay ni un fotograma en blanco
// ni un esqueleto entre el alta y el panel (o Tentare Manager, en el teléfono).
//
// El dibujo es un atributo en <html> (`data-entrada`), el nombre en `--en-nombre` (se hereda; `attr()` en `body::after` leería
// el de <body>, que no lo tiene) y CSS (components/alta/entrada-panel.css): lo pone el alta al acabar su
// animación, lo repone el script de <head> ANTES del primer pintado de la página nueva, y lo quita el panel cuando ya tiene
// algo que enseñar. Nunca recibe toques y se apaga solo a los segundos: si algo falla, no deja a nadie detrás.

export const CLAVE_ENTRADA = 'tentare-entrada-panel';
const CADUCA_MS = 20_000;
const SALIDA_MS = 900;
const RESPIRO_MS = 160;

/** En <head> (app/layout.tsx), como `MARCAR_APP_MANAGER`. Solo lee nuestra marca y la pone como texto de un atributo. */
export const SCRIPT_ENTRADA = `try{var e=JSON.parse(sessionStorage.getItem('${CLAVE_ENTRADA}')||'null');if(e&&typeof e.n==='string'&&Date.now()-e.t<${CADUCA_MS}&&!/^\\/(crear-estudio|login|verificar-acceso|suscripcion|invitacion)/.test(location.pathname)){var h=document.documentElement;h.style.setProperty('--en-nombre',JSON.stringify(e.n));h.setAttribute('data-entrada',e.n)}}catch(e){}`;

/** La letra del nombre, antes de que haga falta. Si no llega, se ve con la del sistema. */
export function prepararEntrada(): void {
  void document.fonts?.load("400 48px 'Inter Entrada'").catch(() => {});
}

/** Por letras enteras (un emoji cortado se vería como código) y sin tabuladores ni saltos. */
export const nombreDeEntrada = (nombre: string) => Array.from(nombre.replace(/\p{Cc}+/gu, ' ').trim()).slice(0, 60).join('');

export function empezarEntrada(nombreEstudio: string): void {
  const n = nombreDeEntrada(nombreEstudio);
  document.documentElement.style.setProperty('--en-nombre', JSON.stringify(n));
  document.documentElement.setAttribute('data-entrada', n);
  try { sessionStorage.setItem(CLAVE_ENTRADA, JSON.stringify({ n, t: Date.now() })); } catch { /* sin almacenamiento: el panel carga como siempre */ }
}

let saliendo = false;
/** El panel ya se ve: se retira el dibujo. Se puede llamar en cada carga; sin entrada en marcha no hace nada. */
export function soltarEntrada(): void {
  if (typeof document === 'undefined' || saliendo) return;
  const raiz = document.documentElement;
  try { sessionStorage.removeItem(CLAVE_ENTRADA); } catch { /* idem */ }
  if (!raiz.hasAttribute('data-entrada')) return;
  saliendo = true;
  // Un respiro para que lo de debajo se pinte: quien avisa acaba de montarse.
  setTimeout(() => {
    raiz.setAttribute('data-entrada-sale', '');
    setTimeout(() => {
      raiz.removeAttribute('data-entrada');
      raiz.removeAttribute('data-entrada-sale');
      raiz.style.removeProperty('--en-nombre');
      saliendo = false;
    }, SALIDA_MS);
  }, RESPIRO_MS);
}

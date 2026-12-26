// ─────────────────────────────────────────────────────────────────────────────
// El menú con el que EMPIEZA un estudio nuevo (26-dic-2026, petición del fundador:
// «ahora se registran y ven muchos módulos y puede ser un caos»). Solo lo justo
// para abrir: Resumen, Calendario, Clientes, Mensajería, Equipo, Cobros,
// Membresías, Traer mis datos, Configuración y Módulos. Lo demás del día a día
// (ESSENTIAL_HREFS) espera en Módulos y se ofrece cuando toca. Puro, sin `@/`.
//
// Es solo el punto de partida, no una regla: vale mientras el estudio no tenga
// NADA guardado en su menú (lib/layout-data.ts). En cuanto guarda algo, manda lo
// suyo. Fuera del menú no es apagado: la pantalla se abre, el buscador la
// encuentra y lo que funciona solo sigue funcionando (lib/modulos/al-ocultar.ts).
//
// ⚠️ Solo estudios creados DESDE la fecha de abajo: a quien ya trabaja con
// Tentare no se le mueve el menú de sitio. Una sede de cadena tampoco: su menú es
// el de la cadena.
// Mensajería se queda por lo mismo que está en ESSENTIAL_HREFS: es la única entrada
// con contador de no leídos. Y «Traer mis datos», porque la mayoría viene de otro programa.
// ─────────────────────────────────────────────────────────────────────────────

/** El 27 de diciembre de 2026 a las 00:00 en Madrid. */
export const MENU_INICIAL_DESDE = '2026-12-26T23:00:00.000Z';

export interface ModuloQueEspera {
  href: string;
  /** Como se llama en el menú. */
  nombre: string;
  /** Cuándo merece la pena. Se lee tras «Añádelo». */
  cuando: string;
}

/** Los del día a día que un estudio nuevo no ve de entrada, en el orden en que suelen hacer falta. */
export const ESPERAN_EN_MODULOS: readonly ModuloQueEspera[] = [
  { href: '/citas', nombre: 'Citas', cuando: 'cuando des clases particulares, valoraciones o sesiones de una en una.' },
  { href: '/informes', nombre: 'Informes', cuando: 'cuando lleves unas semanas con reservas y cobros que comparar.' },
  { href: '/rendimiento', nombre: 'Rendimiento', cuando: 'cuando quieras recuperar a quien deja de venir o que Tentare escriba por ti.' },
  { href: '/festivos', nombre: 'Festivos', cuando: 'cuando vayas a decidir qué clases das en los días de fiesta.' },
  { href: '/apps', nombre: 'Apps e integraciones', cuando: 'cuando quieras conectar otra herramienta, como Zoom o Google Calendar.' },
];

/** Los que nacen ocultos para todos los estudios: también se dice cuándo sirven. */
const OTROS: Readonly<Record<string, string>> = {
  '/sustituciones': 'cuando seáis dos o más instructores.',
  '/pos': 'cuando vendas en el mostrador.',
  '/cierre': 'cuando prepares el año para tu gestoría.',
};

/** Cuándo merece la pena un módulo que no está en el menú, o `null` si no hay nada que decir. */
export function cuandoAnadirlo(href: string): string | null {
  return ESPERAN_EN_MODULOS.find((m) => m.href === href)?.cuando ?? OTROS[href] ?? null;
}

export interface EstudioParaMenu {
  creadoEn?: string | null;
  cadenaId?: string | null;
}

/** ¿Empieza este estudio con el menú corto? Sin fecha de alta legible, no. */
export function empiezaConMenuCorto(e: EstudioParaMenu | null | undefined): boolean {
  if (!e?.creadoEn || e.cadenaId) return false;
  const alta = Date.parse(e.creadoEn);
  return Number.isFinite(alta) && alta >= Date.parse(MENU_INICIAL_DESDE);
}

/** Lo que nace oculto en el menú de este estudio (vacío = el menú de siempre). */
export function ocultosDeInicio(e: EstudioParaMenu | null | undefined): string[] {
  return empiezaConMenuCorto(e) ? ESPERAN_EN_MODULOS.map((m) => m.href) : [];
}

/** El módulo de los que esperan al que pertenece esta pantalla, o `null`. */
export function moduloQueEspera(pathname: string): ModuloQueEspera | null {
  return ESPERAN_EN_MODULOS.find((m) => pathname === m.href || pathname.startsWith(`${m.href}/`)) ?? null;
}

/** «Citas, Informes y Festivos». */
export function enumerar(nombres: readonly string[]): string {
  if (nombres.length < 2) return nombres.join('');
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`;
}

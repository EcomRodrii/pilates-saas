// ───────────────────────────────────────────────────────────
// Ayuda contextual por sección — el registro y la regla de cuándo sale, puros (sin red ni React).
//
// Cada ayuda responde a lo mismo, en este orden: para qué sirve la sección, qué problema resuelve, cómo empezar,
// qué necesita y qué resultado da. Sale UNA vez por persona (lo recuerda el servidor, en cualquier dispositivo),
// se cierra, y se puede volver a abrir. No sale si la persona ya usa bien eso, ni a un rol al que no le toca.
// Es del alta nueva: complementa a la tira «¿Primera vez aquí?» (lib/guia/ayuda-seccion.ts), que sigue en los
// estudios con el panel de siempre; en las secciones de este registro la sustituye para no repetir.
// ───────────────────────────────────────────────────────────

import type { EstadoAprendizaje } from './eventos.ts';

export type RolAyuda = 'PROPIETARIO' | 'MANAGER' | 'RECEPCION' | 'INSTRUCTOR';

export interface AyudaSeccion {
  /** La clave del aprendizaje (formato de `FORMATO_CLAVE`). */
  clave: string;
  ruta: string;
  /** Si la sección es una pestaña (`?tab=`), cuál. */
  tab?: string;
  titulo: string;
  paraQue: string;
  problema: string;
  comoEmpezar: readonly string[];
  necesita: string;
  resultado: string;
  /** Roles a los que les sirve. */
  roles: readonly RolAyuda[];
  /** Una frase de lo que ya sabes hacer aquí; si se cumple, la ayuda no sale (no se enseña lo que ya se usa bien). */
  yaUsada: 'clases' | 'paquetes' | 'sustituciones' | 'app' | 'cobros' | null;
  accion?: { label: string; href: string };
}

const GESTION = ['PROPIETARIO', 'MANAGER'] as const;
const TODOS = ['PROPIETARIO', 'MANAGER', 'RECEPCION', 'INSTRUCTOR'] as const;

export const AYUDAS: readonly AyudaSeccion[] = [
  {
    clave: 'calendario.clase-recurrente', ruta: '/calendario', roles: TODOS, yaUsada: 'clases',
    titulo: 'Tu calendario',
    paraQue: 'Aquí programas las clases y ves quién ha reservado cada una.',
    problema: 'Evita crear a mano la misma clase cada semana.',
    comoEmpezar: ['Elige tipo de clase, sala, instructor y hora.', 'Para lunes, miércoles y viernes a las 9:00, crea una sola clase que se repita.'],
    necesita: 'Una sala, un instructor y un tipo de clase.',
    resultado: 'Tus clientes ya pueden reservar desde su app.',
    accion: { label: 'Programar una clase', href: '/calendario?nueva=1' },
  },
  {
    clave: 'productos.bonos', ruta: '/productos', roles: GESTION, yaUsada: 'paquetes',
    titulo: 'Bonos y cuotas',
    paraQue: 'Aquí defines lo que paga tu cliente: clase suelta, bono de varias clases o cuota mensual.',
    problema: 'Evita cobrar clase a clase y apuntarlo todo a mano.',
    comoEmpezar: ['Empieza por una clase suelta o un bono.', 'Elige para qué tipos de clase vale (vacío = todas).'],
    necesita: 'Al menos un tipo de clase.',
    resultado: 'Tu cliente compra desde su app y sus sesiones se descuentan solas.',
    accion: { label: 'Crear una tarifa', href: '/productos' },
  },
  {
    // Saldos, deudas y recibos: lo ve quien ve finanzas (la pestaña sale solo con `puedeVerFinanzas`).
    clave: 'productos.contratadas', ruta: '/productos', tab: 'contratadas', roles: ['PROPIETARIO', 'RECEPCION'], yaUsada: null,
    titulo: 'Membresías contratadas',
    paraQue: 'Aquí ves qué cuota o bono tiene cada cliente, cuánto le queda y cuándo se le cobra.',
    problema: 'Evita abrir ficha por ficha para saber quién debe, quién caduca o quién está en pausa.',
    comoEmpezar: ['Mira «Requieren atención»: pagos pendientes, bonos agotados y bajas programadas.', 'Pulsa una fila para cambiar, pausar, reactivar o dar de baja sin salir de aquí.'],
    necesita: 'Clientes con una cuota o un bono asignados.',
    resultado: 'Sabes en un vistazo qué membresías están al día y cuáles necesitan algo.',
  },
  {
    clave: 'configuracion.reservas', ruta: '/configuracion', tab: 'reservas', roles: GESTION, yaUsada: null,
    titulo: 'Reservas, cancelaciones y recuperaciones',
    paraQue: 'Aquí decides cómo se reserva, hasta cuándo se cancela gratis y qué pasa con la sesión si se cancela tarde.',
    problema: 'Evita discusiones y plazas vacías de última hora.',
    comoEmpezar: ['Elige las horas de antelación para cancelar sin consecuencias.', 'Decide si una cancelación tardía devuelve la sesión.', 'Activa la lista de espera si tus clases se llenan.'],
    necesita: 'Nada previo: Tentare trae valores de serie.',
    resultado: 'Tus clientes conocen las reglas y las plazas libres se vuelven a llenar.',
  },
  {
    clave: 'sustituciones.automaticas', ruta: '/sustituciones', roles: GESTION, yaUsada: 'sustituciones',
    titulo: 'Sustituciones',
    paraQue: 'Aquí gestionas qué pasa cuando un instructor no puede dar su clase.',
    problema: 'Evita que una clase se caiga por avisar tarde.',
    comoEmpezar: ['Elige si avisas a las demás instructores a mano o de forma automática.', 'Un instructor acepta la clase y queda reasignada.'],
    necesita: 'Al menos dos instructores.',
    resultado: 'Las clases se cubren sin que tengas que llamar una a una.',
  },
  {
    clave: 'configuracion.app-estudio', ruta: '/configuracion', tab: 'marca', roles: GESTION, yaUsada: 'app',
    titulo: 'La app de tu estudio',
    paraQue: 'Aquí pones tu logo y tu color a la app que usan tus clientes.',
    problema: 'Una app con tu marca se reconoce y genera confianza al reservar y pagar.',
    comoEmpezar: ['Sube tu logo y elige tu color.', 'Comparte el enlace por WhatsApp o con el QR.'],
    necesita: 'Tu logo en un archivo de imagen.',
    resultado: 'Tus clientes reservan desde una app que parece tuya.',
    accion: { label: 'Compartir mi enlace', href: '/puesta-en-marcha?paso=lanzamiento' },
  },
  {
    clave: 'cobros.pagos', ruta: '/cobros', roles: GESTION, yaUsada: 'cobros',
    titulo: 'Pagos',
    paraQue: 'Aquí ves lo que se ha cobrado, lo que falta y cómo cobrar a cada cliente.',
    problema: 'Evita perder de vista quién ha pagado y quién no.',
    comoEmpezar: ['Si cobras en el estudio, apunta el pago a mano.', 'Si quieres cobrar con tarjeta, conecta Stripe en Configuración.'],
    necesita: 'Tarifas creadas en Membresías; Stripe solo si cobras online.',
    resultado: 'Sabes de un vistazo qué está cobrado y qué no.',
  },
];

export interface FilaAprendida { clave: string; estado: EstadoAprendizaje; hasta: string | null; actualizadoEn?: string }
export type UsoSeccion = Partial<Record<NonNullable<AyudaSeccion['yaUsada']>, boolean>>;

/** La ayuda de una ruta (y pestaña), si el registro la tiene. */
export function ayudaDeRuta(pathname: string, tab: string | null): AyudaSeccion | null {
  const ruta = pathname.replace(/\/+$/, '') || '/';
  const candidatas = AYUDAS.filter(a => ruta === a.ruta || ruta.startsWith(`${a.ruta}/`));
  // Una ruta con pestañas (Configuración) solo tiene ayuda en las pestañas del registro; sin pestaña, la de la ruta.
  return candidatas.find(a => a.tab && a.tab === tab) ?? candidatas.find(a => !a.tab) ?? null;
}

export type EstadoAyuda = 'nueva' | 'cerrada';

/**
 * ¿Qué toca enseñar aquí a esta persona? `nueva`: la tarjeta entera; `cerrada`: solo la puerta pequeña para volver
 * a abrirla; `null`: nada (rol que no le toca, o ya la usa bien). `aprendido === null` = no se sabe aún: nada,
 * para no enseñar una ayuda que ya cerró.
 */
export function ayudaQueToca(p: {
  pathname: string; tab: string | null; rol: RolAyuda; aprendido: readonly FilaAprendida[] | null; uso: UsoSeccion;
}): { ayuda: AyudaSeccion; estado: EstadoAyuda } | null {
  if (p.aprendido === null) return null;
  const ayuda = ayudaDeRuta(p.pathname, p.tab);
  if (!ayuda || !ayuda.roles.includes(p.rol)) return null;
  if (ayuda.yaUsada && p.uso[ayuda.yaUsada] === true) return null;
  const fila = p.aprendido.find(f => f.clave === ayuda.clave);
  // Vista o cerrada: ya la conoce; queda la puerta pequeña para volver a abrirla.
  return { ayuda, estado: fila ? 'cerrada' : 'nueva' };
}

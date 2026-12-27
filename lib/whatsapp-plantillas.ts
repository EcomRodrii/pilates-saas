// Los mensajes que Tentare manda por WhatsApp fuera de la ventana de 24 h: Meta solo entrega plantillas aprobadas. Aquí viven su
// texto (el de serie o el que escriba el estudio) y la decisión de qué crear en la cuenta del estudio y cuál se puede usar ya.
// PURO: sin red ni base de datos.
//
// El estudio escribe con nombres entre llaves ({clase}); Meta quiere {{1}}…{{n}}. Los datos van SIEMPRE en el mismo orden, que es
// el de los parámetros que manda cada emisor: por eso un texto propio tiene que llevarlos todos, una vez y en ese orden.
//
// Cambiar un texto NO edita la plantilla aprobada (Meta la dejaría sin poder enviarse mientras la revisa): crea otra con un
// nombre derivado del texto, y la anterior sigue en uso hasta que aprueben la nueva.

export type TipoPlantilla = 'recordatorio' | 'hueco' | 'sustitucion';

export interface DefinicionPlantilla {
  tipo: TipoPlantilla;
  titulo: string;
  nombreBase: string;
  categoria: 'UTILITY' | 'MARKETING';
  /** En el orden de los parámetros del emisor. */
  datos: readonly string[];
  ejemplos: readonly string[];
  textoPorDefecto: string;
  claveTexto: string;
  /** La de siempre: 'true' cuando hay una aprobada que usar. */
  claveAprobada: string;
  claveNombre: string;
}

export const PLANTILLAS: readonly DefinicionPlantilla[] = [
  {
    tipo: 'recordatorio', titulo: 'Recordatorio de clase', nombreBase: 'recordatorio_clase', categoria: 'UTILITY',
    datos: ['estudio', 'clase', 'fecha', 'hora', 'sala'],
    ejemplos: ['Studio Carmen', 'Reformer', 'lunes 4 de enero', '18:00', 'Sala 1'],
    textoPorDefecto: 'Recordatorio · {estudio}. Tienes {clase} el {fecha} a las {hora} en {sala}.',
    claveTexto: 'textoRecordatorio', claveAprobada: 'plantillaAprobada', claveNombre: 'plantillaNombre',
  },
  {
    tipo: 'hueco', titulo: 'Aviso de hueco libre', nombreBase: 'hueco_disponible', categoria: 'MARKETING',
    datos: ['nombre', 'clase', 'fecha', 'hora', 'estudio', 'enlace'],
    ejemplos: ['Laura', 'Reformer', 'lunes 4 de enero', '18:00', 'Studio Carmen', 'https://example.com/reservar'],
    textoPorDefecto: '¡Hola {nombre}! Se ha quedado un hueco en {clase} el {fecha} a las {hora} en {estudio}. Reserva tu plaza aquí: {enlace} ¡Te esperamos!',
    claveTexto: 'textoHueco', claveAprobada: 'plantillaHuecoAprobada', claveNombre: 'plantillaHuecoNombre',
  },
  {
    tipo: 'sustitucion', titulo: 'Aviso de sustitución al instructor', nombreBase: 'sustitucion_urgente', categoria: 'MARKETING',
    datos: ['nombre', 'clase', 'cuando', 'enlace'],
    ejemplos: ['Laura', 'Reformer', 'lunes 4 de enero a las 18:00', 'https://example.com/sustitucion'],
    textoPorDefecto: 'Hola {nombre}, ¿puedes cubrir {clase} el {cuando}? Confírmalo en un toque aquí: {enlace} Gracias por echar un cable.',
    claveTexto: 'textoSustitucion', claveAprobada: 'plantillaSustitucionAprobada', claveNombre: 'plantillaSustitucionNombre',
  },
];

/**
 * El aviso de hueco es comercial (MARKETING) y el único consentimiento que se guarda es el del correo: por WhatsApp está APAGADO
 * hasta que haya uno válido para este canal. Ni se crea su plantilla ni se manda nada.
 */
export const HUECO_COMERCIAL_ACTIVO = false;

/** Las que se crean, se enseñan y se revisan. */
export const PLANTILLAS_ACTIVAS: readonly DefinicionPlantilla[] = PLANTILLAS.filter((p) => p.tipo !== 'hueco' || HUECO_COMERCIAL_ACTIVO);

export const definicion = (tipo: TipoPlantilla): DefinicionPlantilla => PLANTILLAS.find((p) => p.tipo === tipo)!;

const HUECO = /\{([^{}]*)\}/g;
export const MAX_TEXTO_PLANTILLA = 900;

/** `null` = vale. Si no, qué tiene que arreglar quien lo escribe. */
export function errorDeTexto(tipo: TipoPlantilla, texto: string): string | null {
  const def = definicion(tipo);
  const t = texto.trim();
  if (!t) return null; // vacío = el de serie
  if (t.length > MAX_TEXTO_PLANTILLA) return `Como mucho ${MAX_TEXTO_PLANTILLA} caracteres.`;
  const usados = [...t.matchAll(HUECO)].map((m) => m[1]);
  if (usados.join('|') !== def.datos.join('|')) {
    return `Tiene que llevar, una vez cada uno y en este orden: ${def.datos.map((d) => `{${d}}`).join(' ')}`;
  }
  if (t.startsWith('{') || t.endsWith('}')) return 'No puede empezar ni terminar con un dato entre llaves: pon una palabra o un punto.';
  if (/[\n\t]| {4}/.test(t)) return 'Escríbelo en un solo párrafo.';
  return null;
}

/** El texto que vale ahora: el del estudio si es válido; si no, el de serie. */
export function textoVigente(tipo: TipoPlantilla, config: Record<string, string>): string {
  const propio = config[definicion(tipo).claveTexto]?.trim();
  return propio && !errorDeTexto(tipo, propio) ? propio : definicion(tipo).textoPorDefecto;
}

/** Hash corto y estable (FNV-1a): solo sirve para que un texto distinto tenga un nombre distinto. */
function huella(texto: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < texto.length; i++) h = Math.imul(h ^ texto.charCodeAt(i), 0x01000193);
  return (h >>> 0).toString(16).padStart(8, '0');
}

export function nombreDePlantilla(tipo: TipoPlantilla, texto: string): string {
  const def = definicion(tipo);
  return texto === def.textoPorDefecto ? def.nombreBase : `${def.nombreBase}_${huella(texto)}`;
}

export interface PlantillaNueva {
  name: string;
  language: 'es';
  category: 'UTILITY' | 'MARKETING';
  components: [{ type: 'BODY'; text: string; example: { body_text: [string[]] } }];
}

export function plantillaParaMeta(tipo: TipoPlantilla, texto: string): PlantillaNueva {
  const def = definicion(tipo);
  return {
    name: nombreDePlantilla(tipo, texto),
    language: 'es',
    category: def.categoria,
    components: [{
      type: 'BODY',
      text: texto.replace(HUECO, (_, dato: string) => `{{${def.datos.indexOf(dato) + 1}}}`),
      example: { body_text: [[...def.ejemplos]] },
    }],
  };
}

export type EstadoPlantilla = 'APROBADA' | 'EN_REVISION' | 'RECHAZADA' | 'PAUSADA' | 'OTRA_CATEGORIA' | 'SIN_CREAR';

export interface PlantillaRemota { name: string; language: string; status: string; category?: string }

/** Aprobada de verdad = APPROVED y en la categoría con la que se creó: Meta puede reclasificarla (y cambia consentimiento y coste). */
export function estadoDeMeta(remota: PlantillaRemota | undefined, categoria: string): EstadoPlantilla {
  if (!remota) return 'SIN_CREAR';
  if (remota.category !== categoria) return 'OTRA_CATEGORIA';
  if (remota.status === 'APPROVED') return 'APROBADA';
  if (remota.status === 'PENDING' || remota.status === 'IN_APPEAL') return 'EN_REVISION';
  return remota.status === 'PAUSED' ? 'PAUSADA' : 'RECHAZADA';
}

/** Qué hay que crear en Meta y qué claves de la config cambian, a partir de lo que Meta dice que existe. */
export function planificarPlantillas(config: Record<string, string>, remotas: readonly PlantillaRemota[]) {
  const enEspanol = new Map(remotas.filter((r) => r.language === 'es').map((r) => [r.name, r]));
  const crear: { tipo: TipoPlantilla; plantilla: PlantillaNueva }[] = [];
  const cambios: Record<string, string> = {};
  const estados = {} as Record<TipoPlantilla, EstadoPlantilla>;
  for (const def of PLANTILLAS_ACTIVAS) {
    const texto = textoVigente(def.tipo, config);
    const nombre = nombreDePlantilla(def.tipo, texto);
    const estado = estadoDeMeta(enEspanol.get(nombre), def.categoria);
    estados[def.tipo] = estado;
    if (estado === 'SIN_CREAR') crear.push({ tipo: def.tipo, plantilla: plantillaParaMeta(def.tipo, texto) });
    if (estado === 'APROBADA') {
      cambios[def.claveAprobada] = 'true';
      cambios[def.claveNombre] = nombre;
    } else {
      // La que estaba en uso sigue valiendo mientras Meta la tenga aprobada (p. ej., la anterior a un texto recién cambiado).
      const enUso = config[def.claveNombre] || def.nombreBase;
      cambios[def.claveAprobada] = estadoDeMeta(enEspanol.get(enUso), def.categoria) === 'APROBADA' ? 'true' : 'false';
    }
  }
  return { crear, cambios, estados };
}

/** Tras tantas CREACIONES fallidas seguidas ya no se pide más hasta «Volver a intentar», cambiar un texto o reconectar. No poder leer no cuenta. */
export const MAX_FALLOS_PLANTILLAS = 6;
const MINUTO = 60_000;

/** Cuándo volver a preguntar a Meta. Con problemas, cada vez más tarde (hasta un día); todo aprobado, cada 6 h. */
export function proximaRevision(estados: readonly EstadoPlantilla[], fallosPrevios: number, ahora: number) {
  const conProblema = estados.length === 0 || estados.some((e) => e !== 'APROBADA' && e !== 'EN_REVISION');
  const fallos = conProblema ? fallosPrevios + 1 : 0;
  const espera = conProblema
    ? Math.min(15 * MINUTO * 2 ** (fallos - 1), 24 * 60 * MINUTO)
    : estados.includes('EN_REVISION') ? 15 * MINUTO : 6 * 60 * MINUTO;
  return { revisarEn: new Date(ahora + espera).toISOString(), fallos: String(fallos) };
}

export const CLAVE_ESTADOS = 'estadoPlantillas';

export function leerEstados(config: Record<string, string>): Partial<Record<TipoPlantilla, EstadoPlantilla>> {
  try {
    const v: unknown = JSON.parse(config[CLAVE_ESTADOS] || '{}');
    return v && typeof v === 'object' ? v as Partial<Record<TipoPlantilla, EstadoPlantilla>> : {};
  } catch { return {}; }
}

/** Claves que solo escribe el servidor en una conexión hecha por Meta: lo que mande el navegador no las pisa. */
export const CLAVES_DEL_SERVIDOR: readonly string[] = [
  'conectadoEn', 'desconectadoMeta', 'sincContactos', 'sincHistorial',
  ...PLANTILLAS.flatMap((p) => [p.claveAprobada, p.claveNombre]), CLAVE_ESTADOS, 'registrado', 'registroPendiente', 'registroIntentos', 'registroHistorial', 'registroBloqueado', 'registroDiscrepancia', 'mensajesAutomaticos', 'plantillasRevisarEn', 'plantillasFallos', 'plantillasCreacionFallos', 'permisoRetirado',
];

/** Qué decir de los mensajes que Meta aún no tiene. `null` = nada que avisar. */
export function avisoDePlantillas(
  r: { estados: Partial<Record<TipoPlantilla, EstadoPlantilla>>; detenida?: boolean }, trasReintentar: boolean,
): string | null {
  if (r.detenida) return 'No se ha podido crear algún mensaje tras varios intentos y hemos dejado de probar.';
  return trasReintentar && Object.values(r.estados).includes('SIN_CREAR')
    ? 'Algún mensaje sigue sin crearse. Lo volveremos a intentar solos; puedes probar otra vez.' : null;
}


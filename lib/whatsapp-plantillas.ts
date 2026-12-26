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

/** El texto propio ya relleno, para mandarlo suelto mientras la plantilla no está aprobada. `null` = no ha escrito ninguno. */
export function textoPropioRelleno(tipo: TipoPlantilla, config: Record<string, string>, valores: readonly string[]): string | null {
  const def = definicion(tipo);
  const texto = textoVigente(tipo, config);
  if (texto === def.textoPorDefecto) return null;
  return texto.replace(HUECO, (entero, dato: string) => valores[def.datos.indexOf(dato)] ?? entero);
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

export type EstadoPlantilla = 'APROBADA' | 'EN_REVISION' | 'RECHAZADA' | 'SIN_CREAR';

export function estadoDeMeta(status: string | undefined): EstadoPlantilla {
  if (!status) return 'SIN_CREAR';
  if (status === 'APPROVED') return 'APROBADA';
  if (status === 'PENDING' || status === 'IN_APPEAL') return 'EN_REVISION';
  return 'RECHAZADA';
}

export interface PlantillaRemota { name: string; language: string; status: string }

/** Qué hay que crear en Meta y qué claves de la config cambian, a partir de lo que Meta dice que existe. */
export function planificarPlantillas(config: Record<string, string>, remotas: readonly PlantillaRemota[]) {
  const enEspanol = new Map(remotas.filter((r) => r.language === 'es').map((r) => [r.name, r.status]));
  const crear: { tipo: TipoPlantilla; plantilla: PlantillaNueva }[] = [];
  const cambios: Record<string, string> = {};
  const estados = {} as Record<TipoPlantilla, EstadoPlantilla>;
  for (const def of PLANTILLAS) {
    const texto = textoVigente(def.tipo, config);
    const nombre = nombreDePlantilla(def.tipo, texto);
    const estado = estadoDeMeta(enEspanol.get(nombre));
    estados[def.tipo] = estado;
    if (estado === 'SIN_CREAR') crear.push({ tipo: def.tipo, plantilla: plantillaParaMeta(def.tipo, texto) });
    if (estado === 'APROBADA') {
      cambios[def.claveAprobada] = 'true';
      cambios[def.claveNombre] = nombre;
    } else {
      // La que estaba en uso sigue valiendo mientras Meta la tenga aprobada (p. ej., la anterior a un texto recién cambiado).
      const enUso = config[def.claveNombre] || def.nombreBase;
      cambios[def.claveAprobada] = enEspanol.get(enUso) === 'APPROVED' ? 'true' : 'false';
    }
  }
  return { crear, cambios, estados };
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
  ...PLANTILLAS.flatMap((p) => [p.claveAprobada, p.claveNombre]), CLAVE_ESTADOS, 'registrado',
];

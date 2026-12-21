// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions · 2027 — la «caja» de cada novedad y los iconos de sus puntos.
//
// Cada novedad tiene su caja: un objeto 3D con su nombre corto en el frente (components/editions/caja.tsx), el mismo
// que sale en la portada del disco. Los lanzamientos grandes llevan además el nombre de producto que encabeza su bloque
// y un icono por cada punto. Solo forma: el texto que se afirma sigue estando en contenido.ts, verificado allí.
// Los nombres de icono se resuelven a lucide-react en components/editions/iconos.tsx (un nombre sin icono no compila).
// ─────────────────────────────────────────────────────────────────────────────

export type NombreIcono =
  | 'movil' | 'usuarios' | 'tarjeta' | 'buscar' | 'corazon' | 'trofeo' | 'calendario-mas' | 'qr' | 'capas' | 'euro'
  | 'ubicacion' | 'megafono' | 'paleta' | 'firma' | 'escudo' | 'video' | 'usuario-fuera' | 'mundo' | 'mensaje' | 'estrella'
  | 'regalo' | 'reloj' | 'lista' | 'rejilla' | 'pausa' | 'calendario' | 'prohibido' | 'repetir' | 'chispas' | 'bandeja'
  | 'campana' | 'enchufe' | 'enlace' | 'etiqueta' | 'birrete' | 'wifi' | 'huella' | 'sol' | 'cartera' | 'tienda' | 'ojo'
  | 'compartir' | 'bandera' | 'repetir-semana' | 'correo';

/** Las mezclas de color de las cajas: dos tintas por cara, de claro a saturado, como un plástico tornasolado. */
export type TonoCaja = 'turquesa' | 'rosa' | 'lima' | 'azul' | 'melocoton' | 'violeta' | 'sol';

export interface Caja {
  /** El frente de la caja, en versal: una o dos líneas cortas. */
  etiqueta: string[];
  icono: NombreIcono;
  tono: TonoCaja;
  /** Solo los lanzamientos: el nombre de producto que encabeza su bloque («Buscador de estudios»). */
  producto?: string;
  /** Solo los lanzamientos con puntos: un icono por punto, en el mismo orden. */
  puntos?: NombreIcono[];
}

export const CAJAS_2027: Record<string, Caja> = {
  // 01 · En su bolsillo
  'tentare-en-el-app-store': { producto: 'Tentare para iPhone', etiqueta: ['App', 'Tentare'], icono: 'movil', tono: 'turquesa', puntos: ['campana', 'huella', 'rejilla', 'calendario-mas', 'sol'] },
  'la-nueva-app-de-tus-clientes': { producto: 'La app de tus clientes', etiqueta: ['Mi', 'estudio'], icono: 'usuarios', tono: 'rosa', puntos: ['calendario', 'cartera', 'mensaje', 'repetir'] },
  'reservar-y-pagar-en-una-pantalla': { producto: 'Reserva y pago', etiqueta: ['Reserva', 'y pago'], icono: 'tarjeta', tono: 'lima' },
  'clases-online': { etiqueta: ['Online'], icono: 'video', tono: 'violeta' },
  'borrar-su-cuenta': { etiqueta: ['Mi', 'cuenta'], icono: 'usuario-fuera', tono: 'melocoton' },
  // 02 · Te encuentran
  'buscador-de-estudios': { producto: 'Buscador de estudios', etiqueta: ['Buscador'], icono: 'buscar', tono: 'azul', puntos: ['tienda', 'ojo', 'ubicacion'] },
  'seguir-a-tu-estudio': { producto: 'Seguir', etiqueta: ['Seguir'], icono: 'corazon', tono: 'melocoton' },
  'tu-ficha-en-buscadores': { etiqueta: ['Tu', 'ficha'], icono: 'mundo', tono: 'turquesa' },
  // 03 · Comunidad
  amigas: { producto: 'Amigas', etiqueta: ['Amigas'], icono: 'usuarios', tono: 'rosa', puntos: ['compartir', 'bandera', 'prohibido'] },
  constancia: { producto: 'Constancia', etiqueta: ['Reto', 'del mes'], icono: 'trofeo', tono: 'sol' },
  'feed-del-estudio': { etiqueta: ['Feed'], icono: 'mensaje', tono: 'violeta' },
  valoraciones: { etiqueta: ['Valoraciones'], icono: 'estrella', tono: 'sol' },
  'resenas-con-premio': { etiqueta: ['Reseñas'], icono: 'regalo', tono: 'rosa' },
  // 04 · Tu día a día
  'crear-clase-en-una-pagina': { producto: 'Crear clase', etiqueta: ['Crear', 'clase'], icono: 'calendario-mas', tono: 'lima', puntos: ['lista', 'repetir-semana', 'calendario'] },
  'check-in-con-un-escaneo': { producto: 'Check-in con QR', etiqueta: ['Check', 'in'], icono: 'qr', tono: 'turquesa' },
  'lista-de-espera-honesta': { etiqueta: ['Lista de', 'espera'], icono: 'reloj', tono: 'azul' },
  'faltas-sin-comprobar': { etiqueta: ['Faltas'], icono: 'lista', tono: 'melocoton' },
  'panel-nuevo': { etiqueta: ['Panel'], icono: 'rejilla', tono: 'violeta' },
  // 05 · Membresías y pagos
  membresias: { producto: 'Membresías', etiqueta: ['Membresías'], icono: 'capas', tono: 'violeta' },
  'cuotas-con-tus-reglas': { producto: 'Cuotas', etiqueta: ['Cuotas'], icono: 'euro', tono: 'melocoton' },
  'pausar-una-membresia': { etiqueta: ['Pausa'], icono: 'pausa', tono: 'azul' },
  'mes-a-mes': { etiqueta: ['Mes a', 'mes'], icono: 'calendario', tono: 'lima' },
  'penalizaciones-a-tu-manera': { etiqueta: ['Penalización'], icono: 'prohibido', tono: 'rosa' },
  'recuperaciones-en-la-semana': { etiqueta: ['Recuperar'], icono: 'repetir', tono: 'turquesa' },
  // 06 · Crecimiento
  'de-donde-llega-cada-cliente': { producto: 'Origen de cada cliente', etiqueta: ['Origen'], icono: 'ubicacion', tono: 'azul' },
  'campanas-y-autopilot': { producto: 'Campañas y Autopilot', etiqueta: ['Auto', 'pilot'], icono: 'megafono', tono: 'violeta' },
  'tenti-en-inicio': { etiqueta: ['Tenti'], icono: 'chispas', tono: 'sol' },
  'deudas-por-whatsapp': { etiqueta: ['Deudas'], icono: 'mensaje', tono: 'lima' },
  'bandeja-de-mensajes': { etiqueta: ['Bandeja'], icono: 'bandeja', tono: 'turquesa' },
  'avisos-y-correos': { etiqueta: ['Avisos'], icono: 'correo', tono: 'melocoton' },
  // 07 · Tu marca
  apariencia: { producto: 'Apariencia', etiqueta: ['Tu', 'marca'], icono: 'paleta', tono: 'rosa' },
  'apps-e-integraciones': { etiqueta: ['Apps'], icono: 'enchufe', tono: 'azul' },
  'wellhub-y-urban-sports': { etiqueta: ['Wellhub', '+ USC'], icono: 'enlace', tono: 'lima' },
  'etiquetas-con-color': { etiqueta: ['Etiquetas'], icono: 'etiqueta', tono: 'sol' },
  academy: { etiqueta: ['Academy'], icono: 'birrete', tono: 'violeta' },
  // 08 · Confianza
  'firma-de-acuerdos': { producto: 'Firma de acuerdos', etiqueta: ['Firma'], icono: 'firma', tono: 'sol' },
  'datos-de-salud': { producto: 'Datos de salud', etiqueta: ['Privacidad'], icono: 'escudo', tono: 'azul' },
  'sin-caidas': { etiqueta: ['Sin', 'caídas'], icono: 'wifi', tono: 'turquesa' },
};

/** Las cajas que salen en la portada del disco de 2027, en su sitio. */
export const CAJAS_PORTADA_2027 = [
  'tentare-en-el-app-store', 'buscador-de-estudios', 'amigas', 'check-in-con-un-escaneo', 'cuotas-con-tus-reglas', 'campanas-y-autopilot', 'apariencia',
] as const;

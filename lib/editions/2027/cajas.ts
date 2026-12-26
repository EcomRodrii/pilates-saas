// ─────────────────────────────────────────────────────────────────────────────
// Tentare Editions · 2027 — la «caja» de cada novedad y los iconos de sus puntos.
//
// Cada novedad tiene su caja: un objeto 3D con su nombre corto en el frente (components/editions/caja.tsx), en su bloque
// y en su tarjeta. Los lanzamientos grandes llevan además el nombre de producto que encabeza su bloque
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
  'app-iphone-y-app-web': { etiqueta: ['iPhone', '+ web'], icono: 'movil', tono: 'azul' },
  'clases-online': { etiqueta: ['Online'], icono: 'video', tono: 'violeta' },
  'bandeja-de-mensajes': { etiqueta: ['Bandeja'], icono: 'bandeja', tono: 'turquesa' },
  'cambiar-correo-y-contrasena': { etiqueta: ['Mi', 'acceso'], icono: 'huella', tono: 'lima' },
  'borrar-su-cuenta': { etiqueta: ['Mi', 'cuenta'], icono: 'usuario-fuera', tono: 'melocoton' },
  // 02 · Te encuentran
  'estudios-por-ciudad-y-disciplina': { producto: 'Buscador en la web', etiqueta: ['Estudios', 'cerca'], icono: 'ubicacion', tono: 'sol' },
  'buscador-de-estudios': { producto: 'Buscador en la app', etiqueta: ['Buscador'], icono: 'buscar', tono: 'azul', puntos: ['tienda', 'ojo', 'ubicacion'] },
  'seguir-a-tu-estudio': { producto: 'Seguir', etiqueta: ['Seguir'], icono: 'corazon', tono: 'melocoton' },
  'mapa-al-reservar': { etiqueta: ['Mapa'], icono: 'ubicacion', tono: 'lima' },
  'correo-reserva-confirmada': { etiqueta: ['Reserva', 'ok'], icono: 'correo', tono: 'rosa' },
  'tu-ficha-en-buscadores': { etiqueta: ['Tu', 'ficha'], icono: 'mundo', tono: 'turquesa' },
  // 03 · Comunidad
  amigas: { producto: 'Amigas', etiqueta: ['Amigas'], icono: 'usuarios', tono: 'rosa', puntos: ['compartir', 'bandera', 'prohibido'] },
  constancia: { producto: 'Constancia', etiqueta: ['Reto', 'del mes'], icono: 'trofeo', tono: 'sol' },
  'feed-del-estudio': { etiqueta: ['Feed'], icono: 'mensaje', tono: 'violeta' },
  valoraciones: { etiqueta: ['Valoraciones'], icono: 'estrella', tono: 'sol' },
  'resenas-con-premio': { etiqueta: ['Reseñas'], icono: 'regalo', tono: 'rosa' },
  // 04 · Tu día a día
  'crear-clase-en-una-pagina': { producto: 'Crear clase', etiqueta: ['Crear', 'clase'], icono: 'calendario-mas', tono: 'lima', puntos: ['lista', 'repetir-semana', 'calendario-mas', 'calendario'] },
  'check-in-con-un-escaneo': { producto: 'Check-in con QR', etiqueta: ['Check', 'in'], icono: 'qr', tono: 'turquesa' },
  'tentare-manager': { producto: 'Tentare Manager', etiqueta: ['Manager'], icono: 'movil', tono: 'violeta', puntos: ['euro', 'qr', 'calendario'] },
  'pasar-lista': { etiqueta: ['Pasar', 'lista'], icono: 'lista', tono: 'melocoton' },
  'lista-de-espera-honesta': { etiqueta: ['Lista de', 'espera'], icono: 'reloj', tono: 'azul' },
  'panel-nuevo': { etiqueta: ['Panel'], icono: 'rejilla', tono: 'violeta' },
  // 05 · Membresías y pagos
  membresias: { producto: 'Membresías', etiqueta: ['Membresías'], icono: 'capas', tono: 'violeta' },
  'cuotas-con-tus-reglas': { producto: 'Cuotas', etiqueta: ['Cuotas'], icono: 'euro', tono: 'melocoton' },
  'clase-fija-con-cuota-repartida': { producto: 'Clase fija', etiqueta: ['Clase', 'fija'], icono: 'repetir-semana', tono: 'turquesa' },
  'bono-cuando-la-cuota-se-agota': { etiqueta: ['Bono', 'extra'], icono: 'cartera', tono: 'sol' },
  'recuperar-por-cierre': { etiqueta: ['Festivos'], icono: 'sol', tono: 'melocoton' },
  'pausar-una-membresia': { etiqueta: ['Pausa'], icono: 'pausa', tono: 'azul' },
  'mes-a-mes': { etiqueta: ['Mes a', 'mes'], icono: 'calendario', tono: 'lima' },
  'penalizaciones-a-tu-manera': { etiqueta: ['Penalización'], icono: 'prohibido', tono: 'rosa' },
  'recuperaciones-en-la-semana': { etiqueta: ['Recuperar'], icono: 'repetir', tono: 'turquesa' },
  // 06 · Crecimiento
  rendimiento: { producto: 'Rendimiento', etiqueta: ['Rendimiento'], icono: 'ojo', tono: 'melocoton' },
  'de-donde-llega-cada-cliente': { producto: 'Origen de cada cliente', etiqueta: ['Origen'], icono: 'ubicacion', tono: 'azul' },
  'campanas-y-autopilot': { producto: 'Campañas y Autopilot', etiqueta: ['Auto', 'pilot'], icono: 'megafono', tono: 'violeta' },
  'tenti-en-inicio': { etiqueta: ['Tenti'], icono: 'chispas', tono: 'sol' },
  'deudas-por-whatsapp': { etiqueta: ['Deudas'], icono: 'mensaje', tono: 'lima' },
  'avisos-y-correos': { etiqueta: ['Avisos'], icono: 'correo', tono: 'melocoton' },
  // 07 · Tu marca
  apariencia: { producto: 'Apariencia', etiqueta: ['Tu', 'marca'], icono: 'paleta', tono: 'rosa' },
  'apps-e-integraciones': { etiqueta: ['Apps'], icono: 'enchufe', tono: 'azul' },
  'pagina-de-reservas-a-tu-manera': { etiqueta: ['Tu', 'página'], icono: 'mundo', tono: 'turquesa' },
  'urban-sports-club': { etiqueta: ['Urban', 'Sports'], icono: 'enlace', tono: 'lima' },
  wellhub: { etiqueta: ['Wellhub'], icono: 'enlace', tono: 'melocoton' },
  'etiquetas-con-color': { etiqueta: ['Etiquetas'], icono: 'etiqueta', tono: 'sol' },
  academy: { etiqueta: ['Academy'], icono: 'birrete', tono: 'violeta' },
  // 08 · Confianza
  'firma-de-acuerdos': { producto: 'Firma de acuerdos', etiqueta: ['Firma'], icono: 'firma', tono: 'sol' },
  'usuarios-y-permisos': { etiqueta: ['Permisos'], icono: 'usuarios', tono: 'rosa' },
  'sesiones-abiertas': { etiqueta: ['Sesiones'], icono: 'huella', tono: 'turquesa' },
  'datos-de-salud': { etiqueta: ['Privacidad'], icono: 'escudo', tono: 'azul' },
};

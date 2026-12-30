'use client';

import { useRef, useState } from 'react';
import { Check, Sparkles } from 'lucide-react';
import { BANNER_TEXTO, validarArchivoBanner } from '@/lib/configuracion/banner-clase';
import { MarcoFormulario } from '@/components/configuracion/tipo-clase/marco';
import { InfoTip } from '@/components/ui/tooltip';
import { CampoImagen } from '@/components/ui/campo-imagen';
import { Toggle } from '@/components/configuracion/estilos';
import { OBJETIVOS } from '@/lib/reservar/objetivos';
import { ESPECIALIDADES_NETWORK, ESPECIALIDAD_LABEL } from '@/lib/network/catalogo.ts';
import { imagenDeClase, IMAGENES_CLASE, type FamiliaClase } from '@/lib/imagenes-por-defecto';
import type { Studio, TipoClase } from '@/lib/types';
import { cn, formatEuro } from '@/lib/utils';
import { PlazasPlataformasTipo } from '@/components/configuracion/plazas-plataformas-tipo';
import { usePlataformasActivas } from '@/components/configuracion/plataformas-externas';
import type { Ejemplo } from '@/lib/ayuda/ejemplos';
import {
  DURACIONES_HABITUALES,
  NIVEL_LABELS,
  enPalabrasMinutos,
  hayVentanaImposible,
  plazasSiPropias,
  resumenAntelacionMaxima,
  resumenAntelacionMinima,
  resumenHoras,
  resumenMinimoAsistentes,
  resumenPenalizacion,
  resumenPlazoEspera,
  resumenSiNo,
  valorReglaDeDinero,
  type ClaseForm,
} from '@/lib/configuracion/tipo-clase-form';
import { PALETA_CLASES, PLANTILLAS_TIPO_CLASE, aplicarPlantilla, usosDeColor } from '@/lib/configuracion/plantillas-tipo-clase';
import {
  Campo, CampoHeredado, CampoSoloLectura, Fichas, Paso, SeccionPlegable, Tarjeta,
  areaCls, botonPrincipal, botonSecundario, campoCls, type FichaResumen,
} from '@/components/configuracion/tipo-clase/piezas';
import { VistaPrevia } from '@/components/configuracion/tipo-clase/vista-previa';
import { useSinCambios } from '@/lib/panel/sin-cambios';

// ─────────────────────────────────────────────────────────────────────────────
// El formulario de un tipo de clase, con el diseño del «Agregar producto» de Shopify (2-dic-2026).
//
// Qué cambia respecto al anterior, y por qué:
//
//  · TARJETAS sobre fondo gris, como el admin de Shopify: lo básico arriba, abierto; reservas, cancelaciones,
//    online y Network plegados en su propia tarjeta, con sus ajustes dichos en fichas (las que esta clase cambia, en
//    azul). Plegar comprime, no esconde. NO es un asistente por pasos: editar exige llegar a cualquier ajuste de un salto.
//  · VISTA PREVIA a la derecha (arriba, en el móvil), siempre a la vista y viva mientras se escribe.
//  · EMPEZAR RÁPIDO: plantillas (Reformer, Mat, Barre…) que rellenan nombre, duración, nivel y color de un toque; el
//    color se elige de una paleta; las plazas y los minutos, con sus botones de más y menos; Intro crea la clase.
//  · BANNER al crear: se elige entre los de Tentare sin tener que crear primero y volver a «Editar».
//  · La herencia se lee, no se adivina: cada regla heredada enseña el valor real del estudio, con «Personalizar».
//
// Lo que NO cambia: qué campos se guardan, sus nombres, sus unidades y su semántica de override (`null` = hereda).
// Es un rediseño de presentación sobre el mismo contrato de datos: la conversión vive entera en
// `lib/configuracion/tipo-clase-form.ts`, que tiene sus tests.
// ─────────────────────────────────────────────────────────────────────────────

const ayudaCls = 'text-[12px] leading-4 text-muted-foreground';

/**
 * Los banners de Tentare, para elegir sin tener que subir nada. Al crear no hay clase a la que subir uno propio, y
 * eso es lo que dejaba la previsualización con una foto «de muestra» que parecía elegida.
 */
function BannersPorDefecto({ actual, onElegir, ocupado, auto }: {
  actual: string | null;
  onElegir: (url: string | null) => void | Promise<void>;
  ocupado: boolean;
  /** El que saldría solo, por el nombre de la clase: se marca cuando no se ha elegido ninguno. */
  auto?: string;
}) {
  const opciones = Object.entries(IMAGENES_CLASE) as [FamiliaClase, string][];
  return (
    <div className="mt-2">
      <p className="mb-1.5 text-[12px] leading-4 text-muted-foreground">Elige uno de Tentare:</p>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
        {opciones.map(([familia, url]) => {
          const elegido = actual === url || (actual == null && auto === url);
          return (
            <button
              key={familia}
              type="button"
              disabled={ocupado}
              aria-pressed={elegido}
              aria-label={`Usar el banner ${familia}`}
              onClick={() => onElegir(url)}
              className={cn(
                'relative aspect-[16/10] overflow-hidden rounded-[10px] transition-shadow disabled:opacity-50',
                elegido ? 'shadow-[0_0_0_2px_var(--pn-boton,#101010)]' : 'shadow-[0_0_0_1px_#0000001f] hover:shadow-[0_0_0_1px_#0000004d]',
              )}
            >
              {/* eslint-disable-next-line @next/next/no-img-element -- respaldo local ya optimizado */}
              <img src={url} alt="" className="h-full w-full object-cover" />
              {elegido && (
                <span className="absolute right-1 top-1 flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-foreground">
                  <Check size={10} strokeWidth={3} aria-hidden="true" />
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

// ─── El panel ────────────────────────────────────────────────────────────────

export function PanelTipoClase({
  open,
  modo,
  form,
  setForm,
  studio,
  editando,
  reglasDeDinero,
  guardando,
  errorGuardar,
  subiendoFoto,
  onSubirFoto,
  onCambiarFoto,
  subiendoLogo,
  onSubirLogo,
  onCambiarLogo,
  onGuardar,
  onCerrar,
  ejemplo,
  coloresEnUso = [],
  bannerNuevo = null,
  onBannerNuevo,
  onBannerArchivo,
}: {
  open: boolean;
  modo: 'nueva' | 'editar';
  form: ClaseForm;
  setForm: React.Dispatch<React.SetStateAction<ClaseForm>>;
  studio: Studio | null;
  editando: TipoClase | null;
  /**
   * ¿Puede cambiar las tres reglas que acaban en dinero (penalización, plazo
   * para cancelar y exigir plan)? Solo la propietaria; con `false` se leen.
   */
  reglasDeDinero: boolean;
  guardando: boolean;
  errorGuardar: string | null;
  subiendoFoto: boolean;
  onSubirFoto: (file: File) => Promise<{ url: string } | { error: string }>;
  onCambiarFoto: (url: string | null) => Promise<void>;
  subiendoLogo: boolean;
  onSubirLogo: (file: File) => Promise<{ url: string } | { error: string }>;
  onCambiarLogo: (url: string | null) => Promise<void>;
  /** `otra`: guarda y deja el formulario listo para la siguiente clase (hereda duración, nivel y plazas). */
  onGuardar: (otra?: boolean) => void | Promise<void>;
  /** «Hazlo conmigo» (P1.3): la banda y el texto en gris; el estado inicial es el de siempre. */
  ejemplo?: Ejemplo;
  onCerrar: () => void;
  /** Los colores que ya usan los demás tipos del estudio: la paleta marca los que se repetirían. */
  coloresEnUso?: readonly string[];
  /** Al crear: el banner de Tentare elegido (se guarda con la clase). */
  bannerNuevo?: string | null;
  onBannerNuevo?: (url: string | null) => void;
  /** Al crear: el archivo de banner propio elegido (se sube al guardar, cuando la clase ya tiene id). */
  onBannerArchivo?: (file: File | null) => void;
}) {
  // Los errores no saltan mientras se escribe: aparecen al intentar guardar y,
  // a partir de ahí, se corrigen en vivo. Un "Ponle un nombre" en rojo antes de
  // haber podido teclear la primera letra es ruido, no ayuda.
  const [intentado, setIntentado] = useState(false);
  // La foto se toma al abrirse para editar.
  const sinCambios = useSinCambios(form, modo === 'editar');
  const plataformasActivas = usePlataformasActivas();
  const refImagenes = useRef<HTMLDivElement>(null);
  const llevarAImagenes = () => refImagenes.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  const zoomConectado = !!studio?.zoomEmail;

  const nombreVacio = form.nombre.trim() === '';
  const duracion = parseInt(form.duracionMinutos, 10);
  const duracionInvalida = !form.duracionMinutos.trim() || !Number.isFinite(duracion) || duracion < 5;
  const ventanaImposible = hayVentanaImposible(form);

  const errorNombre = intentado && nombreVacio ? 'Ponle un nombre a la clase: es lo primero que ve tu cliente.' : null;
  const errorDuracion = intentado && duracionInvalida ? 'Dinos cuánto dura: al menos 5 minutos.' : null;

  async function intentarGuardar(otra = false) {
    setIntentado(true);
    if (nombreVacio || duracionInvalida || ventanaImposible) return;
    await onGuardar(otra);
    // La siguiente clase nace limpia: sin el «Ponle un nombre» en rojo.
    if (otra) setIntentado(false);
  }

  function cerrar() {
    setIntentado(false);
    onCerrar();
  }

  // Una duración fuera del atajo (por ejemplo 55) no puede desaparecer del
  // formulario: se enseña el campo libre con su valor.
  const duracionSuelta = !DURACIONES_HABITUALES.includes(duracion);
  const esNueva = modo === 'nueva';
  const bannerAuto = imagenDeClase({ nombre: form.nombre });
  return (
    <MarcoFormulario
      open={open}
      onClose={cerrar}
      etiqueta={esNueva ? 'Nuevo tipo de clase' : 'Editar tipo de clase'}
      miga="Tipos de clase"
      titulo={esNueva ? 'Nuevo tipo de clase' : 'Editar tipo de clase'}
      descripcion="Define cómo es esta clase y cómo la verán tus clientes. Lo demás lo hereda de tu estudio."
      ancho="amplio"
      errorGuardar={errorGuardar}
      atajo={esNueva ? 'crearla' : 'guardar'}
      onAtajo={() => { if (!guardando) void intentarGuardar(); }}
      aside={
        <VistaPrevia
          form={form}
          fotoUrl={editando?.fotoUrl}
          logoUrl={editando?.logoUrl}
          bannerNuevo={esNueva ? bannerNuevo : null}
          esNueva={esNueva}
          onEditarImagenes={!esNueva ? llevarAImagenes : undefined}
        />
      }
      pie={
        <>
          <button className={cn(botonSecundario, 'sm:flex-none')} onClick={cerrar} disabled={guardando}>
            Cancelar
          </button>
          {esNueva && (
            <button
              className={cn(botonSecundario, 'sm:flex-none')}
              onClick={() => intentarGuardar(true)}
              disabled={guardando}
            >
              Crear y añadir otra
            </button>
          )}
          <button className={cn(botonPrincipal, 'sm:flex-none', esNueva && 'col-span-2 sm:col-span-1')} onClick={() => intentarGuardar()} disabled={guardando} data-sin-cambios={sinCambios}>
            {guardando ? 'Guardando…' : esNueva ? 'Crear tipo de clase' : 'Guardar cambios'}
          </button>
        </>
      }
    >
      {ejemplo && (
        <p data-testid="banda-ejemplo" className="rounded-2xl border border-dashed border-border bg-card px-4 py-3 text-[13px] leading-snug text-foreground">
          {ejemplo.banda}
        </p>
      )}
              {/* NIVEL 1 — lo básico, siempre a la vista */}
              <Tarjeta>
                {esNueva && nombreVacio && !ejemplo && (
                  <div>
                    <p className="mb-1.5 text-[13px] font-[450] leading-5 text-foreground">Empieza con una plantilla</p>
                    <div className="flex flex-wrap gap-1.5">
                      {PLANTILLAS_TIPO_CLASE.map(p => (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => setForm(f => aplicarPlantilla(f, p))}
                          className="inline-flex h-8 items-center gap-1.5 rounded-[10px] bg-card px-3 text-[13px] font-medium text-foreground shadow-[var(--pn-sombra-control,0_0_0_1px_var(--input))] transition-colors hover:bg-muted [@media(pointer:coarse)]:h-11"
                        >
                          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: p.color }} aria-hidden="true" />
                          {p.nombre}
                          <span className="text-muted-foreground">{p.duracionMinutos} min</span>
                        </button>
                      ))}
                    </div>
                    <p className={cn(ayudaCls, 'mt-1.5')}>Rellena el nombre, la duración, el nivel y el color. Lo cambias todo después.</p>
                  </div>
                )}

                <Campo
                  label="Nombre"
                  ayuda="Como se llama en tu horario. Es lo primero que lee tu cliente."
                  error={errorNombre}
                >
                  <input
                    className={cn(campoCls, errorNombre && 'shadow-[0_0_0_2px_var(--pn-peligro-lleno,var(--destructive))]')}
                    value={form.nombre}
                    onChange={e => setForm(f => ({ ...f, nombre: e.target.value }))}
                    onKeyDown={e => { if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); void intentarGuardar(); } }}
                    placeholder={ejemplo?.placeholders.nombre ?? 'Ej: Reformer Avanzado'}
                    aria-label="Nombre de la clase"
                    aria-invalid={!!errorNombre}
                    autoFocus={esNueva}
                  />
                </Campo>

                <Campo label="Descripción" ayuda="Qué se trabaja y para quién es. Aparece en la página de reservas.">
                  <textarea
                    className={areaCls}
                    value={form.descripcion}
                    onChange={e => setForm(f => ({ ...f, descripcion: e.target.value }))}
                    placeholder="Breve descripción de la clase..."
                    aria-label="Descripción de la clase"
                  />
                </Campo>

                <Campo
                  label="¿Cuánto dura?"
                  ayuda="La duración de partida. Al programarla en la agenda puedes ajustarla."
                  error={errorDuracion}
                >
                  <Fichas
                    etiquetaGrupo="Duración de la clase"
                    opciones={DURACIONES_HABITUALES.map(d => ({ valor: d, label: `${d} min` }))}
                    value={duracionSuelta ? null : duracion}
                    onChange={v => setForm(f => ({ ...f, duracionMinutos: String(v) }))}
                  />
                  {duracionSuelta ? (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        className={cn(campoCls, 'w-24', errorDuracion && 'shadow-[0_0_0_2px_var(--pn-peligro-lleno,var(--destructive))]')}
                        type="number"
                        min={5}
                        step={5}
                        value={form.duracionMinutos}
                        onChange={e => setForm(f => ({ ...f, duracionMinutos: e.target.value }))}
                        aria-label="Duración en minutos"
                        aria-invalid={!!errorDuracion}
                        autoFocus
                      />
                      <span className="text-[13px] text-muted-foreground">minutos</span>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setForm(f => ({ ...f, duracionMinutos: '' }))}
                      className="mt-2 text-[12px] text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
                    >
                      Otra duración
                    </button>
                  )}
                </Campo>

                <Campo label="¿A quién va dirigida?" ayuda="Orienta a tu cliente sobre si le encaja. No le impide reservar.">
                  <Fichas
                    etiquetaGrupo="Nivel de la clase"
                    repartidas
                    opciones={(Object.keys(NIVEL_LABELS) as TipoClase['nivel'][]).map(n => ({ valor: n, label: NIVEL_LABELS[n] }))}
                    value={form.nivel}
                    onChange={v => setForm(f => ({ ...f, nivel: v }))}
                  />
                </Campo>

                <Campo
                  label="¿Cuántos clientes caben?"
                  ayuda="Las plazas con las que sale cada sesión. Si lo dejas vacío se usan las de la sala donde la programes."
                >
                  <Paso
                    value={form.aforoPorDefecto}
                    onChange={v => setForm(f => ({ ...f, aforoPorDefecto: v }))}
                    etiqueta="Plazas por defecto"
                    inicio={8}
                    vacio="Las de la sala"
                  />
                  <p className={cn(ayudaCls, 'mt-1.5')}>
                    {plazasSiPropias(form.aforoPorDefecto) ? `Cada sesión sale con ${plazasSiPropias(form.aforoPorDefecto)}.` : 'Se usan las plazas de la sala donde la programes.'}
                  </p>
                </Campo>

                <Campo
                  label="Clientes con clase fija"
                  ayuda="Cuántos clientes pueden tener este horario como clase fija (se reservan solos cada semana). Ni recepción ni la app lo superan. Si lo dejas vacío, no hay tope propio."
                >
                  <Paso
                    value={form.maxPlazasFijas}
                    onChange={v => setForm(f => ({ ...f, maxPlazasFijas: v }))}
                    etiqueta="Máximo con clase fija"
                    inicio={2}
                    vacio="Sin tope propio"
                  />
                  <p className={cn(ayudaCls, 'mt-1.5')}>
                    {plazasSiPropias(form.maxPlazasFijas)
                      ? `Como mucho ${plazasSiPropias(form.maxPlazasFijas)} con clase fija; el resto de plazas queda para reservas sueltas.`
                      : 'Sin tope propio: manda el aforo de cada clase.'}
                  </p>
                </Campo>

                <Campo label="Color" ayuda="Para distinguirla de un vistazo en la agenda.">
                  <div className="flex flex-wrap items-center gap-2">
                    {PALETA_CLASES.map(c => {
                      const elegido = form.color.toLowerCase() === c.toLowerCase();
                      const usos = usosDeColor(c, coloresEnUso);
                      return (
                        <button
                          key={c}
                          type="button"
                          aria-label={`Color ${c}`}
                          aria-pressed={elegido}
                          title={usos > 0 ? `Ya lo ${usos === 1 ? 'usa otra clase' : `usan ${usos} clases`}` : undefined}
                          onClick={() => setForm(f => ({ ...f, color: c }))}
                          className={cn(
                            'relative flex h-7 w-7 items-center justify-center rounded-full transition-transform hover:scale-110 [@media(pointer:coarse)]:h-9 [@media(pointer:coarse)]:w-9',
                            elegido ? 'shadow-[0_0_0_2px_var(--card),0_0_0_4px_var(--pn-boton,#101010)]' : 'shadow-[0_0_0_1px_#00000024]',
                          )}
                          style={{ backgroundColor: c }}
                        >
                          {elegido && <Check size={13} strokeWidth={3} className="text-[#101010]" aria-hidden="true" />}
                          {!elegido && usos > 0 && <span className="h-1.5 w-1.5 rounded-full bg-black/35" aria-hidden="true" />}
                        </button>
                      );
                    })}
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <input
                      type="color"
                      value={form.color}
                      onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                      className="h-8 w-8 shrink-0 cursor-pointer rounded-[10px] border-0 bg-card p-0.5 shadow-[var(--pn-sombra-control,0_0_0_1px_var(--input))] [@media(pointer:coarse)]:h-11 [@media(pointer:coarse)]:w-11"
                      aria-label="Color de la clase"
                    />
                    <input
                      className={cn(campoCls, 'w-28 font-mono')}
                      value={form.color}
                      onChange={e => setForm(f => ({ ...f, color: e.target.value }))}
                      maxLength={7}
                      aria-label="Color en hexadecimal"
                    />
                    <span className="text-[12px] text-muted-foreground">Otro color</span>
                  </div>
                </Campo>
              </Tarjeta>

              {/* Imágenes: a la vista desde el primer momento. Al crear se elige el banner; el logo y uno propio, al editar. */}
              <div ref={refImagenes}>
                <Tarjeta
                  titulo="Imágenes"
                  descripcion="Lo que ve quien entra en tu página de reservas sin conocer todavía tu estudio."
                  derecha={
                    !esNueva ? (
                      <span className="shrink-0 rounded-lg bg-[var(--pn-superficie-3,var(--muted))] px-2 py-0.5 text-[12px] leading-4 text-foreground">
                        {[editando?.logoUrl && 'Con logo', editando?.fotoUrl && 'con banner'].filter(Boolean).join(' · ') || 'Sin logo ni banner'}
                      </span>
                    ) : undefined
                  }
                >
                  {esNueva ? (
                    <>
                      <Campo
                        label="Banner"
                        ayuda={`La imagen ancha de cabecera al abrir la clase. Tiene que medir ${BANNER_TEXTO} (formato 16:9), hasta 5 MB. Tu logo lo subes después, con «Editar».`}
                      >
                        <CampoImagen
                          etiqueta={`banner de ${form.nombre || 'la clase'}`}
                          valor={bannerNuevo}
                          respaldo={bannerAuto}
                          onSubir={async file => {
                            const error = await validarArchivoBanner(file);
                            if (error) return { error };
                            onBannerArchivo?.(file);
                            return { url: URL.createObjectURL(file) };
                          }}
                          onCambiar={url => {
                            if (url === null) onBannerArchivo?.(null);
                            onBannerNuevo?.(url);
                          }}
                          clasePreview="w-24 h-14"
                          textoSubir="Subir banner"
                          textoCambiar="Cambiar banner"
                          conEnlace={false}
                        />
                        <BannersPorDefecto
                          actual={bannerNuevo}
                          auto={bannerAuto}
                          onElegir={url => { onBannerArchivo?.(null); onBannerNuevo?.(url === bannerNuevo ? null : url); }}
                          ocupado={false}
                        />
                      </Campo>
                    </>
                  ) : (
                    <>
                      <Campo
                        label="Logo"
                        ayuda="El icono cuadrado que acompaña a esta clase en el horario de tus clientes. Si no pones ninguno, la fila se queda sin icono: mejor eso que el mismo dibujo repetido en todas."
                      >
                        <CampoImagen
                          etiqueta={`logo de ${form.nombre || 'la clase'}`}
                          valor={editando?.logoUrl}
                          onSubir={onSubirLogo}
                          onCambiar={onCambiarLogo}
                          ocupado={subiendoLogo}
                          clasePreview="w-12 h-12"
                          textoSubir="Subir logo"
                          textoCambiar="Cambiar logo"
                        />
                      </Campo>
                      <Campo label="Banner" ayuda={`La imagen ancha de cabecera al abrir la clase. Tiene que medir ${BANNER_TEXTO} (formato 16:9), hasta 5 MB.`}>
                        <CampoImagen
                          etiqueta={`banner de ${form.nombre || 'la clase'}`}
                          valor={editando?.fotoUrl}
                          respaldo={imagenDeClase({ nombre: form.nombre })}
                          onSubir={onSubirFoto}
                          onCambiar={onCambiarFoto}
                          ocupado={subiendoFoto}
                          clasePreview="w-24 h-14"
                          ajuste="cover"
                          textoSubir="Subir banner"
                          textoCambiar="Cambiar banner"
                        />
                        <BannersPorDefecto actual={editando?.fotoUrl ?? null} onElegir={onCambiarFoto} ocupado={subiendoFoto} />
                      </Campo>
                    </>
                  )}
                </Tarjeta>
              </div>

              {/* NIVEL 2 — cómo la encuentran */}
              <SeccionPlegable
                titulo="Cómo la encuentran tus clientes"
                ayuda="Lo usa el asistente de tu página pública para recomendarla. Sin marcar nada, se ofrece para todo."
                fichas={[{
                  texto: form.objetivos.length > 0
                    ? `${form.objetivos.length} objetivo${form.objetivos.length === 1 ? '' : 's'}`
                    : 'Todos los objetivos',
                  propio: form.objetivos.length > 0,
                }]}
              >
                <Campo label="¿Para qué sirve esta clase?">
                  <div className="flex flex-wrap gap-1.5">
                    {OBJETIVOS.map(o => {
                      const activo = form.objetivos.includes(o.id);
                      return (
                        <button
                          key={o.id}
                          type="button"
                          title={o.ayuda}
                          aria-pressed={activo}
                          onClick={() =>
                            setForm(f => ({
                              ...f,
                              objetivos: activo ? f.objetivos.filter(x => x !== o.id) : [...f.objetivos, o.id],
                            }))
                          }
                          className={cn(
                            'h-8 rounded-[10px] px-3 text-[13px] font-medium transition-colors [@media(pointer:coarse)]:h-11',
                            activo
                              ? 'bg-primary text-primary-foreground'
                              : 'bg-card text-foreground shadow-[var(--pn-sombra-control,0_0_0_1px_var(--input))] hover:bg-muted',
                          )}
                        >
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                </Campo>
              </SeccionPlegable>

              {/* NIVEL 3 — reservas */}
              <SeccionPlegable
                titulo="Reservas"
                ayuda="Cuándo y cómo puede tu cliente coger sitio en esta clase. Sin tocar nada, valen las reglas de tu estudio."
                fichas={fichasReservas(form, studio)}
              >
                {reglasDeDinero ? (
                  <CampoHeredado
                    label="¿Hace falta bono o plan para reservar?"
                    ayuda="Si no hace falta, cualquiera con ficha puede coger sitio y ya lo cobras tú aparte."
                    heredado={form.reservaExigirPlan === 'hereda'}
                    onHeredar={() => setForm(f => ({ ...f, reservaExigirPlan: 'hereda' }))}
                    onPersonalizar={() =>
                      setForm(f => ({ ...f, reservaExigirPlan: studio?.reservaExigirPlan === false ? 'no' : 'si' }))
                    }
                    resumenEstudio={resumenSiNo(studio?.reservaExigirPlan ?? true, 'sí hace falta', 'no hace falta')}
                  >
                    <Fichas
                      etiquetaGrupo="¿Hace falta bono o plan para reservar?"
                      opciones={[{ valor: 'si' as const, label: 'Sí hace falta' }, { valor: 'no' as const, label: 'No hace falta' }]}
                      value={form.reservaExigirPlan === 'no' ? 'no' : 'si'}
                      onChange={v => setForm(f => ({ ...f, reservaExigirPlan: v }))}
                    />
                  </CampoHeredado>
                ) : (
                  <CampoSoloLectura
                    label="¿Hace falta bono o plan para reservar?"
                    valor={valorReglaDeDinero('reservaExigirPlan', form, studio ?? {})}
                  />
                )}

                <CampoHeredado
                  label="¿Hasta cuándo se puede reservar?"
                  ayuda="Cuánto antes de empezar se cierra la reserva, para que te dé tiempo a preparar la sala."
                  heredado={form.reservaVentanaMinimaMinutos.trim() === ''}
                  onHeredar={() => setForm(f => ({ ...f, reservaVentanaMinimaMinutos: '' }))}
                  onPersonalizar={() =>
                    setForm(f => ({ ...f, reservaVentanaMinimaMinutos: String(studio?.reservaVentanaMinimaMinutos ?? 0) }))
                  }
                  resumenEstudio={resumenAntelacionMinima(studio?.reservaVentanaMinimaMinutos ?? 0)}
                >
                  <div className="flex items-center gap-2">
                    <input
                      className={cn(campoCls, 'w-24')}
                      type="number"
                      min={0}
                      placeholder="Ajuste del estudio"
                      value={form.reservaVentanaMinimaMinutos}
                      onChange={e => setForm(f => ({ ...f, reservaVentanaMinimaMinutos: e.target.value }))}
                      aria-label="Antelación mínima para reservar, en minutos"
                    />
                    <span className="text-[13px] text-muted-foreground">minutos antes de empezar</span>
                  </div>
                </CampoHeredado>

                <CampoHeredado
                  label="¿Con cuánta antelación se abre?"
                  ayuda="Cuántos días antes aparece la clase como reservable."
                  heredado={form.reservaAntelacionMaximaDias.trim() === ''}
                  onHeredar={() => setForm(f => ({ ...f, reservaAntelacionMaximaDias: '' }))}
                  onPersonalizar={() =>
                    setForm(f => ({ ...f, reservaAntelacionMaximaDias: String(studio?.reservaAntelacionMaximaDias ?? 30) }))
                  }
                  resumenEstudio={resumenAntelacionMaxima(studio?.reservaAntelacionMaximaDias ?? null, studio?.reservaAntelacionHora ?? null)}
                  error={
                    ventanaImposible
                      ? `No cuadra con el cierre de reservas: se cerraría (${form.reservaVentanaMinimaMinutos} min antes) sin haberse llegado a abrir. Nunca habría un momento válido para reservar esta clase.`
                      : null
                  }
                >
                  <div className="flex items-center gap-2">
                    <input
                      className={cn(campoCls, 'w-24', ventanaImposible && 'shadow-[0_0_0_2px_var(--pn-peligro-lleno,var(--destructive))]')}
                      type="number"
                      min={0}
                      placeholder="Ajuste del estudio"
                      value={form.reservaAntelacionMaximaDias}
                      onChange={e => setForm(f => ({ ...f, reservaAntelacionMaximaDias: e.target.value }))}
                      aria-label="Antelación máxima para reservar, en días"
                      aria-invalid={ventanaImposible}
                    />
                    <span className="text-[13px] text-muted-foreground">
                      {studio?.reservaAntelacionHora ? `días antes, a las ${studio.reservaAntelacionHora} (la hora de tu estudio)` : 'días antes'}
                    </span>
                  </div>
                </CampoHeredado>

                <CampoHeredado
                  label="¿Apruebas tú cada reserva?"
                  ayuda="La reserva queda pendiente hasta que la aceptas o la rechazas desde el calendario. De la lista de espera tampoco sube nadie solo: la plaza la das tú."
                  heredado={form.requiereAprobacion === 'hereda'}
                  onHeredar={() => setForm(f => ({ ...f, requiereAprobacion: 'hereda' }))}
                  onPersonalizar={() => setForm(f => ({ ...f, requiereAprobacion: studio?.requiereAprobacion ? 'si' : 'no' }))}
                  resumenEstudio={resumenSiNo(studio?.requiereAprobacion ?? false, 'las apruebas tú', 'se confirman solas')}
                >
                  <Fichas
                    etiquetaGrupo="¿Apruebas tú cada reserva?"
                    opciones={[{ valor: 'si' as const, label: 'Las apruebo yo' }, { valor: 'no' as const, label: 'Se confirman solas' }]}
                    value={form.requiereAprobacion === 'si' ? 'si' : 'no'}
                    onChange={v => setForm(f => ({ ...f, requiereAprobacion: v }))}
                  />
                </CampoHeredado>

                {/* Niveles. NO va en CampoHeredado: no hereda del estudio — que una clase pida autorización es
                    propiedad suya, no una política que tenga un "por defecto" con sentido. */}
                <div className="flex items-start justify-between gap-4 rounded-[10px] bg-[var(--pn-superficie-2,var(--muted))] px-3 py-2.5">
                  <div className="min-w-0">
                    <p className="text-[13px] font-medium leading-5 text-foreground">Solo para clientes autorizados</p>
                    <p className={cn(ayudaCls, 'mt-0.5')}>
                      Para clases con nivel o requisitos. Nadie puede reservarla salvo que se la abras desde su ficha, una a
                      una. Si lo dejas apagado, la reserva cualquiera con plan.
                    </p>
                  </div>
                  <div className="shrink-0 pt-0.5">
                    <Toggle
                      on={form.requiereAutorizacion}
                      onChange={v => setForm(f => ({ ...f, requiereAutorizacion: v }))}
                      ariaLabel="Solo para clientes autorizados"
                    />
                  </div>
                </div>

                <CampoHeredado
                  label="¿Hay lista de espera cuando se llena?"
                  heredado={form.permiteListaEspera === 'hereda'}
                  onHeredar={() => setForm(f => ({ ...f, permiteListaEspera: 'hereda' }))}
                  onPersonalizar={() =>
                    setForm(f => ({ ...f, permiteListaEspera: studio?.permiteListaEspera === false ? 'no' : 'si' }))
                  }
                  resumenEstudio={resumenSiNo(studio?.permiteListaEspera ?? true, 'sí, con lista de espera', 'sin lista de espera')}
                >
                  <Fichas
                    etiquetaGrupo="¿Hay lista de espera cuando se llena?"
                    opciones={[{ valor: 'si' as const, label: 'Sí, con lista de espera' }, { valor: 'no' as const, label: 'Sin lista de espera' }]}
                    value={form.permiteListaEspera === 'no' ? 'no' : 'si'}
                    onChange={v => setForm(f => ({ ...f, permiteListaEspera: v }))}
                  />
                </CampoHeredado>

                {/* El plazo solo tiene sentido si hay cola. Si ESTA clase la ha apagado explícitamente, el campo no
                    pinta nada. Si hereda, sí se enseña: el estudio puede tenerla encendida. */}
                {form.permiteListaEspera !== 'no' && (
                  <CampoHeredado
                    label="¿Cuánto tiempo le das para aceptar una plaza libre?"
                    ayuda="Cuando se libera un sitio, la primera de la cola tiene ese rato para confirmar. Si no, pierde la plaza y su puesto."
                    heredado={form.listaEsperaPlazoAceptacionMinutos.trim() === ''}
                    onHeredar={() => setForm(f => ({ ...f, listaEsperaPlazoAceptacionMinutos: '' }))}
                    onPersonalizar={() =>
                      setForm(f => ({
                        ...f,
                        listaEsperaPlazoAceptacionMinutos: String(studio?.listaEsperaPlazoAceptacionMinutos ?? 0),
                      }))
                    }
                    resumenEstudio={resumenPlazoEspera(studio?.listaEsperaPlazoAceptacionMinutos ?? 0)}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        className={cn(campoCls, 'w-24')}
                        type="number"
                        min={0}
                        placeholder="Ajuste del estudio"
                        value={form.listaEsperaPlazoAceptacionMinutos}
                        onChange={e => setForm(f => ({ ...f, listaEsperaPlazoAceptacionMinutos: e.target.value }))}
                        aria-label="Tiempo para aceptar una plaza que se libera, en minutos"
                      />
                      <span className="text-[13px] text-muted-foreground">minutos · 0 = se le asigna al instante</span>
                    </div>
                  </CampoHeredado>
                )}

                <CampoHeredado
                  label="¿Cuántos clientes hacen falta para que la clase salga?"
                  ayuda={(studio?.cancelacionClaseDevuelveBono ?? true)
                    ? 'Si a 2 horas del inicio no se llega, la clase se cancela sola y se les devuelve la sesión.'
                    : reglasDeDinero
                      ? 'Si a 2 horas del inicio no se llega, la clase se cancela sola, sin devolverles la sesión: lo tienes así en Configuración → Cómo reservan mis clientes.'
                      : 'Si a 2 horas del inicio no se llega, la clase se cancela sola, sin devolverles la sesión: así lo tiene puesto el estudio.'}
                  heredado={form.minimoAsistentesPorClase.trim() === ''}
                  onHeredar={() => setForm(f => ({ ...f, minimoAsistentesPorClase: '' }))}
                  onPersonalizar={() =>
                    setForm(f => ({ ...f, minimoAsistentesPorClase: String(studio?.minimoAsistentesPorClase ?? 0) }))
                  }
                  resumenEstudio={resumenMinimoAsistentes(studio?.minimoAsistentesPorClase ?? 0)}
                >
                  <div className="flex items-center gap-2">
                    <input
                      className={cn(campoCls, 'w-24')}
                      type="number"
                      min={0}
                      placeholder="Ajuste del estudio"
                      value={form.minimoAsistentesPorClase}
                      onChange={e => setForm(f => ({ ...f, minimoAsistentesPorClase: e.target.value }))}
                      aria-label="Mínimo de asistentes para mantener la clase"
                    />
                    <span className="text-[13px] text-muted-foreground">clientes · 0 = sin mínimo</span>
                  </div>
                </CampoHeredado>

                {/* Pasar lista (migr 20260909210000). Va aquí, con el mínimo de asistentes, porque las dos hablan de quién
                    viene de verdad. El texto explica la consecuencia y no el mecanismo. */}
                <CampoHeredado
                  label="¿Hay que pasar lista en esta clase?"
                  ayuda="Si la pasas, alguien tiene que confirmar quién vino: leyendo su pase (QR o código) o marcándola en Asistentes. Si no, todo cliente con reserva confirmada cuenta como asistida en cuanto termina la clase."
                  heredado={form.requiereCheckinQr === 'hereda'}
                  onHeredar={() => setForm(f => ({ ...f, requiereCheckinQr: 'hereda' }))}
                  onPersonalizar={() =>
                    setForm(f => ({ ...f, requiereCheckinQr: studio?.requiereCheckinQr === false ? 'no' : 'si' }))
                  }
                  resumenEstudio={resumenSiNo(studio?.requiereCheckinQr ?? true, 'sí, se pasa lista', 'no se pasa lista')}
                >
                  <div className="flex flex-col gap-2">
                    <Fichas
                      etiquetaGrupo="¿Hay que pasar lista en esta clase?"
                      opciones={[{ valor: 'si' as const, label: 'Sí, se pasa lista' }, { valor: 'no' as const, label: 'No hace falta' }]}
                      value={form.requiereCheckinQr === 'no' ? 'no' : 'si'}
                      onChange={v => setForm(f => ({ ...f, requiereCheckinQr: v }))}
                    />
                    {form.requiereCheckinQr === 'no' && (
                      <p className={ayudaCls}>
                        Sus clientes recibirán créditos, racha y logros solas, sin que nadie escanee nada.
                      </p>
                    )}
                    {/* El mismo aviso que ya da el ajuste del estudio: sin lista no existe un «no vino» que cobrar. */}
                    {form.requiereCheckinQr === 'no' && !!studio?.penalizacionImporteEur && studio?.penalizacionAplicaNoShow && (
                      <p className="text-[12px] leading-4 text-[var(--pn-aviso-texto,#92400e)]">
                        Con el cargo por no venir sin avisar activo, en esta clase nunca vas a poder cobrarlo:
                        todas cuentan como asistidas. Puedes seguir marcando «No asistió» a mano desde Asistentes.
                      </p>
                    )}
                  </div>
                </CampoHeredado>
              </SeccionPlegable>

              {/* NIVEL 3 — cancelaciones */}
              <SeccionPlegable
                titulo="Si cancelan o no vienen"
                ayuda="Qué pasa cuando un cliente avisa tarde, o directamente no aparece."
                fichas={fichasCancelaciones(form, studio)}
              >
                {reglasDeDinero ? (
                  <CampoHeredado
                    label="¿Hasta cuándo puede cancelar sin perder la sesión?"
                    heredado={form.ventanaCancelacionHoras.trim() === ''}
                    onHeredar={() => setForm(f => ({ ...f, ventanaCancelacionHoras: '' }))}
                    onPersonalizar={() =>
                      setForm(f => ({ ...f, ventanaCancelacionHoras: String(studio?.cancelacionVentanaHoras ?? 12) }))
                    }
                    resumenEstudio={resumenHoras(studio?.cancelacionVentanaHoras ?? 12)}
                  >
                    <div className="flex items-center gap-2">
                      <input
                        className={cn(campoCls, 'w-24')}
                        type="number"
                        min={0}
                        placeholder="Ajuste del estudio"
                        value={form.ventanaCancelacionHoras}
                        onChange={e => setForm(f => ({ ...f, ventanaCancelacionHoras: e.target.value }))}
                        aria-label="Plazo para cancelar sin perder la sesión, en horas"
                      />
                      <span className="text-[13px] text-muted-foreground">horas antes de la clase</span>
                    </div>
                  </CampoHeredado>
                ) : (
                  <CampoSoloLectura
                    label="¿Hasta cuándo puede cancelar sin perder la sesión?"
                    valor={valorReglaDeDinero('ventanaCancelacionHoras', form, studio ?? {})}
                  />
                )}

                {!reglasDeDinero && (
                  <CampoSoloLectura
                    label="¿Se le cobra algo por cancelar tarde o no venir?"
                    valor={valorReglaDeDinero('penalizacionImporteEur', form, studio ?? {})}
                  />
                )}
                {/* Un sí/no, no un importe: el contrato que aceptan las alumnas lleva el importe del ESTUDIO, y un importe
                    propio distinto no se cobra nunca (lib/billing/penalizacion-consentimiento.ts). Lo único que decide un
                    tipo de clase es si en él NO se cobra: 0. Heredar = como el estudio. */}
                {reglasDeDinero && (
                  <CampoHeredado
                    label="¿Se cobra el cargo por cancelar tarde o no venir?"
                    hint={
                      <InfoTip label="Qué decides aquí">
                        El importe, a qué se aplica (cancelar tarde, no venir sin avisar, o ambos) y si se cobra solo o
                        espera tu aprobación se deciden en Configuración → Cómo reservan mis clientes. Aquí solo eliges si en
                        esta clase se aplica o no.
                      </InfoTip>
                    }
                    heredado={form.penalizacionImporteEur.trim() === ''}
                    onHeredar={() => setForm(f => ({ ...f, penalizacionImporteEur: '' }))}
                    onPersonalizar={() => setForm(f => ({ ...f, penalizacionImporteEur: '0' }))}
                    resumenEstudio={resumenPenalizacion(studio?.penalizacionImporteEur ?? null)}
                  >
                    {Number(form.penalizacionImporteEur) === 0 ? (
                      <p className="text-[13px] leading-5 text-foreground">En esta clase no se cobra nada, aunque el estudio tenga un cargo.</p>
                    ) : (
                      // De antes: un importe propio que nunca se ha cobrado. Se dice y se ofrece dejarlo claro.
                      <div className="space-y-1.5">
                        <p className="text-[13px] leading-5 text-foreground text-pretty">
                          Tiene un importe propio ({form.penalizacionImporteEur} €) que no se cobra: tus clientes solo aceptaron el del estudio.
                        </p>
                        <button
                          type="button"
                          onClick={() => setForm(f => ({ ...f, penalizacionImporteEur: '0' }))}
                          className="text-[13px] font-medium text-foreground underline underline-offset-2 hover:no-underline"
                        >
                          Dejar «en esta clase no se cobra»
                        </button>
                      </div>
                    )}
                  </CampoHeredado>
                )}
                {/* Verdad del cobro (lib/billing/penalizacion-consentimiento.ts): el contrato que aceptan las alumnas lleva
                    el plazo y el importe del ESTUDIO, y lo que no está en él no se cobra. Solo a quien puede cambiarlos. */}
                {reglasDeDinero && (form.ventanaCancelacionHoras.trim() !== '' || form.penalizacionImporteEur.trim() !== '') && (
                  <p className={ayudaCls}>
                    Solo se cobra lo que recoge el contrato que aceptan tus clientes, que usa el plazo y el importe del
                    estudio: con otro importe aquí, o una cancelación tardía solo por el plazo de esta clase, no se cobra.
                  </p>
                )}
              </SeccionPlegable>

              {/* Plataformas que venden plazas (ClassPass, USC…): solo si hay alguna activa. */}
              {plataformasActivas.length > 0 && (
                <SeccionPlegable
                  titulo="Plataformas que venden esta clase"
                  ayuda="Cuántas plazas de cada clase de este tipo pones a la venta en ClassPass, Urban Sports Club o Wellhub."
                >
                  <PlazasPlataformasTipo
                    tipoClaseId={editando?.id ?? null}
                    requiereAutorizacion={form.requiereAutorizacion}
                    aforoPorDefecto={form.aforoPorDefecto.trim() === '' ? null : Number(form.aforoPorDefecto)}
                  />
                </SeccionPlegable>
              )}

              {/* NIVEL 4 — online */}
              <SeccionPlegable titulo="Clase online" fichas={[{ texto: form.esOnline ? 'Se da por Zoom' : 'Presencial', propio: form.esOnline }]}>
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0">
                    <p className="text-[13px] font-[450] leading-5 text-foreground">Esta clase se da online</p>
                    <p className={ayudaCls}>
                      {zoomConectado
                        ? 'Cada sesión tendrá su propio enlace de Zoom, generado automáticamente.'
                        : reglasDeDinero
                          ? 'Necesitas conectar tu cuenta de Zoom en Configuración → Integraciones.'
                          : 'La cuenta de Zoom la conecta la cuenta titular en Configuración → Integraciones.'}
                    </p>
                  </div>
                  <div className="shrink-0 pt-0.5">
                    <Toggle
                      on={form.esOnline}
                      onChange={v => zoomConectado && setForm(f => ({ ...f, esOnline: v }))}
                      ariaLabel="Esta clase se da online"
                    />
                  </div>
                </div>
                {!zoomConectado && !form.esOnline && <p className={ayudaCls}>No disponible sin Zoom conectado.</p>}
              </SeccionPlegable>

              {/* NIVEL 4 — instructoras / Network */}
              <SeccionPlegable
                titulo="Equipo y sustituciones"
                ayuda="Solo entra en juego cuando te falta instructor para esta clase y quieres que Tentare te sugiera a alguien de fuera de tu equipo."
                fichas={[{
                  texto: form.especialidadNetwork
                    ? `Busca ${ESPECIALIDAD_LABEL[form.especialidadNetwork]} en Network`
                    : 'No sugiere a nadie de Network',
                  propio: !!form.especialidadNetwork,
                }]}
              >
                <Campo
                  label="¿Qué especialidad es, para el buscador de Tentare?"
                  ayuda="Sin elegir ninguna, esta clase no sugiere a nadie de fuera de tu equipo."
                >
                  <select
                    className={campoCls}
                    value={form.especialidadNetwork}
                    onChange={e =>
                      setForm(f => ({ ...f, especialidadNetwork: e.target.value as ClaseForm['especialidadNetwork'] }))
                    }
                    aria-label="Especialidad en el buscador de Tentare"
                  >
                    <option value="">Sin mapear (no sugiere Network)</option>
                    {ESPECIALIDADES_NETWORK.map(e => (
                      <option key={e} value={e}>
                        {ESPECIALIDAD_LABEL[e]}
                      </option>
                    ))}
                  </select>
                </Campo>
              </SeccionPlegable>

              {/* Qué productos sirven para esta clase se decide desde el PLAN (`plan_tipos_clase`), no desde aquí: el
                  dato vive del otro lado de la relación y duplicar el editor daría dos sitios donde cambiar lo mismo. */}
              <div className="flex items-start gap-2 px-1 pb-1">
                <Sparkles size={13} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <p className={ayudaCls}>
                  Qué bonos y planes sirven para esta clase se decide en{' '}
                  <span className="font-medium text-foreground">Membresías</span>, desde cada plan. Un bono
                  sin clases marcadas vale para todas.
                </p>
              </div>
    </MarcoFormulario>
  );
}

// ─── Fichas de las secciones plegadas ────────────────────────────────────────
//
// Lo que esta clase dice de sí misma, en una línea por ajuste. Azules (`propio`) los que esta clase cambia; grises, los
// que valen por el estudio. Así una sección plegada sigue contando qué hay dentro.

function fichasReservas(form: ClaseForm, studio: Studio | null): FichaResumen[] {
  const num = (v: string, estudio: number | null | undefined) => (v.trim() !== '' ? Number(v) : estudio ?? null);
  const plan = form.reservaExigirPlan === 'hereda' ? studio?.reservaExigirPlan ?? true : form.reservaExigirPlan === 'si';
  const cierre = num(form.reservaVentanaMinimaMinutos, studio?.reservaVentanaMinimaMinutos ?? 0) ?? 0;
  const apertura = num(form.reservaAntelacionMaximaDias, studio?.reservaAntelacionMaximaDias);
  const aprueba = form.requiereAprobacion === 'hereda' ? studio?.requiereAprobacion ?? false : form.requiereAprobacion === 'si';
  const espera = form.permiteListaEspera === 'hereda' ? studio?.permiteListaEspera ?? true : form.permiteListaEspera === 'si';
  const lista = form.requiereCheckinQr === 'hereda' ? studio?.requiereCheckinQr ?? true : form.requiereCheckinQr === 'si';
  const minimo = num(form.minimoAsistentesPorClase, studio?.minimoAsistentesPorClase ?? 0) ?? 0;
  const fichas: (FichaResumen | false)[] = [
    { texto: plan ? 'Con bono o plan' : 'Sin bono', propio: form.reservaExigirPlan !== 'hereda' },
    { texto: cierre <= 0 ? 'Se reserva hasta el último momento' : `Cierra ${enPalabrasMinutos(cierre)} antes`, propio: form.reservaVentanaMinimaMinutos.trim() !== '' },
    { texto: apertura == null ? 'Se abre sin límite' : `Se abre ${apertura} ${apertura === 1 ? 'día' : 'días'} antes`, propio: form.reservaAntelacionMaximaDias.trim() !== '' },
    { texto: aprueba ? 'Las apruebas tú' : 'Se confirman solas', propio: form.requiereAprobacion !== 'hereda' },
    { texto: espera ? 'Con lista de espera' : 'Sin lista de espera', propio: form.permiteListaEspera !== 'hereda' },
    form.requiereAutorizacion && { texto: 'Solo autorizados', propio: true },
    minimo > 0 && { texto: `Mínimo ${minimo} ${minimo === 1 ? 'cliente' : 'clientes'}`, propio: form.minimoAsistentesPorClase.trim() !== '' },
    { texto: lista ? 'Se pasa lista' : 'Sin pasar lista', propio: form.requiereCheckinQr !== 'hereda' },
  ];
  return fichas.filter((f): f is FichaResumen => f !== false);
}

function fichasCancelaciones(form: ClaseForm, studio: Studio | null): FichaResumen[] {
  const horas = form.ventanaCancelacionHoras.trim() !== '' ? Number(form.ventanaCancelacionHoras) : studio?.cancelacionVentanaHoras ?? 12;
  const importe = form.penalizacionImporteEur.trim() !== '' ? Number(form.penalizacionImporteEur) : studio?.penalizacionImporteEur ?? null;
  return [
    { texto: horas <= 0 ? 'Cancela hasta el último momento' : `Cancela hasta ${horas} ${horas === 1 ? 'hora' : 'horas'} antes`, propio: form.ventanaCancelacionHoras.trim() !== '' },
    { texto: importe && importe > 0 ? `Cargo de ${formatEuro(importe)} si avisa tarde` : 'Sin cargo', propio: form.penalizacionImporteEur.trim() !== '' },
  ];
}

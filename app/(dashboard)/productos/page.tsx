'use client';

import type { FijasPorConfirmar } from '@/lib/supabase-data';
import { Suspense, useState, useMemo, useEffect, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTutorial } from '@/lib/tutorial-context';
import { EJEMPLOS } from '@/lib/ayuda/ejemplos';
import { VistaDeLaUrl, useUrlSigueALaVista } from '@/components/layout/vista-de-la-url';
import { Pencil, Plus, Search, ShoppingBag } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol, puedeMoverDinero, puedeVerFinanzas } from '@/lib/permisos';
import { PanelRegalo } from '@/components/regalo/panel-regalo';
import { HojaStock } from '@/components/pos/hoja-stock';
import { estadoStock } from '@/lib/pos/ticket';
import { subirFotoProducto, eliminarFotoProducto } from '@/lib/portal-storage';
import { esRutaCongelada } from '@/lib/frozen-features';
import { AyudaDelPaso } from '@/components/guia/ayuda-del-paso';
import type { PlanTarifa, ProductoPOS, TipoPlan } from '@/lib/types';
import { cn, hoyEnEstudio, uid } from '@/lib/utils';
import { formularioAPlan, type FormularioPlan } from '@/lib/planes/formulario';
import { avisoCoberturaFallida } from '@/lib/planes/cobertura-fallida';
import { avisoVentaCerrada, ventaCerrada } from '@/lib/planes/venta-cerrada';
import { clientasPorPlan } from '@/lib/planes/cifras-paquetes';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { PageHeader } from '@/components/ui/page-header';
import { Toast, type ToastVariante } from '@/components/ui/toast';
import {
  CifrasPaquetes, ListaPlanesNueva, Miniatura, SelectorTipo, SelectorVista, TarjetaAnadir, TarjetaPlanNueva, VacioPaquetes,
  useVistaPaquetes, type FiltroTipo,
} from '@/components/productos/paquetes-nuevo';
import { CabeceraMembresias, CatalogoMovil, ProductosCajaMovil, accionesDeVista } from '@/components/membresias/membresias-movil';
import { Pantalla } from '@/components/movil/piezas';
import { usePanelMovil } from '@/lib/panel/panel-movil';
import { MembresiasContratadas } from '@/components/membresias/contratadas';
import { EditorTarifa } from '@/components/membresias/editor-tarifa';
import { EditorProducto, type PosFormData } from '@/components/membresias/editor-producto';
import { PantallaVacia } from '@/components/dashboard/vivo';
import { Insignia, Vacio, botonPrimario, botonSecundario, tarjetaPn } from '@/components/membresias/polaris';

type Tab = 'planes' | 'contratadas' | 'regalo' | 'pos';

const TIPOS_TARIFA: Record<TipoPlan, { label: string; singular: string }> = {
  MENSUAL: { label: 'Cuotas', singular: 'cuota' },
  BONO: { label: 'Bonos', singular: 'bono' },
  PUNTUAL: { label: 'Clases sueltas', singular: 'clase suelta' },
};
const ETIQUETA_TIPO_TAB: Record<TipoPlan, string> = { MENSUAL: 'Cuotas', BONO: 'Bonos', PUNTUAL: 'Clases sueltas' };
const CAT_LABEL: Record<string, string> = { SESION: 'Sesión', PACK: 'Pack', PRODUCTO: 'Producto', OTRO: 'Otro' };
const TITULO_TAB: Record<Tab, string> = { planes: 'Membresías', contratadas: 'Clientas con plan', regalo: 'Tarjeta regalo', pos: 'Productos de la caja' };

function fmt(n: number) { return n.toLocaleString('es-ES', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }

// Las existencias en la lista. `SIN_CONTROL` (una clase, un servicio) no pinta cifra: un «0» sería mentira.
function EtiquetaStock({ stock, minimo }: { stock?: number | null; minimo?: number }) {
  const estado = estadoStock(stock, minimo ?? 0);
  if (estado === 'SIN_CONTROL') return null;
  return (
    <span className={cn('text-[13px]', estado === 'AGOTADO' || estado === 'BAJO' ? 'font-medium text-destructive' : 'text-muted-foreground')}>
      {estado === 'AGOTADO' ? 'Agotado' : estado === 'BAJO' ? `Quedan ${stock}` : `${stock} en stock`}
    </span>
  );
}

function FotoProducto({ url }: { url?: string | null }) {
  // eslint-disable-next-line @next/next/no-img-element -- foto subida por el estudio, no un asset conocido en build
  return url ? <img src={url} alt="" className="size-9 shrink-0 rounded-[var(--pn-radio-interior,0.5rem)] border border-border object-cover" /> : <Miniatura Icono={ShoppingBag} />;
}

/** `?editar=<id>` o `?nueva=1` (Membresías del móvil): abre el editor una vez, con los datos ya leídos, y limpia la URL. */
function PedidoDeLaUrl({ listo, abrir }: { listo: boolean; abrir: (id: string | null) => void }) {
  const consulta = useSearchParams();
  const editar = consulta.get('editar');
  const nueva = consulta.get('nueva') === '1';
  const hecho = useRef(false);
  useEffect(() => {
    if (!listo || hecho.current || (!editar && !nueva)) return;
    hecho.current = true;
    const url = new URL(window.location.href);
    url.searchParams.delete('editar');
    url.searchParams.delete('nueva');
    window.history.replaceState(window.history.state, '', url.pathname + url.search);
    abrir(editar);
  }, [listo, editar, nueva, abrir]);
  return null;
}

// ── Page ──────────────────────────────────────────────────────────────────────

export default function Productos() {
  const { planesTarifa: planesConArchivados, addPlan, updatePlan, deletePlan, productosPOS, addProductoPOS, updateProductoPOS, deleteProductoPOS, suscripciones, tiposClase, refrescarTrasVentaPOS, dataLoaded, studio } = useStudio();
  const [tab, setTab] = useState<Tab>('planes');
  useUrlSigueALaVista('tab', tab, 'planes');
  const [tipoTab, setTipoTab] = useState<FiltroTipo>('TODOS');
  const [busqueda, setBusqueda] = useState('');
  const [planModal, setPlanModal] = useState<PlanTarifa | null | 'new'>(null);
  // «Hazlo conmigo» (P1.3): el tutorial pide un ejemplo de bono y esta pantalla
  // abre su «Nuevo» de siempre, en la pestaña de bonos, con el ejemplo en gris.
  const tutorial = useTutorial();
  const [conEjemplo, setConEjemplo] = useState(false);
  const ejemploPedido = tutorial?.ejemplo === 'bono';
  const soltarEjemplo = tutorial?.soltarEjemplo;
  useEffect(() => {
    if (!ejemploPedido || !soltarEjemplo) return;
    soltarEjemplo();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Responde a una petición del tutorial, que vive en otro sitio.
    setTab('planes');
    setTipoTab('BONO');
    setConEjemplo(true);
    setPlanModal('new');
  }, [ejemploPedido, soltarEjemplo]);
  // Borrar una tarifa no se confirmaba: un clic de más y desaparecía sin
  // preguntar ni avisar. El otro formulario sí confirmaba — misma acción
  // destructiva, dos comportamientos.
  // Los archivados (eliminados con historial) no se enseñan: siguen en BD solo
  // para las suscripciones y ventas que ya los usaron.
  const planesTarifa = useMemo(() => planesConArchivados.filter(p => !p.archivadoEn), [planesConArchivados]);
  const [borrando, setBorrando] = useState<PlanTarifa | null>(null);
  // El aviso de la pantalla, con su variante: un fallo en rojo y 8 s, no en la
  // píldora neutra de antes (P0.3). Lo pinta el `<Toast>` de siempre, que se
  // cierra solo.
  const [aviso, setAvisoEstado] = useState<{ mensaje: string; variant: ToastVariante } | null>(null);
  const setAviso = (mensaje: string) => setAvisoEstado({ mensaje, variant: 'exito' });
  const setAvisoError = (mensaje: string) => setAvisoEstado({ mensaje, variant: 'error' });
  const [posModal, setPosModal] = useState<ProductoPOS | null | 'new'>(null);
  // Libro de existencias del artículo abierto. Va aparte del modal para que
  // cerrar la hoja no cierre también la ficha del producto.
  const [stockDe, setStockDe] = useState<string | null>(null);
  const [vendiendoRegalo, setVendiendoRegalo] = useState(false);
  const movil = usePanelMovil();

  // CONGELADO (feature-freeze PMF): oculta la pestaña "Productos POS" mientras POS
  // esté congelado. La pestaña "Tarifas" es core de facturación y se
  // mantiene. El bloque de contenido POS sigue en el archivo, solo deja de ser
  // alcanzable. Reactivar = quitar '/pos' de RUTAS_CONGELADAS en lib/frozen-features.ts.
  const posCongelado = esRutaCongelada('/pos');
  // productos_pos exige puede_mover_dinero() en RLS (mismo criterio que
  // ventas_pos) — sin este gate, un MANAGER (que sí puede ver /productos, no
  // está en BLOQUEADO_MANAGER) vería la pestaña POS el día que se reactive y
  // sus altas/ediciones fallarían en silencio contra la RLS.
  const mueveDinero = puedeMoverDinero(useRol());
  // «Tarjeta regalo» la ve quien ve finanzas (la RLS de sus tablas lo exige); el POS, quien mueve dinero.
  const verFinanzas = puedeVerFinanzas(useRol());
  // «Contratadas» enseña saldos, deudas y recibos: la ve quien ve finanzas,
  // igual que la pestaña «Pagos» de la ficha.
  const TABS = ([['planes', 'Catálogo'], ['contratadas', 'Clientas con plan'], ['regalo', 'Tarjeta regalo'], ['pos', 'Productos de la caja']] as const)
    .filter(([v]) => (v !== 'pos' || (!posCongelado && mueveDinero)) && ((v !== 'regalo' && v !== 'contratadas') || verFinanzas));
  // Tarifa por la que se filtra «Contratadas» (desde «La tienen» del catálogo).
  const [planContratadas, setPlanContratadas] = useState<string | null>(null);
  function verContratadasDe(planId: string) {
    setPlanContratadas(planId);
    setTab('contratadas');
  }

  // Count active suscripciones per plan
  const susCount = (planId: string) => suscripciones.filter(s => s.planId === planId && s.estado === 'ACTIVA').length;

  // Lista (como «Cuotas» de Bonsai) o tarjetas; se recuerda en este navegador.
  const [vistaPaquetes, setVistaPaquetes] = useVistaPaquetes();
  const [hoy] = useState(() => hoyEnEstudio());
  // Quién tiene cada tarifa AHORA (en vigor, personas distintas).
  const clientasDe = useMemo(() => clientasPorPlan(suscripciones, hoy), [suscripciones, hoy]);
  const cuantasPorTipo = useMemo(() => {
    const n: Record<TipoPlan, number> = { MENSUAL: 0, BONO: 0, PUNTUAL: 0 };
    for (const p of planesTarifa) if (p.tipo in n) n[p.tipo as TipoPlan] += 1;
    return n;
  }, [planesTarifa]);
  const coberturaDe = (plan: PlanTarifa) => {
    const nombres = tiposClase.filter(tc => (plan.tiposClaseIds ?? []).includes(tc.id)).map(tc => tc.nombre);
    return nombres.length === 0 ? 'Sirve para todas las clases' : `Solo para ${nombres.join(' · ')}`;
  };
  // Una cifra de arriba lleva a su tipo de tarifa.
  function verTipo(t: FiltroTipo) {
    setTab('planes');
    setTipoTab(t);
    setBusqueda('');
  }

  async function savePlan(f: FormularioPlan, huellaFijas?: string): Promise<string | FijasPorConfirmar | null> {
    // La derivación (qué caduca, qué se descarta, qué es null) vive en
    // lib/planes/formulario.ts y la comparte con el formulario de Configuración.
    if (!mueveDinero) return 'No tienes permiso para esto.';
    const datos = formularioAPlan(f);
    const editando = planModal && planModal !== 'new';
    const res = editando ? await updatePlan(planModal.id, datos, huellaFijas) : await addPlan(datos);
    // La tarifa SÍ se guardó pero no a qué clases da acceso: no es «no se ha
    // guardado». Se cierra el formulario (otro «Crear» haría otra igual) y se
    // dice lo que pasó, en rojo, porque hay algo que arreglar.
    if (!res.ok && 'filaEscrita' in res) {
      setPlanModal(null);
      setConEjemplo(false);
      setAvisoError(avisoCoberturaFallida({ nombre: datos.nombre, editando: !!editando, aLaVenta: datos.activo, desactivada: res.desactivada }));
      return null;
    }
    if (!res.ok && 'fijas' in res) return res.fijas;
    // El error lo enseña el formulario, que se queda abierto con lo escrito.
    if (!res.ok) return res.error;
    setPlanModal(null);
    setConEjemplo(false);
    // Lo que se dice tiene que ser lo que pasa: una tarifa guardada con
    // «Disponible para vender» apagado NO sale en la Caja ni en la web, y
    // «ya está a la venta» fue justo lo que dejó a una dueña sin su cuota en la
    // Caja sin saber por qué.
    setAviso(!datos.activo
      ? `"${datos.nombre}" guardada, pero NO está a la venta: no sale en la Caja ni en la web`
      : ventaCerrada(datos, studio?.bonosCombinadosVentaAbierta) ? avisoVentaCerrada(datos.nombre)
      : editando ? 'Tarifa actualizada' : `"${datos.nombre}" ya está a la venta`);
    return null;
  }

  async function savePos(d: PosFormData, foto: File | null | undefined): Promise<string | null> {
    // Campo vacío → `null`, no `0`. En existencias y en IVA los dos valores
    // significan cosas distintas: null es "no controla / hereda", 0 es
    // "agotado / exento". El formulario deja vacío a propósito y aquí NO se
    // colapsa.
    const numeroONulo = (v: string) => {
      const t = v.trim().replace(',', '.');
      if (t === '') return null;
      const n = Number(t);
      return Number.isFinite(n) ? n : null;
    };
    const fields = {
      nombre: d.nombre.trim(),
      precio: parseFloat(d.precio) || 0,
      categoria: d.categoria,
      activo: d.activo,
      descripcion: d.descripcion.trim() || null,
      sku: d.sku.trim() || null,
      codigoBarras: d.codigoBarras.trim() || null,
      stock: numeroONulo(d.stock),
      stockMinimo: numeroONulo(d.stockMinimo) ?? 0,
      ivaPct: numeroONulo(d.ivaPct),
    };
    const editandoPos = posModal && posModal !== 'new' ? posModal : null;
    // ⚠️ El id se decide AQUÍ y no dentro de `addProductoPOS` porque la foto lo
    // necesita: la RLS de Storage exige que el artículo ya exista para aceptar
    // la subida (`avatars_path_autorizado`), así que primero se crea la fila y
    // solo después se sube — con el id que acabamos de fijar.
    const id = editandoPos?.id ?? `pos-${uid()}`;
    // Al EDITAR no se mandan las existencias: las mueven el libro y la caja, y reenviar las de cuando se abrió la
    // ficha pisaba las ventas y los movimientos hechos entretanto.
    const { stock, ...sinStock } = fields;
    const res = editandoPos
      ? await updateProductoPOS(id, sinStock)
      : await addProductoPOS({ ...sinStock, stock }, id);
    if (!res.ok) return res.error;

    // La foto va aparte y DESPUÉS: si falla, el artículo ya existe y se avisa
    // de lo que ha fallado de verdad — no se pierde el alta entera por una
    // imagen, ni se anuncia un éxito que no ha ocurrido.
    if (foto !== undefined) {
      const r = foto === null ? await eliminarFotoProducto(id) : await subirFotoProducto(id, foto);
      if ('error' in r) { setAvisoError(`Guardado, pero la foto no ha subido: ${r.error}`); setPosModal(null); return null; }
      const url = 'url' in r ? r.url : null;
      const resFoto = await updateProductoPOS(id, { imagenUrl: url });
      if (!resFoto.ok) { setAvisoError(`Guardado, pero la foto no ha quedado enlazada: ${resFoto.error}`); setPosModal(null); return null; }
    }
    setPosModal(null);
    // Antes guardar un producto no decía nada: se cerraba y ya.
    setAviso(editandoPos ? 'Producto guardado' : `"${fields.nombre}" creado`);
    return null;
  }

  async function ponerALaVenta(plan: PlanTarifa) {
    const res = await updatePlan(plan.id, { activo: true });
    if (!res.ok) { setAvisoError(res.error); return; }
    setAviso(ventaCerrada({ ...plan, activo: true }, studio?.bonosCombinadosVentaAbierta) ? avisoVentaCerrada(plan.nombre) : `"${plan.nombre}" ya está a la venta`);
  }

  const planesFiltrados = planesTarifa
    .filter(p => tipoTab === 'TODOS' || p.tipo === tipoTab)
    .filter(p => p.nombre.toLowerCase().includes(busqueda.trim().toLowerCase()));


  const avisos = (
    <>
      <ConfirmDialog
        open={borrando !== null}
        onOpenChange={o => !o && setBorrando(null)}
        titulo="¿Eliminar esta tarifa?"
        destructivo
        descripcion={borrando
          ? (susCount(borrando.id) > 0
              // Decir cuántas la tienen contratada ANTES de borrar: el recuento
              // ya se calculaba para pintarlo en la tarjeta, pero no se usaba
              // para avisar en el único momento en que importa.
              ? `"${borrando.nombre}" la tienen contratada ${susCount(borrando.id)} cliente${susCount(borrando.id) !== 1 ? 's' : ''}. Seguirán con su plan y se les seguirá cobrando; se archiva: desaparece del catálogo y no se puede vender más, pero conserva su historial.`
              : `"${borrando.nombre}" dejará de estar a la venta. No la tiene contratada nadie.`)
          : ''}
        textoConfirmar="Eliminar"
        onConfirm={async () => {
          if (borrando) {
            const res = await deletePlan(borrando.id);
            if (res.ok) setAviso(res.archivado ? `"${borrando.nombre}" archivado: ya no se vende y sus clientes conservan su plan` : `"${borrando.nombre}" eliminado`); else setAvisoError(res.error);
          }
          setBorrando(null);
        }}
      />
      {aviso && <Toast message={aviso.mensaje} variant={aviso.variant} onDismiss={() => setAvisoEstado(null)} />}
      {stockDe && <HojaStock productoId={stockDe} onCerrar={() => setStockDe(null)} onCambio={refrescarTrasVentaPOS} />}
    </>
  );
  // Siempre montada en el mismo sitio: cambiar de vista desde el menú cierra el editor abierto.
  const urlVista = (
    <Suspense fallback={null}>
      <VistaDeLaUrl nombre="tab" onValor={v => {
        const t = v ?? 'planes';
        if (t === tab || !TABS.some(([x]) => x === t)) return;
        // Un editor abierto no se cierra aquí: «atrás» descartaría lo escrito sin preguntar. Los enlaces del menú
        // ya preguntan (o lo cierran si no hay cambios) en `useGuardaSalida`.
        setTab(t as Tab);
      }} />
    </Suspense>
  );

  const envolver = (contenido: React.ReactNode) => (
    <>
      {urlVista}
      <Suspense fallback={null}>
        <PedidoDeLaUrl
          listo={dataLoaded}
          abrir={(id) => {
            if (!mueveDinero) return;
            const plan = id === null ? 'new' as const : planesTarifa.find(p => p.id === id);
            if (!plan) return;
            setTab('planes');
            setPlanModal(plan);
          }}
        />
      </Suspense>
      {contenido}
      {avisos}
    </>
  );

  // Crear y editar ocupan la pantalla entera; la lista, con su filtro, se queda como estaba al volver.
  if (planModal && mueveDinero) {
    return envolver(
        <EditorTarifa
          initial={planModal !== 'new' ? planModal : undefined}
          tipoInicial={tipoTab === 'TODOS' ? 'MENSUAL' : tipoTab}
          tiposClase={tiposClase}
          otrasTarifas={planesTarifa}
          // Sin cast: un `as` aquí silenciaba cualquier desajuste entre el formulario y el guardado.
          onSave={savePlan}
          onClose={() => { setPlanModal(null); setConEjemplo(false); }}
          ejemplo={conEjemplo && planModal === 'new' ? EJEMPLOS.bono : undefined}
          yaVendida={planModal !== 'new' && suscripciones.some(s => s.planId === planModal.id)}
        />,
    );
  }
  if (posModal) {
    // La ficha abierta se lee del catálogo vivo: tras un movimiento de existencias enseña las de ahora.
    const enCatalogo = posModal !== 'new' ? productosPOS.find(p => p.id === posModal.id) ?? posModal : undefined;
    return envolver(
        <EditorProducto
          initial={enCatalogo}
          onSave={savePos}
          onClose={() => setPosModal(null)}
          onMoverStock={enCatalogo ? () => setStockDe(enCatalogo.id) : undefined}
          onDelete={enCatalogo ? async () => {
            const res = await deleteProductoPOS(enCatalogo.id);
            if (!res.ok) { setAvisoError(res.error); return; }
            setPosModal(null);
          } : undefined}
        />,
    );
  }

  const crear = tab === 'planes' ? () => setPlanModal('new') : () => setPosModal('new');
  const delTipo = tipoTab === 'TODOS' ? planesTarifa.length : cuantasPorTipo[tipoTab];
  const buscarEn = tipoTab === 'TODOS' ? 'todas las tarifas' : TIPOS_TARIFA[tipoTab].label.toLowerCase();

  // La venta de una tarjeta regalo también ocupa la pantalla: sin cabecera ni pestañas encima.
  const aPantalla = vendiendoRegalo && tab === 'regalo';

  const sinProductos = dataLoaded && productosPOS.length === 0 && (
    <PantallaVacia
      imagen="paquetes"
      tono="magenta"
      Icono={ShoppingBag}
      titulo="Vende algo más que clases"
      texto="Lo que añadas aquí se cobra en la Caja, junto con los bonos y las clases sueltas, y queda apuntado con lo demás."
      ejemplos={[
        { accion: 'Agua o una bebida', cuando: 'para quien sale de clase' },
        { accion: 'Calcetines antideslizantes', cuando: 'que te piden en la sala' },
        { accion: 'Una toalla o una esterilla', cuando: 'con su precio y su categoría' },
      ]}
      accion={{ label: 'Añadir mi primer producto', onClick: () => setPosModal('new'), Icono: Plus }}
    />
  );

  if (movil) {
    // Cada vista pone su cabecera: el «+» y el «⋯» hacen lo suyo (crear, asignar, vender una tarjeta).
    const vistas = TABS.map(([id, texto]) => ({ id, texto, alElegir: () => setTab(id) }));
    return envolver(
      <Pantalla data-tour={aPantalla ? undefined : 'paquetes-vista'}>
        {tab === 'planes' && (
          <>
            <CabeceraMembresias
              titulo={TITULO_TAB.planes} vistas={vistas} vista={tab}
              crear={mueveDinero ? { texto: 'Crear tarifa', tour: 'paquetes-crear', alPulsar: crear } : undefined}
              acciones={planesTarifa.length > 0 ? accionesDeVista(vistaPaquetes, setVistaPaquetes) : []}
            />
            {planesTarifa.length === 0 ? (
              <>
                <AyudaDelPaso paso="tarifas" />
                <div data-tour="paquetes-tipos"><div data-tour="paquetes-lista"><VacioPaquetes puedeCrear={mueveDinero} onCrear={() => setPlanModal('new')} /></div></div>
              </>
            ) : (
              <CatalogoMovil
                filas={planesFiltrados.map(plan => ({ plan, clientas: clientasDe.get(plan.id) ?? 0, cobertura: coberturaDe(plan) }))}
                vista={vistaPaquetes} tipo={tipoTab} onTipo={setTipoTab} tipos={ETIQUETA_TIPO_TAB} cuantas={cuantasPorTipo}
                busqueda={busqueda} onBusqueda={setBusqueda} buscarEn={buscarEn}
                cifras={<CifrasPaquetes planes={planesTarifa} suscripciones={suscripciones} verFinanzas={verFinanzas} onTipo={verTipo} />}
                vacio={delTipo === 0 && tipoTab !== 'TODOS' ? <VacioPaquetes tipo={tipoTab} puedeCrear={mueveDinero} onCrear={() => setPlanModal('new')} /> : undefined}
                mueveDinero={mueveDinero} onEditar={setPlanModal} onBorrar={setBorrando} onPonerALaVenta={ponerALaVenta}
                onVerContratadas={verFinanzas ? plan => verContratadasDe(plan.id) : undefined}
              />
            )}
          </>
        )}
        {tab === 'contratadas' && verFinanzas && (
          <MembresiasContratadas avisos={{ ok: setAviso, error: setAvisoError }} planId={planContratadas} onPlanId={setPlanContratadas} vistas={vistas} />
        )}
        {tab === 'regalo' && <PanelRegalo onVendiendo={setVendiendoRegalo} vistas={vistas} />}
        {tab === 'pos' && (
          <>
            <CabeceraMembresias titulo={TITULO_TAB.pos} vistas={vistas} vista={tab} crear={mueveDinero ? { texto: 'Nuevo producto', alPulsar: crear } : undefined} />
            {sinProductos}
            {productosPOS.length > 0 && <ProductosCajaMovil productos={productosPOS} categorias={CAT_LABEL} onAbrir={setPosModal} onNuevo={mueveDinero ? crear : undefined} />}
          </>
        )}
      </Pantalla>,
    );
  }

  return envolver(
    <div data-tour={aPantalla ? undefined : 'paquetes-vista'} className="space-y-4">
      {!aPantalla && <PageHeader
        title={TITULO_TAB[tab]}
        className="[&_[data-slot=page-header-title]]:text-xl"
        actions={mueveDinero && (tab === 'planes' || tab === 'pos') && (
          <button type="button" data-tour={tab === 'planes' ? 'paquetes-crear' : undefined} onClick={crear} className={botonPrimario}>
            <Plus size={14} aria-hidden />
            {tab === 'planes' ? 'Crear tarifa' : 'Nuevo producto'}
          </button>
        )}
      />}

      {/* Las vistas: con el menú lateral desplegado van en él y esta barra se oculta. */}
      {!aPantalla && TABS.length > 1 && (
        <div data-vistas-en-menu className="flex w-fit max-w-full gap-1 overflow-x-auto">
          {TABS.map(([v, l]) => (
            <button key={v} type="button" onClick={() => setTab(v)} aria-pressed={tab === v}
              className={cn('zona-tactil shrink-0 whitespace-nowrap rounded-[var(--pn-radio-interior,0.5rem)] px-3 py-1.5 text-[13px] font-medium transition-colors tactil:min-h-11', tab === v ? 'bg-muted text-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {l}
            </button>
          ))}
        </div>
      )}

      {tab === 'planes' && planesTarifa.length === 0 && <AyudaDelPaso paso="tarifas" />}
      {tab === 'planes' && (planesTarifa.length === 0 ? (
        // Sin ninguna tarifa. Lleva las dos anclas del tutorial (los tipos y la lista), que aquí son la misma caja.
        <div data-tour="paquetes-tipos">
          <div data-tour="paquetes-lista">
            <VacioPaquetes puedeCrear={mueveDinero} onCrear={() => setPlanModal('new')} />
          </div>
        </div>
      ) : (
        <>
          <CifrasPaquetes planes={planesTarifa} suscripciones={suscripciones} verFinanzas={verFinanzas} onTipo={verTipo} />
          <div data-tour="paquetes-lista" data-pm-catalogo className={cn(tarjetaPn, 'overflow-hidden', vistaPaquetes === 'tarjetas' && 'border-0 bg-transparent shadow-none')}>
            <div className={cn('flex flex-wrap items-center gap-2 p-2', vistaPaquetes === 'tarjetas' ? tarjetaPn : 'border-b border-border')}>
              <SelectorTipo valor={tipoTab} onCambio={setTipoTab} cuantas={cuantasPorTipo} etiquetas={ETIQUETA_TIPO_TAB} />
              <label data-pm-buscar className="relative min-w-[180px] flex-1">
                <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" aria-hidden />
                <input
                  value={busqueda}
                  onChange={e => setBusqueda(e.target.value)}
                  placeholder={`Buscar en ${buscarEn}...`}
                  aria-label={`Buscar en ${buscarEn}`}
                  className="min-h-11 w-full rounded-[var(--pn-radio-interior,0.5rem)] bg-transparent pl-8 pr-2 text-base text-foreground outline-none placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-7 md:text-[13px] tactil:min-h-11 tactil:md:min-h-11"
                />
              </label>
              <SelectorVista valor={vistaPaquetes} onCambio={setVistaPaquetes} />
            </div>

            {delTipo === 0 && tipoTab !== 'TODOS' ? (
              <VacioPaquetes tipo={tipoTab} puedeCrear={mueveDinero} onCrear={() => setPlanModal('new')} />
            ) : planesFiltrados.length === 0 ? (
              <Vacio suelto Icono={Search} titulo={`Sin resultados para "${busqueda}".`} texto="Prueba con otro nombre o cambia el tipo." />
            ) : vistaPaquetes === 'lista' ? (
              <ListaPlanesNueva
                filas={planesFiltrados.map(plan => ({ plan, clientas: clientasDe.get(plan.id) ?? 0, cobertura: coberturaDe(plan) }))}
                mueveDinero={mueveDinero}
                onEditar={plan => setPlanModal(plan)}
                onBorrar={plan => setBorrando(plan)}
                onPonerALaVenta={plan => ponerALaVenta(plan)}
                onVerContratadas={verFinanzas ? plan => verContratadasDe(plan.id) : undefined}
              />
            ) : (
              <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                {planesFiltrados.map(plan => (
                  <TarjetaPlanNueva
                    key={plan.id}
                    plan={plan}
                    clientas={clientasDe.get(plan.id) ?? 0}
                    cobertura={coberturaDe(plan)}
                    mueveDinero={mueveDinero}
                    onEditar={() => setPlanModal(plan)}
                    onBorrar={() => setBorrando(plan)}
                    onPonerALaVenta={() => ponerALaVenta(plan)}
                    onVerContratadas={verFinanzas ? () => verContratadasDe(plan.id) : undefined}
                  />
                ))}
                {mueveDinero && (
                  <TarjetaAnadir texto={`Añadir ${tipoTab === 'TODOS' ? 'tarifa' : TIPOS_TARIFA[tipoTab].singular}`} onClick={() => setPlanModal('new')} />
                )}
              </div>
            )}
          </div>
        </>
      ))}

      {tab === 'contratadas' && verFinanzas && (
        <MembresiasContratadas avisos={{ ok: setAviso, error: setAvisoError }} planId={planContratadas} onPlanId={setPlanContratadas} />
      )}

      {tab === 'regalo' && <PanelRegalo onVendiendo={setVendiendoRegalo} />}

      {tab === 'pos' && sinProductos}
      {tab === 'pos' && productosPOS.length > 0 && (
        <div data-pm-catalogo className={cn(tarjetaPn, 'overflow-hidden')}>
          <table className="hidden w-full text-left sm:table">
            <thead>
              <tr className="border-b border-border bg-muted text-[12px] text-muted-foreground">
                {['Producto', 'Estado', 'Inventario', 'Categoría', 'Precio'].map(h => <th key={h} scope="col" className="px-4 py-2 font-medium">{h}</th>)}
                <th scope="col" className="w-12 px-4 py-2"><span className="sr-only">Acciones</span></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {productosPOS.map(p => (
                <tr key={p.id} className="hover:bg-muted/40">
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-3">
                      <FotoProducto url={p.imagenUrl} />
                      <span className="text-[13px] font-semibold text-foreground">{p.nombre}</span>
                    </div>
                  </td>
                  <td className="px-4 py-2.5"><Insignia tono={p.activo ? 'exito' : 'neutro'}>{p.activo ? 'Activo' : 'Inactivo'}</Insignia></td>
                  <td className="px-4 py-2.5"><EtiquetaStock stock={p.stock} minimo={p.stockMinimo} /></td>
                  <td className="px-4 py-2.5 text-[13px] text-foreground">{CAT_LABEL[p.categoria]}</td>
                  <td className="whitespace-nowrap px-4 py-2.5 text-[13px] font-medium tabular-nums text-foreground">{fmt(p.precio)} €</td>
                  <td className="px-4 py-2.5">
                    <button type="button" onClick={() => setPosModal(p)} aria-label="Editar producto" className={cn(botonSecundario, 'size-8 !min-h-8 !px-0')}>
                      <Pencil size={14} aria-hidden />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          <div className="divide-y divide-border sm:hidden">
            {productosPOS.map(p => (
              <button key={p.id} type="button" onClick={() => setPosModal(p)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-muted">
                <FotoProducto url={p.imagenUrl} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-semibold text-foreground" title={p.nombre}>{p.nombre}</span>
                  <span className="mt-1 flex flex-wrap items-center gap-1.5">
                    <Insignia tono={p.activo ? 'exito' : 'neutro'}>{p.activo ? 'Activo' : 'Inactivo'}</Insignia>
                    <span className="text-[12px] text-muted-foreground">{CAT_LABEL[p.categoria]}</span>
                    <EtiquetaStock stock={p.stock} minimo={p.stockMinimo} />
                  </span>
                </span>
                <span className="shrink-0 text-[13px] font-medium tabular-nums text-foreground">{fmt(p.precio)} €</span>
              </button>
            ))}
          </div>
          {mueveDinero && (
            <div className="border-t border-border p-3">
              <button type="button" onClick={() => setPosModal('new')} className={botonSecundario}><Plus size={14} aria-hidden />Añadir producto</button>
            </div>
          )}
        </div>
      )}
    </div>,
  );
}

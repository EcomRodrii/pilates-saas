'use client';

import { Icono } from '@/components/student/ui/Icono';
import { Sheet } from '@/components/student/ui/Sheet';
import { useCapaNueva } from '@/lib/student/use-capa-nueva';
import { Suspense, useCallback, useState } from 'react';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { catalogo } from '@/lib/student/catalogo';
import { precioPorSesion } from '@/lib/student/precio-por-clase';
import { precioEnEuros } from '@/lib/reservar/tarjeta-plan';
import {
  AVISO_PRODUCTOS, ahorroFrenteASuelta, catalogoTienda, coberturaDeTipos, paraQueClases, precioDeTienda, renovacionDeCuota,
  resumenProducto, textoBotonCompra, TITULO_FAMILIA, vigenciaDeCompra, type FamiliaProducto, type ProductoTienda,
} from '@/lib/student/tienda';
import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';
import { Button } from '@/components/student/ui/Button';
import { HojaCompra } from '@/components/student/domain/HojaCompra';
import { useSesionStudent } from '@/lib/student/sesion';
import { ConAlta } from '@/components/student/domain/useAltaAlReservar';
import { invalidarCatalogo } from '@/lib/student/catalogo';
import { useRouter, useSearchParams } from 'next/navigation';
import { proyectarClases } from '@/lib/student/mapeo';
import { opcionesDeClase } from '@/lib/reservar/opciones-de-clase';
import { etiquetaDia, euros } from '@/lib/student/formato';
import type { PlanTarifa } from '@/lib/types';
import { configLegalDe } from '@/lib/legal-textos';
import { Foto } from '@/components/student/ui/Foto';
import { pedirPrueba } from '@/lib/student/pagar-clase';
import Link from 'next/link';

// Comprar (P0-5). Hasta ahora la alumna solo podía RESERVAR: no había ningún
// sitio donde ver qué vende el estudio, así que un bono o una suscripción solo
// se descubrían por accidente al toparse con el precio de una clase.
//
// ⚠️ NO es un catálogo nuevo. Todo sale de `planes_tarifa` y `citas_servicios`,
// que ya viajaban en el payload público, y los precios son los MISMOS que cobra
// `app/api/public/checkout-embebido` — que los lee en servidor. Aquí no se
// calcula ni un importe: `lib/student/tienda.ts` solo filtra y ordena lo que el
// estudio ya configuró.
//
// ⚠️ Elegibilidad: un plan `activo: false` y un servicio sin `auto_reservable`
// NO aparecen. Enseñarlos llevaría a un checkout que los rechaza.
function Comprar() {
  const { estudio } = useEstudio();
  const href = usePortalHref();
  // `?para=<clase>` (P01): se llega desde una clase que no tiene con qué pagar. La tienda enseña solo lo que la cubre
  // y, cuando el servidor confirma la compra, ofrece volver a reservarla. «Ver todo el catálogo» quita el filtro sin
  // tocar la URL (cambiar solo la query de la misma ruta con el router deja la vieja pegada en producción).
  const sp = useSearchParams();
  const para = sp.get('para');
  const ver = sp.get('ver');
  const [verTodo, setVerTodo] = useState(false);
  const nueva = useCapaNueva();
  // La pestaña (`?ver=`) manda hasta que ella toque un chip; al cambiar de pestaña vuelve a mandar.
  const [chip, setChip] = useState<{ de: string | null; f: string | null } | null>(null);
  const soloFamilia = chip && chip.de === ver ? chip.f : ver;
  const setSoloFamilia = (f: string | null) => setChip({ de: ver, f });

  const router = useRouter();
  const { socia, sinFicha } = useSesionStudent(estudio.slug);
  // El plan que quiere comprar quien aún no tiene ficha en este estudio: primero se crea aquí mismo.
  const [pendiente, setPendiente] = useState<PlanTarifa | null>(null);
  // El plan COMPLETO que se está comprando: `CheckoutEmbebido` lo necesita
  // entero, y el catálogo de la tienda es una proyección reducida.
  const [comprando, setComprando] = useState<PlanTarifa | null>(null);
  // La ficha del bono o cuota (diseño nuevo): lo mismo que dice su tarjeta, a pantalla entera.
  const [detalle, setDetalle] = useState<ProductoTienda | null>(null);

  const cargar = useCallback(async () => {
    const d = await catalogo(estudio.slug);
    return {
      productos: catalogoTienda(d?.planesTarifa ?? [], d?.citasServicios ?? [], d?.productosFisicos ?? []),
      planes: d?.planesTarifa ?? [],
      stripeAccountId: d?.studio?.stripeAccountId ?? null,
      // La CASILLA (checkout-embebido.tsx) es opt-in a propósito: solo exige
      // marcar algo cuando el estudio ha reescrito de verdad alguna condición
      // — casi ninguno lo ha hecho, y forzar una casilla contra el texto por
      // defecto de todos los estudios no aporta nada. `textosLegales` sigue
      // acotado por los campos CRUDOS del estudio (null = no reescribió
      // nada = sin casilla), no por `configLegalDe` a secas: esa función
      // SIEMPRE compone un documento (con los valores por defecto si hace
      // falta), así que usarla también para decidir si HAY casilla la
      // habría dejado apareciendo en todos los checkouts, siempre.
      //
      // Lo que SÍ hay que arreglar con `configLegalDe` es el CONTENIDO que se
      // enseña cuando la casilla sí aparece: el caso mixto (solo reescribió
      // uno de los dos documentos) pasaba el otro campo crudo — `''` — y
      // abría un diálogo en blanco en vez de caer al texto por defecto de
      // ESE documento. Es el MISMO efectivo que sella `lib/legal-sellado.ts`,
      // así que lo que se firma y lo que se lee vuelven a coincidir.
      textosLegales: (() => {
        const s2 = d?.studio as { politicaPrivacidad?: string | null; terminosServicio?: string | null } | undefined;
        return s2?.politicaPrivacidad || s2?.terminosServicio ? configLegalDe(d?.studio, d?.studio) : null;
      })(),
      // Para poder decir A QUÉ está acotado un bono hace falta el nombre del
      // tipo, no su id. Los dos datos ya viajan en el mismo payload.
      nombresTipo: new Map((d?.tiposClase ?? []).map((t) => [t.id, t.nombre])),
      // La referencia del «ahorras un N %»: las clases sueltas que vende el
      // estudio, leídas igual que las cobra el checkout. Cada bono se compara
      // con la que sirve para SUS clases (`ahorroFrenteASuelta`).
      planesTarifa: d?.planesTarifa ?? [],
      // «Si lo compras hoy, hasta el…»: el «hoy» se fija al cargar, no en cada
      // render (un render tiene que ser puro, y la fecha no cambia mirando).
      ahora: new Date(),
      // «Tu primera clase» (P07): solo se pregunta al servidor si el estudio tiene una prueba activa (si no, 0
      // peticiones), y solo él decide si ESTA socia la puede estrenar.
      prueba: (d?.planesTarifa ?? []).some((p) => p.esPrueba === true && p.activo !== false) ? await pedirPrueba(estudio.id) : null,
      // La clase para la que compra (`?para=`), y qué la cubre: la MISMA regla que la ficha y el cobro.
      clase: (() => {
        if (!para || !d) return null;
        const c = proyectarClases(d).find((x) => x.id === para);
        if (!c) return null;
        const r = opcionesDeClase({ planes: d.planesTarifa ?? [], tipoClaseId: c.tipoClaseId, precioPuntualSesion: c.precioPuntual });
        return {
          id: c.id, nombre: c.nombre, cuando: `${etiquetaDia(c.fecha)} · ${c.hora}`,
          planIds: new Set(r.opciones.filter((o) => !o.noPagable).map((o) => o.planId)),
        };
      })(),
    };
  }, [estudio.slug, estudio.id, para]);

  const { data, estado, reintentar } = useAsync(cargar);

  const claseDestino = data?.clase ?? null;
  const filtrando = !!claseDestino && !verTodo;
  const productos = (data?.productos ?? []).filter((p) => !filtrando || claseDestino!.planIds.has(p.id));
  const nombresTipo = data?.nombresTipo ?? new Map<string, string>();
  const familias = (['suscripcion', 'bono', 'suelta', 'servicio', 'producto'] as FamiliaProducto[])
    .map((f) => ({ familia: f, items: productos.filter((p) => p.familia === f) }))
    .filter((g) => g.items.length > 0);

  const comprar = (p: ProductoTienda) => {
      if (p.familia === 'servicio') {
        // A la pestaña que SÍ contiene servicios de cita. El ancla
        // `#bonos-membresias` solo pinta planes de tarifa y no
        // existe si el estudio no vende ninguno: la alumna salía
        // de la app y no encontraba lo que acababa de tocar.
        // Nueva pestaña: `/reservar` está fuera del scope del
        // manifest, así que navegar ahí abandona la PWA.
        window.open(`/reservar/${encodeURIComponent(estudio.slug)}?tab=citas`, '_blank', 'noopener');
        return;
      }
      // Sin socia resuelta el servidor cobraría como invitada
      // anónima y el bono no quedaría ligado a nadie: primero se
      // resuelve la identidad.
      const plan = (data?.planes ?? []).find((x) => x.id === p.id) ?? null;
      // ⚠️ Sin ficha, `/acceso/verificar` la devolvía a Inicio y la compra se perdía sin decir nada (19-dic-2026).
      if (!socia?.socioId) {
        if (nueva && sinFicha) setPendiente(plan);
        else router.push(href('/acceso/verificar'));
        return;
      }
      setComprando(plan);
    };

  return (
    <StudentShell>
      {!nueva && <PageHeader titulo="Tienda" back />}

      {nueva && (
        <Sheet open={!!detalle} onClose={() => setDetalle(null)} label={detalle?.nombre ?? 'Detalle'}>
          {detalle && (
            <>
              <div className="cabecera-hoja">
                <button type="button" className="cabecera-hoja__cerrar" onClick={() => setDetalle(null)} aria-label="Cerrar"><Icono nombre="cerrar" tamano={18} /></button>
              </div>
              <div className="ficha-bono">
                <p className="ficha-bono__familia">{TITULO_FAMILIA[detalle.familia]}</p>
                <h2>{detalle.nombre}</h2>
                {[vigenciaDeCompra(detalle, data?.ahora ?? new Date()), renovacionDeCuota(detalle), paraQueClases(detalle, nombresTipo)].filter(Boolean).map((x) => <p key={x}>{x}</p>)}
                <p>{precioDeTienda(detalle)}</p>
                <p className="ficha-bono__estudio">{estudio.nombre}</p>
                {(detalle.descripcion || resumenProducto(detalle, nombresTipo)) && (
                  <>
                    <h3>Descripción</h3>
                    <p>{detalle.descripcion || resumenProducto(detalle, nombresTipo)}</p>
                  </>
                )}
              </div>
              {textoBotonCompra(detalle) && (
                <Button full className="ficha-bono__comprar" onClick={() => { const p = detalle; setDetalle(null); comprar(p); }}>Comprar ahora</Button>
              )}
            </>
          )}
        </Sheet>
      )}

      {claseDestino && (
        <div className="px" style={{ marginTop: 10 }}>
          <div className="card card--pad" data-testid="comprar-para-clase" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div style={{ flex: 1, minWidth: 0 }}>
              <p className="t-label" style={{ margin: 0 }}>Para tu clase</p>
              <p style={{ margin: '2px 0 0', fontWeight: 800 }}>{claseDestino.nombre} · {claseDestino.cuando}</p>
            </div>
            {!verTodo && (
              <button type="button" className="tap no-shrink" onClick={() => setVerTodo(true)} style={{ border: 'none', background: 'none', padding: 0, fontSize: 'var(--t-small)', fontWeight: 800, color: 'var(--accent)', cursor: 'pointer' }}>
                Ver todo el catálogo
              </button>
            )}
          </div>
        </div>
      )}

      <div className="px grid-lg-2" style={{ ['--lg2-gap' as string]: '20px', marginTop: 14 }}>
        {estado === 'loading' && <ListSkeleton n={3} h={96} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && !data && (
          <OfflineState cuerpo="Los productos se mostrarán cuando vuelva la conexión." />
        )}
        {filtrando && data && productos.length === 0 ? (
          <EmptyState
            ilustracion="tienda"
            titulo="Para esta clase no se vende nada aquí"
            cuerpo="Pídelo en recepción, o mira el resto del catálogo."
            accion="Ver todo el catálogo"
            onAccion={() => setVerTodo(true)}
          />
        ) : estado === 'empty' || (data && productos.length === 0) ? (
          // Estado vacío DISEÑADO, no una lista en blanco: un estudio puede no
          // vender nada online y eso no es un error.
          <EmptyState
            ilustracion="tienda"
            titulo="Todavía no hay nada a la venta"
            cuerpo={`${estudio.nombre} aún no ha publicado cuotas ni bonos. Escríbeles y te lo cuentan.`}
            accion="Ver contacto"
            href={href('/ayuda')}
          />
        ) : null}

        {/* «Tu primera clase» (P07), ANTES de las familias y solo para quien el servidor dice que puede estrenarla.
            Va atada a una clase concreta: se elige la clase y se paga (o se reserva gratis) en su ficha. */}
        {data?.prueba && !claseDestino && (
          <div className="card card--pad" data-testid="tu-primera-clase">
            <p className="t-label" style={{ margin: 0 }}>Tu primera clase</p>
            <p style={{ margin: '4px 0 0', fontWeight: 800, fontSize: 'var(--t-h3)' }}>
              {data.prueba.gratis ? 'Gratis' : euros(data.prueba.precio)}
            </p>
            <p className="t-meta" style={{ margin: '4px 0 0' }}>Una clase, la que elijas. Solo una vez por persona.</p>
            <Link href={href('/reservar')} className="btn btn--primary" style={{ display: 'flex', marginTop: 12 }}>Elegir mi clase</Link>
          </div>
        )}

        {nueva && data && familias.length > 1 && (
          <div className="chips-tienda" role="group" aria-label="Qué ver">
            {[null, ...familias.map((f) => f.familia)].map((f) => (
              <button key={f ?? 'todo'} type="button" aria-pressed={soloFamilia === f} onClick={() => setSoloFamilia(f)}>{f ? TITULO_FAMILIA[f] : 'Todo'}</button>
            ))}
          </div>
        )}

        {data && productos.length > 0 && familias.filter((f) => !nueva || !soloFamilia || f.familia === soloFamilia).map(({ familia, items }) => (
          <section key={familia}>
            {/* En «Todo», cada familia con varias tarjetas va en fila deslizable y con «Ver todo», como en la referencia. */}
            <div className={nueva ? 'cabeza-familia' : undefined}>
              <h2 className={nueva ? 'titulo-familia' : 't-label'} style={{ marginBottom: 9 }}>{TITULO_FAMILIA[familia]}</h2>
              {nueva && !soloFamilia && items.length > 1 && <button type="button" onClick={() => setSoloFamilia(familia)}>Ver todo</button>}
            </div>
            {/* El aviso va DENTRO de la sección y antes de las tarjetas, no en
                un pie: tiene que leerse antes de que a nadie le apetezca buscar
                el botón de pagar, porque no hay ninguno. Estos artículos no
                tienen checkout —no hay nada detrás que aparte la unidad ni que
                sepa que se entrega en mano— y cobrar sin eso es justo lo que
                este repo lleva meses quitando. */}
            {familia === 'producto' && (
              <p data-testid="aviso-productos" className="t-meta" style={{ margin: '-2px 0 9px', lineHeight: 1.5 }}>
                {AVISO_PRODUCTOS}
              </p>
            )}
            <div className={nueva && !soloFamilia && items.length > 1 ? 'carrusel-tienda' : undefined} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
              {items.map((p, i) => (
                <TarjetaProducto
                  key={p.id}
                  p={p}
                  nombresTipo={nombresTipo}
                  planesTarifa={data.planesTarifa}
                  ahora={data.ahora}
                  delay={i * 55}
                  // Los PLANES se cobran aquí dentro, con el mismo
                  // `CheckoutEmbebido` que usa `/reservar`. Los SERVICIOS de
                  // cita no son planes —la ruta de checkout solo acepta
                  // `planId`— así que esos siguen saliendo al flujo existente
                  // en vez de fingir un cobro que este endpoint no sabe hacer.
                  onComprar={() => comprar(p)}
                  onDetalle={() => setDetalle(p)}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      <Sheet open={!!pendiente} onClose={() => setPendiente(null)} label={`Antes de comprar en ${estudio.nombre}`}>
        {pendiente && (
          <ConAlta>
            {(alta) => (
              <>
                <h2 className="t-h1">Antes de comprar</h2>
                <p className="t-meta" style={{ marginTop: 4 }}>Es tu primera vez en {estudio.nombre}: acepta sus condiciones y sigues con «{pendiente.nombre}».</p>
                {alta.campos}
                <Button full disabled={alta.ocupado} loading={alta.ocupado} style={{ marginTop: 'var(--s-3)' }}
                  onClick={() => void alta.conFicha(() => { setPendiente(null); setComprando(pendiente); })}>
                  Continuar
                </Button>
              </>
            )}
          </ConAlta>
        )}
      </Sheet>

      <HojaCompra
        // `key`, no un efecto dentro de HojaCompra: cambiar de plan tiene que
        // reiniciar su estado de cero (ver el comentario largo ahí sobre el
        // bug real de precio arrastrado entre planes distintos).
        key={comprando?.id}
        plan={comprando}
        cobertura={coberturaDeTipos(comprando?.tiposClaseIds, nombresTipo)}
        studioId={estudio.id}
        socioId={socia?.socioId ?? null}
        socioEmail={socia?.email ?? null}
        stripeAccountId={data?.stripeAccountId ?? null}
        textosLegales={data?.textosLegales ?? null}
        onCerrar={() => setComprando(null)}
        onComprado={() => {
          // El servidor ya ha confirmado el bono (la hoja no llega aquí antes):
          // el catálogo cacheado ya no vale. `?compra=ok&plan=` hace que Bonos
          // vuelva a comprobarlo al cargar, en vez de fiarse de esta pantalla.
          invalidarCatalogo(estudio.slug);
          const planId = comprando?.id;
          setComprando(null);
          router.push(planId ? `${href('/bonos')}?compra=ok&plan=${encodeURIComponent(planId)}` : href('/bonos'));
        }}
        onSesionCaducada={() => router.push(href('/acceso/login'))}
        onSegundoPaso={() => router.push(`${href('/acceso/dos-pasos')}?next=${encodeURIComponent(href('/bonos'))}`)}
        enlaceEstudio={href('/mensajes')}
        // Comprado PARA una clase y solo si lo que compra la cubre: tras confirmarlo el servidor, volver a reservarla.
        paraClase={claseDestino && comprando && claseDestino.planIds.has(comprando.id) ? {
          nombre: claseDestino.nombre,
          onReservar: () => {
            invalidarCatalogo(estudio.slug);
            // `auto`: la ficha la reserva sola con el bono recién comprado (la reserva de siempre; decide el servidor).
            router.push(`${href(`/reservar/${encodeURIComponent(claseDestino.id)}`)}?reservar=auto`);
          },
        } : undefined}
      />
    </StudentShell>
  );
}

/**
 * Una tarjeta que se lee sin hacer cuentas (P09): el nombre entero, el precio en
 * grande y por clase, cuánto ahorras si es verdad, hasta QUÉ DÍA vale si lo
 * compras hoy, para qué clases sirve y el importe en el botón.
 *
 * Solo presentación: cada línea sale de `lib/student/tienda.ts`, con el mismo
 * cálculo que hace el servidor al cobrar, y la que no se sabe no se escribe.
 */
function TarjetaProducto({ p, nombresTipo, planesTarifa, ahora, delay, onComprar, onDetalle }: {
  p: ProductoTienda;
  // Hacen falta para poder nombrar los topes por actividad («2 de Máquina y 1
  // de Gyrotonic por semana») y para qué clases sirve: sin ellos no se escriben.
  nombresTipo: ReadonlyMap<string, string>;
  planesTarifa: readonly PlanTarifa[];
  ahora: Date;
  delay: number; onComprar: () => void; onDetalle: () => void;
}) {
  const resumen = resumenProducto(p, nombresTipo);
  const porClase = precioPorSesion(p.precio, p.familia === 'suscripcion' ? null : p.sesiones);
  const ahorro = ahorroFrenteASuelta(p, planesTarifa);
  const vigencia = vigenciaDeCompra(p, ahora);
  const renovacion = renovacionDeCuota(p);
  const para = paraQueClases(p, nombresTipo);
  const boton = textoBotonCompra(p);
  const nueva = useCapaNueva();
  if (nueva) {
    return (
      <article className="card tarjeta-bono">
        <h3><button type="button" className="tarjeta-bono__ficha" onClick={onDetalle} aria-haspopup="dialog">{p.nombre}</button></h3>
        <div className="tarjeta-bono__datos">
          <span>{resumen}{porClase !== null && <small data-testid="precio-por-clase">{precioEnEuros(porClase)}/clase{ahorro !== null && <span data-testid="ahorro">{` · ahorras un ${ahorro} %`}</span>}</small>}</span>
          <span className="tarjeta-bono__cuando">
            {vigencia && <span data-testid="vigencia">{vigencia}</span>}
            {renovacion && <span data-testid="renovacion">{renovacion}</span>}
            {para && <span data-testid="cobertura">{para}</span>}
          </span>
        </div>
        {boton ? <Button full className="boton-comprar" onClick={onComprar}>{boton.replace(' · ', ' por ')}</Button> : <p data-testid="precio" className="t-num">{precioDeTienda(p)}</p>}
      </article>
    );
  }
  return (
    <article className="card a-up" style={{ padding: '15px 16px', animationDelay: `${delay}ms` }}>
      {/* La foto solo si la hay, y sin reservarle hueco cuando no: hoy NINGÚN
          producto de producción tiene imagen, así que un marco vacío sería lo
          que vería todo el mundo. Mismo criterio que el catálogo del TPV. */}
      {p.imagenUrl && (
        <Foto
          src={p.imagenUrl}
          ancho={540}
          alto={132}
          sizes="(min-width:1024px) 500px, 100vw"
          style={{ width: '100%', height: 132, objectFit: 'cover', borderRadius: 'var(--radius-md)', marginBottom: 10, display: 'block' }}
        />
      )}
      {/* El nombre ENTERO, en su propia línea: compartiendo fila con el precio,
          un «Bono 10 clases mañana y tarde» se partía en tres renglones. */}
      <h3 className="t-title" style={{ overflowWrap: 'anywhere' }}>{p.nombre}</h3>
      {resumen && <p className="t-meta" style={{ margin: '3px 0 0' }}>{resumen}</p>}

      <p style={{ display: 'flex', alignItems: 'baseline', flexWrap: 'wrap', columnGap: 8, rowGap: 2, margin: '8px 0 0' }}>
        <span data-testid="precio" className="t-num" style={{ fontSize: 'calc(var(--t-h1) * var(--heading-scale))', fontFamily: 'var(--font-heading)', fontWeight: 'var(--heading-weight)', letterSpacing: '-.02em', lineHeight: 1.1 }}>
          {precioDeTienda(p)}
        </span>
        {/* El número que de verdad decide: el mismo precio, escrito por clase.
            `precioPorSesion` devuelve `null` en lo que no se divide (una cuota,
            una suelta) y entonces no se escribe nada. El ahorro va en su propio
            trozo y sin caja de color: es un dato, no un reclamo. */}
        {porClase !== null && (
          <span className="t-meta t-num">
            <span data-testid="precio-por-clase">{precioEnEuros(porClase)}/clase</span>
            {ahorro !== null && <span data-testid="ahorro">{` · ahorras un ${ahorro} %`}</span>}
          </span>
        )}
      </p>

      {vigencia && <p data-testid="vigencia" className="t-small" style={{ marginTop: 6 }}>{vigencia}</p>}
      {renovacion && <p data-testid="renovacion" className="t-small" style={{ marginTop: 6 }}>{renovacion}</p>}
      {/* Para qué clases sirve, ANTES de pagar: un bono acotado a un tipo de
          clase se rechaza al reservar cualquier otro. */}
      {para && <p data-testid="cobertura" className="t-meta" style={{ marginTop: 3 }}>{para}</p>}
      {p.descripcion && (
        <p style={{ margin: '7px 0 0', fontSize: 'var(--t-small)', lineHeight: 1.5, color: 'var(--muted-foreground)' }}>{p.descripcion}</p>
      )}

      {/* Sin botón en lo físico: se compra en el estudio. Un «Comprar» que
          abriera un cobro sería mentira, y uno que no hiciera nada, peor. */}
      {/* Botón PRINCIPAL: es la acción de la tarjeta, y con contorno pesaba menos que el precio y que el texto. Alto
          medio y sin la sombra de la llamada a la acción de la pantalla: con varias tarjetas seguidas, cinco sombras
          grandes se leerían como cinco pantallas distintas. */}
      {boton && (
        <Button variant="primary" className="boton-comprar" full onClick={onComprar} style={{ marginTop: 'var(--s-3)', height: 'var(--h-control-md)', boxShadow: 'none' }}>
          {boton}
        </Button>
      )}
    </article>
  );
}

export default function ComprarPage() {
  // `useSearchParams` exige un límite de Suspense en el App Router.
  return (
    <Suspense fallback={null}>
      <Comprar />
    </Suspense>
  );
}

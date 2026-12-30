import { ArrowLeftIcon } from "lucide-react"
import Link from "next/link"
import * as React from "react"

import { AyudaDePantalla } from "@/components/ayuda/AyudaDePantalla"
import { BotonTutorial } from "@/components/tutorial/boton-tutorial"
import { BotonAmpliar } from "@/components/layout/boton-ampliar"
import { AtrasDeLaCabecera, TituloDeLaCabecera } from "@/components/layout/cabecera-movil"
import { IconoSeccion } from "@/components/dashboard/icono-seccion"
import { cn } from "@/lib/utils"

// Cabecera única para todas las pantallas del dashboard.
//
// Antes cada página se inventaba la suya: cinco tamaños distintos de <h1>
// (text-[26px], text-2xl, text-xl, text-[22px], text-[15px]), tres pesos
// tipográficos, subtítulo unas veces sí y otras no, y el botón primario en un
// sitio distinto en cada sitio. Eso es lo que impide que aprender una pantalla
// sirva para entender las demás.
//
// Un solo <h1> por página, siempre igual, y las acciones siempre arriba a la
// derecha (debajo del título en móvil).
function PageHeader({
  title,
  description,
  actions,
  back,
  badge,
  tutorialAbreSolo = true,
  cuentas,
  className,
  ...props
}: React.ComponentProps<"header"> & {
  title: React.ReactNode
  /** Una frase: qué se hace aquí. Es la ayuda más barata de toda la app. */
  description?: React.ReactNode
  /** Acción primaria de la pantalla. Como mucho dos; el resto, en un menú. */
  actions?: React.ReactNode
  /**
   * Flecha de volver, para pantallas que son un paso dentro de un flujo (los
   * importadores). `label` es el nombre accesible: "Volver a Clientes", no
   * "Volver" a secas, que no dice adónde.
   */
  back?: { href: string; label: string }
  /** Contador o estado junto al título: "12 vídeos", nº de no leídos. */
  badge?: React.ReactNode
  /** `false`: su tutorial no se abre solo (la pantalla aún no tiene lo que enseña). Ver `BotonTutorial`. */
  tutorialAbreSolo?: boolean
  /** Cuántas hay pendientes en cada vista (por su dirección en `lib/nav-submenus.ts`), para el menú del título en el teléfono. */
  cuentas?: Readonly<Record<string, number>>
}) {
  return (
    <header
      data-slot="page-header"
      // `sm:flex-wrap` es lo que de verdad protege al título. Sin él, la
      // barra de acciones (`shrink-0`) se queda con su ancho natural y la
      // columna del título —que sí puede encogerse, `min-w-0`— se come todo el
      // recorte: medido en el Calendario a 1280 px, la barra ocupaba 904 de
      // 974 px y el título quedaba en 10 px de ancho, una tira vertical de una
      // letra por línea. Con el envoltorio, la barra entera baja a su propia
      // línea antes que aplastarlo.
      className={cn(
        "flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-start sm:justify-between",
        className
      )}
      {...props}
    >
      {/* `sm:basis-64` + `sm:grow` es la otra mitad: un elemento flexible con
          base 0 nunca fuerza el salto de línea (siempre "cabe"), así que sin
          una base real la barra de acciones se colocaría a su lado y lo
          aplastaría. Con 16rem de base, en cuanto título y acciones no caben
          juntos, la barra salta de línea; y `grow` mantiene lo de siempre
          cuando sí caben.
          ⚠️ LAS DOS VAN CON `sm:`, Y NO ES COSMÉTICA. Debajo de `sm` la
          cabecera es `flex-col`, y ahí `flex-basis` mide el eje VERTICAL: sin
          el prefijo, `basis-64` le daba 16rem de ALTO a la columna del título
          y abría un hueco en blanco de 256 px entre el título y el contenido
          en TODAS las pantallas del panel en móvil. La regresión que esto
          arregla la introduje yo con la versión sin prefijo. */}
      <div className="flex min-w-0 sm:grow sm:basis-64 items-start gap-3">
        {back && (
          <Link
            href={back.href}
            aria-label={back.label}
            data-slot="page-header-back"
            className="zona-tactil mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <ArrowLeftIcon className="size-4" aria-hidden="true" />
          </Link>
        )}
        {!back && <AtrasDeLaCabecera />}
        {/* El icono de color de la sección (panel nuevo): solo en la pantalla
            principal de cada sección; con el interruptor apagado no pinta nada. */}
        {!back && <span data-slot="page-header-icono" className="mt-0.5 hidden sm:block sm:empty:hidden"><IconoSeccion /></span>}
        <div className="flex min-w-0 flex-col gap-1">
          {/* `tactil:gap-3`: con el dedo, el ⓘ (20 px) crece 12 px a cada lado hasta
              los 44 de su zona táctil; con 8 de hueco se metía 4 px en la del
              «Cómo funciona» de al lado. Con 12, se tocan sin pisarse. */}
          <div className="flex flex-wrap items-center gap-2 tactil:gap-3">
            <h1
              data-slot="page-header-title"
              // text-foreground explícito, no heredado: `body` vive FUERA del
              // contenedor `.dark` (la clase se aplica al panel, nunca a <html>,
              // para no teñir la app de socias), así que hereda el #1A1A1A del
              // modo claro. En oscuro el título de CADA página quedaba negro
              // sobre negro. Preexistente, se ve al revisar contraste.
              className="text-2xl leading-tight font-bold text-balance text-foreground"
            >
              <TituloDeLaCabecera cuentas={cuentas}>{title}</TituloDeLaCabecera>
            </h1>
            {/* El (i) de "qué es esta pantalla". No lleva prop: se resuelve por
                la ruta contra lib/ayuda/pantallas.ts, así que una pantalla
                nueva no puede olvidarse de ponerlo —solo de escribir su ficha,
                que es lo que de verdad cuesta— y las subpantallas de un flujo
                (los importadores) no lo pintan porque no tienen ficha. */}
            <AyudaDePantalla />
            {/* El «?» del tutorial de la pantalla (P1.1): como el ⓘ, por la ruta. */}
            <BotonTutorial abrirSolo={tutorialAbreSolo} />
            {badge}
            {/* «Ampliar a toda la pantalla»: como el ⓘ, se resuelve por la ruta
                (lib/panel/ampliar.ts, PANTALLAS_AMPLIABLES) y no por prop. */}
            <BotonAmpliar />
          </div>
          {description && (
            <p
              data-slot="page-header-description"
              // `text-pretty`, no `text-balance`: balance reparte las palabras
              // en líneas de ancho parecido, y cuando la columna se estrecha
              // (móvil, o una barra de acciones ancha al lado) degenera en una
              // palabra por línea — medido en el Calendario a 757 px: «7 / – /
              // 13 / de / septiembre / de / 2026», siete líneas. `balance` está
              // pensado para titulares cortos, no para un párrafo.
              className="text-sm text-muted-foreground text-pretty"
            >
              {description}
            </p>
          )}
        </div>
      </div>
      {actions && (
        <div
          data-slot="page-header-actions"
          // `flex-wrap` propio para que los siete controles del Calendario se
          // repartan en dos filas cuando la barra ya ha bajado de línea.
          //
          // `justify-end` solo desde `sm`: en móvil la cabecera es una columna
          // y la barra ocupa el ancho entero, así que alinear a la derecha
          // dejaba los botones desparejados respecto al título —una escalera
          // ragged pegada al borde derecho, que es como se veían Cobros y
          // Clientas en un teléfono—. Alineados a la izquierda caen a plomo
          // con el <h1>.
          //
          // `max-w-full`: con `shrink-0` la barra mide su ancho natural aunque
          // no quepa en la cabecera, y entonces su `flex-wrap` nunca reparte
          // nada — se sale por la derecha y la tarjeta del Calendario (con
          // `overflow-hidden`) la recorta. Medido en producción a 1360 px: la
          // barra ocupaba 1136 de 991 px y «Clase recurrente» quedaba entero
          // fuera de la vista. Con el tope, baja a una segunda fila.
          className="flex max-w-full shrink-0 flex-wrap items-center sm:justify-end gap-2"
        >
          {actions}
        </div>
      )}
    </header>
  )
}

export { PageHeader }

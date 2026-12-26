'use client';

// ─────────────────────────────────────────────────────────────────────────────
// «Tu primera clase» con la piel nueva: la continuación del alta, por encima del
// Calendario y con el mismo marco. Seis preguntas, una por pantalla, y «¡Listo!».
// Aquí se decide por dónde se va y qué enseña la app de al lado; lo que vale y lo
// que se publica está en ../use-primera-clase.ts.
//
//   Clase · Cuándo · Dónde · Precio (y cómo te pagan) · Publicar   la línea
//   ¡Listo!                                                        con su app de verdad
// ─────────────────────────────────────────────────────────────────────────────

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { useAppLista } from '@/components/onboarding/use-app-lista';
import type { Studio } from '@/lib/types';
import { fetchThemePublicado } from '@/lib/api-client';
import { ORDEN_CAMPOS, leerPrecio, euros, lineaDeVenta, nombreTarifa, clasesDelBono, type CampoPrimeraClase } from '@/lib/alta/primera-clase';
import { aHoraCorta, diasDe, horarioGuardado } from '@/lib/alta/tu-estudio';
import { PALETAS_CON_DE_SERIE } from '@/lib/apariencia/paletas';
import { AppEnVivo } from '../app-en-vivo';
import { usePrimeraClase, type Campo, type PrimeraClasePublicada } from '../use-primera-clase';
import { EscenaAlta, esSuColor, type VistaEscena } from './escena-alta';
import { MarcoAlta } from './marco-alta';
import { PantallaLista } from './pantalla-lista';
import {
  PreguntaClase, PreguntaCobro, PreguntaCuando, PreguntaDonde, PreguntaPrecio, PreguntaPublicar, type PropsPregunta,
} from './pantallas-primera-clase';
import { Confeti } from './piezas-alta';
import { usePaso } from './use-paso';

const PASOS = ['Clase', 'Cuándo', 'Dónde', 'Precio', 'Publicar'] as const;

const PREGUNTAS = ['clase', 'cuando', 'donde', 'precio', 'cobro', 'publicar'] as const;
type Pregunta = (typeof PREGUNTAS)[number];

const PINTA: Record<Pregunta, (p: PropsPregunta) => React.ReactNode> = {
  clase: PreguntaClase, cuando: PreguntaCuando, donde: PreguntaDonde, precio: PreguntaPrecio, cobro: PreguntaCobro, publicar: PreguntaPublicar,
};
const INDICE: Record<Pregunta, number> = { clase: 0, cuando: 1, donde: 2, precio: 3, cobro: 3, publicar: 4 };
/** Lo que enseña la app de al lado: el calendario al elegir el día, y la ficha de la clase cuando se habla de dinero. */
const VISTA: Record<Pregunta, VistaEscena> = { clase: 'inicio', cuando: 'semana', donde: 'clases', precio: 'ficha', cobro: 'ficha', publicar: 'ficha' };
/** En qué pantalla se contesta cada campo: al corregir uno, se vuelve a la suya. */
const PANTALLA_DE: Record<Campo, Pregunta> = {
  nombre: 'clase', fecha: 'cuando', hora: 'cuando', otraPersona: 'donde', nombrePropio: 'donde', sala: 'donde', plazas: 'donde',
  precio: 'precio', bonoClases: 'precio',
};
const EN_ORDEN: readonly Campo[] = ['nombrePropio', ...ORDEN_CAMPOS];

/** El teléfono de «¡Listo!», del tamaño del dibujado. */
const ESCALA_APP = 0.68;

export function PrimeraClaseFoco({ studio, onCerrar, onPublicada, onTerminar }: {
  studio: Studio;
  onCerrar: () => void;
  /** Recién publicada, todavía con esta pantalla delante: el Calendario vuelve a leer sus clases. */
  onPublicada: () => void;
  /** «Ir a mi panel», desde «¡Listo!». */
  onTerminar: () => void;
}) {
  const base = useId();
  const id = useCallback((c: string) => `${base}-${c}`, [base]);
  const { paso, pasar } = usePaso({ fase: 'entra', dir: 1, vuelta: 1 });
  const [pregunta, setPregunta] = useState<Pregunta>('clase');
  const [recibida, setRecibida] = useState<PrimeraClasePublicada | null>(null);
  const [lista, setLista] = useState(false);
  const [color, setColor] = useState<string | null>(null);

  // `saliendo` desde que el servidor dice que sí: mientras la pantalla se va, no se publica otra vez.
  const clase = usePrimeraClase({
    studio, saliendo: recibida !== null,
    onPublicada: r => {
      setRecibida(r);
      onPublicada();
      if (studio.slug) pasar(1, () => setLista(true)); else onTerminar();
    },
  });
  const { form } = clase;

  // Su color publicado, como lo lleva su app. Sin red, el de serie.
  useEffect(() => {
    let vivo = true;
    fetchThemePublicado().then(t => { if (vivo) setColor(t.primary ?? null); }).catch(() => { /* el de serie */ });
    return () => { vivo = false; };
  }, []);

  // El campo que hay que corregir, si está en otra pantalla: el foco va a él cuando la suya ya ha llegado (y
  // después de que el paso lo ponga en el título, use-paso.ts).
  const pendiente = useRef<Campo | null>(null);
  useEffect(() => {
    const c = pendiente.current;
    if (!c) return;
    pendiente.current = null;
    const t = setTimeout(() => document.getElementById(id(c))?.focus(), 60);
    return () => clearTimeout(t);
  }, [paso.vuelta, id]);

  const irA = (p: Pregunta) => pasar(PREGUNTAS.indexOf(p) < PREGUNTAS.indexOf(pregunta) ? -1 : 1, () => setPregunta(p));
  function corregir(c: Campo) {
    if (!PANTALLA_DE[c]) return;
    clase.tocar(c);
    if (PANTALLA_DE[c] === pregunta) { document.getElementById(id(c))?.focus(); return; }
    pendiente.current = c;
    irA(PANTALLA_DE[c]);
  }
  /** Gratis, no hay nada que cobrar: esa pantalla no sale, ni a la ida ni a la vuelta. */
  const vecina = (n: 1 | -1) => {
    const i = PREGUNTAS.indexOf(pregunta) + n;
    return PREGUNTAS[PREGUNTAS[i] === 'cobro' && form.gratis ? i + n : i];
  };
  function seguir() {
    if (pregunta === 'publicar') { void clase.publicar(corregir); return; }
    const deAqui = EN_ORDEN.filter(c => PANTALLA_DE[c] === pregunta);
    const errores = clase.revisar();
    const mal = deAqui.filter(c => (c === 'nombrePropio' ? clase.errorNombrePropio : errores[c as CampoPrimeraClase]));
    if (mal.length) {
      for (const c of mal) clase.tocar(c);
      document.getElementById(id(mal[0]))?.focus();
      return;
    }
    irA(vecina(1));
  }

  // Escape cierra; a medio publicar, no: la clase se crearía igual y no se vería.
  const { enviando } = clase;
  const slug = studio.slug;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || enviando) return;
      if (recibida) onTerminar(); else onCerrar();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enviando, recibida, onCerrar, onTerminar]);

  const comunes = {
    screen: 'primera-clase', dialogo: 'Tu primera clase', paso, pasos: PASOS, etiquetaPasos: 'Pasos para crear tu primera clase',
    suColor: esSuColor(color) ? color : null,
    mensajeWhatsApp: `Hola, soy de ${studio.nombre || 'mi estudio'} y estoy creando mi primera clase en Tentare:`,
  };

  if (lista && recibida && slug) {
    return <Lista {...comunes} publicada={recibida} slug={slug} nombreEstudio={studio.nombre || 'tu estudio'} color={color} onTerminar={onTerminar} />;
  }

  const n = leerPrecio(form.precio);
  const conHorario = horarioGuardado(studio.horarioSemana);
  const Pantalla = PINTA[pregunta];
  return (
    <MarcoAlta
      {...comunes} pantalla={pregunta} indice={INDICE[pregunta]} parte={pregunta === 'cobro' ? 0.6 : 0.3}
      salida={{ label: 'Cerrar', largo: 'Cerrar sin crear la clase', disabled: clase.ocupado, onClick: onCerrar }}
      escena={
        <EscenaAlta
          vista={VISTA[pregunta]} vuelta={paso.vuelta}
          datos={{
            nombre: studio.nombre ?? '', logoUrl: studio.logoUrl, color, ciudad: studio.ciudad ?? undefined,
            dias: conHorario ? diasDe(studio.horarioSemana) : undefined,
            franja: conHorario ? { apertura: aHoraCorta(studio.horaApertura), cierre: aHoraCorta(studio.horaCierre) } : null,
            clase: {
              tipo: form.tipo, nombre: form.nombre, fecha: form.fecha, hora: form.hora, duracion: form.duracion, semanal: form.semanal,
              quien: clase.quien, sala: form.sala, plazas: form.plazas,
              tarifa: form.gratis ? 'Gratis' : nombreTarifa(form.venta, clasesDelBono(form.bonoClases)),
              precio: form.gratis ? null : n && n > 0 ? euros(n) : '— €',
              pago: lineaDeVenta(form).pago,
            },
          }}
        />
      }
    >
      <Pantalla clase={clase} paso={paso} id={id} onAtras={() => irA(vecina(-1))} onSeguir={seguir} />
    </MarcoAlta>
  );
}

/** «¡Listo!»: el mismo marco, con la línea en verde y la app de verdad en el sitio del dibujo. */
function Lista({ publicada, slug, nombreEstudio, color, onTerminar, ...marco }: Pick<
  React.ComponentProps<typeof MarcoAlta>, 'screen' | 'dialogo' | 'paso' | 'pasos' | 'etiquetaPasos' | 'suColor' | 'mensajeWhatsApp'
> & { publicada: PrimeraClasePublicada; slug: string; nombreEstudio: string; color: string | null; onTerminar: () => void }) {
  const app = useAppLista({ slug, nombreEstudio, veredicto: publicada.veredicto });
  return (
    <MarcoAlta
      {...marco} pantalla="lista" indice={PASOS.length} escenaViva
      fiesta={app.comprobado ? <Confeti color={color ?? PALETAS_CON_DE_SERIE[0].color} /> : null}
      escena={
        <AppEnVivo
          slug={slug} css="" recarga={0} escala={ESCALA_APP}
          pie={{ cargando: 'Cargando tu app…', cargada: 'Es tu app real, no un ejemplo. Tócala: aquí no se reserva nada.' }}
        />
      }
    >
      <PantallaLista
        paso={marco.paso} app={app} slug={slug} nombreEstudio={nombreEstudio} nombreClase={publicada.clase.nombre}
        correoEnviado={publicada.correo} onSeguir={onTerminar}
      />
    </MarcoAlta>
  );
}

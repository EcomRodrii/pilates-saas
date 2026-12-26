'use client';

// ─────────────────────────────────────────────────────────────────────────────
// La bienvenida del alta con la piel nueva: la continuación de /crear-estudio en el
// panel, con el mismo marco. Aquí se decide por dónde se va y qué enseña la app de
// al lado; lo que guarda cada paso está en ../logica-pasos.ts y cómo se ve, en
// pantallas-bienvenida.tsx.
//
//   Estudio · Horario · Clientes · Marca   los cinco pasos (con la cuenta), ya medidos
//   Felicidades                            con lo que ha quedado hecho de verdad
//   Primeros pasos · Tu sala               y de ahí, a la primera clase en el Calendario
//
// Todos los pasos están montados a la vez: lo escrito no se pierde al volver atrás y
// la app se va llenando con todos.
// ─────────────────────────────────────────────────────────────────────────────

import { useState } from 'react';
import { useStudio } from '@/lib/studio-context';
import type { ResultadoEscritura } from '@/lib/errores';
import type { Studio } from '@/lib/types';
import {
  ENTRADA_PRIMERA_CLASE, PANTALLAS_FOCO, PROGRAMAS, anteriorPantalla, deSuPrograma, primerosPasosConLoSuyo, siguientePantalla, viaRecomendada,
  type PantallaAlta, type Via,
} from '@/lib/alta/bienvenida-nueva';
import { fraseHorario } from '@/lib/alta/tu-estudio';
import { guardarVia } from '@/lib/alta/via-clientes';
import { PALETAS_CON_DE_SERIE } from '@/lib/apariencia/paletas';
import { colorPorIndice } from '@/lib/onboarding/plan-configuracion';
import { useAyuda, useCuando, useDonde, useImportar, useMarca } from '../logica-pasos';
import { useRecorrido } from '../use-recorrido';
import { EscenaAlta, type VistaEscena } from './escena-alta';
import { MarcoAlta, PASOS_DEL_ALTA } from './marco-alta';
import {
  PantallaClientes, PantallaEstudio, PantallaFelicidades, PantallaHorario, PantallaMarca, PantallaPrimerosPasos, PantallaSala, SALAS_MAX,
  type FilaSala,
} from './pantallas-bienvenida';
import { Confeti, ErrorAlta } from './piezas-alta';
import { conMenosMovimiento, usePaso, type Sentido } from './use-paso';

/** En qué paso de la línea va cada pantalla; a partir de las felicidades, terminada. */
const INDICE: Partial<Record<PantallaAlta, number>> = { estudio: 1, horario: 2, importar: 3, marca: 4 };
const VISTA: Partial<Record<PantallaAlta, VistaEscena>> = { estudio: 'lugar', horario: 'semana', importar: 'clases' };

/** «Terminar»: cuánto se ve la app entera antes (móvil) o a la vez (escritorio) que las felicidades. */
const BAJA_MS = 1250;
const LUCE_MS = 1900;

export function BienvenidaFoco({ studio }: { studio: Studio }) {
  const { salas: salasDelEstudio, addSala, updateSala } = useStudio();
  const { pantalla, irA: ponerPantalla, sedes, setSedes, saliendo, errorSalir, sellarYSalir } = useRecorrido(studio, PANTALLAS_FOCO);
  // Llega de «… ya existe»: la primera ya entra como un paso más.
  const { paso, pasar, luego } = usePaso({ fase: 'entra', dir: 1, vuelta: 1 });
  const [desvela, setDesvela] = useState<'' | 'baja' | 'luce'>('');

  const donde = useDonde({ studio, sedes, direccionOpcional: true, boton: 'Seguir' });
  const cuando = useCuando({ studio, boton: 'Seguir' });
  const clientes = useImportar({ studio, programaDeEntrada: null });
  const marca = useMarca({ studio, boton: 'Terminar' });
  const ayuda = useAyuda({ studio });
  const [via, setVia] = useState<Via | null>(null);

  const [salas, setSalas] = useState<FilaSala[]>(() => (salasDelEstudio.length
    ? salasDelEstudio.slice(0, SALAS_MAX).map((s, i) => ({ clave: i, id: s.id, nombre: s.nombre, plazas: s.capacidad }))
    : [{ clave: 0, nombre: 'Sala 1', plazas: 8 }]));
  const [guardandoSala, setGuardandoSala] = useState(false);
  const [errorSala, setErrorSala] = useState<{ clave?: number; texto: string } | null>(null);

  const irA = (dir: Sentido, p: PantallaAlta | null) => { if (p) pasar(dir, () => ponerPantalla(p)); };
  const seguir = () => irA(1, siguientePantalla(pantalla, PANTALLAS_FOCO));
  // De los primeros pasos se vuelve a la marca: a las felicidades no se vuelve.
  const atras = () => irA(-1, pantalla === 'pasos' ? 'marca' : anteriorPantalla(pantalla, PANTALLAS_FOCO));

  // El final: la app del estudio, entera y con su color, y encima las felicidades.
  function terminar() {
    if (desvela) return;
    if (conMenosMovimiento()) { irA(1, 'felicidades'); return; }
    if (window.innerWidth >= 900) {
      setDesvela('luce');
      irA(1, 'felicidades');
      luego(LUCE_MS, () => setDesvela(''));
      return;
    }
    setDesvela('baja');
    luego(BAJA_MS, () => pasar(1, () => { setDesvela(''); ponerPantalla('felicidades'); }));
  }

  // Las salas y, después, al Calendario con la primera clase abierta. Cada una se crea una
  // vez: si falla la segunda, al reintentar la primera ya tiene su `id` y no se repite.
  async function crearSalas() {
    const filas = salas.map((s, i) => ({ ...s, nombre: s.nombre.replace(/\s+/g, ' ').trim() || `Sala ${i + 1}` }));
    const repetida = filas.find((s, i) => filas.findIndex(x => x.nombre.toLowerCase() === s.nombre.toLowerCase()) < i);
    if (repetida) { setErrorSala({ clave: repetida.clave, texto: 'Ya tienes una sala con ese nombre. Ponle otro.' }); return; }
    setErrorSala(null);
    setGuardandoSala(true);
    try {
      for (const [i, s] of filas.entries()) {
        const guardada = s.id ? salasDelEstudio.find(x => x.id === s.id) : undefined;
        if (guardada && guardada.nombre === s.nombre && guardada.capacidad === s.plazas) continue;
        const res: ResultadoEscritura & { id?: string } = s.id
          ? await updateSala(s.id, { nombre: s.nombre, capacidad: s.plazas })
          : await addSala({ nombre: s.nombre, capacidad: s.plazas, color: colorPorIndice(i) });
        if (!res.ok) { setErrorSala({ texto: `No hemos podido crear «${s.nombre}». ${res.error}` }); return; }
        const id = s.id ?? res.id;
        setSalas(x => x.map(y => (y.clave === s.clave ? { ...y, nombre: s.nombre, id } : y)));
      }
      await sellarYSalir(ENTRADA_PRIMERA_CLASE, 'terminada');
    } catch {
      setErrorSala({ texto: 'No hemos podido crear tu sala. Revisa la conexión y vuelve a intentarlo.' });
    } finally {
      setGuardandoSala(false);
    }
  }

  const indice = INDICE[pantalla] ?? PASOS_DEL_ALTA.length;
  const color = marca.valido ? marca.color : marca.publicado?.primary ?? null;
  const conSuColor = (c: string | null | undefined) => !!c && c.toLowerCase() !== PALETAS_CON_DE_SERIE[0].color.toLowerCase();
  const { nombre: quien, direccion, codigoPostal, ciudad } = donde.datos;
  const parte = {
    estudio: quien.trim() ? 0.6 + [direccion, ciudad].filter(x => x.trim()).length * 0.15 : 0.1,
    horario: 0.5, importar: clientes.origen ? 0.7 : 0.1, marca: studio.logoUrl ? 0.8 : 0.4,
  }[pantalla as 'estudio' | 'horario' | 'importar' | 'marca'] ?? 0;
  const horario = fraseHorario(cuando.dias, cuando.franja);
  const traeAlgo = !!clientes.origen && clientes.origen !== 'cero';
  const comunes = { paso, saliendo };

  // Solo lo que ha quedado guardado: ni el color elegido y no publicado, ni una dirección a medias.
  const logros = [
    ...(studio.slug ? [`Tu app, en tentare.app/portal/${studio.slug}`] : []),
    ...(horario ? [horario.replace(/\.$/, '')] : []),
    ...(studio.direccion?.trim() ? ['Tu dirección y cómo llegar'] : []),
    ...(traeAlgo && studio.onbSoftwareAnterior ? [`Tus clientes${deSuPrograma(clientes.origen, clientes.programa)}, preparados para traer`] : []),
    ...(studio.logoUrl ? [conSuColor(marca.publicado?.primary) ? 'Tu logo y tu color' : 'Tu logo'] : conSuColor(marca.publicado?.primary) ? ['Tu color'] : []),
  ];

  return (
    <MarcoAlta
      screen="bienvenida-nueva" pantalla={pantalla} paso={paso} indice={indice} parte={parte} desvela={desvela}
      suColor={indice >= 4 && conSuColor(color) ? color : null}
      mensajeWhatsApp={`Hola, soy de ${studio.nombre || 'mi estudio'} y estoy poniendo en marcha Tentare:`}
      salida={{ label: 'Ir a mi panel', disabled: saliendo, onClick: () => void sellarYSalir('/dashboard', indice >= PASOS_DEL_ALTA.length ? 'omitida' : 'panel') }}
      fiesta={pantalla === 'felicidades' ? <Confeti color={color ?? PALETAS_CON_DE_SERIE[0].color} /> : null}
      escena={
        <EscenaAlta
          vista={VISTA[pantalla] ?? 'inicio'} vuelta={paso.vuelta}
          datos={{
            nombre: marca.nombre, logoUrl: studio.logoUrl, color, ciudad, direccion, codigoPostal,
            dias: cuando.dias, franja: cuando.franja, resumen: horario ?? undefined, sala: salas[0].nombre, plazas: salas[0].plazas,
          }}
        />
      }
    >
      <ErrorAlta>{errorSalir}</ErrorAlta>
      {pantalla === 'estudio' && <PantallaEstudio {...comunes} donde={donde} sedes={sedes} onSedes={setSedes} onSeguir={seguir} />}
      {pantalla === 'horario' && <PantallaHorario {...comunes} cuando={cuando} onAtras={atras} onSeguir={seguir} />}
      {pantalla === 'importar' && (
        <PantallaClientes
          {...comunes} clientes={clientes} via={via} onVia={setVia} onAtras={atras}
          onSeguir={() => { const suya = via ?? viaRecomendada(clientes.origen); if (suya) guardarVia(studio.id, suya); seguir(); }}
        />
      )}
      {pantalla === 'marca' && <PantallaMarca {...comunes} marca={marca} logoUrl={studio.logoUrl} onAtras={atras} onTerminar={terminar} />}
      {pantalla === 'felicidades' && <PantallaFelicidades {...comunes} nombre={quien} estudio={studio.nombre || 'Tu estudio'} logros={logros} onSeguir={seguir} />}
      {pantalla === 'pasos' && (
        <PantallaPrimerosPasos
          {...comunes} ayuda={ayuda} onAtras={atras} onSeguir={seguir}
          pasos={primerosPasosConLoSuyo({ origen: clientes.origen, programa: clientes.programa ?? PROGRAMAS[0].valor, sinDireccion: !studio.direccion?.trim() })}
        />
      )}
      {pantalla === 'sala' && (
        <PantallaSala
          {...comunes} salas={salas} onSalas={f => { setErrorSala(null); setSalas(f); }} guardando={guardandoSala} error={errorSala}
          onAtras={atras} onSeguir={() => void crearSalas()}
        />
      )}
    </MarcoAlta>
  );
}

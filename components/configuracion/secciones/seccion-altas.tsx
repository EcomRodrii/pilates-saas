'use client';

import { FileSignature, HeartPulse, ListChecks, ListPlus, PenLine, ShieldCheck, ShoppingBag, Sparkles, Tag } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { hayPenalizacionConfigurada } from '@/lib/configuracion/penalizacion-activa';
import {
  resumenCompraPublica, resumenContrato, resumenCuestionarioSalud, resumenDatosExtra,
} from '@/lib/configuracion/resumenes';
import type { TarjetaId } from '@/lib/configuracion/secciones';
import { FormContratoYPrivacidad } from '@/components/configuracion/tab-estudio-legal';
import { FormCompraPublica } from '@/components/configuracion/tarjeta-compra-publica';
import { FormFirmaAcuerdos } from '@/components/configuracion/tarjeta-firma-acuerdos';
import { TabCamposPersonalizados } from '@/components/configuracion/tab-campos-personalizados';
import { TabCuestionarioSalud } from '@/components/configuracion/tab-cuestionario-salud';
import { TabEtiquetas } from '@/components/configuracion/tab-etiquetas';
import { listaDeEtiquetas, resumenDeEtiquetas } from '@/lib/etiquetas/etiquetas';
import { CajonAjuste, useCajonAbierto } from '@/components/configuracion/shell/cajon-ajuste';
import { FilaAjuste, FilaExterna, FilaInterruptor, GrupoFilas } from '@/components/configuracion/shell/fila-ajuste';
import { FILAS_EXTERNAS } from '@/lib/configuracion/secciones';

// Alta de alumnas: lo que acepta y rellena una alumna nueva.
//
// Filas con su valor de hoy. El contrato y la compra desde tu enlace se cambian
// en su cajón, con su «Guardar»; la valoración inicial es un sí/no que se guarda
// al tocarlo.
//
// Los datos extra y el cuestionario de salud son catálogos, pero cortos —unas
// pocas preguntas de cuatro campos— y se tocan una vez: van en un cajón y no en
// una pantalla de herramienta (`?abrir=`), que es para lo que necesita el ancho
// entero (el constructor de widgets, la rejilla de tipos de clase). Cada
// pregunta se guarda con su propio botón, y cerrar con una a medias pregunta.

type CajonId = Extract<TarjetaId, 'contrato-y-privacidad' | 'compra-desde-tu-enlace' | 'firma-de-acuerdos' | 'datos-extra-de-la-ficha' | 'cuestionario-de-salud' | 'etiquetas'>;
const CAJONES = ['contrato-y-privacidad', 'compra-desde-tu-enlace', 'firma-de-acuerdos', 'datos-extra-de-la-ficha', 'cuestionario-de-salud', 'etiquetas'] as const satisfies readonly CajonId[];

export function SeccionAltas({ showToast }: { showToast: (m: string) => void }) {
  const {
    studio, dataLoaded, tiposClase, updateStudio, textosLegalesPropios,
    camposPersonalizados, camposPersonalizadosCargados, plantillasCuestionarioSalud, cuestionarioSaludCargado,
    etiquetas, etiquetasCargadas, socios,
  } = useStudio();
  const { cajon, abrir, cerrar } = useCajonAbierto(CAJONES);

  function guardado(texto: string) {
    cerrar();
    showToast(texto);
  }

  const cargado = dataLoaded ? studio : null;
  const contrato = resumenContrato({
    propios: cargado ? textosLegalesPropios : null,
    hayPenalizacion: hayPenalizacionConfigurada(studio, tiposClase),
  });

  // ⚠️ Se comprueba el resultado antes de decir nada: aquí se decide si a las
  // alumnas se les pregunta o no por sus lesiones.
  async function cambiarValoracion(v: boolean): Promise<string | null> {
    const res = await updateStudio({ valoracionInicialActiva: v });
    if (!res.ok) return res.error;
    showToast(v ? 'La valoración inicial ya está activa' : 'Valoración inicial desactivada');
    return null;
  }

  // Lo mismo: aquí se decide si a TODAS sus alumnas se les para la app hasta
  // contestar. Sin preguntas activas no hay nada que pedir, y se dice.
  async function cambiarPreguntasEnApp(v: boolean): Promise<string | null> {
    const res = await updateStudio({ preguntasAltaActivas: v });
    if (!res.ok) return res.error;
    const hayPreguntas = camposPersonalizados.some(c => c.activo);
    showToast(!v ? 'Tus clientes ya no verán las preguntas en su app'
      : hayPreguntas ? 'Tus clientes contestarán tus preguntas en su app'
      : 'Activado. Añade alguna pregunta en «Datos extra de la ficha» para que les salga');
    return null;
  }

  const props = { showToast, onGuardado: guardado };

  return (
    <>
      {/* Qué se muestra y se acepta (contrato y privacidad) y qué exige firma (una vez o por reserva), juntos.
          Cada fila sigue abriendo SU formulario: agrupar la pantalla no mezcla textos, registros ni firmas. */}
      <GrupoFilas titulo="Documentos y consentimientos">
        <FilaAjuste id="contrato-y-privacidad" icono={FileSignature} valor={contrato.valor} estado={contrato.estado} onAbrir={abrir} />
        <FilaAjuste
          id="firma-de-acuerdos"
          icono={PenLine}
          valor={cargado ? (cargado.firmaAcuerdosActiva ? (cargado.firmaAcuerdosModo === 'cada_vez' ? 'Firma en cada reserva' : 'Firma una sola vez') : 'Sin firma') : null}
          onAbrir={abrir}
        />
      </GrupoFilas>

      {/* La comprobación «tengo 18 años o más» del alta no se activa aquí, sino en Protección de datos: sin este enlace
          quien busca cómo quitarla desde «Alta de clientes» no la encontraba. */}
      <GrupoFilas titulo="Menores de edad">
        <FilaExterna
          id="menores-de-edad"
          icono={ShieldCheck}
          titulo="Comprobación de edad y menores"
          valor={null}
          descripcion="Activa o desactiva la declaración «tengo 18 años o más» del alta y la autorización de madre, padre o tutor."
          href={FILAS_EXTERNAS['proteccion-datos'].href}
        />
      </GrupoFilas>

      <GrupoFilas titulo="Alta desde tu enlace">
        <FilaAjuste id="compra-desde-tu-enlace" icono={ShoppingBag} valor={cargado ? resumenCompraPublica(cargado.compraPublicaModo) : null} onAbrir={abrir} />
      </GrupoFilas>

      <GrupoFilas titulo="Lo que le preguntas">
        <FilaAjuste
          id="datos-extra-de-la-ficha"
          icono={ListPlus}
          valor={resumenDatosExtra(camposPersonalizadosCargados ? camposPersonalizados : null)}
          onAbrir={abrir}
        />
        <FilaInterruptor id="preguntas-en-su-app" icono={ListChecks} on={cargado ? cargado.preguntasAltaActivas : null} onCambiar={cambiarPreguntasEnApp} />
        <FilaInterruptor id="valoracion-inicial" icono={Sparkles} on={cargado ? cargado.valoracionInicialActiva : null} onCambiar={cambiarValoracion} />
        <FilaAjuste
          id="cuestionario-de-salud"
          icono={HeartPulse}
          valor={resumenCuestionarioSalud(cuestionarioSaludCargado ? plantillasCuestionarioSalud : null)}
          onAbrir={abrir}
        />
      </GrupoFilas>

      <GrupoFilas titulo="Cómo las organizas">
        <FilaAjuste
          id="etiquetas"
          icono={Tag}
          valor={resumenDeEtiquetas(etiquetasCargadas && dataLoaded ? listaDeEtiquetas(etiquetas, socios) : null)}
          onAbrir={abrir}
        />
      </GrupoFilas>

      <CajonAjuste id="contrato-y-privacidad" abierto={cajon === 'contrato-y-privacidad'} onCerrar={cerrar}>
        <FormContratoYPrivacidad {...props} />
      </CajonAjuste>
      <CajonAjuste id="compra-desde-tu-enlace" abierto={cajon === 'compra-desde-tu-enlace'} onCerrar={cerrar}>
        <FormCompraPublica {...props} />
      </CajonAjuste>
      <CajonAjuste id="firma-de-acuerdos" abierto={cajon === 'firma-de-acuerdos'} onCerrar={cerrar}>
        <FormFirmaAcuerdos {...props} />
      </CajonAjuste>
      <CajonAjuste id="datos-extra-de-la-ficha" abierto={cajon === 'datos-extra-de-la-ficha'} onCerrar={cerrar}>
        <TabCamposPersonalizados showToast={showToast} />
      </CajonAjuste>
      <CajonAjuste id="cuestionario-de-salud" abierto={cajon === 'cuestionario-de-salud'} onCerrar={cerrar}>
        <TabCuestionarioSalud showToast={showToast} />
      </CajonAjuste>
      <CajonAjuste id="etiquetas" abierto={cajon === 'etiquetas'} onCerrar={cerrar}>
        <TabEtiquetas showToast={showToast} />
      </CajonAjuste>
    </>
  );
}

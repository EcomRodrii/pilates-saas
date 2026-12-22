'use client';

import { useEffect, useState } from 'react';
import { BellRing, Bot, MessageCircle, Mail, Star } from 'lucide-react';
import { setAvisarAlumnas } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import { resumenHerramienta } from '@/lib/configuracion/resumenes';
import { FILAS_A_OTRA_PANTALLA, seccionPorId, tarjetaPorId } from '@/lib/configuracion/secciones';
import { CajonAjuste, useCajonAbierto } from '@/components/configuracion/shell/cajon-ajuste';
import { FilaAjuste, FilaExterna, FilaInterruptor, FilaOtraSeccion, GrupoFilas } from '@/components/configuracion/shell/fila-ajuste';
import { FilaHerramienta } from '@/components/configuracion/shell/fila-herramienta';
import { dbListTextosAviso } from '@/lib/notifications/textos-estudio-db';
import { FormRemitente, useRemitente } from '@/components/configuracion/canales-comunicacion';
import { FormResenasConPremio, useResenas } from '@/components/configuracion/resenas-con-premio';

// Cómo me comunico: los correos que salen solos y con qué nombre salen, en filas
// con su valor de hoy (15-sep, v2). WhatsApp se conecta en Integraciones
// (16-oct-2026): aquí queda una fila que lleva allí.
//
// Los correos automáticos siguen siendo su herramienta (#2061).
// El recordatorio de clase sigue siendo de serie (sale solo), pero desde migr
// 20260921145514 el estudio elige su antelación y el texto de los avisos del
// móvil: herramienta «Avisos en el móvil».

const CAJONES = ['integracion-resend', 'resenas-y-premio'] as const;

export function SeccionComunicacion({ showToast }: { showToast: (m: string) => void }) {
  const { studio, updateStudio, reflejarStudioGuardado, plantillasEmail, plantillasEmailCargadas, dataLoaded } = useStudio();
  // Sin leerlos, la fila no dice cuántos textos son suyos: `null`, no «0».
  const [textosPropios, setTextosPropios] = useState<number | null>(null);
  const studioId = studio?.id;
  useEffect(() => {
    if (!studioId) return;
    let vivo = true;
    dbListTextosAviso(studioId).then(t => { if (vivo) setTextosPropios(Object.keys(t).length); }).catch(() => {});
    return () => { vivo = false; };
  }, [studioId]);
  const remitente = useRemitente();
  const resenas = useResenas();
  const { cajon, abrir, cerrar } = useCajonAbierto(CAJONES);
  const emailsValoracion = dataLoaded ? (studio?.pedirValoracionPorEmail ?? true) : null;

  const appValoracion = dataLoaded ? (studio?.appPideValoracion ?? true) : null;

  async function cambiarAppValoracion(activos: boolean): Promise<string | null> {
    const resultado = await updateStudio({ appPideValoracion: activos });
    if (!resultado.ok) return resultado.error;
    showToast(activos ? 'Valoraciones en la app activadas' : 'Valoraciones en la app desactivadas');
    return null;
  }

  async function cambiarEmailsValoracion(activos: boolean): Promise<string | null> {
    const resultado = await updateStudio({ pedirValoracionPorEmail: activos });
    if (!resultado.ok) return resultado.error;
    showToast(activos
      ? 'Emails de valoración activados'
      : 'Emails de valoración desactivados');
    return null;
  }

  function guardado(texto: string) {
    cerrar();
    showToast(texto);
  }

  // Por su único escritor (`/api/sustituciones`, el mismo que usa Sustituciones).
  async function cambiarAvisar(v: boolean): Promise<string | null> {
    const r = await setAvisarAlumnas(v);
    if ('error' in r) return r.error;
    reflejarStudioGuardado({ avisarAlumnas: v });
    showToast(v ? 'Tus clientes recibirán el aviso' : 'Aviso a los clientes desactivado');
    return null;
  }
  const filaCorreos = {
    id: 'correos-automaticos' as const,
    valor: resumenHerramienta('correos-automaticos', { correos: plantillasEmailCargadas ? plantillasEmail : null }),
  };

  return (
    <>
      <GrupoFilas titulo="Tus correos">
        <FilaHerramienta {...filaCorreos} />
        <FilaAjuste id="integracion-resend" icono={Mail} valor={remitente.valor} onAbrir={abrir} />
      </GrupoFilas>

      <GrupoFilas titulo="Canales conectados">
        <FilaOtraSeccion
          id="fila-a-integraciones"
          icono={MessageCircle}
          titulo={tarjetaPorId('integracion-whatsapp').titulo}
          valor={`En «${seccionPorId('conexiones').titulo}»`}
          descripcion="Se conecta en Integraciones, junto al resto de tus conexiones."
          seccion="conexiones"
          ancla="integracion-whatsapp"
        />
      </GrupoFilas>

      <GrupoFilas titulo="Reseñas">
        <FilaInterruptor id="pedir-valoraciones-email" icono={Mail} on={emailsValoracion} onCambiar={cambiarEmailsValoracion} />
        <FilaInterruptor id="pedir-valoraciones-app" icono={Star} on={appValoracion} onCambiar={cambiarAppValoracion} />
        <FilaAjuste id="resenas-y-premio" icono={Star} valor={resenas.valor} onAbrir={abrir} />
      </GrupoFilas>

      <GrupoFilas titulo="Sus avisos">
        <FilaInterruptor
          id="ajuste-avisar-alumnas"
          icono={BellRing}
          on={dataLoaded ? (studio?.avisarAlumnas ?? null) : null}
          onCambiar={cambiarAvisar}
        />
        <FilaHerramienta
          id="avisos-del-movil"
          valor={resumenHerramienta('avisos-del-movil', {
            avisosMovil: studio ? {
              largoHoras: studio.recordatorioLargoHoras ?? 24,
              cortoMinutos: studio.recordatorioCortoMinutos ?? 60,
              largoActivo: studio.recordatorioLargoActivo !== false,
              cortoActivo: studio.recordatorioCortoActivo !== false,
              textosPropios,
            } : null,
          })}
        />
      </GrupoFilas>

      <GrupoFilas titulo="En otras pantallas">
        {FILAS_A_OTRA_PANTALLA.filter(f => f.seccion === 'comunicacion').map(f => (
          <FilaExterna key={f.id} id={f.id} icono={Bot} titulo={f.titulo} valor={null} descripcion={f.resumen} href={f.href} />
        ))}
      </GrupoFilas>

      <CajonAjuste id="integracion-resend" abierto={cajon === 'integracion-resend'} onCerrar={cerrar}>
        <FormRemitente remitente={remitente} onGuardado={guardado} />
      </CajonAjuste>

      <CajonAjuste id="resenas-y-premio" abierto={cajon === 'resenas-y-premio'} onCerrar={cerrar}>
        <FormResenasConPremio resenas={resenas} onGuardado={guardado} />
      </CajonAjuste>
    </>
  );
}

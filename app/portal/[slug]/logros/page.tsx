'use client';

import { useCallback, useEffect, useState } from 'react';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { useOnline } from '@/lib/student/useOnline';
import { useToast } from '@/components/student/ui/Toast';
import { getGamificacion, getRacha, apuntarseReto, canjearRecompensa, type RachaVista } from '@/lib/student/gamificacion-datos';
import { useCreditosEnVivoPortal } from '@/lib/student/use-creditos-portal';
import { nombreCreditos } from '@/lib/creditos-nombre';



import { EmptyState, ErrorState, ListSkeleton, OfflineState } from '@/components/student/ui/States';


import { FidelidadNueva } from '@/components/student/domain/FidelidadNueva';

// Logros y recompensas (§ gamificación).
//
// El estudio ya podía configurar créditos por acción, logros, niveles y retos
// en su panel, y el servidor los evalúa de verdad en cada reserva y cancelación
// (`evaluarGamificacionServidor`), pero la alumna no veía NADA: la
// configuración no servía para nada. Esta pantalla solo PINTA lo que el payload
// ya trae; el progreso, el saldo y el canje los decide el servidor.
//
// Si el estudio no ha configurado nada, la pantalla lo dice y no inventa un
// tablero vacío con cifras a cero.

export default function LogrosPage() {
  const { estudio } = useEstudio();
  // Cómo llama ESTE estudio a su moneda. Sin esto la pantalla decía «créditos»
  // aunque el estudio los llamara «puntos» en todo lo demás.
  const moneda = nombreCreditos(estudio.creditosNombre);
  const { online } = useOnline();
  const { toast } = useToast();
  const [ocupado, setOcupado] = useState<string | null>(null);

  const cargar = useCallback(() => getGamificacion(estudio.slug), [estudio.slug]);
  const { data, estado, reintentar, refrescar } = useAsync(cargar, (d) => !d.hay, `cliente:${estudio.slug}:creditos`);

  // El saldo cambia por cosas que ella no hace: el mostrador le da el check-in
  // y gana créditos con la clase recién terminada. Sin esto, su pantalla
  // abierta seguiría diciendo el saldo de antes hasta recargar a mano.
  useCreditosEnVivoPortal(estudio.slug, estudio.id, refrescar);
  // Un estudio puede dar créditos sin haber creado niveles: sin esto la
  // pantalla le decía «Aún sin nivel» de algo que no existe.

  // La racha va aparte de la gamificación: sale del historial de clases, que es
  // otra petición, y si falla no puede tumbar la pantalla. Sin leerla, no se pinta.
  const [racha, setRacha] = useState<RachaVista | null>(null);
  useEffect(() => {
    let vivo = true;
    void getRacha(estudio.slug, estudio.id).then((r) => { if (vivo) setRacha(r); });
    return () => { vivo = false; };
  }, [estudio.slug, estudio.id]);

  const alternarReto = async (retoId: string, apuntada: boolean) => {
    if (ocupado) return;
    setOcupado(retoId);
    const ok = await apuntarseReto(estudio.slug, estudio.id, retoId, !apuntada);
    setOcupado(null);
    if (!ok) { toast('No hemos podido guardar el cambio.', { variant: 'error' }); return; }
    toast(!apuntada ? 'Ya formas parte del reto.' : 'Has salido del reto.');
    await refrescar();
  };

  const canjear = async (id: string, esClaseGratis: boolean, nombre: string) => {
    if (ocupado) return false;
    setOcupado(id);
    const r = await canjearRecompensa(estudio.slug, estudio.id, id);
    setOcupado(null);
    if (!r.ok) { toast(r.error, { variant: 'error' }); return false; }
    // ⚠️ El aviso NO es el resultado del canje, es solo el acuse. El resultado
    // vive abajo, en «Tus canjes», y sigue ahí mañana. Cuando esto era solo un
    // toast, el fundador canjeó una botella, no vio nada al desvanecerse, y
    // volvió a pulsar: dos canjes, diez créditos, una botella.
    //
    // Una clase gratis ya está en su cuenta: mandarla a esperar un aviso sería
    // falso, y encima retrasaría que la use.
    toast(esClaseGratis
      ? `¡Hecho! Ya tienes tu clase de ${nombre}. Resérvala cuando quieras.`
      : r.codigo
        ? `Canjeada: ${nombre}. Tu código es ${r.codigo}`
        : `Has canjeado: ${nombre}. El estudio te avisará.`);
    await refrescar();
    return true;
  };

  return (
    <StudentShell>
      <PageHeader titulo={`Tus ${moneda}`} back />
      <div className="px stack" style={{ ['--gap' as string]: 'var(--s-4)', marginTop: 14, maxWidth: 560, paddingBottom: 90 }}>
        {estado === 'loading' && <ListSkeleton n={3} h={110} />}
        {estado === 'error' && <ErrorState onRetry={reintentar} />}
        {estado === 'offline' && <OfflineState cuerpo="Necesitas conexión para ver tus logros." />}
        {estado === 'empty' && (
          <EmptyState
            ilustracion="trofeo"
            titulo="Cada paso cuenta"
            cuerpo="Si tu estudio activa logros, niveles o recompensas, podrás consultarlos aquí."
          />
        )}

        {estado === 'ready' && data && (
          <FidelidadNueva
            datos={data} moneda={moneda} racha={racha} online={online} ocupado={ocupado}
            onCanjear={(p) => canjear(p.id, p.efecto === 'CLASE_GRATIS', p.nombre)}
            onReto={(id, apuntada) => void alternarReto(id, apuntada)}
          />
        )}
      </div>
    </StudentShell>
  );
}

'use client';

// Control de acceso: escanear el QR de una alumna en la puerta.
//
// Vive bajo /calendario porque la lista blanca de rutas del panel se compara
// por prefijo (lib/permisos-reglas.ts) y es donde vive todo lo de las clases de
// hoy. Pensada para el iPad de recepción: la cámara se queda encendida, cada
// lectura enseña un resultado grande, y un 🟢 se cierra solo para leer a la
// siguiente. Escanear → resultado, sin buscar a nadie ni elegir la clase.
//
// La clase: por defecto, «cualquiera de las de ahora» — Tentare mira en cuál
// tiene plaza ella. Si se llega desde una clase (`?sesion=<id>`), o se toca una
// de la fila de arriba, se comprueba contra ESA.
//
// Si la cámara no lee, no hay código que teclear (se retiró con el pase de 2
// minutos): se marca en la lista de la clase, que ya existía.

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Camera, QrCode } from 'lucide-react';
import { authHeader } from '@/lib/api-client';
import { useStudio } from '@/lib/studio-context';
import { PageHeader } from '@/components/ui/page-header';
import { Button } from '@/components/ui/button';
import { cn, hoyEnEstudio } from '@/lib/utils';
import { useEscaneoAcceso, type RespuestaAcceso, type TransporteEscaneo } from '@/components/acceso/use-escaneo-acceso';
import { ResultadoAcceso } from '@/components/acceso/resultado-acceso';
import { horaAcceso } from '@/lib/acceso/textos-acceso';
import { HistorialAccesos, useHistorialAccesos } from '@/components/acceso/historial-accesos';
import type { ClaseDetalle, RespuestaDecision, RespuestaEscaneo } from '@/lib/acceso/escanear-servidor';

/** Un 🟢 se cierra solo: en la puerta hay cola. Un 🟠 o un 🔴 esperan a que alguien lo lea, y
 *  un 🟢 con la puerta de Kisi por abrir espera a que alguien pulse el botón. */
const CIERRE_PERMITIDO_MS = 5000;

async function postAcceso<T>(ruta: string, cuerpo: unknown, respaldo: string, sinRed: string): Promise<RespuestaAcceso<T>> {
  try {
    const res = await fetch(ruta, {
      method: 'POST', headers: { 'Content-Type': 'application/json', ...(await authHeader()) },
      body: JSON.stringify(cuerpo),
    });
    const data = await res.json().catch(() => null) as (T & { error?: string }) | null;
    if (!res.ok || !data) return { ok: false, error: data?.error ?? respaldo };
    return { ok: true, datos: data };
  } catch {
    return { ok: false, error: sinRed };
  }
}

export default function ControlDeAccesoPage() {
  const { studio, dataLoaded, deshacerCheckin } = useStudio();
  const [clases, setClases] = useState<ClaseDetalle[]>([]);
  const [fijada, setFijada] = useState<string | null>(null);
  const tarjetaRef = useRef<HTMLElement>(null);

  // Historial: por día (hoy de entrada). Se refresca con cada resultado nuevo o
  // decisión, que son justo las filas que se acaban de escribir.
  const [dia, setDia] = useState(() => hoyEnEstudio());
  const [versionHistorial, setVersionHistorial] = useState(0);
  const historial = useHistorialAccesos(`dia=${dia}`, versionHistorial);

  // `?sesion=` (se llega desde una clase del calendario) se lee de
  // window.location, como en /calendario: `useSearchParams` suspendería la
  // página entera. Se aplica cuando llegan las clases de ahora.
  const sesionDelEnlace = useRef<string | null>(null);
  useEffect(() => {
    sesionDelEnlace.current = new URLSearchParams(window.location.search).get('sesion');
  }, []);

  // Las clases de ahora, y otra vez cada dos minutos: la fila tiene que seguir
  // al reloj en un iPad que se queda toda la mañana abierto.
  useEffect(() => {
    let vivo = true;
    const cargar = () => {
      authHeader()
        .then(h => fetch('/api/acceso/escanear', { headers: h }))
        .then(r => (r.ok ? r.json() as Promise<{ clases?: ClaseDetalle[] }> : null))
        .then(d => {
          if (!vivo || !d) return;
          setClases(d.clases ?? []);
          if (sesionDelEnlace.current) { setFijada(sesionDelEnlace.current); sesionDelEnlace.current = null; }
        })
        .catch(() => { /* sin la fila de clases se sigue pudiendo escanear contra «todas» */ });
    };
    cargar();
    const id = setInterval(cargar, 120_000);
    return () => { vivo = false; clearInterval(id); };
  }, []);

  const transporte: TransporteEscaneo = {
    escanear: (lectura, sesionId) => postAcceso<RespuestaEscaneo>(
      '/api/acceso/escanear', { lectura, sesionId }, 'No hemos podido comprobar el QR. Inténtalo otra vez.', 'Sin conexión. Inténtalo otra vez.',
    ),
    decidir: (escaneoId, decision) => postAcceso<RespuestaDecision>(
      '/api/acceso/decidir', { escaneoId, decision }, 'No se ha podido guardar. Inténtalo otra vez.', 'Sin conexión. Inténtalo otra vez.',
    ),
    abrirPuerta: async (escaneoId) => {
      const r = await postAcceso<{ puerta?: 'abierta' | 'fallo' }>(
        '/api/acceso/puerta', { escaneoId }, 'No se ha podido abrir la puerta.', 'Sin conexión. Ábrela a mano.',
      );
      if (!r.ok) return r;
      return r.datos.puerta ? { ok: true, datos: { puerta: r.datos.puerta } } : { ok: false, error: 'No se ha podido abrir la puerta.' };
    },
    deshacer: async (r) => {
      const d = await deshacerCheckin(r.reservaId!);
      return d.ok ? { ok: true, datos: null } : { ok: false, error: d.error };
    },
    // Por la ruta de la lista: es la que deja apuntado quién la vuelve a marcar.
    marcar: async (r) => {
      if (!r.clase || !r.reservaId) return { ok: false, error: 'Márcala desde la lista de la clase.' };
      return postAcceso<unknown>(
        '/api/gestion/lista', { sesionId: r.clase.id, reservaId: r.reservaId, accion: 'asistio' },
        'No se ha podido marcar la asistencia.', 'Sin conexión: no se ha guardado.',
      );
    },
  };
  const lector = useEscaneoAcceso({
    transporte,
    sesionId: fijada,
    cierreMs: CIERRE_PERMITIDO_MS,
    textoNoEsQr: 'Ese código no es un QR de acceso de Tentare. Pídele que abra Perfil → QR de acceso en su app.',
    alRegistrar: () => setVersionHistorial(v => v + 1),
  });
  const { videoRef, camara, preparando, encender, resultado, error, enviando } = lector;

  // Quien apunta la cámara puede tener la página bajada: el resultado se trae a la vista.
  useEffect(() => {
    if (resultado) tarjetaRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [resultado]);

  const cabecera = <PageHeader title="Control de acceso" description="Escanea el QR del cliente: Tentare comprueba en el momento si puede entrar a su clase." back={{ href: '/calendario', label: 'Volver al calendario' }} />;

  if (dataLoaded && studio && studio.controlAccesoQr === false) {
    return (
      <div className="p-4 max-w-xl mx-auto flex flex-col gap-4">
        {cabecera}
        <div className="rounded-2xl border bg-card flex flex-col items-center gap-3 text-center px-6 py-10">
          <QrCode className="size-7 text-muted-foreground" aria-hidden />
          <p className="text-sm font-semibold">El control de acceso con QR está desactivado</p>
          <p className="text-sm text-muted-foreground text-pretty">
            Tus clientes no ven su QR en la app. Puedes activarlo en Configuración → Cómo reservan mis clientes → Asistencia y acceso.
          </p>
          <Link href="/configuracion?tab=reservas#asistencia" className="text-sm font-bold underline mt-1">Ir a Configuración</Link>
        </div>
      </div>
    );
  }

  const claseFijada = clases.find(c => c.id === fijada) ?? null;

  return (
    <div className="p-4 max-w-xl mx-auto flex flex-col gap-4">
      {cabecera}

      {/* La clase contra la que se comprueba. «Todas las de ahora» es lo normal
          en recepción; fijar una sirve cuando dos coinciden en hora. */}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-4 px-4" role="radiogroup" aria-label="Clase que se comprueba">
        {[{ id: null as string | null, texto: 'Todas las de ahora' }, ...clases.map(c => ({ id: c.id as string | null, texto: `${c.nombre} · ${horaAcceso(c.inicio)}${c.sala ? ` · ${c.sala}` : ''}` }))].map(o => (
          <button
            key={o.id ?? 'todas'}
            type="button"
            role="radio"
            aria-checked={fijada === o.id}
            onClick={() => setFijada(o.id)}
            className={cn(
              'shrink-0 rounded-full border px-3.5 py-2 text-sm font-semibold transition-colors',
              fijada === o.id ? 'bg-foreground text-background border-foreground' : 'bg-card text-foreground hover:bg-muted',
            )}
          >
            {o.texto}
          </button>
        ))}
        {fijada && !claseFijada && clases.length > 0 && (
          <span className="shrink-0 self-center text-xs text-muted-foreground">Esa clase no es de ahora</span>
        )}
      </div>

      {/* El resultado va ENCIMA de la cámara: en el iPad del mostrador la cámara
          ocupa casi toda la pantalla, y debajo quedaba fuera de la vista justo
          lo que hay que leer. */}
      {error && (
        <div role="alert" className="rounded-2xl border-2 border-destructive/40 bg-card p-4 flex flex-col gap-2">
          <p className="text-sm font-semibold text-foreground">{error}</p>
          <div className="flex gap-2">
            {lector.reintentable && <Button variant="outline" onClick={lector.reintentar}>Reintentar</Button>}
            <Button variant="ghost" onClick={lector.cerrar}>Escanear otra</Button>
          </div>
        </div>
      )}

      {resultado && (
        <ResultadoAcceso
          ref={tarjetaRef}
          r={resultado}
          decidiendo={lector.decidiendo}
          errorDecision={lector.errorDecision}
          onDecidir={a => void lector.decidir(a)}
          onElegirClase={id => { setFijada(id); lector.elegirClase(id); }}
          onDeshacer={() => void lector.deshacer()}
          onMarcar={() => void lector.marcar()}
          marcando={lector.marcando}
          deshaciendo={lector.deshaciendo}
          deshecha={lector.deshecha}
          onAbrirPuerta={() => void lector.abrirPuerta()}
          abriendoPuerta={lector.abriendoPuerta}
          onCerrar={lector.cerrar}
        />
      )}

      <div className="relative rounded-2xl overflow-hidden bg-black aspect-square">
        <video ref={videoRef} playsInline muted className="w-full h-full object-cover" />
        {camara === 'activa' && !resultado && (
          <div aria-hidden className="pointer-events-none absolute inset-[18%] rounded-3xl border-4 border-white/80" />
        )}
        {camara !== 'activa' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-center px-6 bg-muted">
            <Camera className="size-7 text-muted-foreground" aria-hidden />
            {camara === 'sin-permiso' && (
              <p className="text-sm text-muted-foreground text-pretty">No hay permiso para usar la cámara. Actívalo en los ajustes del navegador, o marca la asistencia en la lista de la clase.</p>
            )}
            {camara === 'apagada' && <Button size="lg" onClick={() => void encender()}>Encender la cámara</Button>}
            {camara === 'pidiendo' && <p className="text-sm text-muted-foreground">Pidiendo permiso…</p>}
          </div>
        )}
        {preparando && !resultado && !enviando && (
          <div role="status" className="absolute inset-x-0 bottom-0 bg-black/60 py-2 text-center text-sm font-semibold text-white">Preparando el lector…</div>
        )}
        {enviando && (
          <div className="absolute inset-x-0 bottom-0 bg-black/60 py-2 text-center text-sm font-semibold text-white">Comprobando…</div>
        )}
      </div>

      <p className="text-xs text-muted-foreground text-center text-pretty">
        ¿La cámara no lee su QR?{' '}
        <Link href={fijada ? `/calendario?sesion=${encodeURIComponent(fijada)}` : '/calendario'} className="font-semibold underline">
          Márcala en la lista de la clase
        </Link>
        .
      </p>

      {/* Historial de accesos: qué pasó cada vez que alguien leyó un QR, con
          quién lo escaneó. Para contestar «¿qué pasó cuando intentó entrar?». */}
      <section aria-label="Historial de accesos" className="flex flex-col gap-3 pt-2">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-base font-bold text-foreground">Historial de accesos</h2>
          <label className="flex items-center gap-2 text-sm text-muted-foreground">
            <span className="sr-only">Día</span>
            <input
              type="date"
              value={dia}
              max={hoyEnEstudio()}
              onChange={e => { if (e.target.value) setDia(e.target.value); }}
              className="rounded-lg border border-border bg-card px-2.5 py-1.5 text-sm text-foreground"
            />
          </label>
        </div>
        <HistorialAccesos
          filas={historial.filas}
          cargando={historial.cargando}
          error={historial.error}
          conAlumna
          conFecha={false}
          vacio={dia === hoyEnEstudio() ? 'Hoy todavía nadie ha escaneado un QR.' : 'Ese día nadie escaneó un QR.'}
        />
      </section>
    </div>
  );
}

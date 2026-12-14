'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { X } from 'lucide-react';
import { useStudio } from '@/lib/studio-context';
import { useRol } from '@/lib/permisos';
import { cn, hoyEnEstudio } from '@/lib/utils';
import { memoriaDeAprendido, recomendar, RECOMENDACIONES, type SenalesEstudio, type UsoEstudio } from '@/lib/activacion/motor';
import { useGuiaPasoAPaso } from './use-guia-paso-a-paso';
import { useAprendido } from './use-aprendido';

// La recomendación que toca ahora (lib/activacion/motor.ts): UNA, con su beneficio, su acción directa y «Ahora no» /
// «Más tarde». Solo la propietaria de un estudio del alta nueva con la guía hecha o en curso. Lo que no se puede medir
// con lo que ya carga el panel queda en `null` y no dispara nada (mejor callar que recomendar a ciegas).
// Desaparece sola cuando se hace la acción; descartar enfría (14-30 días); aplazar espera 7 días. Cada una trae su
// imagen 3D (las de `public/ilustraciones/3d`, al estilo de las tarjetas de Shopify). Al descartarla o aplazarla sale
// con una transición corta y entra la siguiente que toque; cuando no queda ninguna, la tarjeta no ocupa sitio.
const IMAGEN: Record<string, string> = {
  'lista-espera': 'clock',
  'politica-cancelacion': 'calendar',
  'sustituciones': 'girl',
  'cobros-automaticos': 'credit-card',
  'app-sin-personalizar': 'mobile',
  'compartir-enlace': 'chat-bubble',
  'imagenes-clases': 'folder',
};
const MS_SALIDA = 220;
export function TarjetaRecomendacion() {
  const guia = useGuiaPasoAPaso();
  const rol = useRol();
  const { studio, tiposClase, instructores, reservas, dataLoaded } = useStudio();
  const activo = guia.activo === true && rol === 'PROPIETARIO' && dataLoaded && !!guia.ruta;
  const { filas, registrar } = useAprendido(activo);
  const mostradas = useRef(new Set<string>());
  const [saliendo, setSaliendo] = useState(false);

  const rec = useMemo(() => {
    if (!activo || !guia.ruta || !studio || filas === null) return null;
    const hecho = (id: string) => guia.ruta!.pasos.find(p => p.id === id)?.estado === 'hecho';
    const ahora = new Date();
    const s: SenalesEstudio = {
      hoy: hoyEnEstudio(ahora), ahora: ahora.toISOString(), creadoEn: studio.creadoEn ?? ahora.toISOString(), altaNueva: true,
      datosBasicos: hecho('datos-basicos'), salas: hecho('salas'), instructoras: hecho('instructoras'), tipos: hecho('tipos'),
      clasesProgramadas: hecho('horario'), tarifas: hecho('tarifas'), cobrosOnline: hecho('cobros'), clientas: hecho('alumnas'),
      marcaPersonalizada: hecho('marca'), enlaceCompartido: guia.estado ? guia.estado.enlaceCompartido === true : null,
      reservasTotal: reservas.length, reservas30d: null, ultimaAccion: null, funcionesUsadas: [],
    };
    // Solo lo medible hoy con lo que carga el panel; el resto, null (no se dispara).
    const u: UsoEstudio = {
      clasesLlenasSinEspera: null, cancelacionesTardias30d: null, politicaCancelacionPuesta: null, instructoras: instructores.length,
      sustitucionesAutomaticas: null, cobrosManuales30d: null, cobrosAutomaticosActivos: null,
      clasesSinImagen: tiposClase.filter(t => !t.fotoUrl).length,
    };
    const disponible = new Set(RECOMENDACIONES.map(r => r.requiere));
    return recomendar(s, u, { disponible, rol: 'PROPIETARIO' }, memoriaDeAprendido(filas), 1)[0] ?? null;
  }, [activo, guia.ruta, guia.estado, studio, filas, reservas.length, instructores.length, tiposClase]);

  const id = rec?.id;
  useEffect(() => {
    if (id && !mostradas.current.has(id)) { mostradas.current.add(id); registrar('recomendacion_mostrada', id, null); }
  }, [id, registrar]);

  if (!rec) return null;
  // Sale con una transición y SOLO entonces se apunta: al cambiar la memoria, entra la siguiente.
  function despedir(apuntar: () => void) {
    if (saliendo) return;
    setSaliendo(true);
    window.setTimeout(() => { apuntar(); setSaliendo(false); }, MS_SALIDA);
  }
  const imagen = IMAGEN[rec.id];
  return (
    <section
      key={rec.id}
      aria-labelledby="recomendacion-titulo"
      data-testid="recomendacion"
      data-activacion-recomendacion={rec.id}
      data-saliendo={saliendo ? '' : undefined}
      className={cn(
        'flex overflow-hidden rounded-[20px] bg-card shadow-t-card ring-1 ring-border transition-all duration-200',
        'motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-500',
        saliendo && 'pointer-events-none translate-y-1 opacity-0',
      )}
    >
      {imagen && (
        <div aria-hidden className="hidden w-[132px] shrink-0 items-center justify-center bg-[#f1f2f3] sm:flex sm:w-[168px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={`/ilustraciones/3d/${imagen}.webp`} alt="" width={140} height={140} loading="lazy" decoding="async"
            className="size-[104px] object-contain motion-safe:animate-[lp-floatY_5s_ease-in-out_infinite] sm:size-[128px]" />
        </div>
      )}
      <div className="flex min-w-0 flex-1 flex-col p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <div className="min-w-0 flex-1">
            <p className="text-[11.5px] font-medium uppercase tracking-wide text-muted-foreground">Te recomendamos</p>
            <h2 id="recomendacion-titulo" className="mt-0.5 text-[16px] font-semibold leading-tight text-foreground">{rec.titulo}</h2>
            <p className="mt-1 text-[13.5px] leading-[19px] text-muted-foreground text-pretty">{rec.beneficio}</p>
          </div>
          <button type="button" aria-label="No mostrar esta recomendación"
            onClick={() => despedir(() => registrar('recomendacion_descartada', rec.id, 'descartada'))}
            className="-m-1.5 flex size-9 shrink-0 items-center justify-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground">
            <X size={16} aria-hidden />
          </button>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Link href={rec.accion.href} className="zona-tactil rounded-full bg-foreground px-4 py-2 text-[13px] font-medium text-background hover:opacity-90">{rec.accion.label}</Link>
          <button type="button" onClick={() => despedir(() => registrar('recomendacion_aplazada', rec.id, 'aplazada', hoyMas(7), 7))}
            className="zona-tactil rounded-full px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground hover:bg-muted hover:text-foreground">Más tarde</button>
        </div>
      </div>
    </section>
  );
}

/** Hoy + n días, AAAA-MM-DD (el servidor calcula el suyo; este solo vale para ocultarla ya). */
function hoyMas(n: number): string {
  const [y, m, d] = hoyEnEstudio(new Date()).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

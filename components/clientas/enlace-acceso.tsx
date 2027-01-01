'use client';

// El enlace personal de UNA ficha: para quien el estudio ya tiene en su lista y aún no ha entrado en la app. Se copia o se
// manda a mano (aquí no se envía nada), vale una vez y 7 días, y con él NO se entra: llega como solicitud y la confirma el
// estudio. No pinta nada si ya tiene cuenta o si la función está apagada.

import { useEffect, useState } from 'react';
import { Link2 } from 'lucide-react';
import { accionAccesoFicha, fetchEnlaceFicha } from '@/lib/api-client';
import { origenPublico } from '@/lib/legal-info';

export function EnlaceAcceso({ socioId, slug, nombre, estudio }: { socioId: string; slug: string; nombre: string; estudio: string }) {
  const [estado, setEstado] = useState<{ de: string; caduca: string | null } | null>(null);
  const [enlace, setEnlace] = useState<{ de: string; url: string } | null>(null);
  const [copiado, setCopiado] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let vivo = true;
    void fetchEnlaceFicha(socioId).then((d) => {
      if (vivo) setEstado(d && d.activo && !d.conCuenta ? { de: socioId, caduca: d.caduca } : null);
    });
    return () => { vivo = false; };
  }, [socioId]);

  // `de`: al pasar a otra ficha no se arrastra ni el estado ni el enlace de la anterior.
  if (!estado || estado.de !== socioId) return null;
  const url = enlace?.de === socioId ? enlace.url : null;

  const crear = async () => {
    setOcupado(true); setError(''); setCopiado(false);
    const r = await accionAccesoFicha({ accion: 'invitar', socioId });
    setOcupado(false);
    if (!r.ok) { setError(r.error); return; }
    setEstado({ de: socioId, caduca: r.caduca ?? null });
    setEnlace({ de: socioId, url: `${origenPublico(window.location.origin)}/portal/${slug}/acceso/cliente#invita=${r.token}` });
  };

  const anular = async () => {
    setOcupado(true); setError('');
    const r = await accionAccesoFicha({ accion: 'revocar', socioId });
    setOcupado(false);
    if (!r.ok) { setError(r.error); return; }
    setEstado({ de: socioId, caduca: null });
    setEnlace(null);
  };

  const copiar = async () => {
    if (!url) return;
    try { await navigator.clipboard.writeText(url); setCopiado(true); } catch { setError('No se ha podido copiar. Selecciona el enlace y cópialo.'); }
  };

  const boton = 'zona-tactil h-9 rounded-[10px] bg-card px-3 text-[13px] font-medium shadow-[0_0_0_1px_var(--input)] disabled:opacity-40';
  const mensaje = `Hola ${nombre}, con este enlace entras en la app de ${estudio}. Es solo para ti: ${url}`;

  return (
    <section data-testid="enlace-acceso" aria-label="Enlace personal para entrar en la app" className="rounded-2xl border border-border bg-card p-4">
      <div className="flex items-start gap-3">
        <Link2 size={18} className="mt-0.5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="text-[13.5px] font-semibold text-foreground">Todavía no ha entrado en la app</p>
          <p className="mt-0.5 text-[12.5px] leading-snug text-muted-foreground text-pretty">
            {url
              ? 'Mándaselo solo a esa persona. Vale una vez y 7 días; cuando lo use, confirmas tú que es quien esperas.'
              : estado.caduca
                ? `Tiene un enlace personal sin usar hasta el ${new Date(estado.caduca).toLocaleDateString('es-ES', { day: 'numeric', month: 'long' })}. Si lo has perdido, crea otro.`
                : 'Dale un enlace personal para que entre en esta ficha sin crear otra.'}
          </p>
          {url && (
            <input
              readOnly value={url} aria-label="Enlace personal" onFocus={(e) => e.currentTarget.select()}
              className="mt-2 h-9 w-full rounded-[10px] bg-muted px-2 text-[12.5px]"
            />
          )}
          <div className="mt-2 flex flex-wrap gap-2">
            {url ? (
              <>
                <button type="button" onClick={() => void copiar()} className={boton}>{copiado ? 'Copiado' : 'Copiar'}</button>
                <a href={`https://wa.me/?text=${encodeURIComponent(mensaje)}`} target="_blank" rel="noopener noreferrer" className={`${boton} inline-flex items-center`}>
                  WhatsApp
                </a>
              </>
            ) : (
              <button type="button" disabled={ocupado} onClick={() => void crear()} className={boton}>
                {ocupado ? 'Creando…' : 'Crear enlace'}
              </button>
            )}
            {(url || estado.caduca) && (
              <button type="button" disabled={ocupado} onClick={() => void anular()} className="zona-tactil h-9 px-3 text-[13px] text-muted-foreground">Anular</button>
            )}
          </div>
          {error && <p role="alert" className="mt-2 text-[12.5px] text-destructive">{error}</p>}
        </div>
      </div>
    </section>
  );
}

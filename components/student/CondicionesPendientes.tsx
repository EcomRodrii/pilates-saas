'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@/components/student/ui/Button';
import { Input } from '@/components/student/ui/Input';
import { Sheet } from '@/components/student/ui/Sheet';
import { useEstudio } from '@/components/student/contexto';
import { catalogo, identidad } from '@/lib/student/catalogo';
import { guardarDatos } from '@/lib/student/perfil-y-avisos';
import { portalAuthHeader } from '@/lib/student/api-publica';
import { useToast } from '@/components/student/ui/Toast';
import { textoLegalCompleto } from '@/lib/legal-textos';
import { aceptarCondiciones, condicionesAceptadas, MENSAJE_CONDICIONES, leerCondiciones, registrarPuertaCondiciones, type SinAceptar } from '@/lib/student/condiciones-pendientes';

/** Por estudio; dentro, ids de cuenta que ya aceptaron. */
const aceptadas = new Map<string, Set<string>>();

/** Para las hojas de pago: se piden al abrirlas, antes de que un cobro tape la pantalla o abra la cartera. */
export function useCondicionesAlAbrir(alRechazar: () => void): boolean {
  const [listas, setListas] = useState(false);
  const { toast } = useToast();
  const avisar = useRef(toast);
  const rechazar = useRef(alRechazar);
  useEffect(() => { rechazar.current = alRechazar; });
  useEffect(() => { void condicionesAceptadas().then((ok) => { if (ok) setListas(true); else { avisar.current(MENSAJE_CONDICIONES, { variant: 'error' }); rechazar.current(); } }); }, []);
  return listas;
}

/** Hoja que se abre encima de la pantalla cuando se va a reservar o comprar sin haber aceptado las condiciones. */
export function CondicionesPendientes() {
  const { estudio, slug } = useEstudio();
  const [visto, setVisto] = useState<SinAceptar | null>(null);
  const [nombre, setNombre] = useState('');
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState('');
  const [guardando, setGuardando] = useState(false);
  const responder = useRef<((ok: boolean) => void) | null>(null);

  const leer = useCallback(() => {
    const ya = aceptadas.get(slug) ?? new Set<string>();
    aceptadas.set(slug, ya);
    return leerCondiciones({ quien: identidad, catalogo: (forzar) => catalogo(slug, { forzar }), aceptadas: ya });
  }, [slug]);

  const cerrar = useCallback((ok: boolean) => {
    responder.current?.(ok);
    responder.current = null;
    setVisto(null);
  }, []);

  useEffect(() => {
    let vivo = true;
    const quitar = registrarPuertaCondiciones(async () => {
      const pendiente = await leer();
      // Se fue de la pantalla mientras se leía: no hay quien conteste, y la pregunta no puede quedar colgada.
      if (!vivo || pendiente === 'desconocido') return false;
      if (!pendiente) return true;
      setNombre(''); setAcepto(false); setError(''); setGuardando(false);
      setVisto(pendiente);
      return new Promise<boolean>((r) => { responder.current = r; });
    });
    return () => { vivo = false; quitar(); responder.current?.(false); responder.current = null; };
  }, [leer]);

  if (!visto) return null;

  const aceptar = async () => {
    const firma = visto.nombre || nombre.trim();
    if (!firma) { setError('Escribe tu nombre'); return; }
    if (!acepto) { setError(`Acepta las condiciones de ${estudio.nombre} para continuar`); return; }
    setError('');
    setGuardando(true);
    const r = await aceptarCondiciones(visto, {
      quien: identidad,
      cabecera: portalAuthHeader,
      leer,
      recordar: (cuenta) => aceptadas.get(slug)?.add(cuenta),
      guardar: (cabecera) => guardarDatos(estudio.id, slug, {
        aceptacionContrato: {
          fecha: new Date().toISOString(), firma,
          versionTexto: textoLegalCompleto({ politicaPrivacidad: visto.privacidad, terminosServicio: visto.terminos }),
        },
      }, cabecera),
    });
    if (r === 'otra-cuenta') { cerrar(false); return; }
    setGuardando(false);
    if (!r.ok) { setError(r.error); return; }
    cerrar(true);
  };

  return (
    <Sheet open onClose={() => cerrar(false)} label="Condiciones del estudio">
      <div data-testid="condiciones-pendientes" style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {!visto.nombre && <Input label="Tu nombre" autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />}
        <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
          <input
            type="checkbox" checked={acepto} onChange={(e) => { setAcepto(e.target.checked); setError(''); }}
            style={{ width: 20, height: 20, flexShrink: 0, accentColor: 'var(--accent)' }}
          />
          <span className="t-small">Acepto las condiciones y la política de privacidad de {estudio.nombre}.</span>
        </label>
        <details className="t-small" style={{ marginLeft: 30, color: 'var(--muted-foreground)' }}>
          <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--foreground)' }}>Leerlas</summary>
          <div style={{ maxHeight: '30vh', overflowY: 'auto', whiteSpace: 'pre-wrap', marginTop: 6 }}>
            {`${visto.privacidad}\n\n${visto.terminos}`}
          </div>
        </details>
        {error && <p role="alert" className="field-error">{error}</p>}
        <Button full loading={guardando} onClick={() => void aceptar()}>Aceptar y continuar</Button>
      </div>
    </Sheet>
  );
}

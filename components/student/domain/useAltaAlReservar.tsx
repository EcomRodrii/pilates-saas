'use client';

// La primera reserva en un estudio crea su ficha: con el nombre y el móvil de su cuenta y UNA casilla,
// las condiciones de ese estudio (sin firma no hay ficha). Fundador, 8-dic-2026; app nueva.
// Con ficha pero sin condiciones aceptadas (alta hecha por el equipo) se piden aquí, como en /reservar.
import { useEffect, useState, type ReactNode } from 'react';
import { Input } from '@/components/student/ui/Input';
import { useEstudio } from '@/components/student/contexto';
import { useSesionStudent } from '@/lib/student/sesion';
import { avisarFichaCreada } from '@/lib/widget/usar-sesion-widget';
import { catalogo } from '@/lib/student/catalogo';
import { enviarAlta } from '@/lib/student/enviar-alta';
import { guardarDatos } from '@/lib/student/perfil-y-avisos';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';
import { textoLegalCompleto } from '@/lib/legal-textos';

export interface Alta {
  /** La casilla (y el nombre, si hace falta). `null` si ya es alumna y aceptó las condiciones. */
  campos: ReactNode;
  /** Creando la ficha, o aún sin saber si la tiene: no dejar reservar. */
  ocupado: boolean;
  /** Reservar o pagar, con la ficha creada antes si hace falta. */
  conFicha: (seguir: () => unknown) => Promise<void>;
}

/**
 * Va DENTRO de la hoja abierta, no en la hoja: si fuera la hoja quien escuchara la sesión, se
 * redibujaría ella sola estando cerrada y cambiaría de sitio entre las demás hojas de la pantalla.
 */
export function ConAlta({ onFicha, children }: { onFicha?: () => unknown; children: (alta: Alta) => ReactNode }) {
  return <>{children(useAltaAlReservar(onFicha))}</>;
}

function useAltaAlReservar(onFicha?: () => unknown): Alta {
  const { estudio, slug } = useEstudio();
  const { socia, sinFicha, isLoading } = useSesionStudent(slug);
  // `undefined` = aún no se sabe; `null` = nada pendiente; con nombre = tiene ficha y le falta aceptarlas.
  const [pendiente, setPendiente] = useState<{ nombre: string } | null | undefined>(undefined);
  const falta = sinFicha || !!pendiente;
  const comprobando = !sinFicha && !!socia && pendiente === undefined;

  const [cuenta, setCuenta] = useState<{ nombre: string; telefono: string } | null>(null);
  const [legal, setLegal] = useState<{ privacidad: string; terminos: string } | null>(null);
  const [nombre, setNombre] = useState('');
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState('');
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (sinFicha || !socia) return;
    let vivo = true;
    void catalogo(slug).then((d) => {
      if (!vivo) return;
      const socio = d?.socia?.socio;
      const s = d?.studio as { politicaPrivacidad?: string; terminosServicio?: string } | undefined;
      if (s) setLegal({ privacidad: s.politicaPrivacidad ?? '', terminos: s.terminosServicio ?? '' });
      setPendiente(socio && !socio.aceptacionContrato ? { nombre: socio.nombre ?? '' } : null);
    }).catch(() => { if (vivo) setPendiente(null); });
    return () => { vivo = false; };
  }, [sinFicha, socia, slug]);

  useEffect(() => {
    if (!sinFicha) return;
    let vivo = true;
    void supabasePortal.auth.getSession().then(({ data }) => {
      const m = data.session?.user.user_metadata;
      if (vivo) setCuenta({ nombre: nombreGuardado(m?.nombre) ?? nombreGuardado(m?.full_name) ?? '', telefono: nombreGuardado(m?.telefono) ?? '' });
    });
    void catalogo(slug).then((d) => {
      const s = d?.studio as { politicaPrivacidad?: string; terminosServicio?: string } | undefined;
      if (vivo && s) setLegal({ privacidad: s.politicaPrivacidad ?? '', terminos: s.terminosServicio ?? '' });
    });
    return () => { vivo = false; };
  }, [sinFicha, slug]);

  const asegurar = async (): Promise<boolean> => {
    if (comprobando) { setError('Estamos cargando las condiciones. Inténtalo en un segundo.'); return false; }
    if (!falta) return true;
    const firma = (pendiente ? pendiente.nombre : cuenta?.nombre) || nombre.trim();
    if (!firma) { setError('Escribe tu nombre'); return false; }
    if (!acepto) { setError(`Acepta las condiciones de ${estudio.nombre} para continuar`); return false; }
    if (!legal) { setError('Estamos cargando las condiciones. Inténtalo en un segundo.'); return false; }
    setError('');
    setCreando(true);
    const versionTexto = textoLegalCompleto({ politicaPrivacidad: legal.privacidad, terminosServicio: legal.terminos });
    if (pendiente) {
      const g = await guardarDatos(estudio.id, slug, { aceptacionContrato: { fecha: new Date().toISOString(), firma, versionTexto } });
      setCreando(false);
      if (!g.ok) { setError(g.error); return false; }
      setPendiente(null);
      return true;
    }
    const r = await enviarAlta(estudio.id, slug, {
      fecha: new Date().toISOString(),
      firma,
      versionTexto,
      telefono: cuenta?.telefono || undefined,
    }).catch(() => ({ ok: false as const, motivo: 'servidor' as const }));
    if (!r.ok) {
      setCreando(false);
      setError(r.motivo === 'sin-sesion' ? 'Tu sesión ha caducado. Vuelve a entrar.' : r.motivo === 'edad' ? 'Este estudio solo admite a personas de 18 años o más. Crea tu cuenta desde «Crear cuenta» y confirma tu edad allí.' : 'No hemos podido darte de alta en este estudio. Inténtalo de nuevo o escríbeles.');
      return false;
    }
    await avisarFichaCreada();
    setCreando(false);
    return true;
  };

  const campos = !falta ? null : (
    <div data-testid="alta-al-reservar" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
      {(pendiente ? !pendiente.nombre : cuenta && !cuenta.nombre) && <Input label="Tu nombre" autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />}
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
          {legal ? `${legal.privacidad}\n\n${legal.terminos}` : 'Cargando…'}
        </div>
      </details>
      {error && <p role="alert" className="field-error">{error}</p>}
    </div>
  );

  const conFicha = async (seguir: () => unknown) => {
    if (!(await asegurar())) return;
    if (sinFicha) await onFicha?.();
    await seguir();
  };

  return { campos, ocupado: creando || isLoading || comprobando, conFicha };
}

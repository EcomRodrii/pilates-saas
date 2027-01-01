'use client';

// La primera reserva en un estudio crea su ficha: con el nombre y el móvil de su cuenta y UNA casilla,
// las condiciones de ese estudio (sin firma no hay ficha). Fundador, 8-dic-2026; app nueva.
import { useEffect, useState, type ReactNode } from 'react';
import { Input } from '@/components/student/ui/Input';
import { useRouter } from 'next/navigation';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useSesionStudent } from '@/lib/student/sesion';
import { avisarFichaCreada } from '@/lib/widget/usar-sesion-widget';
import { catalogo } from '@/lib/student/catalogo';
import { enviarAlta } from '@/lib/student/enviar-alta';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';
import { textoLegalCompleto } from '@/lib/legal-textos';

export interface Alta {
  /** La casilla (y el nombre, si su cuenta no lo tiene). `null` si ya es alumna. */
  campos: ReactNode;
  /** Creando la ficha, o aún sin saber si la tiene: no dejar reservar. */
  ocupado: boolean;
  /** De la ficha recién pedida a la reserva enviada: la pantalla no se cierra, porque la reserva saldría igual. */
  enCurso: boolean;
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
  const { sinFicha, isLoading } = useSesionStudent(slug);
  const router = useRouter();
  const href = usePortalHref();
  const falta = sinFicha;

  const [cuenta, setCuenta] = useState<{ nombre: string; telefono: string } | null>(null);
  const [legal, setLegal] = useState<{ privacidad: string; terminos: string } | null>(null);
  const [nombre, setNombre] = useState('');
  const [acepto, setAcepto] = useState(false);
  const [error, setError] = useState('');
  const [creando, setCreando] = useState(false);

  useEffect(() => {
    if (!falta) return;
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
  }, [falta, slug]);

  const asegurar = async (): Promise<boolean> => {
    if (!falta) return true;
    const firma = cuenta?.nombre || nombre.trim();
    if (!firma) { setError('Escribe tu nombre'); return false; }
    if (!acepto) { setError(`Acepta las condiciones de ${estudio.nombre} para continuar`); return false; }
    if (!legal) { setError('Estamos cargando las condiciones. Inténtalo en un segundo.'); return false; }
    setError('');
    setCreando(true);
    const r = await enviarAlta(estudio.id, slug, {
      fecha: new Date().toISOString(),
      firma,
      versionTexto: textoLegalCompleto({ politicaPrivacidad: legal.privacidad, terminosServicio: legal.terminos }),
      telefono: cuenta?.telefono || undefined,
    }).catch(() => ({ ok: false as const, motivo: 'servidor' as const }));
    if (!r.ok) {
      setCreando(false);
      // Puede que ya sea cliente, o que su solicitud siga sin confirmar: se resuelve en su pantalla, no aquí.
      if (r.motivo === 'preguntar' || r.motivo === 'pendiente') { router.push(href('/acceso/cliente')); return false; }
      setError(r.motivo === 'sin-sesion' ? 'Tu sesión ha caducado. Vuelve a entrar.' : r.motivo === 'edad' ? 'Este estudio solo admite a personas de 18 años o más. Crea tu cuenta desde «Crear cuenta» y confirma tu edad allí.' : 'No hemos podido darte de alta en este estudio. Inténtalo de nuevo o escríbeles.');
      return false;
    }
    await avisarFichaCreada();
    setCreando(false);
    return true;
  };

  const campos = !falta ? null : (
    <div data-testid="alta-al-reservar" style={{ display: 'flex', flexDirection: 'column', gap: 10, marginTop: 14 }}>
      {cuenta && !cuenta.nombre && <Input label="Tu nombre" autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />}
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

  const [enCurso, setEnCurso] = useState(false);
  const conFicha = async (seguir: () => unknown) => {
    setEnCurso(true);
    try {
      if (!(await asegurar())) return;
      if (falta) await onFicha?.();
      await seguir();
    } finally {
      setEnCurso(false);
    }
  };

  return { campos, ocupado: creando || isLoading, enCurso, conFicha };
}

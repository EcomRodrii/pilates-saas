'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEstudio } from '@/components/student/contexto';
import { Input } from '@/components/student/ui/Input';
import { Button } from '@/components/student/ui/Button';
import { useSesionStudent } from '@/lib/student/sesion';
import { useAuthStudent } from '@/lib/student/auth';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { nombreGuardado } from '@/lib/nativo/nombre-apple';
import { catalogo } from '@/lib/student/catalogo';
import { textoLegalCompleto } from '@/lib/legal-textos';
import { CODIGO_CONDICIONES_CAMBIADAS } from '@/lib/clientas/acceso-ficha-reglas';
import {
  anularAcceso, canjearInvitacion, invitacionGuardada, leerEstadoAcceso, marcarPrimeraVez, olvidarInvitacion, pedirAcceso,
  recogerInvitacion,
} from '@/lib/student/acceso-ficha';

/**
 * «¿Ya eres cliente?» — una sola pantalla para quien el estudio ya tiene en su lista pero sin su correo, y para quien llega
 * con un enlace personal. No crea ninguna ficha ni enseña nada de ninguna: deja la petición y el estudio la confirma.
 * «Es mi primera vez» sigue el alta de siempre.
 */
type Vista = 'cargando' | 'elegir' | 'invitacion' | 'enviada';

export default function AccesoCliente() {
  const r = useRouter();
  const { estudio, slug } = useEstudio();
  // No `usePortalHref`: devuelve una función nueva en cada pintado y aquí es dependencia de un efecto, que volvía a
  // consultar el estado a cada tecla y devolvía la pantalla a la pregunta.
  const href = useCallback((ruta = '') => `/portal/${encodeURIComponent(slug)}${ruta}`, [slug]);
  const { socia, usuarioEmail, autenticado, isLoading, segundoPaso, refrescar } = useSesionStudent(slug);
  const { logout } = useAuthStudent(slug);
  const [vista, setVista] = useState<Vista>('cargando');
  const [rechazada, setRechazada] = useState(false);
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [acepto, setAcepto] = useState(false);
  const [legal, setLegal] = useState<{ privacidad: string; terminos: string } | null>(null);

  // Los documentos del estudio: pedir la ficha es aceptarlos.
  const traerCondiciones = useCallback(async (forzar = false) => {
    const d = await catalogo(slug, { forzar }).catch(() => null);
    if (!d?.studio) return null;
    const st = d.studio as { politicaPrivacidad?: string; terminosServicio?: string };
    return { privacidad: st.politicaPrivacidad ?? '', terminos: st.terminosServicio ?? '' };
  }, [slug]);
  useEffect(() => {
    let vivo = true;
    void traerCondiciones().then((t) => { if (vivo && t) setLegal(t); });
    return () => { vivo = false; };
  }, [traerCondiciones]);
  /** Se vuelven a pedir (porque han cambiado o no llegaron a cargar) y se aceptan otra vez. Mientras, la casilla espera. */
  const releerCondiciones = async () => {
    const anterior = legal;
    setAcepto(false);
    setLegal(null);
    setLegal(await traerCondiciones(true) ?? anterior);
  };
  const textoLegal = legal ? textoLegalCompleto({ politicaPrivacidad: legal.privacidad, terminosServicio: legal.terminos }) : '';
  /** `false` (y se dice) si falta algo para poder pedir la ficha. */
  const puedePedir = () => {
    if (!nombre.trim()) { setError('Escribe tu nombre'); return false; }
    if (!textoLegal) {
      setError(`No se han podido cargar las condiciones de ${estudio.nombre}. Inténtalo otra vez.`);
      void releerCondiciones();
      return false;
    }
    if (!acepto) { setError(`Acepta las condiciones de ${estudio.nombre} para continuar`); return false; }
    return true;
  };

  const alAlta = useCallback(() => r.replace(href('/acceso/verificar')), [r, href]);

  useEffect(() => {
    // Antes de mandar a entrar: el enlace viene en la dirección y hay que guardarlo.
    recogerInvitacion(slug);
    if (isLoading) return;
    if (!autenticado) {
      try { sessionStorage.setItem(`st_next_${slug}`, href('/acceso/cliente')); } catch { /* sin almacén, acaba en Inicio */ }
      r.replace(href('/acceso/login'));
      return;
    }
    if (segundoPaso) { r.replace(`${href('/acceso/dos-pasos')}?next=${encodeURIComponent(href('/acceso/cliente'))}`); return; }
    if (socia) { olvidarInvitacion(slug); r.replace(href()); return; }
    let vivo = true;
    void (async () => {
      const [e, { data }] = await Promise.all([leerEstadoAcceso(estudio.id), supabasePortal.auth.getSession()]);
      if (!vivo) return;
      if (!e?.activo || e.conFicha) { alAlta(); return; }
      const m = data.session?.user.user_metadata;
      setNombre((v) => v || (nombreGuardado(m?.nombre) ?? nombreGuardado(m?.full_name) ?? ''));
      setTelefono((v) => v || (nombreGuardado(m?.telefono) ?? ''));
      setRechazada(e.solicitud === 'rechazada');
      if (invitacionGuardada(slug)) setVista('invitacion');
      else if (e.solicitud === 'pendiente') setVista('enviada');
      else if (e.preguntar) setVista('elegir');
      else alAlta();
    })();
    return () => { vivo = false; };
  }, [isLoading, autenticado, segundoPaso, socia, slug, estudio.id, href, r, alAlta]);

  const soyCliente = async () => {
    if (!puedePedir()) return;
    setOcupado(true); setError('');
    const res = await pedirAcceso(estudio.id, { nombre: nombre.trim(), telefono: telefono.trim() }, textoLegal);
    setOcupado(false);
    if (!res.ok) {
      setError(res.error);
      if (res.codigo === CODIGO_CONDICIONES_CAMBIADAS) await releerCondiciones();
      return;
    }
    if (res.resultado === 'ya_tienes_ficha') { await refrescar(); alAlta(); return; }
    setVista('enviada');
  };

  const conEnlace = async () => {
    const token = invitacionGuardada(slug);
    if (!token) { setVista('elegir'); return; }
    if (!puedePedir()) return;
    setOcupado(true); setError('');
    const res = await canjearInvitacion(estudio.id, token, { nombre: nombre.trim(), telefono: telefono.trim() }, textoLegal);
    setOcupado(false);
    if (!res.ok) {
      // Enlace gastado o caducado: se olvida y queda el camino de siempre. Un corte de red no lo gasta.
      if (res.status === 410) { olvidarInvitacion(slug); setVista('elegir'); }
      setError(res.error);
      if (res.codigo === CODIGO_CONDICIONES_CAMBIADAS) await releerCondiciones();
      return;
    }
    olvidarInvitacion(slug);
    if (res.resultado === 'ya_tienes_ficha') { await refrescar(); alAlta(); return; }
    setVista('enviada');
  };

  const primeraVez = async () => {
    setOcupado(true); setError('');
    if (vista === 'enviada') {
      const res = await anularAcceso(estudio.id);
      if (!res.ok) { setOcupado(false); setError(res.error); return; }
    }
    olvidarInvitacion(slug);
    await marcarPrimeraVez(estudio.id);
    alAlta();
  };

  const otroCorreo = async () => {
    await logout();
    r.replace(href('/acceso/login'));
  };

  if (vista === 'cargando') {
    return <div aria-busy="true" style={{ minHeight: 220 }}><span className="sr-only">Cargando…</span></div>;
  }

  const correo = <b>{usuarioEmail ?? 'tu correo'}</b>;
  const aviso = error && <p role="alert" className="field-error" style={{ margin: 0 }}>{error}</p>;
  const columna: React.CSSProperties = { display: 'flex', flexDirection: 'column', gap: 14 };

  const condiciones = (
    <div>
      <label style={{ display: 'flex', gap: 10, alignItems: 'flex-start', cursor: 'pointer' }}>
        <input
          type="checkbox" checked={acepto} disabled={!legal} onChange={(e) => { setAcepto(e.target.checked); setError(''); }}
          style={{ width: 20, height: 20, flexShrink: 0, accentColor: 'var(--accent)' }}
        />
        <span className="t-small">Acepto las condiciones y la política de privacidad de {estudio.nombre}.</span>
      </label>
      <details className="t-small" style={{ marginLeft: 30, marginTop: 6, color: 'var(--muted-foreground)' }}>
        <summary style={{ cursor: 'pointer', fontWeight: 700, color: 'var(--foreground)' }}>Leerlas</summary>
        <div style={{ maxHeight: '30vh', overflowY: 'auto', whiteSpace: 'pre-wrap', marginTop: 6 }}>
          {legal ? `${legal.privacidad}\n\n${legal.terminos}` : 'Cargando…'}
        </div>
      </details>
    </div>
  );

  if (vista === 'enviada') {
    return (
      <div style={columna} data-testid="solicitud-acceso-enviada">
        <div>
          <h2 className="t-h1">Solicitud enviada</h2>
          <p className="t-meta" style={{ marginTop: 4, lineHeight: 1.5 }}>
            {estudio.nombre} tiene que confirmar que eres tú. Cuando lo haga, entra con {correo} y verás tu cuota, tus clases
            y tu historial.
          </p>
        </div>
        {aviso}
        <Button full onClick={() => r.push(href('/reservar'))}>Ver el horario</Button>
        <Button variant="ghost" full disabled={ocupado} onClick={() => void primeraVez()}>No soy cliente: es mi primera vez</Button>
        <Button variant="ghost" full onClick={() => void otroCorreo()}>Usar otro correo</Button>
      </div>
    );
  }

  if (vista === 'invitacion') {
    return (
      <div style={columna} data-testid="acceso-con-enlace">
        <div>
          <h2 className="t-h1">Tu enlace personal</h2>
          <p className="t-meta" style={{ marginTop: 4, lineHeight: 1.5 }}>
            {estudio.nombre} te ha mandado este enlace. Vas a pedir tu ficha con {correo}.
          </p>
        </div>
        <Input label="Tu nombre" autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />
        {condiciones}
        {aviso}
        <Button full loading={ocupado} onClick={() => void conEnlace()}>Continuar</Button>
        <Button variant="ghost" full onClick={() => void otroCorreo()}>Usar otro correo</Button>
      </div>
    );
  }

  return (
    <div style={columna} data-testid="pregunta-cliente">
      <div>
        <h2 className="t-h1">¿Ya eres cliente de {estudio.nombre}?</h2>
        <p className="t-meta" style={{ marginTop: 4, lineHeight: 1.5 }}>
          {rechazada
            ? <>No han podido confirmar tu ficha. Revisa tus datos o habla con el estudio.</>
            : <>Si vienes a clase desde antes, pide tu ficha y no tendrás que empezar de cero.</>}
        </p>
      </div>
      <Input label="Nombre y apellidos" autoComplete="name" value={nombre} onChange={(e) => { setNombre(e.target.value); setError(''); }} />
      <Input
        label="Móvil" type="tel" autoComplete="tel" value={telefono} hint="El que tiene el estudio, para encontrarte."
        onChange={(e) => setTelefono(e.target.value)}
      />
      {condiciones}
      {aviso}
      <Button full loading={ocupado} onClick={() => void soyCliente()}>Sí, ya soy cliente</Button>
      <Button variant="secondary" full disabled={ocupado} onClick={() => void primeraVez()}>No, es mi primera vez</Button>
      <p className="t-meta" style={{ margin: 0, lineHeight: 1.5 }}>
        {estudio.nombre} verá tu nombre, tu correo ({usuarioEmail ?? 'el de tu cuenta'}) y tu móvil para encontrar tu ficha.
      </p>
    </div>
  );
}

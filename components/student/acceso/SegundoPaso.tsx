'use client';

// El segundo paso de la verificación en dos pasos de la alumna y la instructora
// (4-oct-2026, opcional: la activa cada una en su perfil). Lo pintan la app del
// estudio (`/portal/[slug]/acceso/dos-pasos`, con su marca) y la entrada de la app
// de iOS (`/app`, sin estudio todavía: el correo sale con la marca de Tentare).
//
// Por defecto, el código de la APP DE AUTENTICACIÓN (29-dic-2026). Solo una sesión que la ha pasado (`aal2`)
// sobrevive cuando esa cuenta verifica su código en otro sitio: Supabase Auth borra entonces todas las demás,
// también las confiadas por correo o por dispositivo, y la app pedía entrar de nuevo. El correo queda para quien
// no tiene la app a mano (salvo si entró sin contraseña: lo decide el servidor).
//
// La cerradura es el servidor (`pasoDeLaSesion`, lib/auth-server.ts). Al terminar
// quien la pinta recarga: lo que hubiera en memoria era de una sesión sin datos.
import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import Link from 'next/link';
import { Input } from '@/components/student/ui/Input';
import { Button } from '@/components/student/ui/Button';
import { supabasePortal } from '@/lib/db/supabase-portal';
import {
  confiarDispositivo, enviarCodigoCorreo, reabrirCorreo, verificarCodigoCorreo,
} from '@/lib/auth/doble-factor-acciones';
import { factoresVerificados } from '@/lib/auth/doble-factor-reglas';
import { CONTACTO_TENTARE } from '@/components/student/domain/NormasComunidad';
import { recordarEleccionCorreo } from '@/lib/student/doble-factor-portal';
import { verificarCodigoApp } from '@/lib/auth/codigo-app';
import { MINUTOS_CODIGO_CORREO } from '@/lib/auth/codigo-correo-reglas';

type Estado = { tipo: 'cargando' } | { tipo: 'sin-sesion' } | { tipo: 'listo'; email: string | null };
type Correo = { tipo: 'enviando' } | { tipo: 'enviado'; reenviarDesde: number } | { tipo: 'no-disponible'; mensaje: string };

async function tokenActual(): Promise<string | null> {
  const { data: { session } } = await supabasePortal.auth.getSession();
  return session?.access_token ?? null;
}

export function SegundoPaso({ slug, nombreEstudio, pideLaApp = false, alTerminar, alSalir, entrarHref }: {
  /** El estudio desde el que se entra (el correo va con su marca), o `null` desde la entrada de la app. */
  slug: string | null;
  nombreEstudio: string | null;
  /** Directo a la app de códigos (Perfil → Seguridad, para desactivarla). */
  pideLaApp?: boolean;
  /** Ya tiene el paso (o no lo necesitaba): a donde iba, recargando. */
  alTerminar: () => void;
  /** «Usar otra cuenta». */
  alSalir: () => Promise<void> | void;
  /** «Vuelve a entrar» si la sesión se ha ido. */
  entrarHref: string;
}) {

  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [metodo, setMetodo] = useState<'correo' | 'app'>(pideLaApp ? 'app' : 'correo');
  const [correo, setCorreo] = useState<Correo>({ tipo: 'enviando' });
  const [codigo, setCodigo] = useState('');
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ahora, setAhora] = useState(() => Date.now());

  // Quien la pinta pasa una función nueva en cada render: sin esto, el efecto de
  // arranque volvería a correr en cada uno.
  const irDentroAlArrancar = useEffectEvent(() => alTerminar());
  const irDentro = alTerminar;

  useEffect(() => {
    let vivo = true;
    void (async () => {
      const { data: { session } } = await supabasePortal.auth.getSession();
      if (!vivo) return;
      if (!session) { setEstado({ tipo: 'sin-sesion' }); return; }
      // Con el token: los factores salen del servidor y no de la sesión guardada.
      // Si la activó en otro móvil, la de este no lo sabe, y el servidor sí la
      // corta: con la copia local se iría dentro y volvería aquí, en bucle.
      // Si no se puede leer, NUNCA la copia local: es justo la que puede estar
      // vieja, y entrar a ciegas sería ese bucle. Se pide el código; si en
      // realidad no tiene la verificación, el servidor lo dice al mandarlo.
      let cuenta: { nivel: string | null; factores: number } | null = null;
      try {
        const [{ data: aal }, { data: { user } }] = await Promise.all([
          supabasePortal.auth.mfa.getAuthenticatorAssuranceLevel(session.access_token),
          supabasePortal.auth.getUser(session.access_token),
        ]);
        if (aal && user) cuenta = { nivel: aal.currentLevel, factores: factoresVerificados(user.factors) };
      } catch { cuenta = null; }
      if (!vivo) return;
      // Nada que pedir (también si se llega aquí con el enlace directo): sin factor de la CUENTA —el de la zona
      // interna de Tentare no cuenta— o esta sesión ya lo pasó.
      if (cuenta && (cuenta.factores === 0 || cuenta.nivel === 'aal2')) {
        // Se lo han quitado y este móvil aún lo recuerda: sin renovar, las guardias volverían a mandarla aquí.
        if (cuenta.factores === 0 && factoresVerificados(session.user.factors) > 0) await supabasePortal.auth.refreshSession().catch(() => undefined);
        irDentroAlArrancar(); return;
      }
      // Tiene un factor: se pide su código, aunque el dispositivo estuviera recordado (seguiría en `aal1`).
      if (cuenta) setMetodo('app');
      // Sin haber podido leerlo, como hasta ahora: dispositivo recordado o correo.
      else if (!pideLaApp && await confiarDispositivo(session.access_token) !== 'no') { irDentroAlArrancar(); return; }
      if (vivo) setEstado({ tipo: 'listo', email: session.user.email ?? null });
    })();
    return () => { vivo = false; };
  }, [pideLaApp]);

  const pedirCorreo = useCallback(async (reenviar: boolean) => {
    setCorreo({ tipo: 'enviando' }); setError(null);
    const token = await tokenActual();
    const r = token ? await enviarCodigoCorreo(token, reenviar, slug ?? undefined) : { tipo: 'error' as const, mensaje: 'Tu sesión ha caducado. Vuelve a entrar.' };
    if (r.tipo === 'enviado') { const t = Date.now(); setAhora(t); setCorreo({ tipo: 'enviado', reenviarDesde: t + r.esperaSegundos * 1000 }); return; }
    if (r.tipo === 'error') { setCorreo({ tipo: 'enviado', reenviarDesde: Date.now() }); setError(r.mensaje); return; }
    // El correo no vale en esta sesión (entró sin contraseña, cambió la
    // contraseña hace poco…): a la app, diciendo por qué.
    setCorreo({ tipo: 'no-disponible', mensaje: r.mensaje });
    setMetodo('app');
  }, [slug]);

  // Al llegar, el correo sale solo (el servidor no manda otro si hay uno vivo).
  const correoPedido = useRef(false);
  useEffect(() => {
    if (estado.tipo !== 'listo' || metodo !== 'correo' || correoPedido.current) return;
    correoPedido.current = true;
    void pedirCorreo(false);
  }, [estado.tipo, metodo, pedirCorreo]);

  const esperandoReenvio = correo.tipo === 'enviado' && correo.reenviarDesde > ahora;
  useEffect(() => {
    if (!esperandoReenvio) return;
    const t = setInterval(() => setAhora(Date.now()), 1000);
    return () => clearInterval(t);
  }, [esperandoReenvio]);

  const verificar = async () => {
    if (codigo.length !== 6 || trabajando) return;
    setTrabajando(true); setError(null);
    try {
      if (metodo === 'correo') {
        const token = await tokenActual();
        if (!token) { setError('Tu sesión ha caducado. Vuelve a entrar.'); return; }
        const r = await verificarCodigoCorreo(token, codigo, false);
        if (r.ok) { recordarEleccionCorreo(token); irDentro(); return; }
        setCodigo('');
        if (r.aLaApp) { setCorreo({ tipo: 'no-disponible', mensaje: r.mensaje }); setMetodo('app'); return; }
        setError(r.mensaje);
        return;
      }
      const r = await verificarCodigoApp(supabasePortal.auth, codigo);
      if (!r.ok) { setError(r.mensaje); setCodigo(''); return; }
      // Con la sesión ya en `aal2`: reabrir el correo si un cambio de contraseña lo había cerrado. Si falla,
      // solo significa que el correo seguirá cerrado.
      const token = await tokenActual();
      if (token) await reabrirCorreo(token);
      irDentro();
    } finally {
      setTrabajando(false);
    }
  };

  const salir = async () => { await alSalir(); };

  if (estado.tipo === 'cargando') {
    return <p className="t-meta" aria-busy="true">Comprobando tu sesión…</p>;
  }
  if (estado.tipo === 'sin-sesion') {
    return (
      <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <h2 className="t-h1">Vuelve a entrar</h2>
        <p className="t-meta">Tu sesión ha terminado. Entra con tu cuenta para continuar.</p>
        <Link href={entrarHref} className="btn btn--primary">Entrar</Link>
      </div>
    );
  }

  const segundos = correo.tipo === 'enviado' ? Math.max(0, Math.ceil((correo.reenviarDesde - ahora) / 1000)) : 0;
  const puedeVolverAlCorreo = !pideLaApp && correo.tipo !== 'no-disponible';

  return (
    <form onSubmit={(e) => { e.preventDefault(); void verificar(); }} style={{ display: 'flex', flexDirection: 'column', gap: 12 }} noValidate>
      <div>
        <h2 className="t-h1">Verificación en dos pasos</h2>
        <p className="t-meta" style={{ marginTop: 4, lineHeight: 1.5 }} aria-live="polite">
          {metodo === 'correo'
            ? correo.tipo === 'enviando'
              ? 'Enviándote un código a tu correo…'
              : <>Te hemos enviado un código de 6 dígitos a <b style={{ overflowWrap: 'anywhere' }}>{estado.email ?? 'tu correo'}</b>. Caduca en {MINUTOS_CODIGO_CORREO} minutos.</>
            : nombreEstudio
              ? <>Abre tu app de autenticación y escribe el código de <b>{nombreEstudio}</b>.</>
              : 'Abre tu app de autenticación y escribe su código.'}
        </p>
      </div>

      {metodo === 'app' && correo.tipo === 'no-disponible' && (
        <p className="note" data-testid="motivo-app">{correo.mensaje}</p>
      )}

      <Input
        label="Código de 6 dígitos" inputMode="numeric" autoComplete="one-time-code" maxLength={6} autoFocus
        value={codigo} onChange={(e) => { setCodigo(e.target.value.replace(/\D/g, '').slice(0, 6)); setError(null); }}
        error={error ?? undefined}
        style={{ letterSpacing: '.3em', fontVariantNumeric: 'lining-nums tabular-nums' }}
      />

      {metodo === 'correo' && (
        <p className="note" data-testid="aviso-correo">Con el código del correo, la app te volverá a pedir entrar cuando uses tu app de autenticación en otro sitio.</p>
      )}

      <Button type="submit" full loading={trabajando} disabled={codigo.length !== 6}>Verificar</Button>

      <div style={{ display: 'flex', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10, fontSize: 'var(--t-small)' }}>
        {metodo === 'correo' ? (
          <>
            <button
              type="button" onClick={() => void pedirCorreo(true)} disabled={correo.tipo !== 'enviado' || segundos > 0 || trabajando}
              style={{ border: 'none', background: 'none', padding: 0, fontWeight: 800, color: segundos > 0 || correo.tipo !== 'enviado' ? 'var(--muted-foreground)' : 'var(--accent)' }}
            >
              {segundos > 0 ? `Reenviar en ${segundos} s` : 'Reenviar el código'}
            </button>
            <button
              type="button" onClick={() => { setMetodo('app'); setCodigo(''); setError(null); }}
              style={{ border: 'none', background: 'none', padding: 0, fontWeight: 800, color: 'var(--accent)' }}
            >
              No tengo acceso a mi correo
            </button>
          </>
        ) : puedeVolverAlCorreo ? (
          <button
            type="button" onClick={() => { setMetodo('correo'); setCodigo(''); setError(null); }}
            style={{ border: 'none', background: 'none', padding: 0, fontWeight: 800, color: 'var(--accent)' }}
          >
            Prefiero recibirlo por correo
          </button>
        ) : <span />}
      </div>

      <p className="t-meta" style={{ textAlign: 'center', marginTop: 4 }}>
        ¿Has perdido el acceso a tu app y a tu correo? Habla con {nombreEstudio ?? 'tu estudio'}. Si formas parte del equipo de un estudio, escribe a {CONTACTO_TENTARE}.
      </p>
      <button
        type="button" onClick={() => void salir()}
        style={{ border: 'none', background: 'none', padding: 0, fontSize: 'var(--t-small)', fontWeight: 800, color: 'var(--muted-foreground)', textAlign: 'center' }}
      >
        Usar otra cuenta
      </button>
    </form>
  );
}

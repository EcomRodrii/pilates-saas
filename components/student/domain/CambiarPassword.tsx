'use client';

import { useState } from 'react';
import { useOnline } from '@/lib/student/useOnline';
import { useToast } from '@/components/student/ui/Toast';
import { useAuthStudent } from '@/lib/student/auth';
import { Input } from '@/components/student/ui/Input';
import { Button } from '@/components/student/ui/Button';
import { MINIMO_PASSWORD, motivoPasswordInvalida } from '@/lib/student/password-regla';
import { useCaptcha, ERROR_CAPTCHA } from '@/components/auth/turnstile-widget';
import { supabasePortal } from '@/lib/db/supabase-portal';
import { cortarAvisosDeOtros } from '@/lib/auth/cortar-avisos';

// Cambiar la contraseña desde dentro de la app. Lo usan la alumna
// (`/perfil/seguridad`) y la instructora (`/equipo/perfil/seguridad`): es la
// misma cuenta, así que es el mismo formulario.
//
// Antes no existía: el perfil no ofrecía nada y la única vía era el flujo de
// recuperación por correo, que es para cuando NO te acuerdas — hacer pasar por
// el buzón a quien sí se acuerda es un rodeo.
//
// ⚠️ Se pide la ACTUAL, y no es adorno: la comprueba la app. Con una sesión
// antigua llega además un código al correo. Ver `cambiarPassword`.
export function CambiarPassword({ slug }: { slug: string }) {
  const { online } = useOnline();
  const { toast } = useToast();
  const { cambiarPassword, recuperar } = useAuthStudent(slug);
  const { widget: captcha, pedirToken } = useCaptcha();
  const [enviando, setEnviando] = useState(false);
  const [enlace, setEnlace] = useState<{ enviadoA: string } | { fallo: string } | null>(null);

  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [repetida, setRepetida] = useState('');
  const [error, setError] = useState<{ campo: 'actual' | 'nueva' | 'repetida' | 'general'; texto: string } | null>(null);
  const [guardando, setGuardando] = useState(false);
  const [pideCodigo, setPideCodigo] = useState(false);
  const [codigo, setCodigo] = useState('');

  const puede = actual.length > 0 && nueva.length > 0 && repetida.length > 0 && online;

  const guardar = async () => {
    setError(null);
    const malo = motivoPasswordInvalida(nueva, repetida, actual);
    if (malo) { setError(malo); return; }

    setGuardando(true);
    const token = await pedirToken();
    if (token === null) { setGuardando(false); setError({ campo: 'general', texto: ERROR_CAPTCHA }); return; }
    const r = await cambiarPassword(actual, nueva, token || undefined, codigo.trim() || undefined);
    setGuardando(false);
    if ('error' in r) {
      // La actual equivocada señala SU campo: culpar a la nueva mandaría a
      // cambiarla cuando el problema está arriba.
      setError({ campo: r.error.includes('actual') ? 'actual' : 'general', texto: r.error });
      return;
    }
    if (r.pideCodigo) { setPideCodigo(true); return; }
    setActual(''); setNueva(''); setRepetida(''); setCodigo(''); setPideCodigo(false);
    toast('Contraseña cambiada ✓');
    // Igual que en el panel: los demás dispositivos salen y dejan de recibir avisos.
    const { error: sinCerrar } = await supabasePortal.auth.signOut({ scope: 'others' });
    const { data } = await supabasePortal.auth.getSession();
    if (sinCerrar || !await cortarAvisosDeOtros(data.session?.access_token)) {
      setError({ campo: 'general', texto: 'La contraseña ha cambiado, pero no hemos podido cerrar del todo tus otros dispositivos.' });
    }
  };

  // Quien no se acuerda de la actual no tiene que salir a buscar nada: el enlace va a su propio correo.
  const olvidada = async () => {
    setEnlace(null);
    setEnviando(true);
    try {
      const { data } = await supabasePortal.auth.getSession();
      const email = data.session?.user.email;
      if (!email) { setEnlace({ fallo: 'No hemos podido saber tu correo. Cierra sesión y vuelve a entrar.' }); return; }
      const token = await pedirToken();
      if (token === null) { setEnlace({ fallo: ERROR_CAPTCHA }); return; }
      const r = await recuperar(email, token || undefined);
      setEnlace('error' in r ? { fallo: r.error } : { enviadoA: email });
    } finally {
      setEnviando(false);
    }
  };

  return (
    <div className="px stack" style={{ ['--gap' as string]: 'var(--s-3)', marginTop: 14, maxWidth: 520 }}>
      <p className="t-small t-dim">
        Cambia la contraseña con la que entras. Te pedimos la actual para asegurarnos de que eres tú, y se cierra la sesión en tus demás dispositivos.
      </p>

      <Input
        label="Contraseña actual" type="password" autoComplete="current-password"
        value={actual} onChange={(e) => { setActual(e.target.value); setError(null); }}
        error={error?.campo === 'actual' ? error.texto : undefined}
      />
      <Input
        label="Nueva contraseña" type="password" autoComplete="new-password"
        value={nueva} onChange={(e) => { setNueva(e.target.value); setError(null); }}
        hint={`Al menos ${MINIMO_PASSWORD} caracteres.`}
        error={error?.campo === 'nueva' ? error.texto : undefined}
      />
      <Input
        label="Repite la nueva" type="password" autoComplete="new-password"
        value={repetida} onChange={(e) => { setRepetida(e.target.value); setError(null); }}
        error={error?.campo === 'repetida' ? error.texto : undefined}
      />

      {pideCodigo && (
        <>
          <p role="status" className="note">Te hemos enviado un código a tu correo. Escríbelo y vuelve a pulsar.</p>
          <Input
            label="Código del correo" inputMode="numeric" autoComplete="one-time-code"
            value={codigo} onChange={(e) => { setCodigo(e.target.value); setError(null); }}
            hint="Caduca en unos minutos. Para recibir otro, déjalo vacío y vuelve a pulsar."
          />
        </>
      )}

      {error?.campo === 'general' && (
        <p role="alert" className="note note--warn" data-testid="error-general">{error.texto}</p>
      )}

      <Button full loading={guardando} disabled={!puede} onClick={() => void guardar()} style={{ marginTop: 'var(--s-1)' }}>
        {online ? 'Cambiar la contraseña' : 'Sin conexión'}
      </Button>

      {enlace && 'enviadoA' in enlace ? (
        <p role="status" className="note">Te hemos enviado un enlace a <b>{enlace.enviadoA}</b> para crear una contraseña nueva.</p>
      ) : (
        <>
          <Button variant="ghost" full loading={enviando} disabled={!online} onClick={() => void olvidada()}>He olvidado mi contraseña</Button>
          {enlace && <p role="alert" className="note note--warn">{enlace.fallo}</p>}
        </>
      )}
      {captcha}
    </div>
  );
}

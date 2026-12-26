'use client';

import { useEffect, useId, useState } from 'react';
import { Check, Loader2 } from 'lucide-react';
import { OtpInput } from '@/components/auth/otp-input';
import { Input } from '@/components/ui/input';
import { buzonDe } from '@/lib/alta/buzon';
import { codigoCompleto, formatearCuentaAtras, LONGITUD_OTP } from '@/lib/otp-utils';

// Coincide con `max_frequency` de supabase/config.toml (1 min) — el
// contador no inventa un número, refleja el cooldown real del servidor. Si
// se reenvía antes de que el servidor lo permita, gotrue lo rechaza igual;
// el contador solo evita el viaje a pedirlo de más.
const COOLDOWN_REENVIO_SEGUNDOS = 60;

export interface OtpVerificacionProps {
  email: string;
  /** Verifica el código contra el servidor. `null` en errorCode = fallo de red/desconocido. */
  onVerificar: (codigo: string, contrasena?: string) => Promise<{ error: string | null; errorCode: 'INVALIDO' | 'DEMASIADOS_INTENTOS' | null }>;
  /** El padre ya tiene el captcha resuelto — aquí solo se orquesta el cooldown/feedback. */
  onReenviar: () => Promise<{ error: string | null }>;
  onCambiarEmail: () => void;
  /** Se llama tras el breve feedback de éxito — el padre decide a dónde sigue. */
  onVerificado: () => void;
  /** El sitio que lo incrusta (SeccionRegistro, landing de Network) ya pinta
   *  su propia tarjeta blanca alrededor — sin esto quedaban dos tarjetas
   *  anidadas, una dentro de otra. `/login` y el paso 1 del wizard de
   *  Network SÍ necesitan la tarjeta propia (no hay ninguna otra alrededor). */
  sinTarjeta?: boolean;
  /** La pantalla que lo incrusta ya dice a dónde se mandó el código (el alta
   *  nueva: «Revisa tu correo»). Sin esto, el titular salía dos veces. */
  sinCabecera?: boolean;
  /** Al escribir (o pegar) la sexta cifra se comprueba sola, sin pulsar el
   *  botón (el alta nueva: «al escribir la última, el estudio se monta solo»).
   *  El botón sigue ahí para quien lo busque. */
  verificarAlCompletar?: boolean;
  /** La contraseña elegida ya no está en memoria (se recargó): se vuelve a pedir, para que siga siendo la suya. */
  pedirContrasena?: boolean;
  /** `alta`: el dibujo del alta de Tentare (components/alta-nueva/foco/alta.css). Mismo comportamiento, otra piel:
   *  la pantalla que lo incrusta ya pone el título, el email y «Cambiar email». */
  apariencia?: 'panel' | 'alta';
  /** Cuántas cifras lleva: el alta va llenando su línea de pasos. */
  onCifras?: (n: number) => void;
}

type Estado = 'rellenando' | 'verificando' | 'exito' | 'error';

export function OtpVerificacion({
  email, onVerificar, onReenviar, onCambiarEmail, onVerificado, sinTarjeta, sinCabecera, verificarAlCompletar, pedirContrasena, apariencia = 'panel', onCifras,
}: OtpVerificacionProps) {
  const [contrasena, setContrasena] = useState('');
  const idContrasena = useId();
  const [digitos, setDigitos] = useState<string[]>(Array(LONGITUD_OTP).fill(''));
  const [estado, setEstado] = useState<Estado>('rellenando');
  const [errorMsg, setErrorMsg] = useState('');
  const [segundosBloqueo, setSegundosBloqueo] = useState(0);
  const [cooldown, setCooldown] = useState(0);
  const [reenviando, setReenviando] = useState(false);
  const [avisoReenvio, setAvisoReenvio] = useState('');

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setInterval(() => setCooldown(c => Math.max(0, c - 1)), 1000);
    return () => clearInterval(t);
  }, [cooldown]);

  // El bloqueo por demasiados intentos lo decide el servidor (rate limit por
  // email, ver /api/auth/otp/verificar) — este contador SOLO refleja lo que
  // ya pasó, no impone un límite propio del lado del cliente (fácil de
  // saltarse y no serviría de nada). Cuenta atrás en estado (no `Date.now()`
  // calculado en cada render, que el React Compiler rechaza por impuro).
  useEffect(() => {
    if (segundosBloqueo <= 0) return;
    const t = setInterval(() => setSegundosBloqueo(s => Math.max(0, s - 1)), 1000);
    return () => clearInterval(t);
  }, [segundosBloqueo]);

  const codigo = codigoCompleto(digitos);
  const bloqueado = segundosBloqueo > 0;
  // 8 es el mínimo del proyecto.
  const faltaContrasena = !!pedirContrasena && contrasena.length < 8;

  function vaciar() {
    setDigitos(Array(LONGITUD_OTP).fill(''));
    onCifras?.(0);
  }

  async function verificar(codigoAVerificar: string) {
    setEstado('verificando');
    setErrorMsg('');
    const r = await onVerificar(codigoAVerificar, pedirContrasena ? contrasena : undefined);
    if (!r.error) {
      setEstado('exito');
      // Feedback breve y ya — nada de pasos intermedios innecesarios.
      setTimeout(onVerificado, 550);
      return;
    }
    setEstado('error');
    setErrorMsg(r.error);
    if (r.errorCode === 'DEMASIADOS_INTENTOS') {
      setSegundosBloqueo(15 * 60);
    } else {
      // Código incorrecto: se borra para que la corrección sea inmediata,
      // sin tener que limpiar 6 recuadros a mano.
      vaciar();
      // Las casillas estaban deshabilitadas mientras se comprobaba, así que el foco se había perdido.
      if (apariencia === 'alta') setTimeout(() => document.querySelector<HTMLElement>('.al-cel input')?.focus(), 60);
    }
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!codigo || faltaContrasena || estado === 'verificando' || estado === 'exito' || bloqueado) return;
    void verificar(codigo);
  }

  async function handleReenviar() {
    setReenviando(true);
    setAvisoReenvio('');
    setErrorMsg('');
    const r = await onReenviar();
    setReenviando(false);
    if (r.error) { setErrorMsg(r.error); return; }
    // Auditoría 22ª pasada (3-sep-2026), S-1: esto llamaba a
    // `/api/auth/otp/reenviado`, que BORRABA el cerrojo antifuerza-bruta del
    // servidor con solo `{email}` en el cuerpo — sin captcha ni sesión, sin
    // ninguna prueba de que el reenvío hubiera pasado por aquí de verdad.
    // Cualquiera podía resetear el contador de intentos de CUALQUIER email a
    // voluntad, vaciando de contenido el límite de 6 intentos/15min que existe
    // precisamente porque gotrue solo limita por IP, no por email. Se retira
    // el endpoint entero en vez de intentar arreglarlo: el contador ahora solo
    // se resetea de la única forma segura, cuando `/api/auth/otp/verificar`
    // tiene éxito de verdad (dentro de esa ruta). El coste es de UX, no de
    // seguridad — quien falló varias veces y pide un código nuevo puede
    // toparse antes con el bloqueo de 15 min— y solo se ve tras fallar varias
    // veces de verdad, no en el camino normal.
    setSegundosBloqueo(0);
    setCooldown(COOLDOWN_REENVIO_SEGUNDOS);
    vaciar();
    setEstado('rellenando');
    setAvisoReenvio('Código reenviado. Revisa tu correo.');
  }

  function alCambiar(d: string[]) {
    setDigitos(d);
    onCifras?.(d.filter(Boolean).length);
    if (estado === 'error') { setEstado('rellenando'); setErrorMsg(''); }
    // Con la sexta cifra se comprueba sola. Solo cuando se COMPLETA
    // en este cambio (no si ya lo estaba), y nunca bloqueado ni con
    // una comprobación en marcha: el servidor cuenta los intentos.
    const completo = codigoCompleto(d);
    if (verificarAlCompletar && completo && !codigo && !faltaContrasena && !bloqueado && estado !== 'verificando' && estado !== 'exito') {
      void verificar(completo);
    }
  }

  const ocupado = estado === 'verificando' || estado === 'exito';

  if (apariencia === 'alta') {
    const aviso = bloqueado
      ? 'Demasiados intentos. Pide un código nuevo o vuelve a probar en 15 minutos.'
      : errorMsg
        || (estado === 'verificando' ? 'Comprobando…'
          : estado === 'exito' ? 'Código correcto.'
          : avisoReenvio || (faltaContrasena ? 'Escribe tu contraseña y después el código.' : 'Escríbelo o pégalo: entra solo al completarlo.'));
    const buzon = buzonDe(email);
    return (
      <>
        <form className="al-grupo" onSubmit={handleSubmit}>
          {pedirContrasena && (
            <div className="al-campo">
              <label htmlFor={idContrasena}>Tu contraseña</label>
              <input
                id={idContrasena} type="password" autoComplete="new-password" className="al-ent" value={contrasena} data-al-primero="" autoFocus
                onChange={(e) => setContrasena(e.target.value)} disabled={ocupado}
              />
              <p className="al-pista">La que acabas de elegir (8 caracteres o más). Si no la recuerdas, escribe otra que sea segura; si luego no entra, créala desde «¿Olvidaste tu contraseña?».</p>
            </div>
          )}
          <div className="al-junto">
            <OtpInput
              apariencia="alta" estado={bloqueado ? 'error' : estado} valor={digitos} onCambiar={alCambiar}
              disabled={ocupado || bloqueado} error={estado === 'error'} autoFocus={!pedirContrasena}
            />
            {/* La cuenta atrás, fuera de la zona viva: un lector de pantalla la leería cada segundo. */}
            <p className={`al-pista${bloqueado || errorMsg ? ' al-err' : ''}`}>
              <span role="status">{aviso}</span>
              {bloqueado && <> <span role="timer">Quedan {formatearCuentaAtras(segundosBloqueo)}.</span></>}
            </p>
          </div>
          <button type="submit" className="al-btn al-negro al-lleno" disabled={!codigo || faltaContrasena || ocupado || bloqueado}>
            {estado === 'verificando' && <span className="al-rueda" aria-hidden />}
            {estado === 'verificando' ? 'Verificando…' : estado === 'exito' ? 'Verificado' : 'Verificar correo'}
          </button>
        </form>
        {buzon && (
          <a className="al-btn al-claro al-lleno" href={buzon.url} target="_blank" rel="noopener noreferrer">Abrir {buzon.nombre}</a>
        )}
        <div>
          <p className="al-pista">¿No lo ves? Mira en Promociones o en Spam. Caduca en 10 minutos.</p>
          <button type="button" className="al-txt al-txt-margen" disabled={cooldown > 0 || reenviando || estado === 'exito'} onClick={() => void handleReenviar()}>
            {reenviando ? 'Enviando…' : cooldown > 0 ? `Reenviar el código en ${formatearCuentaAtras(cooldown)}` : 'Reenviar el código'}
          </button>
        </div>
      </>
    );
  }

  return (
    <div className={sinTarjeta ? 'w-full' : 'w-full max-w-sm'}>
      <div className={sinTarjeta ? '' : 'bg-white rounded-2xl p-6'} style={sinTarjeta ? undefined : { border: '1px solid #E7E7E0', boxShadow: '0 30px 60px -30px rgba(26,26,26,.18)' }}>
        {!sinCabecera && (
          <>
            <h2 className="text-[16px] font-semibold text-[#1A1A1A] mb-1.5">Verifica tu correo</h2>
            <p className="text-[13.5px] text-[#63635D] mb-6 leading-relaxed">
              Hemos enviado un código de verificación de 6 dígitos a{' '}
              <span className="font-semibold text-[#1A1A1A] break-all">{email}</span>
            </p>
          </>
        )}

        <form onSubmit={handleSubmit}>
          {pedirContrasena && (
            <div className="mb-4">
              <label htmlFor={idContrasena} className="block text-[13px] font-semibold text-[#3A3A34] mb-1.5">Tu contraseña</label>
              <Input
                id={idContrasena} type="password" autoComplete="new-password" autoFocus value={contrasena}
                onChange={(e) => setContrasena(e.target.value)} disabled={estado === 'verificando' || estado === 'exito'}
              />
              <p className="mt-1.5 text-[12.5px] text-[#8E8E86]">La que acabas de elegir (8 caracteres o más). Si no la recuerdas, escribe otra que sea segura; si luego no entra, créala desde «¿Olvidaste tu contraseña?».</p>
            </div>
          )}
          <OtpInput
            valor={digitos}
            onCambiar={alCambiar}
            disabled={ocupado || bloqueado}
            error={estado === 'error'}
            autoFocus={!pedirContrasena}
          />

          <div className="mt-4 min-h-[20px]">
            {bloqueado && (
              <p className="text-[13px] text-destructive text-center">
                Demasiados intentos. Vuelve a probar en {formatearCuentaAtras(segundosBloqueo)}, o pide un código nuevo.
              </p>
            )}
            {!bloqueado && errorMsg && (
              <p className="text-[13px] text-destructive text-center">{errorMsg}</p>
            )}
            {!bloqueado && !errorMsg && avisoReenvio && (
              <p className="text-[13px] text-center" style={{ color: '#22251A' }}>{avisoReenvio}</p>
            )}
          </div>

          <button
            type="submit"
            disabled={!codigo || faltaContrasena || estado === 'verificando' || estado === 'exito' || bloqueado}
            className="w-full mt-2 py-3 rounded-full text-[14px] font-bold text-white transition-all hover:brightness-110 disabled:opacity-40 flex items-center justify-center gap-2"
            style={{ background: estado === 'exito' ? 'var(--brand-medio, var(--brand))' : 'var(--brand)', color: 'var(--brand-foreground)', boxShadow: '0 10px 22px color-mix(in srgb, var(--brand) 28%, transparent)' }}
          >
            {estado === 'verificando' && <Loader2 size={16} className="animate-spin" />}
            {estado === 'exito' && <Check size={16} />}
            {estado === 'verificando' ? 'Verificando…' : estado === 'exito' ? 'Verificado' : 'Verificar correo'}
          </button>
        </form>

        <div className="mt-5 text-center">
          {cooldown > 0 ? (
            <p className="text-[12.5px] text-[#8E8E86]">Reenviar código en {formatearCuentaAtras(cooldown)}</p>
          ) : (
            <button
              type="button"
              disabled={reenviando || estado === 'exito'}
              onClick={() => void handleReenviar()}
              className="text-[12.5px] font-semibold text-[#3A3A34] hover:underline disabled:opacity-60"
            >
              {reenviando ? 'Enviando…' : '¿No has recibido el código? Reenviar código'}
            </button>
          )}
        </div>

        <p className="mt-3 text-center text-[12px] text-[#A8A89F]">
          ¿Has introducido un correo incorrecto?{' '}
          <button type="button" onClick={onCambiarEmail} className="font-semibold text-[#3A3A34] hover:underline">
            Cambiar correo
          </button>
        </p>
      </div>
    </div>
  );
}

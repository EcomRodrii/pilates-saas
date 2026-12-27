'use client';

import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useAuth } from '@/lib/auth-context';
import { authHeader, publicarThemeApi } from '@/lib/api-client';
import { supabase } from '@/lib/db/supabase';
import { dbCreateStudio, dbUpdateStudio, setCurrentStudioId } from '@/lib/supabase-data';
import { LOGO_MAX_BYTES, subirLogoEstudio, validarImagenMarca } from '@/lib/portal-storage';
import { asociarEstudio, capturarEvento, identificar, vincularEstudio } from '@/lib/posthog-cliente';
import { capturarExcepcion } from '@/lib/sentry-cliente';
import { registrarAltaCompletada } from '@/lib/meta-pixel-cliente';
import { CLAVE_ORIGEN_ALTA } from '@/lib/landing/medicion';
import { CLAVE_ORIGEN_IA } from '@/lib/landing/origen-ia';
import { GRATIS_RESERVAS_MES } from '@/lib/landing/founding-gratis';
import { TRIAL_DIAS } from '@/lib/billing/trial';
import { VERSION_TEXTOS_LEGALES } from '@/lib/legal-info';
import { leerEmailOtpPendiente, olvidarEmailOtpPendiente, recordarEmailOtpPendiente } from '@/lib/auth/otp-pendiente';
import { ERROR_CAPTCHA, useCaptcha } from '@/components/auth/turnstile-widget';
import { OtpVerificacion } from '@/components/auth/otp-verificacion';
import { useIntencionPlan } from '@/components/alta/use-intencion-plan';
import { usePlanDeLaWeb } from '@/components/alta/bienvenida/use-plan-de-la-web';
import { textoPlanElegido } from '@/components/alta/texto-plan-elegido';
import { conMenosMovimiento } from '@/components/alta-nueva/foco/use-paso';
import { colorDelLogo } from '@/lib/alta/color-del-logo';
import { marcarSalidaAProveedor } from '@/lib/alta/desde-el-alta';
import { alAlta, guardarIntencion, guardarParaVolver, METADATO_PLAN, metadatoDe, olvidarIntencion, rutaLogin, rutaPago, type IntencionPlan } from '@/lib/alta/intencion-plan';
import { avisarProgresoAlta } from '@/lib/alta/progreso-cliente';
import {
  errorDeCampo, guardarBorradorAltaNueva, leerBorradorAltaNueva, mensajeDeErrorAlta, metadataDelAlta, olvidarBorradorAltaNueva, sugerirEmail,
} from '@/lib/alta/registro';
import { erroresDonde, limpiarDonde } from '@/lib/alta/tu-estudio';
import { cambiarPantalla } from '@/components/alta/bienvenida/cambiar-pantalla';
import { Marco, orden, Titulo, type EstadoBoton, type PantallaBienvenida } from '@/components/alta/bienvenida/piezas';
import { PantallaRegistro } from '@/components/alta/bienvenida/pantalla-registro';
import { PantallaEstudio, PantallaNecesidades, PantallaPlan, type DatosEstudio, type LogoElegido } from '@/components/alta/bienvenida/pantallas-estudio';
import { useTerminarAlta } from '@/components/alta/bienvenida/use-terminar-alta';

// ─────────────────────────────────────────────────────────────────────────────
// El alta (27-dic-2026, encargo de Marcos: «el mismo diseño que Shopify», en menos de un minuto). Una sola página:
//
//   registro → código del correo → su estudio → su plan → «¿Cómo podemos ayudarte?» → el panel
//
// Lo que sostiene cada tramo, y no se puede perder al tocarla:
//   · `pending_studio` viaja en la cuenta SIN nombre: el trigger de auth.users apunta el alta con él (versión, llegada, textos
//     aceptados). El estudio se crea en «Tu estudio», ya con sesión. Si cierra antes, al volver a entrar /login la trae aquí;
//   · el botón entra en espera ANTES de pedir el token del captcha invisible, que tarda segundos;
//   · el borrador guarda el correo y el nombre del estudio, nunca la contraseña;
//   · `dbCreateStudio` es idempotente por propietaria y nombre. Si falla sin saber si llegó a crearlo, antes de reintentar se
//     pregunta si ya tiene estudio: con otro nombre crearía un segundo;
//   · lo que falle después de crear el estudio (el logo, su nombre) se reintenta sin repetir lo que ya salió bien;
//   · la última pantalla sella `bienvenida_vista_en`. Quien cierra antes la encuentra en el panel (`RetomarBienvenida`).
// ─────────────────────────────────────────────────────────────────────────────

const DUDA = 'Hola, estoy creando mi estudio en Tentare y tengo una duda:';
const ERROR_RED = 'No hemos podido conectar. Revisa tu conexión e inténtalo otra vez.';
const VACIO: DatosEstudio = { estudio: '', persona: '', calle: '', cp: '', ciudad: '' };
const espera = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const texto = (v: unknown) => (typeof v === 'string' ? v.trim() : '');

function deLaPestana(clave: string): string | null {
  try { return window.sessionStorage.getItem(clave); } catch { return null; }
}
const leerLlegada = () => deLaPestana(CLAVE_ORIGEN_ALTA);

/** ¿Esta cuenta ya tiene adónde entrar? La misma pregunta que hace /login. `null`: no se sabe. */
async function preguntarDestino(): Promise<{ tipo?: string; destino?: string } | null> {
  try {
    const r = await fetch('/api/auth/destino-post-login?producto=software', { headers: await authHeader() });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** «Tu cuenta está activa»: el servidor decide si toca. Si no sale, el alta sigue igual. */
async function pedirCorreoCuentaActiva() {
  try {
    const cabecera = await authHeader();
    if ('Authorization' in cabecera) await fetch('/api/alta/estudio-creado', { method: 'POST', headers: cabecera, keepalive: true });
  } catch { /* no es del alta */ }
}

export function Alta({ version, foundingGratis, intencion = null, conApple, vieneConSesion }: {
  version: 'v2' | 'v2_prueba';
  foundingGratis: boolean;
  intencion?: IntencionPlan | null;
  conApple: boolean;
  /** /login la manda con la sesión abierta y sin estudio (entró con Google o Apple): no se le enseña el registro ni un instante. */
  vieneConSesion: boolean;
}) {
  // Con prueba de días no se elige plan al llegar: solo cuenta con el alta gratis.
  const recordada = useIntencionPlan(intencion);
  const elegido = foundingGratis ? recordada : null;
  const plan = usePlanDeLaWeb(elegido, foundingGratis);
  const auth = useAuth();
  const { widget: captcha, pedirToken } = useCaptcha();
  const usuarioId = auth.session?.user?.id ?? null;

  const [pantalla, setPantalla] = useState<PantallaBienvenida>(vieneConSesion ? 'estudio' : 'registro');
  const [comprobando, setComprobando] = useState(vieneConSesion);
  /** Todavía no se ha movido de la primera: la pintó el servidor y no se anima. */
  const [movida, setMovida] = useState(false);
  const [viva, setViva] = useState(false);

  // ── Registro ──
  const [email, setEmail] = useState('');
  const [contrasena, setContrasena] = useState('');
  const [tocado, setTocado] = useState({ email: false, contrasena: false });
  const [conClave, setConClave] = useState(false);
  const [ver, setVer] = useState(false);
  const [estado, setEstado] = useState<EstadoBoton>('quieto');
  const [proveedor, setProveedor] = useState<'google' | 'apple' | null>(null);
  const [error, setError] = useState<ReactNode>(null);
  const [emailOtp, setEmailOtp] = useState('');
  const refEmail = useRef<HTMLInputElement>(null);
  const refContrasena = useRef<HTMLInputElement>(null);
  /** La cuenta la ha creado esta misma página: la sesión que aparece es la suya y no hay que preguntar nada. */
  const cuentaNuevaAqui = useRef(false);

  // ── Su estudio ──
  const [conSesion, setConSesion] = useState(vieneConSesion);
  const [datos, setDatos] = useState<DatosEstudio>(VACIO);
  const [errorEstudio, setErrorEstudio] = useState('');
  const [errorPersona, setErrorPersona] = useState('');
  const refPersona = useRef<HTMLInputElement>(null);
  const [aviso, setAviso] = useState<ReactNode>('');
  const [conDireccion, setConDireccion] = useState(false);
  const [logo, setLogo] = useState<LogoElegido | null>(null);
  const [errorLogo, setErrorLogo] = useState('');
  const archivoLogo = useRef<File | null>(null);
  const refEstudio = useRef<HTMLInputElement>(null);
  const [creado, setCreado] = useState<{ id: string; nombre: string } | null>(null);
  const hecho = useRef(new Set<'cuenta' | 'direccion' | 'logo'>());

  const ir = (a: PantallaBienvenida, ademas?: () => void) => cambiarPantalla(() => { ademas?.(); setMovida(true); setPantalla(a); });

  // ── Lo que dejó a medias, y lo escrito antes de que React respondiera ──
  // En un móvil lento el formulario se ve antes de responder: lo tecleado entonces solo está en el DOM y el siguiente render lo
  // borraría. En un efecto y no en el `useState`: el primer render tiene que coincidir con el HTML del servidor.
  useLayoutEffect(() => {
    const tecleado = refEmail.current?.value ?? '';
    const guardado = leerBorradorAltaNueva();
    const otp = leerEmailOtpPendiente();
    setEmail(tecleado || guardado?.email || otp || '');
    if (guardado?.nombre) setDatos((d) => ({ ...d, estudio: d.estudio || guardado.nombre }));
    // La cuenta YA existe y el código YA se mandó: registrarse otra vez acabaría en «ya hay una cuenta».
    if (otp && !vieneConSesion) { setEmailOtp(otp); setConClave(true); setPantalla('codigo'); }
    setViva(true);
  }, [vieneConSesion]);

  const iniciada = useRef(false);
  useEffect(() => {
    if (iniciada.current) return;
    iniciada.current = true;
    capturarEvento('alta_estudio_iniciada', {
      desde: leerLlegada() ?? 'directo', version, origen_ia: deLaPestana(CLAVE_ORIGEN_IA) ?? 'ninguno', plan_elegido: intencion?.plan ?? 'gratis',
    });
  }, [version, intencion]);

  /** Rellena lo que ya se sabe de la cuenta (el nombre que da Google, o el estudio que dejó sin montar). */
  async function conocerCuenta() {
    const { data } = await supabase.auth.getSession();
    const m = data.session?.user?.user_metadata ?? {};
    setDatos((d) => ({ ...d, estudio: d.estudio || texto(m.pending_studio?.nombre), persona: d.persona || texto(m.nombre) || texto(m.full_name) || texto(m.name) }));
  }

  // ── ¿Llega con la sesión abierta? Con estudio, a su panel; sin él, a ponerle nombre ──
  useEffect(() => {
    if (auth.loading || cuentaNuevaAqui.current) return;
    if (!usuarioId) {
      // La mandaron aquí con sesión y ya no la hay: el registro de siempre.
      // eslint-disable-next-line react-hooks/set-state-in-effect -- la sesión es una fuente externa y esto pasa una vez.
      if (comprobando) { setComprobando(false); setConSesion(false); setPantalla('registro'); }
      return;
    }
    if (pantalla !== 'registro' && !comprobando) return;
    let cancelado = false;
    void (async () => {
      const r = await preguntarDestino();
      if (cancelado || cuentaNuevaAqui.current) return;
      if (r?.tipo === 'entra') {
        const aPagar = intencion && foundingGratis && (!r.destino || r.destino === '/dashboard');
        window.location.href = aPagar ? rutaPago(intencion) : r.destino ?? '/dashboard';
        return;
      }
      // Sin respuesta no se monta nada sobre una cuenta que quizá ya tiene estudio: `crearEstudio` vuelve a preguntar.
      capturarEvento('alta_estudio_con_sesion');
      void avisarProgresoAlta('inicio', undefined, { version });
      await conocerCuenta();
      if (cancelado) return;
      void cambiarPantalla(() => { setConSesion(true); setComprobando(false); setMovida(true); setPantalla('estudio'); });
    })();
    return () => { cancelado = true; };
  }, [auth.loading, usuarioId, pantalla, comprobando, version, intencion, foundingGratis]);

  useEffect(() => {
    if (viva && !creado) guardarBorradorAltaNueva({ nombre: datos.estudio, email });
  }, [viva, creado, datos.estudio, email]);

  // «Atrás» desde el panel puede devolver esta página congelada, con la animación acabada: se vuelve a cargar y ella decide.
  useEffect(() => {
    const alVolver = (e: PageTransitionEvent) => { if (e.persisted) window.location.reload(); };
    window.addEventListener('pageshow', alVolver);
    return () => window.removeEventListener('pageshow', alVolver);
  }, []);

  // Qué campo toca, cuándo escribe y si sale válido. Nunca lo escrito.
  const medidos = useRef(new Set<string>());
  function medir(campo: 'email' | 'contrasena', accion: 'enfoca' | 'escribe' | 'sale') {
    const valor = campo === 'email' ? email : contrasena;
    if (accion === 'sale' && valor) setTocado((t) => ({ ...t, [campo]: true }));
    if (medidos.current.has(`${campo}:${accion}`)) return;
    medidos.current.add(`${campo}:${accion}`);
    capturarEvento('alta_estudio_campo', { campo, accion, ...(accion === 'sale' ? { valido: !(campo === 'email' ? malEmail : malContrasena) } : {}) });
  }

  const registro = { nombre: '', email, contrasena };
  const malEmail = errorDeCampo('email', registro);
  const malContrasena = errorDeCampo('contrasena', registro);

  function conCorreo(e: FormEvent) {
    e.preventDefault();
    if (estado !== 'quieto') return;
    if (malEmail) {
      setTocado((t) => ({ ...t, email: true }));
      capturarEvento('alta_estudio_envio', { resultado: 'invalido', campo: 'email' });
      refEmail.current?.focus();
      return;
    }
    if (!conClave) {
      // Dentro del mismo toque: así iOS deja el teclado puesto.
      flushSync(() => { setError(null); setConClave(true); });
      refContrasena.current?.focus({ preventScroll: true });
      return;
    }
    if (malContrasena) { refContrasena.current?.focus(); return; }
    void crearCuenta();
  }

  async function crearCuenta() {
    cuentaNuevaAqui.current = true;
    setError(null);
    setEstado('gira');
    const falla = (resultado: string, mensaje: ReactNode) => {
      cuentaNuevaAqui.current = false;
      capturarEvento('alta_estudio_envio', { resultado });
      setError(mensaje);
      setEstado('quieto');
    };
    try {
      const token = await pedirToken();
      if (token === null) { falla('captcha', ERROR_CAPTCHA); return; }
      const correo = email.trim();
      const r = await auth.signUp(correo, contrasena, {
        ...metadataDelAlta({ version, llegada: leerLlegada(), condicionesVersion: VERSION_TEXTOS_LEGALES }),
        ...(elegido ? { [METADATO_PLAN]: metadatoDe(elegido) } : {}),
      }, token ?? undefined);
      // gotrue contesta 200 con un usuario fantasma y NO manda nada: decir «revisa tu correo» sería mentir.
      if (r.yaRegistrado) {
        falla('ya_registrado', <>Ya hay una cuenta con este correo. <a href={rutaLogin(elegido)}>Inicia sesión</a> y sigues desde donde lo dejaste.</>);
        return;
      }
      if (r.error) { falla('error_alta', mensajeDeErrorAlta(r.error)); return; }
      if (r.userId) {
        identificar(r.userId);
        capturarEvento('alta_estudio_cuenta_creada', { version, desde: leerLlegada() ?? 'directo' });
      }
      if (r.needsConfirmation) recordarEmailOtpPendiente(correo);
      setEstado('listo');
      await espera(conMenosMovimiento() ? 0 : 380);
      await ir(r.needsConfirmation ? 'codigo' : 'estudio', () => { setEmailOtp(correo); setEstado('quieto'); });
    } catch {
      falla('red', ERROR_RED);
    }
  }

  async function conProveedor(cual: 'google' | 'apple') {
    setError(null);
    setProveedor(cual);
    guardarParaVolver(elegido);
    marcarSalidaAProveedor();
    // Vuelve a /login: es la dirección que tiene autorizada el proveedor, y de ahí viene aquí con la sesión puesta.
    const { error: e } = await (cual === 'google' ? auth.signInWithGoogle('/login') : auth.signInWithApple('/login')).catch(() => ({ error: ERROR_RED }));
    if (!e) return;
    setError(/missing OAuth secret|Unsupported provider|provider is not enabled/i.test(e)
      ? `Entrar con ${cual === 'google' ? 'Google' : 'Apple'} no está disponible ahora mismo. Sigue con tu correo.` : e);
    setProveedor(null);
  }

  function elegirLogo(f: File | null) {
    if (logo) URL.revokeObjectURL(logo.url);
    const mal = f ? validarImagenMarca(f, LOGO_MAX_BYTES) : null;
    archivoLogo.current = f && !mal ? f : null;
    hecho.current.delete('logo');
    setErrorLogo(mal ?? '');
    setLogo(f && !mal ? { nombre: f.name, url: URL.createObjectURL(f) } : null);
  }

  /** El proveedor del panel, montado en la raíz, puede vaciar el estudio actual mientras resuelve la sesión: se fija antes de cada escritura. */
  const escribir = (id: string, cambios: Parameters<typeof dbUpdateStudio>[0]) => { setCurrentStudioId(id); return dbUpdateStudio(cambios); };

  async function guardarLogo(id: string, f: File): Promise<boolean> {
    const r = await subirLogoEstudio(id, f);
    if ('error' in r) return false;
    if (!(await escribir(id, { logoUrl: r.url })).ok) return false;
    // El color y el icono de la pestaña salen del logo. Si no se puede, el logo ya está y todo se cambia en Configuración.
    try {
      const color = await colorDelLogo(f);
      if (color) await publicarThemeApi({ primary: color });
    } catch (e) { capturarExcepcion(e, { tags: { area: 'onboarding' } }); }
    void authHeader().then((h) => fetch('/api/onboarding/configurar', { method: 'POST', headers: { 'Content-Type': 'application/json', ...h }, body: '{}', keepalive: true })).catch(() => undefined);
    return true;
  }

  async function crearEstudio(e: FormEvent) {
    e.preventDefault();
    if (estado !== 'quieto') return;
    const nombre = datos.estudio.trim();
    const mal = errorDeCampo('nombre', { nombre, email: '', contrasena: '' });
    if (mal) { setErrorEstudio(mal); refEstudio.current?.focus(); return; }
    const donde = limpiarDonde({ nombre: datos.persona, direccion: datos.calle, codigoPostal: datos.cp, ciudad: datos.ciudad });
    const faltan = erroresDonde({ ...donde, codigoPostal: datos.cp });
    setErrorEstudio('');
    setErrorPersona(faltan.nombre ?? '');
    if (faltan.nombre) { refPersona.current?.focus(); return; }
    if (faltan.codigoPostal) { setConDireccion(true); setAviso(faltan.codigoPostal); return; }
    setAviso('');
    setEstado('gira');
    const para = (mensaje: ReactNode) => { setAviso(mensaje); setEstado('quieto'); };
    try {
      const { data } = await supabase.auth.getSession();
      const cuenta = data.session?.user;
      if (!cuenta) { para(<>Se ha cerrado tu sesión. <a href={rutaLogin(elegido)}>Vuelve a entrar</a> y sigues desde aquí.</>); return; }
      let estudio = creado;
      if (!estudio) {
        // SIEMPRE, no solo tras un fallo: pudo crearlo en otro dispositivo o en otra pestaña con esta aquí abierta, y con otro
        // nombre saldría un segundo estudio (el id sale de la cuenta y el nombre).
        const r = await preguntarDestino();
        if (!r) { para(ERROR_RED); return; }
        if (r.tipo === 'entra') {
          await supabase.auth.updateUser({ data: { ...(donde.nombre ? { nombre: donde.nombre } : {}), pending_studio: null, [METADATO_PLAN]: null } }).catch(() => undefined);
          window.location.href = r.destino ?? '/dashboard';
          return;
        }
        // Pulsar «Crear mi estudio» bajo la línea legal es aceptar los textos, y con el estudio ya creado no se apunta: va antes.
        await Promise.race([avisarProgresoAlta('plan', nombre, { version, condiciones: VERSION_TEXTOS_LEGALES }), espera(2500)]);
        const nuevo = await dbCreateStudio({ nombre, plan: 'BASE', ownerAuthUserId: cuenta.id });
        if (!nuevo) {
          void avisarProgresoAlta('error_estudio');
          para('No hemos podido crear tu estudio todavía. Vuelve a pulsar el botón.');
          return;
        }
        estudio = { id: nuevo.id, nombre };
        setCreado(estudio);
        olvidarBorradorAltaNueva();
        // Sigue hasta el final: si cierra ahora, el panel le vuelve a enseñar el plan que eligió.
        if (elegido) guardarIntencion(elegido); else olvidarIntencion();
        olvidarEmailOtpPendiente();
        vincularEstudio(estudio.id);
        asociarEstudio(estudio.id);
        capturarEvento('alta_estudio_creada', { plan: 'BASE', version, desde: leerLlegada() ?? 'directo' });
        registrarAltaCompletada('BASE');
        void pedirCorreoCuentaActiva();
      }
      const { id } = estudio;
      const f = archivoLogo.current;
      const hayDireccion = !!(donde.direccion || donde.codigoPostal || donde.ciudad);
      const una = async (que: 'cuenta' | 'direccion' | 'logo', hacer: () => Promise<boolean>) => {
        if (hecho.current.has(que)) return true;
        const ok = await hacer().catch(() => false);
        if (ok) hecho.current.add(que);
        return ok;
      };
      const [okCuenta, okDireccion, okLogo] = await Promise.all([
        // El alta pendiente y el plan dejan de viajar en la cuenta: si no, un acceso de otro día volvería a montarla o iría a pagar.
        una('cuenta', async () => !(await supabase.auth.updateUser({ data: { ...(donde.nombre ? { nombre: donde.nombre } : {}), pending_studio: null, [METADATO_PLAN]: null } })).error),
        una('direccion', async () => !hayDireccion || (await escribir(id, { direccion: donde.direccion || undefined, codigoPostal: donde.codigoPostal || undefined, ciudad: donde.ciudad || undefined })).ok),
        una('logo', async () => !f || guardarLogo(id, f)),
      ]);
      const falta = [!okCuenta && 'tu nombre', !okDireccion && 'la dirección', !okLogo && 'el logo'].filter(Boolean);
      if (falta.length > 0) { para(`Tu estudio ya está creado, pero no hemos podido guardar ${falta.join(' ni ')}. Vuelve a pulsar, o sigue y lo pones luego en Configuración.`); return; }
      setEstado('listo');
      await espera(conMenosMovimiento() ? 0 : 420);
      await ir('plan', () => setEstado('quieto'));
    } catch (err) {
      capturarExcepcion(err, { tags: { area: 'onboarding' } });
      para(ERROR_RED);
    }
  }

  const fin = useTerminarAlta({
    nombreEstudio: creado?.nombre ?? '',
    guardar: (cambios) => escribir(creado?.id ?? '', cambios),
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- página entera a propósito: el estado del panel nace con el estudio recién creado. En el teléfono, /dashboard es Tentare Manager.
    seguir: () => { window.location.href = '/dashboard'; },
    pago: plan.pago,
    visible: pantalla === 'plan' || pantalla === 'ayuda' ? pantalla : null,
  });

  if (fin.entrando) return <div className="bz" data-pantalla="ayuda"><div className="bz-lienzo"><span>{creado?.nombre}</span></div></div>;

  const legal = (
    <>Si {conSesion ? 'creas el estudio' : 'creas la cuenta'}, aceptas las <a href="/terminos" target="_blank" rel="noopener noreferrer">Condiciones</a> y la <a href="/privacidad" target="_blank" rel="noopener noreferrer">Política de privacidad</a> de Tentare.</>
  );
  const vale = contrasena.length > 0 && !malContrasena;
  const volver = pantalla === 'codigo'
    ? () => { olvidarEmailOtpPendiente(); cuentaNuevaAqui.current = false; void ir('registro'); }
    : pantalla === 'ayuda' ? () => void ir('plan') : undefined;

  return (
    <>
      <Marco
        pantalla={pantalla} quieta={!movida} mensajeAyuda={DUDA} ocupado={fin.ocupado} onVolver={volver}
        onOmitir={pantalla === 'plan' ? () => { plan.decidir(false); void ir('ayuda'); } : pantalla === 'ayuda' ? () => void fin.terminar('omitida') : undefined}
        pie={pantalla === 'registro' ? legal : undefined}
      >
        {pantalla === 'registro' && (
          <PantallaRegistro
            linea={elegido ? textoPlanElegido(elegido) : foundingGratis ? `${GRATIS_RESERVAS_MES} reservas al mes gratis. Sin tarjeta.` : `${TRIAL_DIAS} días gratis. Sin tarjeta.`}
            email={email} contrasena={contrasena}
            onEmail={(v) => { medir('email', 'escribe'); setError(null); setEmail(v); }}
            onContrasena={(v) => { medir('contrasena', 'escribe'); setContrasena(v); }}
            medir={medir} refEmail={refEmail} refContrasena={refContrasena}
            errorEmail={tocado.email ? malEmail : ''} errorContrasena={tocado.contrasena && contrasena ? malContrasena : ''}
            sugerencia={tocado.email ? sugerirEmail(email) : null}
            conClave={conClave} onSinClave={() => { setConClave(false); setError(null); requestAnimationFrame(() => refEmail.current?.focus({ preventScroll: true })); }}
            ver={ver} onVer={() => setVer((v) => !v)}
            fuerza={vale ? 1 : Math.min(0.9, contrasena.length / 8)} vale={vale}
            regla={vale ? '¡Genial! Esta contraseña sirve.' : contrasena.length >= 8 ? 'Es fácil de adivinar. Prueba con una frase corta.' : 'Debe tener al menos 8 caracteres.'}
            estado={estado} viva={viva} onSeguir={conCorreo}
            conApple={conApple} onApple={() => void conProveedor('apple')} onGoogle={() => void conProveedor('google')} proveedor={proveedor}
            hrefLogin={rutaLogin(elegido)} error={error}
          />
        )}
        {pantalla === 'codigo' && (
          <>
            <div className="bz-texto">
              <Titulo lineas={['Revisa tu correo']} />
              <p className="bz-sub bz-aparece" style={orden(1)}>Copia aquí el código que te hemos mandado a <b>{emailOtp}</b>.</p>
            </div>
            <div className="bz-tarjeta">
              <OtpVerificacion
                email={emailOtp} pedirContrasena={!auth.recuerdaContrasena(emailOtp)} apariencia="alta" sinTarjeta sinCabecera verificarAlCompletar
                onVerificar={(codigo, clave) => { cuentaNuevaAqui.current = true; return auth.verificarOtpSignup(emailOtp, codigo, clave); }}
                onReenviar={async () => {
                  const token = await pedirToken();
                  return token === null ? { error: ERROR_CAPTCHA } : auth.reenviarConfirmacion(emailOtp, token || undefined);
                }}
                onCambiarEmail={() => volver?.()}
                onVerificado={() => {
                  capturarEvento('alta_estudio_email_confirmado', { version, desde: leerLlegada() ?? 'directo' });
                  olvidarEmailOtpPendiente();
                  void conocerCuenta().catch(() => undefined).then(() => ir('estudio'));
                }}
              />
            </div>
          </>
        )}
        {pantalla === 'estudio' && comprobando && (
          <><div className="bz-texto"><Titulo lineas={['Preparando', 'tu estudio']} /></div><div className="bz-tarjeta bz-espera"><i className="bz-rueda" data-suelta="" role="status" aria-label="Cargando" /></div></>
        )}
        {pantalla === 'estudio' && !comprobando && (
          <PantallaEstudio
            datos={datos} onCambiar={(campo, v) => { if (campo === 'estudio') setErrorEstudio(''); if (campo === 'persona') setErrorPersona(''); if (campo !== 'estudio') hecho.current.delete(campo === 'persona' ? 'cuenta' : 'direccion'); setDatos((d) => ({ ...d, [campo]: v })); }}
            refEstudio={refEstudio} errorEstudio={errorEstudio} refPersona={refPersona} errorPersona={errorPersona} logo={logo} onLogo={elegirLogo} errorLogo={errorLogo}
            conDireccion={conDireccion} onDireccion={() => setConDireccion((v) => !v)} estado={estado} creado={!!creado} aviso={aviso}
            onSeguirAsi={() => void ir('plan', () => { setAviso(''); setEstado('quieto'); })}
            arriba={conSesion && auth.user?.email ? (
              <>Has entrado como {auth.user.email}. <button type="button" className="bz-enlace" disabled={estado !== 'quieto'}
                // Página nueva: nada de lo que escribió o adjuntó esta persona pasa a la siguiente.
                onClick={() => void auth.signOut().then(() => { olvidarBorradorAltaNueva(); olvidarEmailOtpPendiente(); window.location.href = alAlta(elegido); })}>No soy yo</button></>
            ) : undefined}
            legal={conSesion ? legal : undefined} onCrear={(e) => void crearEstudio(e)}
          />
        )}
        {pantalla === 'plan' && (
          <PantallaPlan tarjeta={plan.tarjeta} ocupado={fin.ocupado} onSeguir={() => { plan.decidir(true); void ir('ayuda'); }} />
        )}
        {pantalla === 'ayuda' && (
          <PantallaNecesidades elegidas={fin.elegidas} onElegir={fin.elegir} estado={fin.estado} aviso={fin.aviso} onSeguir={() => void fin.terminar('terminada')} />
        )}
      </Marco>
      {/* Siempre montado: se usa al crear la cuenta y al pedir otro código. */}
      <div className="bz-captcha">{captcha}</div>
      {!viva && <p className="bz-tarda">La página está tardando. Si no responde, <a href="">recárgala</a>.</p>}
    </>
  );
}

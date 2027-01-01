'use client';

import { esAltaConMeta, problemaDeConexion } from '@/lib/whatsapp-coexistencia';
import { SILENCIO_POR_DEFECTO } from '@/lib/whatsapp-estudio';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useStudio } from '@/lib/studio-context';
import { tieneFeature } from '@/lib/billing/entitlements';
import { authHeader } from '@/lib/api-client';
import { saludIntegracion } from '@/lib/integraciones/salud';
import { hrefDeSeccion } from '@/lib/configuracion/destino';
import { hayCambios } from '@/lib/configuracion/formulario-sincronizado';
import { resumenGmail, resumenRemitente, resumenWhatsapp, type ResumenFila } from '@/lib/configuracion/resumenes';
import { revocarGmailEnGoogle } from '@/lib/integraciones/desconectar-gmail';
import { seccionDeTarjeta, tarjetaPorId, type TarjetaId } from '@/lib/configuracion/secciones';
import type { TipoIntegracion } from '@/lib/types';
import { useWhatsappEmbeddedSignup } from '@/lib/hooks/use-whatsapp-embedded-signup';
import { altaWhatsappAutorizada } from '@/lib/whatsapp-chat/interruptor';
import { MensajesAutomaticos } from '@/components/configuracion/whatsapp-mensajes';
import { GmailIcon, WhatsAppAppIcon } from '@/components/icons/brand-icons';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { btnPrimary, btnSecondary, inputCls } from '@/components/configuracion/estilos';
import { Campo } from '@/components/configuracion/formulario-estudio';
import { BarraGuardar } from '@/components/configuracion/shell/barra-guardar';
import { MAX_SALUDO_NUEVAS } from '@/lib/whatsapp-chat/dialogo';
import { FILA } from '@/components/configuracion/shell/fila-herramienta';
import { TituloFila, ValorFila } from '@/components/configuracion/shell/fila-ajuste';
import type { PropsFormularioCajon } from '@/components/configuracion/shell/cajon-ajuste';
import type { MostrarToast } from '@/components/ui/toast';

// ─────────────────────────────────────────────────────────────────────────────
// Los canales de «Cómo me comunico» (15-sep, v2): el remitente de tus correos,
// WhatsApp y Gmail, en filas con UN estado, como Stripe en Cobros
// (cobro-con-tarjeta.tsx).
//
// Eran tarjetas de integraciones con una pastilla y una frase debajo que podían
// contradecirse, un modal aparte y el logo a color. Ahora el estado
// (lib/configuracion/resumenes.ts) decide también la acción:
//   · sin conectar → «Conectar» en la misma fila;
//   · conectado (o con problemas) → la fila abre su cajón;
//   · no disponible todavía → nada que tocar.
//
// Solo es la pantalla: conectar, guardar credenciales, probar y desconectar van
// por las mismas rutas de servidor y el mismo `upsertIntegracion` que antes.
//
// ⚠️ Las credenciales no viajan con el panel: se piden al abrir el cajón
// (`/api/integrations/config`). Si no se pueden leer, NO se enseñan los campos en
// blanco: se verían vacíos, se pulsaría «Guardar» y se borraría un token bueno.
// ─────────────────────────────────────────────────────────────────────────────

// Las piezas de una fila de conexión (useCredenciales, FilaCanal, el aviso de
// vuelta…) las usan también las de «Conexiones» (conexiones.tsx).

export type Credenciales = Record<string, string>;
export type Carga = Credenciales | 'cargando' | 'error';

/** Las credenciales guardadas de una integración, pedidas al servidor. */
export function useCredenciales(tipo: TipoIntegracion) {
  const [carga, setCarga] = useState<Carga>('cargando');
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch(`/api/integrations/config?tipo=${tipo}`, { headers: await authHeader() });
        if (!res.ok) throw new Error(String(res.status));
        const data = (await res.json()) as { config?: Credenciales };
        if (vivo) setCarga(data.config ?? {});
      } catch {
        if (vivo) setCarga('error');
      }
    })();
    return () => { vivo = false; };
  }, [tipo]);
  return [carga, setCarga] as const;
}

/** Lo que lee el cajón mientras llegan las credenciales, o si no llegan. */
export function EsperandoCredenciales({ carga, que }: { carga: 'cargando' | 'error'; que: string }) {
  return carga === 'cargando'
    ? <p role="status" className="pb-6 text-sm text-muted-foreground">Cargando…</p>
    : <p role="alert" className="pb-6 text-sm font-medium text-destructive text-pretty">No se han podido cargar {que}. Cierra y vuelve a intentarlo.</p>;
}

/**
 * El logo del servicio, en su placa y en grises: a color era lo más saturado de
 * Configuración. La misma placa en Conexiones, Cómo me comunico y las plataformas.
 */
export function LogoConexion({ children }: { children: ReactNode }) {
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-muted text-foreground grayscale">
      {children}
    </span>
  );
}

/** Una fila de canal: abre su cajón (`onAbrir`) o lleva su acción en la fila. */
export function FilaCanal({ id, logo, resumen, accion, onAbrir, title }: {
  id: TarjetaId;
  logo: ReactNode;
  /** `null` = sin cargar: va su descripción, sin estado. */
  resumen: ResumenFila | null;
  accion?: ReactNode;
  onAbrir?: () => void;
  /** Para quien opera la plataforma (qué variable falta), nunca en el texto. */
  title?: string;
}) {
  const tarjeta = tarjetaPorId(id);
  const texto = (
    <span className="min-w-0 flex-1">
      <TituloFila titulo={tarjeta.titulo} estado={resumen?.estado} />
      <ValorFila valor={resumen?.valor ?? null} descripcion={tarjeta.frase} entero title={title} />
    </span>
  );
  if (onAbrir) {
    return (
      <li>
        <button id={id} type="button" aria-haspopup="dialog" onClick={onAbrir} className={cn(FILA, 'w-full scroll-mt-32 scroll-mb-32 text-left')}>
          <LogoConexion>{logo}</LogoConexion>
          {texto}
          <ChevronRight size={18} className="shrink-0 text-muted-foreground" aria-hidden />
        </button>
      </li>
    );
  }
  return (
    <li id={id} className="flex min-h-16 scroll-mt-32 scroll-mb-32 items-center gap-3 px-4 py-3">
      <LogoConexion>{logo}</LogoConexion>
      {texto}
      {accion}
    </li>
  );
}

/** La vuelta de una conexión trae su aviso en la URL: se enseña y se limpia. */
export function useAvisoDeVuelta(tarjeta: TarjetaId, avisos: Record<string, (valor: string) => string>, showToast: MostrarToast) {
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    for (const [param, texto] of Object.entries(avisos)) {
      const valor = params.get(param);
      if (valor === null) continue;
      showToast(texto(valor));
      window.history.replaceState({}, '', hrefDeSeccion(seccionDeTarjeta(tarjeta)));
      return;
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}

export const CUERPO = 'flex flex-col gap-5 pb-6';
const EMAIL_VALIDO = /^[^@\s]+@[^@\s.]+\.[^@\s]+$/;

// ── Nombre y respuesta de tus correos ───────────────────────────────────────
// `fromName` → el nombre del remitente; `fromEmail` → la dirección de respuesta
// (lib/emails/plantillas-server.ts). La que FIRMA es siempre la verificada de la
// plataforma. Lo que no se pone sale del estudio (lib/emails/marca.ts).

export interface Remitente {
  carga: Carga;
  activo: boolean;
  valor: string | null;
  fijar: (credenciales: Credenciales) => void;
}

export function useRemitente(): Remitente {
  const { studio, dataLoaded, integraciones } = useStudio();
  const [carga, setCarga] = useCredenciales('RESEND');
  const activo = !!integraciones.find(i => i.tipo === 'RESEND')?.activo;
  const valor = dataLoaded && studio && typeof carga === 'object'
    ? resumenRemitente({ propio: { activo, fromName: carga.fromName, fromEmail: carga.fromEmail }, nombreEstudio: studio.nombre, emailEstudio: studio.email })
    : null;
  return { carga, activo, valor, fijar: setCarga };
}

type FormRemitenteValores = { fromName: string; fromEmail: string };

export function FormRemitente({ remitente, onGuardado }: { remitente: Remitente } & Pick<PropsFormularioCajon, 'onGuardado'>) {
  const { studio, upsertIntegracion } = useStudio();
  const { carga } = remitente;
  const guardadas = typeof carga === 'object' ? carga : null;
  const base: FormRemitenteValores = { fromName: guardadas?.fromName ?? '', fromEmail: guardadas?.fromEmail ?? '' };
  const [form, setForm] = useState<FormRemitenteValores>(base);
  // Llegan después de abrir: se ponen en pantalla si no se ha tocado nada.
  const [cargaVista, setCargaVista] = useState(carga);
  if (carga !== cargaVista) {
    setCargaVista(carga);
    if (typeof cargaVista !== 'object') setForm(base);
  }

  if (!guardadas) return <EsperandoCredenciales carga={carga as 'cargando' | 'error'} que="los datos de tus correos" />;

  const email = form.fromEmail.trim();
  const emailMal = email !== '' && !EMAIL_VALIDO.test(email);
  const rellenos = form.fromName.trim() !== '' || email !== '';
  const asi = resumenRemitente({ propio: { activo: rellenos, ...form }, nombreEstudio: studio?.nombre, emailEstudio: studio?.email });

  async function alGuardar(): Promise<string | null> {
    const nuevas = { fromName: form.fromName.trim(), fromEmail: email };
    // «Guardado» solo si la fila entró (upsertIntegracion comprueba el resultado).
    const res = await upsertIntegracion('RESEND', rellenos, nuevas, guardadas ?? {});
    if (!res.ok) return res.error;
    remitente.fijar(nuevas);
    onGuardado('Remitente de tus correos guardado');
    return null;
  }

  return (
    <>
      <div className={CUERPO}>
        <Campo label="Nombre que verán tus clientes" ayuda="Vacío = el nombre de tu estudio.">
          {id => <input id={id} className={inputCls} value={form.fromName} placeholder={studio?.nombre ?? ''} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, fromName: v })); }} />}
        </Campo>
        <Campo label="Email para respuestas" ayuda="Vacío = el email de tu estudio." error={emailMal ? 'Ese email no es válido: tus clientes no podrían responderte.' : null}>
          {id => <input id={id} className={inputCls} type="email" inputMode="email" value={form.fromEmail} placeholder={studio?.email ?? 'hola@tuestudio.es'} aria-invalid={emailMal} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, fromEmail: v })); }} />}
        </Campo>
        {asi && <p data-consecuencia="" className="rounded-lg bg-muted px-3 py-2.5 text-sm text-foreground text-pretty">Así llegan: {asi}.</p>}
      </div>
      <BarraGuardar
        seccion="comunicacion"
        cambios={hayCambios(form, base) ? [tarjetaPorId('integracion-resend').titulo] : []}
        bloqueo={emailMal ? 'Corrige el email para poder guardar.' : null}
        onGuardar={alGuardar}
        onDescartar={() => setForm(base)}
      />
    </>
  );
}

const COEXISTENCIA = process.env.NEXT_PUBLIC_META_COEXISTENCIA === '1';

/** Lo que cambia en el móvil, antes de abrir Meta (Meta pide avisar de la sincronización). */
function AvisoCoexistencia() {
  return (
    <p className="text-sm text-muted-foreground text-pretty">
      Sigues usando WhatsApp Business en tu móvil. Al conectar se desvinculan WhatsApp Web y los demás dispositivos (puedes volver
      a vincularlos), se desactivan las listas de difusión, los mensajes temporales y los de ver una vez, y tus contactos se
      sincronizan a través de Tentare, que no los guarda. Cuando el móvil pregunte, no hace falta que compartas tus chats. Abre la
      app al menos cada dos semanas o se desconecta.
    </p>
  );
}

// ── WhatsApp ────────────────────────────────────────────────────────────────

export interface CanalWhatsapp {
  resumen: ResumenFila | null;
  /** Encendida (funcione o no): hay algo que gestionar en su cajón. */
  conectado: boolean;
  /** Se conecta entrando con Meta; sin ella, pegando los datos a mano en el cajón. */
  conMeta: boolean;
  conectando: boolean;
  /** `enApp`: el número ya se usa en la app WhatsApp Business del móvil. */
  conectarConMeta: (enApp: boolean) => void;
  salud: ReturnType<typeof saludIntegracion>;
  script: ReactNode;
}

export function useWhatsapp(showToast: MostrarToast): CanalWhatsapp {
  const { studio, integraciones, dataLoaded } = useStudio();
  // WhatsApp Embedded Signup (ver WHATSAPP_AUDIT.md/META_SETUP.md): solo con
  // NEXT_PUBLIC_META_APP_ID/CONFIG_ID; sin ellos, los datos se pegan a mano.
  const signup = useWhatsappEmbeddedSignup();
  const intg = integraciones.find(i => i.tipo === 'WHATSAPP');
  const salud = saludIntegracion(intg && {
    activo: intg.activo, ultimoOkEn: intg.ultimoOkEn, ultimoError: intg.ultimoError, ultimoErrorEn: intg.ultimoErrorEn,
  });

  // La fila mira lo mismo que el cajón y que el envío: lo guardado en la conexión, no solo el último envío.
  const [carga] = useCredenciales('WHATSAPP');
  const resumen = () => {
    if (salud.estado === 'APAGADA') return resumenWhatsapp(salud);
    if (carga === 'cargando') return null;
    if (carga === 'error') return resumenWhatsapp(salud, { etiqueta: 'Sin comprobar', texto: 'No se ha podido comprobar la conexión. Recarga la página.' });
    return resumenWhatsapp(salud, problemaDeConexion(carga, salud));
  };

  useAvisoDeVuelta('integracion-whatsapp', { whatsapp_connected: () => 'WhatsApp conectado' }, showToast);

  async function conectarConMeta(enApp: boolean) {
    const r = await signup.conectar(enApp);
    if (!r.ok) {
      if (r.error) showToast(r.error, { variant: 'error' });
      return;
    }
    // Conectado de verdad solo si el servidor verificó cuenta, número Y suscripción del webhook contra Meta: si falta algo, se
    // dice qué (los datos quedan guardados y el estado de la fila lo refleja tras recargar).
    if (!r.conectado) {
      showToast(r.aviso ?? 'WhatsApp se ha guardado, pero Meta aún no está entregando los mensajes.', { variant: 'error' });
      return;
    }
    // El aviso viaja en la URL: recargar tira la página antes de que React
    // pinte un toast, y el resto del panel lee las integraciones al arrancar.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito (ver arriba): el panel solo lee las integraciones al arrancar.
    window.location.href =`${hrefDeSeccion(seccionDeTarjeta('integracion-whatsapp'))}&whatsapp_connected=1`;
  }

  return {
    resumen: dataLoaded ? resumen() : null,
    salud,
    conectado: salud.estado !== 'APAGADA',
    conMeta: signup.disponible && altaWhatsappAutorizada(studio?.id ?? ''),
    conectando: signup.conectando,
    conectarConMeta: (enApp) => { void conectarConMeta(enApp); },
    script: signup.script,
  };
}

/** Hay algo que hacer en su cajón: gestionarla, pegar los datos o elegir qué número se conecta. */
export function whatsappTieneCajon(w: CanalWhatsapp): boolean {
  return w.conectado || !w.conMeta || COEXISTENCIA;
}

/** Con coexistencia hay dos altas distintas y hay que preguntar cuál antes de abrir Meta. */
function BotonesAlta({ w, texto }: { w: CanalWhatsapp; texto: string }) {
  if (!COEXISTENCIA) {
    return (
      <button type="button" onClick={() => w.conectarConMeta(false)} disabled={w.conectando} className={cn(btnPrimary, 'self-start')}>
        {w.conectando ? 'Conectando…' : texto}
      </button>
    );
  }
  return (
    <>
      <p className="text-sm text-muted-foreground text-pretty">
        Si tu número nunca ha estado en WhatsApp (un fijo, por ejemplo), no tienes que descargar nada. Después se usa desde Tentare.
      </p>
      <button type="button" onClick={() => w.conectarConMeta(false)} disabled={w.conectando} className={cn(btnPrimary, 'self-start')}>
        {w.conectando ? 'Conectando…' : 'Es un número nuevo'}
      </button>
      <AvisoCoexistencia />
      <button type="button" onClick={() => w.conectarConMeta(true)} disabled={w.conectando} className={cn(btnSecondary, 'self-start')}>
        Ya lo uso en WhatsApp Business
      </button>
    </>
  );
}

export function FilaWhatsapp({ w, onAbrir, sinBoton }: { w: CanalWhatsapp; onAbrir: () => void; sinBoton?: boolean }) {
  const logo = <WhatsAppAppIcon size={36} />;
  if (w.conectado) return <FilaCanal id="integracion-whatsapp" logo={logo} resumen={w.resumen} onAbrir={onAbrir} />;
  return (
    <FilaCanal
      id="integracion-whatsapp"
      logo={logo}
      resumen={w.resumen}
      accion={w.resumen && !sinBoton && (
        <button
          type="button"
          onClick={whatsappTieneCajon(w) ? onAbrir : () => w.conectarConMeta(false)}
          disabled={w.conectando}
          aria-haspopup={whatsappTieneCajon(w) ? 'dialog' : undefined}
          className={cn(btnPrimary, 'shrink-0')}
        >
          {w.conectando ? 'Conectando…' : 'Conectar'}
        </button>
      )}
    />
  );
}

const CASILLA_MENU = 'Menú de reservas por WhatsApp (reservar clase, ver y cancelar reservas, consultar el bono y hablar con el estudio). Apagado hasta que lo actives y Tentare lo tenga habilitado en tu cuenta';

const CASILLA_CHAT = 'Que Tentare conteste con botones a quien escriba a este número: quien aún no viene puede pedir probar, y para reservar o cancelar se manda el enlace a la app';

/** La casilla del chat y su saludo: iguales se conecte el número a mano o por Meta. */
function CamposChat({ form, setForm, pago }: { form: Credenciales; setForm: (f: (prev: Credenciales) => Credenciales) => void; pago: boolean | null }) {
  const { studio } = useStudio();
  const enSuPlan = !!studio && tieneFeature(studio, 'chatWhatsapp');
  return (
    <section className="flex flex-col gap-3">
      <h3 className="text-sm font-semibold text-foreground">Lo que pueden hacer por WhatsApp</h3>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
        <input
          type="checkbox"
          className="size-5 shrink-0 accent-[var(--brand)]"
          checked={form.chatReservas === 'true'}
          onChange={e => { const v = e.target.checked ? 'true' : 'false'; setForm(f => ({ ...f, chatReservas: v })); }}
        />
        {CASILLA_CHAT}
      </label>
      {form.chatReservas === 'true' && (
        <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
          <input
            type="checkbox"
            className="size-5 shrink-0 accent-[var(--brand)]"
            checked={enSuPlan && form.reservasMenu === 'true'}
            disabled={!enSuPlan}
            onChange={e => { const v = e.target.checked ? 'true' : 'false'; setForm(f => ({ ...f, reservasMenu: v })); }}
          />
          {CASILLA_MENU}{!enSuPlan && '. Disponible en el plan Estudio'}
        </label>
      )}
      {enSuPlan && form.chatReservas === 'true' && form.reservasMenu === 'true' && pago !== null && (
        <p className="text-sm text-muted-foreground text-pretty">
          {pago
            ? 'Sin bono que cubra la clase, puede pagarla suelta con un enlace que le llega al chat.'
            : 'Pagar desde el chat todavía no está activado: sin bono que cubra la clase, se le remite a la app.'}
        </p>
      )}
      {enSuPlan && form.chatReservas === 'true' && form.reservasMenu === 'true' && (
        <Campo label="Tope de mensajes de servicio al mes (995 como máximo)">
          {id => <input id={id} className={inputCls} inputMode="numeric" maxLength={3} placeholder="995" value={form.topeServicio ?? ''} onChange={e => { const v = e.target.value.replace(/\D/g, ''); setForm(f => ({ ...f, topeServicio: v })); }} />}
        </Campo>
      )}
      {form.chatReservas === 'true' && (
        <Campo label="Saludo a quien aún no viene (opcional)">
          {id => <textarea id={id} className={inputCls} rows={3} maxLength={MAX_SALUDO_NUEVAS} placeholder="¡Hola! Soy el asistente del estudio. ¿En qué te ayudo?" value={form.saludoNuevas ?? ''} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, saludoNuevas: v })); }} />}
        </Campo>
      )}
    </section>
  );
}

const HORAS = Array.from({ length: 24 }, (_, h) => String(h));

/** Sin nada elegido vale 22:00–08:00 (`SILENCIO_POR_DEFECTO`). Solo afecta a los recordatorios atrasados por WhatsApp. */
function HorarioDeSilencio({ form, setForm }: { form: Credenciales; setForm: (f: (prev: Credenciales) => Credenciales) => void }) {
  const activo = form.silencio !== 'no';
  const hora = (clave: 'silencioDesde' | 'silencioHasta', etiqueta: string, serie: number) => (
    <Campo label={etiqueta}>
      {id => (
        <select id={id} className={inputCls} value={form[clave] || String(serie)} onChange={e => { const v = e.target.value; setForm(f => ({ ...f, silencioDesde: f.silencioDesde || String(SILENCIO_POR_DEFECTO.desde), silencioHasta: f.silencioHasta || String(SILENCIO_POR_DEFECTO.hasta), [clave]: v })); }}>
          {HORAS.map(h => <option key={h} value={h}>{h.padStart(2, '0')}:00</option>)}
        </select>
      )}
    </Campo>
  );
  return (
    <section className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-foreground">Horario de silencio</h3>
      <label className="flex min-h-11 cursor-pointer items-center gap-3 text-sm text-foreground">
        <input type="checkbox" className="size-5 shrink-0 accent-[var(--brand)]" checked={activo}
          onChange={e => { const v = e.target.checked ? '' : 'no'; setForm(f => ({ ...f, silencio: v })); }} />
        No mandar recordatorios atrasados de noche
      </label>
      {activo && (
        <div className="flex flex-col gap-2 @sm/config:flex-row">
          {hora('silencioDesde', 'Desde', SILENCIO_POR_DEFECTO.desde)}
          {hora('silencioHasta', 'Hasta', SILENCIO_POR_DEFECTO.hasta)}
        </div>
      )}
      <p className="text-sm text-muted-foreground text-pretty">Hora de Madrid. Excepción: si la clase empieza menos de unas 2 horas y cuarto después de acabar el silencio (con el aviso corto de 1 hora), el recordatorio se envía en el momento, aunque sea de noche. Con la misma hora en «Desde» y «Hasta» no hay silencio. El correo y los avisos de la app no cambian.</p>
    </section>
  );
}

type Pausada = { id: string; contacto: string };
type Contador = { usados: number; tope: number; avisar: boolean; agotado: boolean };

/** El cupo del mes y los chats que atiende una persona: solo se reanudan a mano. */
function ConversacionesPausadas({ showToast, onPago }: { showToast: MostrarToast; onPago: (pago: boolean | null) => void }) {
  const [lista, setLista] = useState<Pausada[] | null>(null);
  const [falloAlLeer, setFalloAlLeer] = useState(false);
  const [contador, setContador] = useState<Contador | 'error' | null>(null);
  const [ocupada, setOcupada] = useState(false);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    let vivo = true;
    (async () => {
      try {
        const res = await fetch('/api/whatsapp/conversaciones', { headers: await authHeader() });
        const d = (await res.json().catch(() => ({}))) as { pausadas?: Pausada[]; contador?: Contador | 'error' | null; pago?: boolean };
        if (!vivo) return;
        setContador(d.contador ?? null);
        onPago(d.pago ?? null);
        setFalloAlLeer(!res.ok);
        setLista(res.ok ? d.pausadas ?? [] : []);
      } catch { if (vivo) { setFalloAlLeer(true); setLista([]); } }
    })();
    return () => { vivo = false; };
  }, [version, onPago]);
  async function reanudar(cuerpo: { id: string } | { todas: true }) {
    setOcupada(true);
    try {
      const res = await fetch('/api/whatsapp/conversaciones', { method: 'POST', headers: { ...(await authHeader()), 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) });
      if (res.ok) showToast('Respuestas automáticas reanudadas');
      else {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(d.error ?? 'No se ha podido reanudar', { variant: 'error' });
      }
    } catch { showToast('No hemos podido hablar con el servidor', { variant: 'error' }); }
    setOcupada(false);
    setVersion(v => v + 1);
  }
  // Sin esto, un fallo se veía igual que «no espera nadie».
  if (falloAlLeer) {
    return (
      <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-muted px-3 py-2.5">
        <p className="text-sm text-foreground text-pretty">No hemos podido comprobar si alguien espera respuesta del estudio.</p>
        <button type="button" onClick={() => setVersion(v => v + 1)} className={btnSecondary}>Reintentar</button>
      </div>
    );
  }
  const cupo = contador === 'error'
    ? <p role="alert" className="text-sm text-muted-foreground">No hemos podido contar los mensajes de este mes.</p>
    : contador && (
      <p role={contador.avisar ? 'alert' : undefined} className={cn('text-sm text-pretty', contador.avisar ? 'font-semibold text-destructive' : 'text-muted-foreground')}>
        Mensajes de servicio entregados este mes: {contador.usados} de {contador.tope}.
        {contador.agotado ? ' Se ha llegado al tope: quien escriba queda esperando a una persona del estudio.' : contador.avisar ? ' Quedan pocos.' : ''}
      </p>
    );
  if (!lista || lista.length === 0) return cupo || null;
  return (
    <div className="flex flex-col gap-2 rounded-lg bg-muted px-3 py-2.5">
      {cupo}
      <p className="text-sm font-semibold text-foreground">Esperan a una persona del estudio ({lista.length})</p>
      <p className="text-sm text-muted-foreground text-pretty">Mientras tanto Tentare no les contesta. Responde desde tu WhatsApp y reanuda cuando termines: no se reanudan solas.</p>
      <ul className="flex flex-col gap-1">
        {lista.map(c => (
          <li key={c.id} className="flex min-h-11 items-center justify-between gap-3 text-sm text-foreground">
            <span>{c.contacto}</span>
            <button type="button" disabled={ocupada} onClick={() => { void reanudar({ id: c.id }); }} className={btnSecondary}>Reanudar</button>
          </li>
        ))}
      </ul>
      {lista.length > 1 && <button type="button" disabled={ocupada} onClick={() => { void reanudar({ todas: true }); }} className={btnSecondary}>Reanudar todas</button>}
    </div>
  );
}

export function DetalleWhatsapp({ w, showToast, onGuardado }: { w: CanalWhatsapp } & PropsFormularioCajon) {
  const { upsertIntegracion } = useStudio();
  const [carga] = useCredenciales('WHATSAPP');
  const guardadas = typeof carga === 'object' ? carga : null;
  const [form, setForm] = useState<Credenciales>({});
  const [cargaVista, setCargaVista] = useState<Carga>('cargando');
  if (carga !== cargaVista) {
    setCargaVista(carga);
    if (guardadas) setForm(guardadas);
  }
  const [probando, setProbando] = useState(false);
  const [preguntando, setPreguntando] = useState(false);
  const [desconectando, setDesconectando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const enVuelo = useRef(false);
  const [perdida, setPerdida] = useState<string | null>(null);
  const [recuperado, setRecuperado] = useState(false);
  const [pago, setPago] = useState<boolean | null>(null);

  if (!guardadas) return <EsperandoCredenciales carga={carga as 'cargando' | 'error'} que="tus datos de WhatsApp" />;

  // `wabaId` solo lo rellena el callback de Embedded Signup: conectado por Meta,
  // no hay token que enseñar ni que sobrescribir con uno vacío.
  const porMeta = !!guardadas.wabaId;
  // El panel solo lee las integraciones al arrancar: lo que descubra «Probar conexión» se enseña con su botón sin recargar.
  const problema = perdida ? { texto: perdida, reconectar: true } : problemaDeConexion(recuperado ? { ...guardadas, permisoRetirado: '' } : guardadas, w.salud);
  const fallo = w.salud.estado === 'FALLANDO' ? w.salud.error : null;

  async function probar() {
    if (enVuelo.current) return;
    enVuelo.current = true;
    setProbando(true);
    try {
      const res = await fetch('/api/integrations/whatsapp/probar', { method: 'POST', headers: await authHeader() });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; aviso?: string; chatListo?: boolean; reconectar?: boolean; permisoRecuperado?: boolean };
      setPerdida(data.reconectar ? data.error ?? null : null);
      if (data.permisoRecuperado) setRecuperado(true);
      if (res.ok && data.ok && data.aviso) showToast(data.aviso, { variant: 'error' });
      else if (res.ok && data.ok) showToast(data.chatListo ? 'Conexión correcta: el chat de reservas ya recibe mensajes' : 'Conexión con WhatsApp correcta');
      else showToast(`No funciona: ${data.error ?? 'no se ha podido conectar'}`, { variant: 'error' });
    } catch {
      showToast('No hemos podido hablar con el servidor', { variant: 'error' });
    } finally {
      enVuelo.current = false;
      setProbando(false);
    }
  }

  async function desconectar() {
    setDesconectando(true);
    setError(null);
    const res = await upsertIntegracion('WHATSAPP', false, {}, guardadas ?? {});
    setDesconectando(false);
    if (!res.ok) setError(res.error);
    else onGuardado('WhatsApp desconectado');
  }

  async function alGuardar(): Promise<string | null> {
    // Una casilla marcada no es una credencial: sin token ni número, no se enciende.
    const rellenos = ['token', 'phoneId'].some(k => (form[k] ?? '').trim() !== '');
    const res = await upsertIntegracion('WHATSAPP', rellenos, form, guardadas ?? {});
    if (!res.ok) return res.error;
    onGuardado(rellenos ? 'Datos de WhatsApp guardados: pruébalo' : 'WhatsApp actualizado');
    // Con el chat encendido, la cuenta se suscribe al guardar, sin tener que acordarse de «Probar conexión».
    if (rellenos && form.chatReservas === 'true') void probar();
    return null;
  }

  const acciones = w.conectado && (
    <div className="flex flex-col gap-2 @sm/config:flex-row">
      <button type="button" onClick={() => { void probar(); }} disabled={probando} className={btnSecondary}>
        {probando ? 'Probando…' : 'Probar conexión'}
      </button>
      <button type="button" onClick={() => setPreguntando(true)} disabled={desconectando} className={cn(btnSecondary, 'text-destructive')}>
        {desconectando ? 'Desconectando…' : 'Desconectar WhatsApp'}
      </button>
    </div>
  );

  return (
    <>
      <div className={CUERPO}>
        {porMeta ? (
          <>
            <h3 className="text-sm font-semibold text-foreground">Estado</h3>
            {problema || fallo ? (
              <p role="status" className="text-sm font-medium text-destructive text-pretty">{problema?.texto ?? `El último intento falló: ${fallo}`}</p>
            ) : (
              <p className="text-sm font-medium text-foreground">Conectado a través de Meta</p>
            )}
            <div className="rounded-lg bg-muted px-3 py-2.5">
              <p className="text-sm font-semibold text-foreground">{guardadas.verifiedName || 'WhatsApp Business'}</p>
              <p className="text-sm text-muted-foreground">{guardadas.displayPhoneNumber || '—'}</p>
            </div>
            {guardadas.coexistencia === 'si' && !problema?.reconectar && (
              <p className="text-sm text-muted-foreground text-pretty">Coexistencia activa: este número sigue funcionando también en la app WhatsApp Business de tu móvil.</p>
            )}
            {guardadas.coexistencia === 'no' && (
              <p className="text-sm text-muted-foreground text-pretty">Este número ya no se usa en la app WhatsApp Business del móvil. Si quieres seguir usándolo allí, conéctalo de nuevo y elige la opción de Coexistencia en Meta.</p>
            )}
            {problema?.reconectar && w.conMeta && (
              <>
                <BotonesAlta w={w} texto="Volver a conectar" />
              </>
            )}
            {!problema && !fallo && <p className="text-sm text-muted-foreground text-pretty">Los recordatorios salen desde este número. No tienes que pegar ningún dato.</p>}
            {guardadas.chatReservas === 'true' && <ConversacionesPausadas showToast={showToast} onPago={setPago} />}
            <CamposChat form={form} setForm={setForm} pago={pago} />
            <MensajesAutomaticos form={form} guardadas={guardadas} onCambio={(clave, valor) => setForm(f => ({ ...f, [clave]: valor }))} />
            {esAltaConMeta(guardadas) && <HorarioDeSilencio form={form} setForm={setForm} />}
          </>
        ) : (
          <>
            {guardadas.chatReservas === 'true' && <ConversacionesPausadas showToast={showToast} onPago={setPago} />}
            {w.conectado && <CamposChat form={form} setForm={setForm} pago={pago} />}
            {w.conMeta ? (
              <>
                <p className="text-sm text-muted-foreground text-pretty">
                  Entra con tu cuenta de Facebook, pon tu número y ya está. Los mensajes y todo lo demás se preparan solos.
                </p>
                <BotonesAlta w={w} texto="Conectar WhatsApp" />
              </>
            ) : !w.conectado && (
              <p className="text-sm text-muted-foreground text-pretty">La conexión de WhatsApp todavía no está disponible para tu estudio.</p>
            )}
          </>
        )}
        {acciones}
        {error && <p role="alert" className="text-sm font-medium text-destructive text-pretty">{error}</p>}
      </div>
      <BarraGuardar
        seccion="comunicacion"
        cambios={hayCambios(form, guardadas) ? ['WhatsApp'] : []}
        onGuardar={alGuardar}
        onDescartar={() => setForm(guardadas)}
      />
      <ConfirmDialog
        open={preguntando}
        onOpenChange={setPreguntando}
        titulo="¿Desconectar WhatsApp?"
        descripcion="Los recordatorios dejan de salir por WhatsApp; el correo y el aviso en su app siguen llegando."
        textoConfirmar="Sí, desconectar"
        destructivo
        onConfirm={() => { void desconectar(); }}
      />
    </>
  );
}

// ── Gmail (retirada) ────────────────────────────────────────────────────────
// Solo servía para traer los contactos de la dueña como alumnas nuevas, y se
// retiró el 1-oct-2026 (lib/gmail.ts). Ya no se puede conectar: la fila solo sale
// si un estudio la tenía conectada, para que la desconecte y se borre el permiso.

export interface CanalGmail {
  resumen: ResumenFila | null;
  conectado: boolean;
  /** Google Calendar está en la misma cuenta: desconectar Gmail no lo toca (y por eso no se revoca en Google). */
  calendarSigue: boolean;
  /** `null` = desconectado de verdad; un texto = no, y por qué. */
  desconectar: () => Promise<string | null>;
}

export function useGmail(): CanalGmail {
  const { studio, dataLoaded, updateStudio } = useStudio();

  async function desconectar(): Promise<string | null> {
    try {
      const res = await fetch('/api/integrations/gmail/disconnect', { method: 'POST', headers: await authHeader() });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        return `No se pudo desconectar: ${data?.error ?? 'error desconocido'}`;
      }
      const upd = await updateStudio({ gmailEmail: null });
      return upd.ok ? null : upd.error;
    } catch {
      return 'No se ha podido desconectar Gmail. Revisa tu conexión.';
    }
  }

  const email = studio?.gmailEmail ?? null;
  const calendarEmail = studio?.googleCalendarEmail ?? null;
  return {
    resumen: dataLoaded && studio ? resumenGmail({ email }) : null,
    conectado: !!email,
    // La misma regla que aplica la ruta al desconectar: lo que se dice aquí es lo que pasa.
    calendarSigue: !!calendarEmail && !revocarGmailEnGoogle({ gmailEmail: email, calendarConectado: true, calendarEmail }),
    desconectar,
  };
}

export function FilaGmail({ g, onAbrir }: { g: CanalGmail; onAbrir: () => void }) {
  if (!g.conectado) return null;
  return <FilaCanal id="integracion-gmail" logo={<GmailIcon size={20} />} resumen={g.resumen} onAbrir={onAbrir} />;
}

export function DetalleGmail({ g, onGuardado }: { g: CanalGmail } & PropsFormularioCajon) {
  const [preguntando, setPreguntando] = useState(false);
  const [desconectando, setDesconectando] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function desconectar() {
    setDesconectando(true);
    setError(null);
    const fallo = await g.desconectar();
    setDesconectando(false);
    if (fallo) setError(fallo);
    else onGuardado('Gmail desconectado');
  }

  const queSeBorra = g.calendarSigue
    ? 'el permiso para entrar en tu Gmail. Google Calendar sigue conectado con la misma cuenta y no se toca.'
    : 'el permiso para entrar en tu cuenta de Google.';

  return (
    <div className={CUERPO}>
      <p className="text-sm text-muted-foreground text-pretty">
        Al desconectarlo dejamos de guardar {queSeBorra} Los clientes que trajiste se quedan.
      </p>
      <div className="flex flex-col gap-2 @sm/config:flex-row @sm/config:flex-wrap">
        <button type="button" onClick={() => setPreguntando(true)} disabled={desconectando} className={cn(btnSecondary, 'text-destructive')}>
          {desconectando ? 'Desconectando…' : 'Desconectar Gmail'}
        </button>
      </div>
      {error && <p role="alert" className="text-sm font-medium text-destructive text-pretty">{error}</p>}
      <ConfirmDialog
        open={preguntando}
        onOpenChange={setPreguntando}
        titulo="¿Desconectar Gmail?"
        descripcion={`Dejaremos de guardar ${queSeBorra} Los clientes que trajiste se quedan.`}
        textoConfirmar="Sí, desconectar"
        destructivo
        onConfirm={() => { void desconectar(); }}
      />
    </div>
  );
}

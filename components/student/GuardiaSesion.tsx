'use client';

import { abiertaSinFicha } from '@/lib/student/sin-ficha';
import { useEffect, useState, type ReactNode } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useSesionStudent } from '@/lib/student/sesion';
import { debeElegirComoEntrar, hayInvitacionParaEstaSesion, useSesionInstructora } from '@/lib/student/sesion-instructora';
import { alFaltarPreguntas, getPreguntasAlta, type EstadoPreguntasAltaRemoto } from '@/lib/student/preguntas-alta';
import { PreguntasAlta } from '@/components/student/PreguntasAlta';
import { FirmaAcuerdos } from '@/components/student/FirmaAcuerdos';
import { CargandoEntrada } from '@/components/student/acceso/EntradaEstudio';
import { CondicionesPendientes } from '@/components/student/CondicionesPendientes';
import { alFaltarFirma } from '@/lib/student/firma-acuerdos';
import { enVistaPreviaDelPanel, useEnMarcoSoloMirar, useEnVistaPreviaDelPanel } from '@/lib/student/vista-previa-panel';
import { enMarcoSoloMirar } from '@/lib/student/solo-mirar';

/**
 * Socias (estudio:socia) que ya no tienen nada que contestar en esta carga de la
 * app. De módulo y no de estado: la guarda se monta de nuevo en cada pantalla, y
 * sin esto cada navegación volvería a preguntar al servidor.
 */
const sinPreguntasPendientes = new Set<string>();

/**
 * Deja pasar solo a quien tiene sesión; al resto lo manda a acceso conservando
 * a dónde iba.
 *
 * ⚠️ De CLIENTE, y no puede ser de otra forma: la sesión de la alumna vive en
 * `localStorage` bajo el storageKey 'sb-portal-auth' (lib/db/supabase-portal.ts),
 * no en cookie. No hay `middleware.ts` en este repo y un Server Component no
 * puede leer localStorage, así que no existe manera de decidir esto antes de
 * pintar. Es una guardia de USABILIDAD, no de seguridad — mismo criterio que
 * `app/interno/layout.tsx`, cuyo comentario dice exactamente eso.
 *
 * La cerradura de verdad está en el servidor: cada ruta de `/api/public/**`
 * verifica el JWT y resuelve la socia con `socioAutenticado(userId, studioId)`,
 * así que sin sesión no sale ni un dato aunque alguien fuerce la pantalla.
 *
 * Mientras resuelve NO se pinta la app: enseñar la pantalla llena y luego
 * mandar a acceso es peor que esperar un instante. En una pantalla que pide
 * ficha se espera con la marca del estudio (`CargandoEntrada`), la misma que
 * sigue hasta «Tus datos»; en las que se miran sin ficha, con el esqueleto.
 *
 * ⚠️ Con sesión pero SIN ficha de alumna puede ser una instructora del estudio
 * (la app es la misma para las dos, decisión del 14-sep-2026). Las pantallas de
 * alumna no le sirven —todo lo que piden exige ficha—, así que se la lleva a su
 * parte. Y si el estudio la tiene dada de alta como instructora pero aún no ha
 * entrado como tal, a elegir cómo entra (15-sep-2026). Solo se pregunta en esos
 * casos: una alumna con ficha no paga ninguna petición.
 *
 * `vistaPrevia` (solo Inicio lo pasa): dentro de la vista previa de «Apariencia
 * de tu app» se deja ver la pantalla SIN sesión, como la vería una alumna recién
 * llegada. La propietaria casi nunca es alumna de su propio estudio, y sin esto
 * «Inicio» le enseñaba el login — lo mismo que «Entrada». No abre nada: sin JWT
 * `/api/public/studio-data` da solo el catálogo público (el que ya enseña
 * `/reservar`) y todo lo personal sale vacío. Fuera del marco, o en cualquier
 * otra pantalla dentro de él, sigue mandando a entrar.
 *
 * Y en el marco de «solo mirar» del alta nueva (lib/student/solo-mirar.ts), lo
 * mismo en TODAS las pantallas: la dueña toca su app (Reservar, Actividad,
 * Perfil…) y ve lo que vería una recién llegada, sin que nada se escriba.
 */
export function GuardiaSesion({ children, vistaPrevia = false }: { children: ReactNode; vistaPrevia?: boolean }) {
  const { esperando, miraSinFicha, sinConexion, conPreguntas, completarPreguntas } = useGuardiaSesion(vistaPrevia);
  // Reservar devolvió «falta la firma de acuerdos»: se abre la firma encima y, al firmar, vuelve a lo que hacía.
  const [firma, setFirma] = useState<{ sesionId: string | null } | null>(null);
  useEffect(() => alFaltarFirma((sesionId) => setFirma({ sesionId })), []);
  if (esperando) {
    if (!miraSinFicha) return <CargandoEntrada sinConexion={sinConexion} />;
    return (
      <div className="shell" aria-busy="true">
        <div className="page px" style={{ paddingTop: 'calc(72px + var(--safe-top))' }}>
          {sinConexion && <p role="status" style={{ marginBottom: 12, textAlign: 'center' }}>Sin conexión. Entrarás en cuanto vuelva.</p>}
          <EsqueletoTarjetas />
        </div>
      </div>
    );
  }
  if (conPreguntas) return <PreguntasAlta estado={conPreguntas} onCompletada={completarPreguntas} />;
  if (firma) return <FirmaAcuerdos sesionId={firma.sesionId} onCerrar={() => setFirma(null)} />;
  // Delante de `children`: su efecto registra la puerta antes que los de las hojas que la consultan.
  return <><CondicionesPendientes />{children}</>;
}

/** Lo que se ve mientras la guardia resuelve: tres tarjetas, como cualquier lista del diseño. */
export function EsqueletoTarjetas() {
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <span className="sr-only">Cargando…</span>
      {[0, 1, 2].map((i) => (
        <div key={i} className="skel" style={{ height: 84, borderRadius: 'var(--radius-card)' }} />
      ))}
    </div>
  );
}

/**
 * La decisión de la guardia, sin pintar nada: si hay que esperar (sesión aún
 * sin resolver, o de camino a otra pantalla) y si hay preguntas del alta que
 * contestar. La usa `GuardiaSesion` y el marco con portada de Inicio
 * (`StudentShell` con `heroe`), que pinta la portada sin esperar a esto.
 */
export function useGuardiaSesion(vistaPrevia: boolean) {
  const r = useRouter();
  const path = usePathname();
  const { slug, estudio } = useEstudio();
  const href = usePortalHref();
  const { socia, autenticado, isLoading, segundoPaso, sinFicha: fichaNoExiste, sinConexion } = useSesionStudent(slug);
  const sinFicha = !isLoading && autenticado && !socia && !segundoPaso;
  const enMarco = useEnVistaPreviaDelPanel();
  const soloMirar = useEnMarcoSoloMirar();
  const verSinSesion = ((vistaPrevia && enMarco) || soloMirar) && !isLoading && !autenticado;
  const { instructora, isLoading: cargandoInstructora } = useSesionInstructora(slug, sinFicha);

  const preguntarEleccion = sinFicha && !cargandoInstructora && !instructora;
  const [eleccion, setEleccion] = useState<{ slug: string; elegir: boolean } | null>(null);
  const elegir = preguntarEleccion && eleccion?.slug === slug ? eleccion.elegir : null;

  useEffect(() => {
    if (!preguntarEleccion) return;
    let vivo = true;
    void debeElegirComoEntrar(slug).then((valor) => { if (vivo) setEleccion({ slug, elegir: valor }); });
    return () => { vivo = false; };
  }, [preguntarEleccion, slug]);

  // Con sesión de otro estudio (la cuenta es una) y sin ficha en este: no se la
  // deja entrar como si fuera alumna. `/acceso/verificar` le pide la firma y la
  // da de alta. En la vista previa del panel no: es la dueña mirando su app.
  // App nueva: mirar no pide el alta (`abiertaSinFicha`); se crea la ficha al reservar.
  const miraSinFicha = abiertaSinFicha(path, href());
  const faltaAlta = fichaNoExiste && !socia && preguntarEleccion && elegir === false && !miraSinFicha;
  useEffect(() => {
    if (!faltaAlta || enVistaPreviaDelPanel() || enMarcoSoloMirar()) return;
    try { sessionStorage.setItem(`st_next_${slug}`, path); } catch { /* sin almacén, va al inicio */ }
    r.replace(href('/acceso/verificar'));
  }, [faltaAlta, slug, path, href, r]);

  // Ya es alumna y acaba de abrir el correo de invitación del estudio: a elegir
  // cómo entra. Solo mira el almacén del dispositivo, sin petición.
  useEffect(() => {
    if (isLoading || !autenticado || !socia) return;
    let vivo = true;
    void hayInvitacionParaEstaSesion(slug).then((hay) => { if (vivo && hay) r.replace(href('/acceso/elegir')); });
    return () => { vivo = false; };
  }, [isLoading, autenticado, socia, slug, href, r]);

  useEffect(() => {
    if (isLoading) return;
    if (!autenticado) {
      // Se mira el marco AQUÍ y no con `enMarco`: en el primer efecto tras
      // hidratar ese valor aún es `false`, y mandaría a entrar igualmente.
      if ((vistaPrevia && enVistaPreviaDelPanel()) || enMarcoSoloMirar()) return;
      // `?next=` para volver justo a donde iba después de entrar. El destino se
      // valida en la pantalla de acceso: solo se acepta una ruta de ESTE estudio.
      const destino = `${href('/acceso/login')}?next=${encodeURIComponent(path)}`;
      r.replace(destino);
      return;
    }
    // Tiene la verificación en dos pasos activada y esta sesión aún no la ha
    // pasado: antes que nada, el código (lib/student/doble-factor-portal.ts).
    if (segundoPaso) { r.replace(`${href('/acceso/dos-pasos')}?next=${encodeURIComponent(path)}`); return; }
    if (instructora) { r.replace(href('/equipo')); return; }
    if (elegir) r.replace(href('/acceso/elegir'));
  }, [isLoading, autenticado, segundoPaso, instructora, elegir, href, path, r, vistaPrevia]);

  // ── Las preguntas del estudio (Configuración → «Preguntar los datos extra en
  // su app»). Con el interruptor encendido y alguna sin contestar, la app le
  // pone las preguntas delante en vez de cualquier pantalla: no reserva ni
  // compra sin contestarlas. El servidor lo exige también en esas puertas
  // (`bloqueoPorPreguntasAlta`); esto es para que no llegue a chocar con él.
  //
  // `forzar` cuenta los avisos de «faltan preguntas» que llegan de reservar o
  // comprar: pasa si el estudio las encendió con la app ya abierta.
  const [forzar, setForzar] = useState(0);
  const [preguntas, setPreguntas] = useState<{ clave: string; estado: EstadoPreguntasAltaRemoto | null } | null>(null);
  const base = socia ? `${estudio.id}:${socia.socioId}` : '';
  const clave = `${base}:${forzar}`;
  const mirarPreguntas = !!socia && (estudio.pideDatosExtra === true || forzar > 0) && !sinPreguntasPendientes.has(base);

  useEffect(() => {
    if (!mirarPreguntas) return;
    let vivo = true;
    void getPreguntasAlta(estudio.id).then((e) => {
      if (!vivo) return;
      // Apagado o todo contestado: no se vuelve a preguntar en esta carga.
      // Si la petición falla (`null`) se deja pasar sin apuntarlo, y se vuelve a
      // mirar en la siguiente pantalla: la puerta de reservar y comprar sigue
      // cerrada en el servidor, así que no se cuela nada.
      if (e && (!e.activa || e.pendientes.length === 0)) sinPreguntasPendientes.add(base);
      setPreguntas({ clave, estado: e });
    });
    return () => { vivo = false; };
  }, [mirarPreguntas, estudio.id, base, clave]);

  useEffect(() => {
    if (!base) return;
    return alFaltarPreguntas(() => {
      sinPreguntasPendientes.delete(base);
      setForzar((n) => n + 1);
    });
  }, [base]);

  const estadoPreguntas = preguntas?.clave === clave ? preguntas.estado : undefined;
  const cargandoPreguntas = mirarPreguntas && estadoPreguntas === undefined;
  const conPreguntas = mirarPreguntas && estadoPreguntas?.activa === true && estadoPreguntas.pendientes.length > 0
    ? estadoPreguntas : null;

  const esperando = isLoading || (!autenticado && !verSinSesion) || segundoPaso || (sinFicha && cargandoInstructora) || instructora
    || (preguntarEleccion && elegir !== false) || (faltaAlta && !enMarco) || cargandoPreguntas;
  const completarPreguntas = (nuevo: EstadoPreguntasAltaRemoto) => {
    if (nuevo.pendientes.length === 0) sinPreguntasPendientes.add(base);
    setPreguntas({ clave, estado: nuevo });
  };
  return { sinConexion, miraSinFicha, esperando: !!esperando, conPreguntas, completarPreguntas };
}

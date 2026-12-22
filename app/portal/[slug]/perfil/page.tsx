'use client';

import { useCallback, useState } from 'react';
import Link from 'next/link';
import { TRANSICION_ADELANTE } from '@/lib/student/transiciones';
import { useSesionStudent } from '@/lib/student/sesion';
import { InvitarAmiga } from '@/components/student/domain/InvitarAmiga';
import { InstalarApp } from '@/components/student/domain/InstalarApp';
import { useRouter } from 'next/navigation';
import { StudentShell } from '@/components/student/shell/StudentShell';
import { PageHeader } from '@/components/student/shell/PageHeader';
import { useEstudio, usePortalHref } from '@/components/student/contexto';
import { useAsync } from '@/lib/student/useAsync';
import { ErrorState } from '@/components/student/ui/States';
import { getAlumna, getBonos, getClases, getHuella, getPagos, getPlazaFija, getRenovacionPorPagar, getReservas } from '@/lib/student/datos';
import { porPagarEnLaApp } from '@/lib/student/mi-plan-vista';
import { getGamificacion } from '@/lib/student/gamificacion-datos';
import { getMetodoPago } from '@/lib/student/pago';
import { esRecienLlegada } from '@/lib/student/momento-inicio';
import { cifrasDeLaSocia } from '@/lib/student/tarjeta-socia';
import { premioPorInvitar } from '@/lib/student/gamificacion';
import { nombreCreditos } from '@/lib/creditos-nombre';
import { euros, hoyISO } from '@/lib/student/formato';
import { useAhoraMs } from '@/lib/student/use-ahora';
import { mayuscula } from '@/lib/genero';

import { useAuthStudent } from '@/lib/student/auth';
import { TarjetaSocia } from '@/components/student/domain/TarjetaSocia';
import { ProfileSection } from '@/components/student/domain/ProfileSection';
import { ConfirmationDialog } from '@/components/student/ui/ConfirmationDialog';
import { AvatarSocia } from '@/components/student/domain/AvatarSocia';

import { useFotoUrl } from '@/lib/foto-signed-url';
import { MarcoAvatar } from '@/components/student/domain/MarcoAvatar';
import { usePerfilGlobal } from '@/lib/student/perfil-global';
import { marcoDe } from '@/lib/student/reto';
import { CambiarDeEstudio } from '@/components/student/domain/CambiarDeEstudio';
import { CREDITO_ICONOS } from '@/lib/gamificacion/insignias';
import { getAmigas } from '@/lib/student/amigas';

// Perfil (§A.17). Cerrar sesión es de verdad: `supabasePortal.auth.signOut()`.
// El paquete solo navega a /login, que dejaría la sesión viva — y en un móvil
// compartido eso es dejar la cuenta abierta.
export default function PerfilPage() {
  const { estudio } = useEstudio();
  // El id de la socia, que es lo que lleva el enlace de invitación.
  const { socia: sesion } = useSesionStudent(estudio.slug);
  const href = usePortalHref();
  const router = useRouter();
  // Todo del MISMO payload que ya se pedía (`catalogo`): la tarjeta de cifras no cuesta ninguna petición. `getClases` hace
  // falta para la fecha de «Tu próxima clase».
  const cargar = useCallback(async () => {
    const [alumna, huella, reservas, clases, bonos, plazaFija, gamificacion, metodoPago, pagos, renovacion] = await Promise.all([
      getAlumna(estudio.slug), getHuella(estudio.slug), getReservas(estudio.slug), getClases(estudio.slug),
      getBonos(estudio.slug), getPlazaFija(estudio.slug), getGamificacion(estudio.slug), getMetodoPago(estudio.slug),
      getPagos(estudio.slug), getRenovacionPorPagar(estudio.slug),
    ]);
    return { alumna, huella, reservas, clases, bonos, plazaFija, gamificacion, metodoPago, pagos, renovacion };
  }, [estudio.slug]);
  const { data, estado, reintentar } = useAsync(cargar, (d) => !d.alumna, `cliente:${estudio.slug}:perfil`);
  const socia = data?.alumna ?? null;
  const hoy = hoyISO();
  const ahoraMs = useAhoraMs();
  const moneda = nombreCreditos(estudio.creditosNombre);
  // La tarjeta de cifras solo con datos y sabiendo quién es: con error, sin conexión o con el payload incompleto
  // (`huella` null) no se pinta nada, nunca un cero ni un «Aún no has venido».
  const tarjeta = data?.alumna && data.huella
    ? cifrasDeLaSocia({
      reservas: data.reservas, clases: data.clases, bonos: data.bonos,
      recuperacionesDisponibles: data.plazaFija?.recuperaciones.disponibles ?? 0,
      puntos: data.gamificacion?.hay ? data.gamificacion.saldo : null,
      nombreCreditos: moneda,
      recienLlegada: esRecienLlegada(data.huella, hoy),
      hoy, ahoraMs, href,
    })
    : null;
  const premio = data?.gamificacion?.hay ? premioPorInvitar(data.gamificacion.formasDeGanar, moneda) : null;
  const metodo = data?.metodoPago;
  // Lo que puede pagar ella en la app (la regla del servidor, la misma de Mi plan, Recibos e Inicio): en la fila de
  // Recibos, para que se vea desde aquí. Lo que cobra su banco o su estudio no se anuncia como deuda suya.
  const porPagar = data ? porPagarEnLaApp(data.pagos, data.renovacion) : [];
  const valorRecibos = porPagar.length > 0 ? `${euros(porPagar.reduce((s, p) => s + p.importe, 0))} por pagar` : undefined;
  // «Visa ··4242» o «Link», la misma fuente que /perfil/pago. Solo se enseña el dato.
  const valorMetodo = metodo?.esLink ? 'Link'
    : metodo?.tieneTarjeta && metodo.ultimos4 ? `${metodo.marca ? `${mayuscula(metodo.marca)} ` : ''}··${metodo.ultimos4}` : undefined;
  // SEC-01 (auditoría 23-sep): `socia.fotoUrl` ya no es una URL pública
  // pintable directa — mismo criterio que `perfil/datos/page.tsx`. Solo se
  // pide la firma si `fotoUrl` existe (evita un "object not found" en cada
  // carga para quien nunca subió foto).
  const { datos: perfilGlobal } = usePerfilGlobal(estudio.id);
  const { url: fotoFirmada } = useFotoUrl(socia?.fotoUrl ? socia.id : null, estudio.id, 'portal');
  const { logout } = useAuthStudent(estudio.slug);
  const [salir, setSalir] = useState(false);
  const [saliendo, setSaliendo] = useState(false);

  // Diseño nuevo: el Perfil es solo la cuenta. El QR, los mensajes, la tienda, la comunidad y los logros ya están arriba,
  // en las pestañas y en Inicio.
  const cargarAmigas = useCallback(() => getAmigas(estudio.id).catch(() => null), [estudio.id]);
  const { data: amigas } = useAsync(cargarAmigas, () => false);
  const solicitudes = amigas?.activo ? amigas.solicitudes.length : 0;

  // La puerta a su clase fija, a quien tiene la pestaña en Actividad (con cuota o con una ya): misma condición que allí.
  const filaClaseFija = data?.plazaFija && (data.plazaFija.tieneCuota || data.plazaFija.plazas.length > 0)
    ? [{
      label: data.plazaFija.plazas.length > 1 ? 'Mis clases fijas' : 'Clase fija',
      href: `${href('/mis-reservas')}?tab=fija`, icono: 'calendario' as const,
      valor: data.plazaFija.plazas.length === 0 ? 'Qué es y cómo se pide' : undefined,
    }]
    : [];

  const nombreCompleto = [socia?.nombre, socia?.apellidos].filter(Boolean).join(' ') || 'Tu perfil';

  const cerrarSesion = async () => {
    setSaliendo(true);
    await logout();
    router.push(href('/acceso/login'));
  };

  const dialogoSalir = (
    <ConfirmationDialog
      open={salir}
      onClose={() => { if (!saliendo) setSalir(false); }}
      titulo="¿Cerrar sesión?"
      cuerpo="Tendrás que volver a identificarte para reservar."
      confirmar="Cerrar sesión"
      tono="danger"
      loading={saliendo}
      onConfirm={() => void cerrarSesion()}
    />
  );
  const creditoIconos = (
    <p className="t-meta" style={{ textAlign: 'center', color: 'var(--subtle-foreground)' }}>
      App de {estudio.nombre} · con Tentare
      {/* Lo exige la licencia gratuita de los iconos de logros y recompensas (lib/gamificacion/insignias.ts):
          un enlace visible a icons8.com. Quitarlo obliga a comprar la licencia de pago. */}
      {' · '}
      <a href={CREDITO_ICONOS.url} target="_blank" rel="noopener noreferrer" style={{ color: 'inherit' }}>{CREDITO_ICONOS.texto}</a>
    </p>
  );

    return (
      <StudentShell>
        <PageHeader titulo="Perfil" sub="Tu bienestar tiene su espacio." />
        {estado === 'error' && <div className="px" style={{ marginTop: 14 }}><ErrorState cuerpo="No hemos podido cargar tus datos. Lo demás de esta pantalla sigue funcionando." onRetry={reintentar} /></div>}
        <div className="px lista-amigas" data-testid="perfil-nuevo">
          <Link href={href('/amigas/mi-perfil')} transitionTypes={TRANSICION_ADELANTE} className="ficha-cuenta tap">
            <span className="ficha-cuenta__quien">
              <MarcoAvatar marco={marcoDe(perfilGlobal?.marco)?.valor} lado={48} reservaHueco>
              <AvatarSocia nombre={socia?.nombre} apellidos={socia?.apellidos} fotoUrl={fotoFirmada} size={48} />
            </MarcoAvatar>
              <span className="trunc">
                <span className="ficha-cuenta__nombre trunc">{nombreCompleto}</span>
                {socia?.email && <span className="t-meta trunc">{socia.email}</span>}
                {amigas?.activo && amigas.miNombreUsuario && <span className="t-meta">@{amigas.miNombreUsuario}</span>}
              </span>
            </span>
            <span className="t-meta ficha-cuenta__ver">Ver mi perfil</span>
          </Link>

          {/* Lo suyo en el estudio (P14): hasta tres cifras, nunca un cero; sin ninguna, una frase que dice la verdad. */}
          {(estado === 'loading' || tarjeta) && (
            <TarjetaSocia cargando={estado === 'loading' && !data} cifras={tarjeta?.cifras ?? []} sinCifras={tarjeta?.sinCifras ?? null} />
          )}

          {amigas?.activo !== false && (
            <ProfileSection items={[{
              label: 'Amigas', href: href('/amigas'), icono: 'personas',
              valor: solicitudes > 0 ? `${solicitudes} ${solicitudes === 1 ? 'solicitud' : 'solicitudes'}` : undefined,
              valorDestacado: solicitudes > 0,
            }]} />
          )}

          {/* Retos, ranking, niveles y marcos, a un toque: dentro de «Mi trayectoria» no los encontraba nadie. */}
          <ProfileSection
            titulo="Tu club"
            items={[
              { label: 'Mi trayectoria', href: href('/perfil/trayectoria'), icono: 'actividad', valor: 'Niveles y logros' },
              { label: 'Reto del mes', href: href('/perfil/ranking'), icono: 'calendario' },
              // La clasificación va con el interruptor social del estudio, como Amigas.
              ...(amigas?.activo !== false ? [{ label: 'Ranking', href: href('/perfil/ranking/clasificacion'), icono: 'trofeo' as const }] : []),
              { label: 'Mis marcos', href: href('/perfil/identidad'), icono: 'estrella' },
            ]}
          />

          <ProfileSection
            titulo="Cuenta"
            items={[
              ...filaClaseFija,
              { label: 'Mis datos', href: href('/perfil/datos'), icono: 'perfil' },
              { label: 'Avisos', href: href('/perfil/preferencias'), icono: 'campana' },
              { label: 'Pagos', href: href('/pagos'), icono: 'tarjeta', valor: valorRecibos ?? valorMetodo, valorDestacado: !!valorRecibos },
              { label: 'Seguridad', href: href('/perfil/seguridad'), icono: 'candado' },
              { label: 'Privacidad', href: href('/perfil/privacidad'), icono: 'escudo' },
            ]}
          />

          <ProfileSection titulo="Configuración" items={[{ label: 'Ayuda y contacto', href: href('/ayuda'), icono: 'ayuda' }]} />

          {sesion?.socioId && <h2 className="titulo-seccion titulo-seccion--grupo">Recomienda y gana</h2>}
          {sesion?.socioId && (
            <InvitarAmiga slug={estudio.slug} socioId={sesion.socioId} nombreEstudio={estudio.nombre} premio={premio} />
          )}
          <CambiarDeEstudio />
          <InstalarApp nombreEstudio={estudio.nombre} urlTienda={estudio.appTienda?.url ?? null} />

          <button type="button" className="tap perfil-salir" onClick={() => setSalir(true)}>Cerrar sesión</button>
          {creditoIconos}
        </div>
        {dialogoSalir}
      </StudentShell>
    );
}

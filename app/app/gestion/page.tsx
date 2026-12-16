'use client';

// «Mi estudio» dentro de la app Tentare (7-dic-2026): quien administra entra con su cuenta
// y ve la misma ficha que sus clientas, pudiendo editarla. Usa la sesión y las escrituras del panel,
// así que manda la misma RLS. Aquí no hay ninguna pantalla de pago (Apple 3.1.1).
import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useAuth } from '@/lib/auth-context';
import { useStudio } from '@/lib/studio-context';
import { useCore } from '@/lib/core-context';
import { useRol } from '@/lib/permisos';
import { puedeGestionarCalendario } from '@/lib/permisos-reglas';
import { estadoBilling } from '@/lib/api-client';
import { leerPaginaPublica } from '@/lib/pagina-publica-cliente';
import { Acceso } from '@/components/app-gestion/Acceso';
import { FormularioClase } from '@/components/app-gestion/Horario';
import { FormularioTipo } from '@/components/app-gestion/Clases';
import { MiClase, MiFicha } from '@/components/app-gestion/MiFicha';
import { MARCA_GESTION } from '@/components/app-gestion/piezas';
import { LogoTentare } from '@/components/marca/logo-tentare';

function Aviso({ texto, onSalir }: { texto: string; onSalir: () => void }) {
  return (
    <main className="dsc-hoja">
      <div className="ges-top"><LogoTentare alto={26} /></div>
      <p className="ges-aviso" role="status">{texto}</p>
      <button type="button" className="dsc-btn ges-suave" style={{ marginTop: 12 }} onClick={onSalir}>Cerrar sesión</button>
    </main>
  );
}

function Pantalla() {
  const r = useRouter();
  const sp = useSearchParams();
  const v = sp.get('v');
  const { user, loading, signOut } = useAuth();
  const { dataLoaded } = useStudio();
  const { studio, sinEstudio } = useCore();
  const rol = useRol();
  const [bloqueado, setBloqueado] = useState<boolean | null>(null);
  // Con la página pública oculta no se sale en la app: el perfil tiene que decirlo.
  const [oculta, setOculta] = useState(false);

  useEffect(() => {
    if (!user) return;
    let vivo = true;
    void estadoBilling().then((e) => { if (vivo) setBloqueado(!!e?.bloqueado); });
    void leerPaginaPublica().then((e) => { if (vivo) setOculta(!!e?.oculta); });
    return () => { vivo = false; };
  }, [user]);

  const salir = async () => {
    try { localStorage.removeItem(MARCA_GESTION); } catch { /* modo privado */ }
    await signOut();
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- recarga dura a propósito: al salir no puede quedar en memoria nada del estudio.
    window.location.assign('/app');
  };

  if (loading) return <main className="dsc-hoja"><p className="dsc-sub" role="status">Un momento…</p></main>;
  if (!user) return <Acceso />;
  if (sinEstudio) return <Aviso onSalir={salir} texto="Esta cuenta no administra ningún estudio. Si usa verificación en dos pasos, de momento gestiona desde el ordenador." />;
  if (!dataLoaded || !studio || bloqueado === null) return <main className="dsc-hoja"><p className="dsc-sub" role="status">Cargando tu estudio…</p></main>;
  if (bloqueado) return <Aviso onSalir={salir} texto="La gestión de este estudio está pausada. Entra en tu panel desde un ordenador para revisarlo." />;
  if (!puedeGestionarCalendario(rol)) return <Aviso onSalir={salir} texto="Tu cuenta no gestiona este estudio. Si das clases, tu agenda está en la app del estudio." />;

  const duena = rol === 'PROPIETARIO';
  const gestionaClases = duena || rol === 'MANAGER';
  const fecha = sp.get('fecha');
  const id = sp.get('id');

  if (v === 'nueva' || v === 'clase') return <FormularioClase key={id ?? 'nueva'} sesionId={v === 'clase' ? id : null} fechaInicial={fecha} />;
  if (v === 'ver') return <MiClase id={id} gestionaClases={gestionaClases} />;
  if (v === 'tipo' && gestionaClases) return <FormularioTipo key={id ?? 'nuevo'} tipoId={id} />;
  return <MiFicha duena={duena} oculta={oculta} dia={sp.get('dia')} onDia={(d) => r.replace(`/app/gestion?dia=${d}`, { scroll: false })} onSalir={() => void salir()} />;
}

export default function GestionPage() {
  return <Suspense fallback={null}><Pantalla /></Suspense>;
}

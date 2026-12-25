'use client';

// «Hoy» de Tentare Manager, distinto para cada quien:
// - Propietaria y gerencia: el día entero con la línea del negocio (clases y plazas ocupadas).
// - Recepción («Llegadas»): lo que entra por la puerta ahora y después; reservas, no cifras de negocio.
// - Instructora: sus clases de hoy.
// En los tres, lo que se puede atender ya va primero, y cada clase abre su lista.
// El equipo escanea desde aquí contra todas las clases de ahora; la instructora, desde su clase.

import { useCallback } from 'react';
import Link from 'next/link';
import { QrCode } from 'lucide-react';
import { useManager } from './contexto';
import { Ofertas } from './Ofertas';
import { useAhora } from './usos';
import { AvisoLectura, Cabecera, Esqueleto, FilaClase, Seccion, Vacio } from './piezas';
import { leerAgenda, type ClaseGestion } from '@/lib/gestion/cliente';
import { useLectura } from '@/lib/gestion/use-lectura';
import { partirDia, resumenDia } from '@/lib/gestion/agenda-reglas';
import { fechaLarga, hoyISO } from '@/lib/student/formato';

const mayuscula = (s: string) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export function Hoy() {
  const { sesion, sinRed, alCaducar } = useManager();
  const ahora = useAhora();
  const hoy = hoyISO(new Date(ahora));
  const cargar = useCallback(() => leerAgenda(sesion, hoy, hoy), [sesion, hoy]);
  const { datos, leidoEn, error, refrescar } = useLectura<ClaseGestion[]>({ sesion, que: `dia:${hoy}`, cargar, guardar: true, alCaducar });

  const { equipo, llegadas } = sesion.capacidades;
  const titulo = llegadas ? 'Llegadas' : 'Hoy';
  const fecha = mayuscula(fechaLarga(hoy));
  const sub = equipo ? `${fecha} · ${sesion.estudio}` : fecha;
  const fila = (c: ClaseGestion) => (
    <FilaClase key={c.id} clase={c} ahoraMs={ahora} conInstructora={equipo} ocupacion={llegadas ? 'reservas' : 'plazas'} />
  );

  let cuerpo: React.ReactNode;
  if (!datos) {
    cuerpo = error ? (
      <Vacio titulo={error === 'sin-red' ? 'Sin conexión' : 'No hemos podido cargar el día'}>
        <button type="button" className="gm-boton" onClick={() => void refrescar()}>Reintentar</button>
      </Vacio>
    ) : <Esqueleto />;
  } else if (datos.length === 0) {
    cuerpo = (
      <Vacio titulo={equipo ? 'Hoy no hay clases' : 'Hoy no das clase'}>
        <Link href="/manager/agenda" className="gm-enlace">Ver la agenda</Link>
      </Vacio>
    );
  } else {
    const p = partirDia(datos, ahora);
    const r = resumenDia(datos);
    cuerpo = (
      <>
        {equipo && !llegadas && (
          <p className="gm-resumen gm-num" data-testid="resumen-dia">
            {r.clases} {r.clases === 1 ? 'clase' : 'clases'} · {r.ocupadas} de {r.plazas} plazas ocupadas
          </p>
        )}
        {p.ahora.length > 0 && <Seccion titulo="Ahora">{p.ahora.map(fila)}</Seccion>}
        {p.despues.length > 0 && <Seccion titulo={p.ahora.length || p.antes.length ? 'Más tarde' : undefined} etiqueta="Clases de hoy">{p.despues.map(fila)}</Seccion>}
        {p.antes.length > 0 && <Seccion titulo="Terminadas">{p.antes.map(fila)}</Seccion>}
      </>
    );
  }

  return (
    <main className="gm-pantalla">
      <Cabecera
        titulo={titulo}
        sub={sub}
        accion={equipo && sesion.qrAcceso ? (
          <Link href="/manager/escanear" className="gm-icono" aria-label="Escanear QR">
            <QrCode aria-hidden size={22} />
          </Link>
        ) : null}
      />
      <AvisoLectura error={error} leidoEn={leidoEn} sinRed={sinRed && !leidoEn} alReintentar={() => void refrescar()} />
      {sesion.rol === 'INSTRUCTOR' && <Ofertas alAceptar={() => void refrescar()} />}
      {cuerpo}
    </main>
  );
}

'use client';

// «Plazas libres» en el teléfono (30-dic-2026). Todo lo cuenta el servidor y lo decide la página; aquí solo cambia la forma.

import { useState, type ReactNode } from 'react';
import { CircleHelp, ListFilter } from 'lucide-react';
import { BotonCabecera, Cabecera, Fila, FilaConBoton, Hoja, Mosaico, Periodo, RenglonSelector, Seccion, Sello, Tarjeta, Boton } from '@/components/movil/piezas';
import type { NombresPlazasLibres } from '@/components/calendario/vista-plazas-libres';
import { fechaEnFrase, resumirFranjas, textoFranja, type HuecoSesion } from '@/lib/calendario/plazas-libres';
import { franjaLocalDe, horaEstudio, hoyEnEstudio } from '@/lib/utils';
import Link from 'next/link';

const DIA_LARGO = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
const plural = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
type Opcion = { valor: string; texto: string };

export function CabeceraPlazasLibresMovil(p: {
  modo: 'semana' | 'mes'; onModo: (m: 'semana' | 'mes') => void; onVolver: () => void; rango: string;
  alAnterior?: () => void; alSiguiente?: () => void; alHoy?: () => void; leyenda: ReactNode;
  salas: Opcion[]; sala: string; onSala: (v: string) => void; tipos: Opcion[]; tipo: string; onTipo: (v: string) => void;
}) {
  const [hoja, setHoja] = useState<'filtrar' | 'cuenta' | null>(null);
  const cerrar = () => setHoja(null);
  const puestos = (p.sala ? 1 : 0) + (p.tipo ? 1 : 0);
  const conFiltros = p.salas.length > 2 || p.tipos.length > 2;
  const que = p.modo === 'semana' ? 'Semana' : 'Mes';
  return (
    <>
      <Cabecera
        titulo="Plazas libres" atras={p.onVolver} vista={p.modo}
        vistas={[{ id: 'semana', texto: 'Semana', alElegir: () => p.onModo('semana') }, { id: 'mes', texto: 'Mes', alElegir: () => p.onModo('mes') }]}
      >
        {conFiltros && <BotonCabecera etiqueta={puestos ? `Filtrar (${puestos} puestos)` : 'Filtrar'} Icono={ListFilter} data-puestos={puestos || undefined} onClick={() => setHoja('filtrar')} />}
        <BotonCabecera etiqueta="¿Cómo se cuenta?" Icono={CircleHelp} onClick={() => setHoja('cuenta')} />
      </Cabecera>
      <Periodo texto={<span data-testid="plazas-libres-rango">{p.rango}</span>} anterior={`${que} anterior`} siguiente={`${que} siguiente`} alAnterior={p.alAnterior} alSiguiente={p.alSiguiente}>
        <button type="button" className="mv-pastilla" disabled={!p.alHoy} onClick={p.alHoy}>Hoy</button>
      </Periodo>
      <Hoja abierta={hoja === 'filtrar'} titulo="Filtrar" alCerrar={cerrar}>
        <Tarjeta>
          {p.salas.length > 2 && <RenglonSelector texto="Sala" valor={p.sala} alCambiar={p.onSala} opciones={p.salas} />}
          {p.tipos.length > 2 && <RenglonSelector texto="Tipo de clase" valor={p.tipo} alCambiar={p.onTipo} opciones={p.tipos} />}
        </Tarjeta>
        <div className="mv-hueco"><Boton tono="negro" onClick={cerrar}>Ver las plazas</Boton></div>
      </Hoja>
      <Hoja abierta={hoja === 'cuenta'} titulo="Cómo se cuenta" alCerrar={cerrar}><div className="mv-lineas" data-testid="plazas-libres-leyenda">{p.leyenda}</div></Hoja>
    </>
  );
}

export function SemanaPlazasLibresMovil({ sesiones, nombres, porque }: { sesiones: readonly HuecoSesion[]; nombres: NombresPlazasLibres; porque: (s: HuecoSesion) => string[] }) {
  const porDia = new Map<string, HuecoSesion[]>();
  for (const s of sesiones) {
    const dia = hoyEnEstudio(new Date(s.inicio));
    porDia.set(dia, [...(porDia.get(dia) ?? []), s]);
  }
  return (
    <div data-testid="plazas-libres-semana">
      {[...porDia.entries()].map(([dia, lista]) => (
        <section key={dia}>
          <Seccion titulo={`${DIA_LARGO[franjaLocalDe(lista[0].inicio).dow]} ${fechaEnFrase(dia)}`} n={lista.length} />
          {lista.map(s => {
            const cerrada = s.cancelada ? 'Cancelada' : s.cerrado ? 'Centro cerrado' : null;
            return (
              <Fila
                key={s.id} href={`/calendario?sesion=${encodeURIComponent(s.id)}`} data-plazas-sesion={s.id} data-pasada={cerrada ? '' : undefined}
                mosaico={<Mosaico><span className="mv-hora"><b>{horaEstudio(s.inicio)}</b></span></Mosaico>}
                titulo={nombres.tipo(s.tipoClaseId) ?? 'Clase'}
                datos={[
                  nombres.sala(s.salaId), `${s.ocupadas} de ${s.aforo} ocupadas`,
                  !cerrada && s.libres > 0 && s.paraFija < s.libres && (s.paraFija > 0 ? `${s.paraFija} para clase fija` : 'Sin sitio para clase fija'),
                  ...porque(s),
                ]}
                derecha={cerrada ? <Sello>{cerrada}</Sello> : <Sello tono={s.libres > 0 ? 'verde' : undefined}>{s.libres > 0 ? plural(s.libres, 'libre', 'libres') : 'Completa'}</Sello>}
              />
            );
          })}
        </section>
      ))}
    </div>
  );
}

export function MesPlazasLibresMovil({ sesiones, hasta, nombres }: { sesiones: readonly HuecoSesion[]; hasta: string; nombres: NombresPlazasLibres }) {
  const porDia = new Map<number, ReturnType<typeof resumirFranjas>>();
  for (const f of resumirFranjas(sesiones, { hasta })) porDia.set(f.dow, [...(porDia.get(f.dow) ?? []), f]);
  return (
    <div data-testid="plazas-libres-mes">
      {[...porDia.entries()].map(([dow, lista]) => (
        <section key={dow}>
          <Seccion titulo={DIA_LARGO[dow]} n={lista.length} />
          {lista.map(f => (
            <div key={f.clave} data-franja={f.clave}>
              <FilaConBoton
                mosaico={<Mosaico><span className="mv-hora"><b>{f.hora}</b></span></Mosaico>}
                titulo={nombres.tipo(f.tipoClaseId) ?? 'Clase'} href={`/calendario?sesion=${encodeURIComponent(f.clases[0].id)}`} lee={`Ver la primera clase de ${f.hora}`}
                datos={[nombres.sala(f.salaId), <span key="t" data-testid="franja-texto">{textoFranja(f)}</span>, f.programadasHasta && f.estado !== 'TODAS' && `Programadas hasta el ${fechaEnFrase(f.programadasHasta)}`]}
                abajo={(
                  <span className="mv-dias-sueltos" role="list" aria-label="Sus clases">
                    {f.clases.map(c => {
                      const fuera = c.cancelada || c.cerrado;
                      const texto = c.cancelada ? 'cancelada' : c.cerrado ? 'centro cerrado' : c.paraFija > 0 ? plural(c.paraFija, 'sitio para clase fija', 'sitios para clase fija') : 'sin sitio para clase fija';
                      return <Link key={c.id} role="listitem" href={`/calendario?sesion=${encodeURIComponent(c.id)}`} aria-label={`${fechaEnFrase(c.fecha)}: ${texto}`} data-estado={fuera ? 'fuera' : c.paraFija > 0 ? 'sitio' : 'lleno'}>{Number(c.fecha.slice(8, 10))}</Link>;
                    })}
                  </span>
                )}
              />
            </div>
          ))}
        </section>
      ))}
    </div>
  );
}

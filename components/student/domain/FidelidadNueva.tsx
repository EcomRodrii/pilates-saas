'use client';

import { useState } from 'react';
import { useEstudio } from '@/components/student/contexto';
import { useSesionStudent } from '@/lib/student/sesion';
import { SaldoFidelidad } from '@/components/student/domain/SaldoFidelidad';
import { InvitarAmiga } from '@/components/student/domain/InvitarAmiga';
import { ConfirmationDialog } from '@/components/student/ui/ConfirmationDialog';
import { Insignia } from '@/components/student/ui/Insignia';
import { INSIGNIA_DE_FORMA, insigniaDeNivel, insigniaOPorDefecto } from '@/lib/gamificacion/insignias';
import { barraDePremios, diaDeReto as diaDeMadrid, premioPorInvitar, siguientePremio, type RecompensaVista } from '@/lib/student/gamificacion';
import { fechaCorta } from '@/lib/student/formato';
import type { RachaVista } from '@/lib/student/gamificacion-datos';
import type { GamificacionVista } from '@/lib/student/tipos';

// Fidelidad con el diseño nuevo, sobre la pantalla de Starbucks Rewards: saldo con una marca por premio, pestañas y
// premios agrupados por precio. Solo PINTA: saldo, canje y progreso los decide el servidor.

type Pestana = 'canjear' | 'ganar' | 'canjes' | 'retos';

const ESTADO_CANJE = { PENDIENTE: 'Pendiente', ENTREGADO: 'Entregada', CANCELADO: 'Cancelada' } as const;

const comoSeRecibe = (p: RecompensaVista) => p.efecto === 'CLASE_GRATIS'
  ? 'Te la damos al momento: reserva con ella cuando quieras'
  : 'Te la entregan en el estudio';

/** Por qué no se puede canjear. El orden importa: «te faltan 20» de algo agotado la manda a ahorrar para nada. */
const porQueNo = (p: RecompensaVista) => p.limiteAlcanzado ? 'Ya la tienes'
  : p.agotada ? 'Agotada'
    : p.aunNoDisponible ? `Desde el ${fechaCorta(p.disponibleDesde!)}`
      : `Faltan ${p.faltan}`;

export function FidelidadNueva({ datos, moneda, racha, online, ocupado, onCanjear, onReto }: {
  datos: GamificacionVista;
  moneda: string;
  racha: RachaVista | null;
  online: boolean;
  ocupado: string | null;
  /** `true` solo si el servidor confirmó el canje. */
  onCanjear: (p: RecompensaVista) => Promise<boolean>;
  onReto: (id: string, apuntada: boolean) => void;
}) {
  const { estudio } = useEstudio();
  const { socia } = useSesionStudent(estudio.slug);
  const [elegida, setElegida] = useState<Pestana | null>(null);
  const [aCanjear, setACanjear] = useState<RecompensaVista | null>(null);

  const premio = premioPorInvitar(datos.formasDeGanar, moneda);
  const pestanas: Array<{ id: Pestana; texto: string }> = [
    ...(datos.recompensas.length > 0 ? [{ id: 'canjear' as const, texto: 'Canjear' }] : []),
    ...(datos.formasDeGanar.length > 0 ? [{ id: 'ganar' as const, texto: 'Cómo ganar' }] : []),
    ...(datos.recompensas.length > 0 || datos.canjes.length > 0 ? [{ id: 'canjes' as const, texto: 'Mis canjes' }] : []),
    ...(datos.retos.length > 0 || datos.logros.length > 0 || (racha?.semanas ?? 0) > 0 ? [{ id: 'retos' as const, texto: 'Retos' }] : []),
  ];
  const activa = pestanas.find((p) => p.id === elegida)?.id ?? pestanas[0]?.id;

  const precios = [...new Set(datos.recompensas.map((p) => p.costeCreditos))].sort((a, b) => a - b);
  const { actual, siguiente, faltan } = datos.nivel;
  const caduca = datos.diasParaCaducar;

  const confirmar = async () => {
    if (!aCanjear) return;
    const hecho = await onCanjear(aCanjear);
    setACanjear(null);
    // A donde se queda escrito, con su código: un aviso que se va no basta.
    if (hecho) setElegida('canjes');
  };

  return (
    <>
      <section className="saldo-fid" data-testid="nivel">
        <SaldoFidelidad saldo={datos.saldo} moneda={moneda} frase={siguientePremio(datos.recompensas, moneda)} {...barraDePremios(datos.recompensas, datos.saldo)} />
        {caduca != null && (
          <span className="saldo-fid__aviso">
            {caduca === 0 ? `Tus ${moneda} caducan hoy` : caduca === 1 ? `Tus ${moneda} caducan mañana` : `Tus ${moneda} caducan en ${caduca} días`}
          </span>
        )}
        {(actual || siguiente) && (
          <span className="saldo-fid__nivel">
            {actual && <Insignia insignia={insigniaDeNivel(actual.icono, !siguiente)} tamano={34} />}
            <span>
              <b>{actual ? `Nivel ${actual.nombre}` : 'Aún sin nivel'}</b>
              {actual?.beneficios && <small>{actual.beneficios}</small>}
              {siguiente && <small>Te faltan {faltan} {moneda} para {siguiente.nombre}</small>}
            </span>
          </span>
        )}
      </section>

      {pestanas.length > 1 && (
        <div className="pestanas-fid" role="tablist">
          {pestanas.map((p) => (
            <button key={p.id} type="button" role="tab" aria-selected={activa === p.id} onClick={() => setElegida(p.id)}>{p.texto}</button>
          ))}
        </div>
      )}

      {activa === 'canjear' && (
        <section data-testid="recompensas">
          {precios.map((precio) => (
            <div key={precio} className="grupo-fid">
              <h2 className="titulo-seccion">{precio} {moneda}</h2>
              <ul className="lista-fid">
                {datos.recompensas.filter((p) => p.costeCreditos === precio).map((p) => (
                  <li key={p.id} data-apagada={p.alcanzable ? undefined : ''}>
                    <span className="lista-fid__icono"><Insignia insignia={insigniaOPorDefecto(p.icono, p.efecto === 'CLASE_GRATIS' ? 'entrada' : 'regalo')} tamano={30} /></span>
                    <span className="lista-fid__texto">
                      <b>{p.nombre}</b>
                      <small>{p.descripcion || comoSeRecibe(p)}</small>
                      {p.disponibleHasta && !p.limiteAlcanzado && <small>Hasta el {fechaCorta(p.disponibleHasta)}</small>}
                    </span>
                    {p.alcanzable ? (
                      <button type="button" className="lista-fid__boton" disabled={!online || ocupado === p.id} onClick={() => setACanjear(p)}>Canjear</button>
                    ) : <span className="lista-fid__nota">{porQueNo(p)}</span>}
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      )}

      {activa === 'ganar' && (
        <section data-testid="como-ganar" className="grupo-fid">
          <ul className="lista-fid">
            {datos.formasDeGanar.map((f) => (
              <li key={f.trigger} data-testid="forma-de-ganar">
                <span className="lista-fid__icono"><Insignia icono={INSIGNIA_DE_FORMA[f.trigger] ?? null} tamano={28} /></span>
                <span className="lista-fid__texto"><b>{f.titulo}</b>{f.detalle && <small>{f.detalle}</small>}</span>
                <span className="lista-fid__suma">+{f.creditos}</span>
              </li>
            ))}
          </ul>
          {premio && socia?.socioId && <InvitarAmiga slug={estudio.slug} socioId={socia.socioId} nombreEstudio={estudio.nombre} premio={premio} />}
        </section>
      )}

      {activa === 'canjes' && (
        <section data-testid="mis-canjes">
          {datos.canjes.length === 0 ? (
            <div className="tarjeta-vacia"><p>Tus recompensas, en un solo lugar</p><span>Cuando hagas tu primer canje, podrás consultarlo aquí.</span></div>
          ) : (
            <ul className="lista-fid">
              {datos.canjes.map((c) => (
                <li key={c.id} data-testid="canje">
                  <span className="lista-fid__texto">
                    <b>{c.recompensa}</b>
                    <small>{c.creditos} {moneda}{c.fecha ? ` · ${fechaCorta(diaDeMadrid(c.fecha))}` : ''}</small>
                    {/* El código solo mientras sirve de algo: entregada o cancelada ya no abre nada. */}
                    {c.codigo && c.estado === 'PENDIENTE' && <span className="codigo-fid">{c.codigo}<small>Enséñalo en el estudio</small></span>}
                  </span>
                  <span className="lista-fid__nota" data-estado={c.estado}>{ESTADO_CANJE[c.estado]}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {activa === 'retos' && (
        <>
          {racha && racha.semanas > 0 && (
            <ul className="lista-fid" data-testid="racha">
              <li>
                <span className="lista-fid__icono"><Insignia icono="racha" tamano={30} /></span>
                <span className="lista-fid__texto">
                  <b>{racha.semanas === 1 ? '1 semana seguida' : `${racha.semanas} semanas seguidas`}</b>
                  <small>{racha.minimo === 1 ? 'Viniendo al menos una vez cada semana' : `Viniendo al menos ${racha.minimo} veces cada semana`}</small>
                  {racha.unica && (
                    <small data-testid="racha-semana">
                      Esta semana: {racha.unica.semanaEnCurso.estado === 'hecha'
                        ? `${racha.unica.semanaEnCurso.hechas} de ${racha.unica.semanaEnCurso.meta}, hecha`
                        : racha.unica.semanaEnCurso.estado === 'reservada' ? 'reservada' : 'aún sin clase'}
                    </small>
                  )}
                  {racha.unica?.respiroDisponible && <small data-testid="racha-respiro">Respiro disponible: si una semana no puedes venir, tu racha sigue.</small>}
                </span>
              </li>
            </ul>
          )}
          {datos.retos.length > 0 && (
            <section data-testid="retos" className="grupo-fid">
              <h2 className="titulo-seccion">Un reto a tu ritmo</h2>
              <ul className="lista-fid">
                {datos.retos.map((r) => (
                  <li key={r.id}>
                    <span className="lista-fid__icono"><Insignia insignia={insigniaOPorDefecto(r.icono, 'objetivo')} tamano={30} /></span>
                    <span className="lista-fid__texto">
                      <b>{r.nombre}</b>
                      {r.descripcion && <small>{r.descripcion}</small>}
                      <small>{r.progresoActual} de {r.objetivo} · {r.creditosRecompensa} {moneda}</small>
                      <small>
                        {r.completado ? 'Conseguido' : r.diasRestantes === 0 ? 'Último día' : `Quedan ${r.diasRestantes} días`}
                        {!r.completado && !r.conInscripcion && ' · participas automáticamente'}
                        {!r.completado && r.conInscripcion && !r.apuntada && ' · apúntate para que cuente'}
                      </small>
                    </span>
                    {!r.completado && r.conInscripcion && (
                      <button type="button" className="lista-fid__boton" aria-pressed={r.apuntada} disabled={!online || ocupado === r.id} onClick={() => onReto(r.id, r.apuntada)}>
                        {r.apuntada ? 'Ya no participo' : 'Me apunto'}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </section>
          )}
          {datos.logros.length > 0 && (
            <section data-testid="logros" className="grupo-fid">
              <h2 className="titulo-seccion">Tus logros</h2>
              <ul className="lista-fid">
                {datos.logros.map((l) => (
                  <li key={l.id} data-apagada={l.completado ? undefined : ''}>
                    <span className="lista-fid__icono"><Insignia insignia={insigniaOPorDefecto(l.icono, 'trofeo')} tamano={30} /></span>
                    <span className="lista-fid__texto">
                      <b>{l.nombre}</b>
                      {l.descripcion && <small>{l.descripcion}</small>}
                      <small>{l.completado ? 'Conseguido' : `${l.progresoActual} de ${l.umbral} · ${l.creditosRecompensa} ${moneda}`}</small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      <ConfirmationDialog
        open={aCanjear !== null}
        onClose={() => setACanjear(null)}
        titulo={aCanjear ? `¿Canjear «${aCanjear.nombre}»?` : ''}
        cuerpo={aCanjear ? `Gastas ${aCanjear.costeCreditos} ${moneda} y te quedan ${datos.saldo - aCanjear.costeCreditos}. ${comoSeRecibe(aCanjear)}.` : ''}
        confirmar="Canjear"
        loading={ocupado !== null}
        deshabilitado={!online}
        onConfirm={() => void confirmar()}
      />
    </>
  );
}

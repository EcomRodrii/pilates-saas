'use client';

// Módulos en el teléfono (diseño aprobado): cada módulo en una fila, con su interruptor a la derecha; al tocarla sube su hoja con
// lo que hace, abrirlo, configurarlo y lo que le falte del plan. Quién puede cambiarlos y qué se guarda, en `modulos-nuevo.tsx`.

import { useState } from 'react';
import { ArrowRight, CreditCard, Eye, EyeOff, Settings2 } from 'lucide-react';
import { Aviso, Buscador, Cabecera, Chips, FilaConBoton, HojaAcciones, Mosaico, Pantalla, Seccion, Sello, Vacio } from '@/components/movil/piezas';
import type { ModuloTuTentare } from '@/lib/tu-tentare/catalogo';

export interface ModuloMovil {
  m: ModuloTuTentare;
  /** `null`: el menú no se ha podido leer (o no ha llegado). */
  activo: boolean | null;
  plan: string | null;
  complemento: string | null;
  cuando: string | null;
  guardando: boolean;
  error: string | null;
}

export function ModulosMovil({ grupos, cuenta, busqueda, alBuscar, puedeCambiar, bloqueado, errorLectura, alCambiar, alIr }: {
  grupos: ReadonlyArray<{ label: string; frase: string; modulos: ModuloMovil[] }>;
  cuenta: { en: number; de: number } | null;
  busqueda: string; alBuscar: (v: string) => void;
  /** Solo la propiedad del estudio. */
  puedeCambiar: boolean;
  /** Se está guardando otro. */
  bloqueado: boolean;
  errorLectura: boolean;
  alCambiar: (m: ModuloTuTentare, activo: boolean) => void; alIr: (m: ModuloTuTentare) => void;
}) {
  const [grupo, setGrupo] = useState('todos');
  const [tocado, setTocado] = useState<{ href: string; abierta: boolean } | null>(null);
  const visibles = grupos.filter(g => busqueda || grupo === 'todos' || g.label === grupo);
  const abierto = grupos.flatMap(g => g.modulos).find(x => x.m.href === tocado?.href);

  return (
    <Pantalla data-testid="modulos-nuevo">
      <Cabecera titulo="Módulos" sub={<span data-testid="cifras-modulos">{cuenta ? `${cuenta.en} de ${cuenta.de} en tu menú` : 'Lo que sale en tu menú'}</span>} />
      <Buscador valor={busqueda} alCambiar={alBuscar} etiqueta="Buscar un módulo" />
      {!busqueda && <Chips etiqueta="Grupo" activo={grupo} alElegir={setGrupo} chips={[{ id: 'todos', texto: 'Todos' }, ...grupos.map(g => ({ id: g.label, texto: g.label }))]} />}
      {errorLectura && <Aviso tono="amarillo">No hemos podido leer tu menú, así que aquí no se puede cambiar nada. Recarga la página para intentarlo de nuevo.</Aviso>}
      <p className="mv-texto-largo">
        {puedeCambiar ? 'Quitar un módulo del menú no borra nada, y lo que hace solo sigue funcionando.' : 'Activar u ocultar un módulo es cosa del propietario del estudio.'}
      </p>
      {visibles.length === 0 && <Vacio titulo="Ningún módulo se llama así">Prueba con otra palabra: «cobros», «clases», «equipo»…</Vacio>}
      {visibles.map(g => (
        <section key={g.label} data-testid="grupo-modulos" aria-label={g.label}>
          <Seccion titulo={g.label} n={g.modulos.length} />
          {g.modulos.map(({ m, activo, plan, complemento, guardando, error }) => {
            const encendido = m.fijo || !!activo;
            return (
              <FilaConBoton
                key={m.href} data-testid="modulo-nuevo" data-modulo={m.href} data-activo={activo === null && !m.fijo ? undefined : encendido ? 'si' : 'no'}
                mosaico={<Mosaico><m.icon size={23} strokeWidth={1.9} /></Mosaico>}
                titulo={m.label} datos={[<span key="f" className="mv-frase">{m.frase}</span>]} alPulsar={() => setTocado({ href: m.href, abierta: true })}
                abajo={(plan || complemento || error) && (
                  <>
                    {complemento && <span data-fuera-manager data-testid="chapa-complemento"><Sello tono="amarillo">{complemento}</Sello></span>}
                    {plan && <span data-fuera-manager data-testid="chapa-plan"><Sello tono="amarillo">Desde el plan {plan}</Sello></span>}
                    {error && <span role="alert" className="mv-mal">{error}</span>}
                  </>
                )}
                derecha={m.fijo ? <span className="mv-gris">Siempre</span>
                  : activo === null ? undefined
                    : puedeCambiar ? (
                      <label className="mv-encima mv-interruptor">
                        <input
                          type="checkbox" role="switch" className="mv-inter" aria-label={`${m.label} en el menú`} checked={activo}
                          disabled={bloqueado || guardando} aria-busy={guardando || undefined} onChange={e => alCambiar(m, e.target.checked)}
                        />
                      </label>
                    ) : <Sello tono={activo ? 'verde' : undefined}>{activo ? 'Activo' : 'Oculto'}</Sello>}
              />
            );
          })}
        </section>
      ))}
      <HojaAcciones
        abierta={!!tocado?.abierta && !!abierto} titulo={abierto?.m.label ?? ''} alCerrar={() => setTocado(t => t && { ...t, abierta: false })}
        sub={abierto && <>{abierto.m.frase}{abierto.cuando && ` Añádelo ${abierto.cuando}`}</>}
        acciones={abierto ? [
          { texto: 'Abrir', icono: ArrowRight, href: abierto.m.href, alElegir: () => alIr(abierto.m) },
          ...(abierto.m.configurar ? [{ texto: 'Configurar', icono: Settings2, href: abierto.m.configurar }] : []),
          ...(abierto.complemento ? [{ texto: 'Activar el complemento', icono: CreditCard, nota: abierto.complemento, href: '/suscripcion#complementos' }] : []),
          ...(abierto.plan ? [{ texto: 'Ver planes', icono: CreditCard, nota: `Desde el plan ${abierto.plan}`, href: '/suscripcion' }] : []),
          ...(puedeCambiar && !abierto.m.fijo && abierto.activo !== null ? [{
            texto: abierto.activo ? 'Quitar del menú' : 'Poner en el menú', icono: abierto.activo ? EyeOff : Eye, apagada: bloqueado || abierto.guardando,
            alElegir: () => alCambiar(abierto.m, !abierto.activo),
          }] : []),
        ] : []}
      />
    </Pantalla>
  );
}

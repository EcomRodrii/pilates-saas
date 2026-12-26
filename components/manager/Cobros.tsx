'use client';

// Cobros en Tentare Manager, para la propietaria: lo que ha entrado este mes, quién debe y lo último cobrado.
// Cobrar, marcar y devolver se hace en las pantallas de Cobros del panel, a un toque. Nada se guarda en el móvil.

import { useCallback, useState } from 'react';
import { ChevronRight, Plus, UserRound, Wallet } from 'lucide-react';
import Link, { useRouter } from './enlace';
import { useManager } from './contexto';
import { Fallo } from './use-servidor';
import { AvisoLectura, Cabecera, Datos, Enlaces, Iniciales, Pantalla, Seccion, Vacio } from './piezas';
import { CargandoNegocio } from './CargandoNegocio';
import { Comparado, GraficaDias } from './graficas';
import { HojaAcciones } from './hojas';
import { SoloSi } from './SoloSi';
import { seccionesDelEstudio } from './pestanas';
import { EMPUJE } from './recorrido';
import { leerCobros, type CobrosNegocio } from '@/lib/gestion/cliente-negocio';
import { TEXTO_ESTADO, textoMetodo, type DeudaCliente } from '@/lib/gestion/negocio-reglas';
import { useLectura } from '@/lib/gestion/use-lectura';
import { puedeVer } from '@/lib/permisos-reglas';
import { fechaCorta, haceCuanto } from '@/lib/clientas/textos';
import { formatEuro, formatEuroCorto } from '@/lib/utils';

export function Cobros() {
  const { sesion } = useManager();
  // Recepción cobra, pero no ve las cifras del negocio: directa a quién debe.
  return <SoloSi puede={sesion.capacidades.negocio} siNo={puedeVer(sesion.rol, '/cobros') ? '/cobros?tab=deudas' : undefined}><CobrosDelEstudio /></SoloSi>;
}

function CobrosDelEstudio() {
  const { sesion, alCaducar } = useManager();
  const cargar = useCallback(() => leerCobros(sesion), [sesion]);
  const { datos, leidoEn, error, refrescar } = useLectura({ sesion, que: 'cobros', cargar, alCaducar });
  const reintentar = () => void refrescar();
  return (
    <Pantalla>
      <Cabecera
        titulo="Cobros" secciones={seccionesDelEstudio(sesion)}
        accion={<Link href="/cobros?nuevo=cobro" transitionTypes={EMPUJE} className="gm-icono" aria-label="Cobrar"><Plus aria-hidden size={22} /></Link>}
      />
      {datos ? <><AvisoLectura error={error} leidoEn={leidoEn} alReintentar={reintentar} /><Contenido datos={datos} /></>
        : error ? <Fallo error={error} reintentar={reintentar} /> : <CargandoNegocio />}
    </Pantalla>
  );
}

function Contenido({ datos }: { datos: CobrosNegocio }) {
  const { hoy } = datos;
  const [que, setQue] = useState<'deben' | 'cobrado'>('deben');
  const [deuda, setDeuda] = useState<DeudaCliente | null>(null);
  const router = useRouter();
  const { este, pasado } = datos.acumulado;
  // El eje es el del mes más largo de los dos: el día 30 cae en el mismo sitio en ambas líneas.
  const dias = Array.from({ length: Math.max(este.length, pasado.length) }, (_, i) => `Día ${i + 1}`);

  return (
    <div className="gm-aparece">
      <section className="gm-saldo" aria-label="Cobrado este mes">
        <p className="gm-saldo-etiqueta">Cobrado este mes</p>
        <p className="gm-saldo-cifra">{formatEuroCorto(datos.ingresos.mes)}</p>
        <Comparado ahora={datos.ingresos.mes} antes={datos.ingresos.mesPasadoAlDia} con="el mes pasado a estas alturas" />
        {[...este, ...pasado].some((v) => v !== 0) && <GraficaDias
          titulo="Lo cobrado cada día del mes, sumado"
          series={[{ nombre: 'Este mes', valores: este }, { nombre: 'El mes pasado', valores: pasado, antes: true }]}
          dias={dias}
          ejeX={[0, 9, 19, dias.length - 1].map((i) => ({ i, texto: String(i + 1) }))}
          formato={formatEuroCorto}
          formatoEje={formatEuroCorto}
        />}
        {datos.enElBanco > 0 && <p className="gm-tarjeta-nota">Y {formatEuroCorto(datos.enElBanco)} en el banco, sin confirmar todavía</p>}
      </section>

      <div className="gm-chips" role="group" aria-label="Qué cobros ver">
        <button type="button" className="gm-chip" aria-pressed={que === 'deben'} onClick={() => setQue('deben')}>Te deben</button>
        <button type="button" className="gm-chip" aria-pressed={que === 'cobrado'} onClick={() => setQue('cobrado')}>Cobrado</button>
      </div>

      {que === 'deben' ? (
        datos.deudas.length === 0 ? <Vacio titulo="Nadie te debe nada" /> : (
          <Seccion titulo={formatEuroCorto(datos.teDeben)} etiqueta="Quién te debe" contador={datos.deudas.length} plana>
            {datos.deudas.map((d) => (
              <li key={d.clave}>
                <button type="button" className="gm-fila gm-fila-boton" onClick={() => setDeuda(d)}>
                  <Iniciales nombre={d.nombre} />
                  <span className="gm-fila-centro">
                    <span className="gm-fila-titulo">{d.nombre}</span>
                    <Datos>{[
                      <span key="e" data-peligro={d.estado !== 'SIN_COBRAR' || undefined}>{TEXTO_ESTADO[d.estado]}</span>,
                      d.desde && <span key="d">{haceCuanto(d.desde, hoy)}</span>,
                    ]}</Datos>
                  </span>
                  <span className="gm-importe">{formatEuro(d.total)}</span>
                  <ChevronRight aria-hidden className="gm-chevron" size={18} />
                </button>
              </li>
            ))}
          </Seccion>
        )
      ) : datos.ultimos.length === 0 ? <Vacio titulo="Todavía no hay cobros" /> : (
        <Seccion etiqueta="Lo último cobrado" plana>
          {datos.ultimos.map((u) => (
            <li key={u.id} className="gm-fila">
              <Iniciales nombre={u.nombre} />
              <span className="gm-fila-centro">
                <span className="gm-fila-titulo">{u.nombre}</span>
                <Datos>{[<span key="c">{u.concepto}</span>, textoMetodo(u.metodo) && <span key="m">{textoMetodo(u.metodo)}</span>]}</Datos>
              </span>
              <span className="gm-importe">{formatEuro(u.importe)}<small>{u.fecha === hoy ? 'Hoy' : fechaCorta(u.fecha, hoy)}</small></span>
            </li>
          ))}
        </Seccion>
      )}

      <Enlaces
        titulo="Gestionar"
        a={[
          { href: '/cobros?tab=deudas', texto: 'Cobrar lo pendiente', detalle: 'Marcar pagado, reintentar o mandar el enlace de pago' },
          { href: '/cobros?tab=cobrado', texto: 'Cobros y devoluciones' },
          { href: '/cobros?tab=facturas', texto: 'Facturas' },
          { href: '/cierre', texto: 'Cierre de año' },
        ]}
      />

      <HojaAcciones
        abierta={deuda !== null}
        titulo={deuda?.nombre ?? ''}
        sub={deuda ? `Debe ${formatEuro(deuda.total)}` : undefined}
        textoCerrar="Cerrar"
        alCerrar={() => setDeuda(null)}
        acciones={[
          { texto: 'Cobrar', icono: <Wallet aria-hidden size={20} />, alElegir: () => router.push('/cobros?tab=deudas', { transitionTypes: EMPUJE }) },
          ...(deuda?.socioId ? [{ texto: 'Ver su ficha', icono: <UserRound aria-hidden size={20} />, alElegir: () => router.push(`/manager/clientes/${deuda.socioId}`, { transitionTypes: EMPUJE }) }] : []),
        ]}
      >
        <ul className="gm-hoja-lista">
          {deuda?.recibos.map((r) => (
            <li key={r.id}>
              <span className="gm-fila-centro">
                <span className="gm-fila-titulo">{r.concepto}</span>
                <span className="gm-fila-detalle">{[r.estado && TEXTO_ESTADO[r.estado], r.fecha && `del ${fechaCorta(r.fecha, hoy)}`].filter(Boolean).join(' · ')}</span>
              </span>
              <span className="gm-importe">{formatEuro(r.importe)}</span>
            </li>
          ))}
        </ul>
      </HojaAcciones>
    </div>
  );
}

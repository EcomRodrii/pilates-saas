'use client';

// Informes en Tentare Manager, para la propietaria: cómo va el estudio en cinco cifras y dos gráficas. Las cuentas son
// las del panel (la ocupación, la del Inicio); lo cobrado abre Cobros. El detalle por clase, cliente o instructor, en el ordenador.

import { useCallback } from 'react';
import { TodasLasOpciones } from './DelPanel';
import { useManager } from './contexto';
import { Fallo } from './use-servidor';
import { AvisoLectura, Cabecera, Pantalla } from './piezas';
import { CargandoNegocio } from './CargandoNegocio';
import { Barras, GraficaDias, TarjetaCifra } from './graficas';
import { SoloSi } from './SoloSi';
import { seccionesDelEstudio } from './pestanas';
import { leerInformes, type InformesNegocio } from '@/lib/gestion/cliente-negocio';
import { useLectura } from '@/lib/gestion/use-lectura';
import { addDias, fechaCorta } from '@/lib/student/formato';
import { formatEuroCorto } from '@/lib/utils';

export function Informes() {
  const { sesion } = useManager();
  return <SoloSi puede={sesion.capacidades.negocio}><InformesDelEstudio /></SoloSi>;
}

function InformesDelEstudio() {
  const { sesion, alCaducar } = useManager();
  const cargar = useCallback(() => leerInformes(sesion), [sesion]);
  const { datos, leidoEn, error, refrescar } = useLectura({ sesion, que: 'informes', cargar, alCaducar });
  const reintentar = () => void refrescar();
  return (
    <Pantalla>
      <Cabecera titulo="Informes" secciones={seccionesDelEstudio(sesion)} />
      {datos ? <><AvisoLectura error={error} leidoEn={leidoEn} alReintentar={reintentar} /><Contenido datos={datos} /></>
        : error ? <Fallo error={error} reintentar={reintentar} /> : <CargandoNegocio />}
      <TodasLasOpciones ruta="/informes" texto="Informes completos" />
    </Pantalla>
  );
}

const pct = (o: { ocupadas: number; plazas: number }) => (o.plazas > 0 ? (o.ocupadas / o.plazas) * 100 : null);

function Contenido({ datos }: { datos: InformesNegocio }) {
  const { hoy } = datos;
  const n = datos.porDia.length;
  const dias = datos.porDia.map((_, i) => fechaCorta(addDias(hoy, i - n + 1)));
  const [ocupacion, antes] = [pct(datos.semana), pct(datos.semanaPasada)];
  const altas = datos.altas.porDia.reduce<number[]>((a, v) => [...a, (a.at(-1) ?? 0) + v], []);

  return (
    <div className="gm-aparece">
      <ul className="gm-tarjetas">
        <TarjetaCifra
          etiqueta="Cobrado este mes" cifra={formatEuroCorto(datos.ingresos.mes)} valores={datos.porDia.slice(-14)}
          ahora={datos.ingresos.mes} antes={datos.ingresos.mesPasadoAlDia} con="el mes pasado a estas alturas" href="/manager/cobros"
        />
        <TarjetaCifra
          etiqueta="Ocupación esta semana" cifra={ocupacion === null ? '–' : `${Math.round(ocupacion)} %`} valores={ocupacion === null ? undefined : datos.semana.porDia}
          nota={ocupacion === null ? 'Sin clases esta semana'
            : `${datos.semana.ocupadas} de ${datos.semana.plazas} plazas${antes === null ? '' : `; la semana pasada, ${Math.round(antes)} %`}`}
        />
        <TarjetaCifra
          etiqueta="Clientes nuevos este mes" cifra={String(datos.altas.mes)} valores={altas}
          nota={`El mes pasado a estas alturas, ${datos.altas.mesPasadoAlDia}`}
        />
        {datos.mediaPorCliente !== null && (
          <TarjetaCifra etiqueta="Ingreso medio por cliente" cifra={formatEuroCorto(datos.mediaPorCliente)} nota="De quienes han pagado este mes" />
        )}
        {datos.porDia.some((v) => v !== 0) && <li className="gm-tarjeta">
          <h2 className="gm-tarjeta-etiqueta">Cobrado por día</h2>
          <GraficaDias
            titulo="Lo cobrado cada uno de los últimos 30 días"
            series={[{ nombre: 'Cobrado', valores: datos.porDia }]}
            dias={dias}
            ejeX={[0, Math.round((n - 1) / 2), n - 1].map((i) => ({ i, texto: i === n - 1 ? 'Hoy' : fechaCorta(addDias(hoy, i - n + 1)).replace(/^\S+ /, '') }))}
            formato={formatEuroCorto}
            formatoEje={formatEuroCorto}
            alto={220}
          />
        </li>}
        {datos.meses.some((m) => m.total !== 0) && <li className="gm-tarjeta">
          <h2 className="gm-tarjeta-etiqueta">Cobrado por mes</h2>
          <Barras formato={formatEuroCorto} filas={datos.meses.map((m) => ({ clave: m.clave, texto: m.etiqueta, valor: m.total, actual: m.actual }))} />
        </li>}
      </ul>
    </div>
  );
}

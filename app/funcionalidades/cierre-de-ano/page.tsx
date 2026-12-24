import type { Metadata } from 'next';
import Link from 'next/link';
import { FeatureShell } from '@/components/funcionalidades/FeatureShell';
import { CierreCta, Entradilla, FeatureFaq, Limite, Seccion, Tabla } from '@/components/funcionalidades/bloques';
import { paginaDe, urlDe } from '@/lib/seo/paginas';

const PATH = '/funcionalidades/cierre-de-ano';
const pagina = paginaDe(PATH)!;

export const metadata: Metadata = {
  title: pagina.titulo,
  description: pagina.descripcion,
  alternates: { canonical: urlDe(PATH) },
  openGraph: { siteName: 'Tentare', type: 'website', locale: 'es_ES', title: pagina.titulo, description: pagina.descripcion, url: urlDe(PATH) },
};

const FAQ = [
  {
    q: '¿Presenta Tentare mis impuestos?',
    a: 'No. Es una recopilación de ingresos e IVA repercutido. No presenta ningún impuesto: eso lo sigue haciendo tu gestoría, con este resumen delante en vez de una carpeta de papeles.',
  },
  {
    q: '¿Incluye mis gastos o el IVA soportado?',
    a: 'No. Incluye lo que has facturado y el IVA repercutido, no tus gastos ni el IVA soportado.',
  },
  {
    q: '¿De dónde salen las cifras?',
    a: 'De tus facturas ya emitidas y selladas en Tentare, así que no hay nada que rehacer. Lo que cobraste fuera de Tentare lo apuntas a mano.',
  },
  {
    q: '¿Puedo enviarlo yo a la gestoría?',
    a: 'Sí, por correo desde la misma pantalla, el año entero o solo un trimestre. Con el correo de tu gestoría guardado, la propietaria puede activar el envío automático cada trimestre.',
  },
  {
    q: '¿Qué formatos tiene?',
    a: 'CSV, impresión y PDF.',
  },
];

export default function CierreDeAnoPage() {
  return (
    <FeatureShell
      path={PATH}
      busqueda="Resumen de ingresos e IVA para la gestoría de un estudio de Pilates y yoga"
      h1={<>El resumen que te pide tu gestoría, sin montar un Excel.</>}
      intro={<>Base imponible, IVA repercutido y total facturado del año, con el desglose por trimestre y por tipo de IVA. Sale de tus facturas emitidas y se descarga en CSV o PDF, o se manda a tu gestoría desde la propia pantalla.</>}
      chips={['Desglose por trimestre', 'IVA separado por tipo', 'Envío trimestral a la gestoría']}
    >
      <Seccion id="problema" titulo="Cada trimestre y cada enero, la misma petición">
        <Entradilla>
          Tu gestoría te pide cuánto has facturado y cuánto IVA has repercutido. Con Tentare esa información ya está
          calculada.
        </Entradilla>
        <p>
          El resumen sale de tus facturas ya emitidas y selladas. Arriba tienes las tres cifras: base imponible, IVA
          repercutido y total facturado. Debajo, el desglose por trimestre, porque el modelo 303 es trimestral y no anual, y el
          IVA separado por tipo.
        </p>
      </Seccion>

      <Seccion id="contenido" titulo="Qué incluye y qué no">
        <Tabla
          cabeceras={['Incluye', 'No incluye']}
          filas={[
            ['Base imponible, IVA repercutido y total facturado del año', 'Tus gastos'],
            ['Desglose por trimestre y por tipo de IVA', 'El IVA soportado'],
            ['Ingresos apuntados a mano, con su fecha, concepto, NIF y tipo de IVA', 'La presentación de ningún impuesto'],
          ]}
        />
        <p>
          Un taller que cobraste por transferencia antes de usar Tentare, o el alquiler de una sala, se apuntan a mano y
          entran en los totales. Así el resumen es el de tu negocio y no solo el de una parte.
        </p>
      </Seccion>

      <Seccion id="envio" titulo="Descargar, imprimir o enviar">
        <p>
          Puedes descargarlo en CSV, imprimirlo o guardarlo en PDF, y enviarlo por correo desde la misma pantalla: el año
          entero o solo un trimestre. Con el correo de tu gestoría guardado, la propietaria puede marcar «Enviar cada
          trimestre automáticamente»: se le manda el día 1 tras cerrar cada trimestre, sin que vuelvas a esta pantalla.
        </p>
      </Seccion>

      <Seccion id="limites" titulo="El límite, dicho claro">
        <Limite titulo="Es una recopilación de ingresos, no una contabilidad">
          No incluye tus gastos ni el IVA soportado, y no presenta ningún impuesto. Tu gestoría sigue haciendo la
          declaración. Cómo se emiten y se numeran las facturas está en <Link href="/funcionalidades/facturacion">facturación</Link>.
        </Limite>
        <p>
          La guía con pasos está en <Link href="/ayuda/pagos/cierre-de-ano">la ayuda del cierre de año</Link>. Para ver cuánto
          deja cada clase, mira <Link href="/funcionalidades/informes-y-rentabilidad">informes y rentabilidad</Link>.
        </p>
      </Seccion>

      <Seccion id="faq" titulo="Preguntas frecuentes">
        <FeatureFaq items={FAQ} />
      </Seccion>

      <CierreCta
        path={PATH}
        titulo="Mira cómo queda tu primer trimestre"
        body="Abre el cierre de año con tus facturas del trimestre, descárgalo en CSV y enséñaselo a tu gestoría."
      />
    </FeatureShell>
  );
}

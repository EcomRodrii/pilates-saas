import { AyudaPaso, AyudaAntesDeEmpezar, AyudaResultado } from '@/components/ayuda/AyudaPasos';

// Verificado en vivo el 28-ago-2026 contra Clientas > Importar (cuenta de
// demostración). 20-dic-2026: rutas y nombres contra el código desplegado
// (`app/(dashboard)/clientas/importar/page.tsx`); se quita la captura, que
// enseñaba el menú y los textos de entonces («Importar clientas»).
export default function Contenido() {
  return (
    <>
      <AyudaAntesDeEmpezar>
        Exporta tus clientes de tu software actual a un archivo .csv o .xlsx antes de empezar — no hace falta que
        conectes ninguna cuenta ni des permisos a Tentare sobre tu plataforma anterior.
      </AyudaAntesDeEmpezar>

      <AyudaPaso numero={1} titulo="Sube tu archivo">
        <p>Desde Clientes &gt; Importar clientes (en el menú, debajo de Clientes), arrastra tu CSV o Excel. La única columna imprescindible es <strong>Nombre</strong>: si todavía no tienes el email de alguien, se importa igual y lo añades después en su ficha. Sin email no podrá entrar en la app ni recibir correos; puedes descargar una plantilla de ejemplo si no la tienes clara.</p>
      </AyudaPaso>

      <AyudaPaso numero={2} titulo="Revisa el mapeo de columnas">
        <p>Tentare intenta emparejar tus columnas (nombre, email, teléfono…) automáticamente. Revísalas antes de continuar: es más rápido corregir un mapeo mal detectado ahora que arreglar cientos de fichas después.</p>
      </AyudaPaso>

      <AyudaPaso numero={3} titulo="Corrige lo que salga marcado">
        <p style={{ margin: 0 }}>Filas con un email inválido o duplicado se marcan antes de importar, no después, y se omiten solas — si quieres traerlas, corrígelas en el archivo y vuelve a subirlo. Una fecha que no existe (31/02) no deja fuera al cliente: se importa sin ella y te lo decimos, con la fila, antes y después de importar.</p>
      </AyudaPaso>

      <AyudaResultado>
        Esta pantalla importa solo los datos del cliente. Si además quieres traer sus bonos y membresías activas, o
        sus clases fijas semanales, esta misma pantalla enlaza a esos dos importadores aparte — o, si vienes de otra
        plataforma entera, prueba «Traer mis datos» (arrastras tus exports tal cual y Tentare los reconoce
        solos, con deshacer).
      </AyudaResultado>
    </>
  );
}

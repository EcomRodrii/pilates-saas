<!-- content-sha256: d982fc81de108505dc50448e5e6b156d606320eccd14881c94cd7050f1fdc065; original lines: 1534-1556 -->
## La visita guiada por capítulos (7-oct-2026)

Estudio NUEVO + propietaria = visita obligatoria por 10 capítulos (`lib/tour/`,
`components/tour/visita-guiada.tsx`). «No omitible» = sin X, sin «saltar» y la píldora
no se cierra hasta el final; NO es «bloquea la app» (máscara y anillo son
`pointer-events-none`; con un diálogo abierto la tarjeta pasa a banner de solo texto).
- ⚠️ **Hoy el trigger NO impone a nadie** (migr `20261007214458`): la visita se activa a mano, estudio a estudio, hasta que el fundador la apruebe tras verla en Pilates Boutique. Después, una migración devuelve la regla de abajo.
- **La obligación la fija un trigger al nacer el estudio** (`studios.tour_obligatorio`,
  migr `20261007211202`), nunca el cliente: false en todos los que ya existían, en sedes
  de cadena y en demos (el cliente no vuelve a mirar `cadena_id`: se puede activar a mano en cualquiera). `tour_obligatorio` NO se concede a `authenticated`.
- **Un paso «hacer» se cierra por DATOS REALES** (`lib/tour/hecho.ts`), no por un botón. Una
  tarifa «hecha» es ACTIVA con precio: el asistente de alta deja borradores.
- ⚠️ **Dónde está la persona lo decide `lugarDelPaso`, y una herramienta abierta (`&abrir=`) cuenta**:
  dentro de la del propio paso (pulsó la fila que se le pedía) lo está HACIENDO, no se busca la fila;
  dentro de otra, está fuera. A Sentry solo va lo que NUNCA apareció (`lib/tour/objetivo.ts`): lo que
  se vio y se fue lo movió ella (JAVASCRIPT-NEXTJS-3J, 13-oct, todo falsos).
- **Copy y pantallas en `lib/tour/capitulos.ts`**: solo lo que existe, con los nombres reales
  del menú y de Configuración, y nada congelado (lo vigila `capitulos.test.ts`, que también
  comprueba que cada `data-tour` existe). Una pantalla fuera del marco del panel
  (`/suscripcion`) no puede enseñarse: no monta la visita.
- Tenti en el cierre de la visita NO está: un sitio nuevo para Tenti es decisión de producto
  (`lib/tenti/donde-vive-tenti.test.ts`).

<!-- verified-notes -->

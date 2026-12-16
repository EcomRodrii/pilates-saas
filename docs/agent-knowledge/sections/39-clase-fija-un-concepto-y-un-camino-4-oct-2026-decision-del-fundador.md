<!-- content-sha256: b134cf03dd3ce4ecf4c2c6e75ffa7a645139dca52c67984b4183934e0de54d16; original lines: 1745-1767 -->
## Clase fija: UN concepto y UN camino (4-oct-2026, decisión del fundador)

El único estudio de pago se perdía (ella y sus alumnas): «clase fija» significaba tres cosas en el panel (la serie que se
repite, el hueco de la alumna y las clases fijas con nombre) y la alumna tenía cuatro caminos para pedir lo mismo. Medido
antes de decidir: sus 11 alumnas tienen cuota y clase fija, casi todas dadas desde el mostrador; en toda la plataforma había
3 clases fijas con nombre, 1 petición y 0 ampliaciones. TIMP («reserva automática»), bsport («recurrent booking») y Momence
(«book into the entire series») tienen lo mismo: una regla por franja, sin paquetes con nombre.

- **Alumna:** se pide SOLO desde el interruptor **«Clase fija»** de la ficha de la clase (`AutoReservable`,
  `lib/student/auto-reservable.ts`), con «Sin fin» de serie. Lo que tiene, en «Mis clases → Fijas». Retiradas la página
  «Clases fijas», su ficha aparte y la puerta del horario: `/clases-fijas` y `/clases-fijas/[id]` solo redirigen.
- **Clases fijas con nombre retiradas** de las dos caras. Las tablas y las plazas que dieron siguen (dejar una deja todos sus
  días); el catálogo devuelve `ofertas: []`, pedir/ampliar una contesta 410. No reintroducir sin pedirlo.
- **Bono:** «reservar las próximas clases» va en la ficha como RESERVA, en lugar del interruptor (sin cuota no hay clase fija).
- **Panel:** «Crear clase» ofrece «Clase» o **«Clase semanal»** (antes «Clase fija», que chocaba), y el hueco de la alumna
  se llama **«clase fija»** en todo el producto (panel, ayuda, avisos, errores), igual que en su app. Cuando se cuenta dentro
  de una clase se dice «alumnas con clase fija» («1/8 con clase fija»), nunca «clases fijas de una clase». ⚠️ El código, las
  tablas y las rutas siguen diciendo `plaza_fija`/`plazas-fijas` (no se renombra nada que no se vea), y las palabras de
  búsqueda conservan «plaza fija» además de «clase fija». La web comercial (`app/funcionalidades/plazas-fijas` y compañía)
  sigue con «plaza fija» hasta que el fundador lo decida.

Lo de abajo es la historia; donde contradiga esto, manda esto.

<!-- verified-notes -->

<!-- content-sha256: 8a77fe0274d1a2b415fc099263607a5824833e66e11df7b36a82efc03a51b7e1; original lines: 2044-2053 -->
## La app Tentare: descubrir y gestionar (7-dic-2026, decisiones del fundador)

- **Descubrir** (`/app/descubrir`, quien aún no va a ningún estudio): salen los estudios con dirección, alguien en el
  equipo y alguna clase por delante (`faltaParaSalir`, 8-dic-2026; antes salían todos) y cada uno puede quitarse
  (`studios.visible_en_app`, encendido de serie; tampoco los de demostración ni con la página pública oculta). Solo lo que ya
  es público en `/reservar`. Una app de un solo estudio nunca enseña otros.
- **Gestionar** (`/app/gestion`): la propietaria ve LA MISMA pantalla que una clienta y la edita ahí (`components/app-descubrir/Ficha.tsx`
  es una sola para las dos). No es un menú aparte ni el panel: no volver a proponerlo. Usa la sesión del panel (RLS) y no lleva
  ninguna pantalla de pago (Apple).

<!-- verified-notes -->

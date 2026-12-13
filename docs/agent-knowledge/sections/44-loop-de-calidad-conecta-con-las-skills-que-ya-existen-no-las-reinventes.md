<!-- content-sha256: 4d26c83b5b58332873a1795bfc60f695c4d0a54b2a1673c3548e7288c12ac134; original lines: 1920-1947 -->
## Loop de calidad — conecta con las skills que ya existen, no las reinventes

Para trabajo no trivial (nueva funcionalidad, cambio de esquema, refactor con impacto),
sigue este orden y usa lo que ya está instalado en vez de rehacerlo:

1. **Analizar y diseñar** → agente `tentare-arquitecto` (o `graphify` para ver el grafo real
   de dependencias antes de tocar algo con muchas conexiones).
2. **Programar** siguiendo los patrones ya existentes (Contexts de React, RPC transaccional,
   convenciones de arriba).
3. **Refactorizar** → agente `tentare-refactor` (con el veto de god-files/frozen-features).
4. **Rendimiento** → agente `tentare-performance`, o skill `/code-review` con foco
   `efficiency` para una pasada general.
5. **Seguridad** → agente `tentare-seguridad` para el patrón "rol no comprobado en
   servidor"/RLS, o skill `/security-review` para un barrido completo.
6. **UX** → agente `tentare-ux`, verificado en navegador real (no solo leyendo el JSX).
7. **Pruebas** → agente `tentare-qa` (casos normales/límite/error/permisos/móvil-escritorio),
   o skill `/verify` para el flujo de verificación end-to-end estándar.
8. **Producto** → agente `tentare-producto` cuando la funcionalidad sea nueva y de peso, no
   para cambios menores.
9. **Documentar** solo lo que no sea obvio del código (decisión, no explicación); actualizar
   memoria de sesión si el hallazgo es una decisión o hecho de proyecto duradero.
10. **No romper nada** → antes de cerrar, repasa que el cambio no reabra ninguna de las
    decisiones ya cerradas de la sección anterior.

Dinero y Supabase específicos: usa siempre `tentare-stripe`/`tentare-supabase` para esas
áreas en vez de improvisar — ya conocen los flujos reales (Connect direct-charge, cron de
renovación, roles y RLS) y los errores ya cometidos antes en este repo.

<!-- verified-notes -->

<!-- content-sha256: a0dfc817416de02ae67ac3f1c31597d92b0a08641fbcfd802d7c2e574a93a133; original lines: 216-224 -->
- **El libro de créditos y canjes solo lo escribe el servidor** (migr `20261019122718`).
  `reward_redemptions`, `credit_transactions`, `reward_history`, `reward_actions` y
  `member_credits` no dan INSERT/UPDATE/DELETE a `authenticated`: todo movimiento va por RPC
  `SECURITY DEFINER` (`canjear_recompensa`, `cancelar_canje`, `entregar_canje`,
  `otorgar_credito_disparador`) o service-role. `ajustar_creditos` y `ajustar_stock` son solo
  servidor. `lib/libro-creditos-solo-servidor.test.ts` falla si vuelve una escritura de
  navegador. ⚠️ Los progresos e historiales de logros y retos (`achievement_*`, `challenge_*`)
  siguen escribiéndose desde el panel: quién puede acuñar créditos con logros/retos es decisión
  del fundador, no se cierra por iniciativa propia.
<!-- verified-notes -->

<!-- content-sha256: b955afe22bab48e03bc9590636596c0fd71f650b9f656c73e7933771c84c6ce4; original lines: 138-198 -->
- **Verificación en dos pasos del equipo** (2-oct-2026, `lib/auth/doble-factor-reglas.ts`):
  quien la tiene activada solo ve y toca datos con la sesión verificada (`aal2`), y lo decide
  la BD con una política RESTRICTIVA `exige_doble_factor` en CADA tabla de `public` con RLS
  (migr `20261003102845`). ⚠️ Una tabla nueva con RLS lleva también esa política (copia la
  sentencia del DO de esa migración): sin ella, `supabase/tests/rls-doble-factor.test.ts`
  falla en CI. `verificarSesionStaff` aplica lo mismo y además el «exigir a todo el equipo»
  de la propietaria; para saber a dónde mandar a alguien sin cortarle (tras el login, la
  pantalla de verificar) se usa `resolverSesionStaffConPaso`, nunca para dar datos.
  **«No volver a pedir el código en este dispositivo»** (3-oct-2026, 30 días desde el último
  uso, `lib/auth/dispositivo-confianza-reglas.ts`): la sesión sigue en `aal1` y cuenta como
  verificada si el servidor la apuntó en `sesiones_confiadas` al presentar la cookie del
  dispositivo. ⚠️ Quien pregunte «¿ha pasado el segundo paso?» acepta las dos cosas: en SQL,
  usa `nivel_acceso_suficiente()` (ya lo hace; `sesion_de_confianza()` solo dentro de funciones
  SECURITY DEFINER: `authenticated` no puede ejecutarla y tumbaría la tabla); en TS, lo resuelve
  `verificarSesionStaff`. La regla vive una vez, en `sesion_confiada_de` (la BD y el servidor
  la llaman). Nunca un `aal = 'aal2'` suelto en una ruta nueva del panel salvo para lo que
  merezca el código de verdad (como apagar «exigir 2FA», `/api/estudio/doble-factor`).
  `/interno` NO lo acepta a propósito, y lo que GoTrue protege (quitar o añadir un factor)
  exige el código. La llave es la cookie: la IP y el nombre solo se enseñan en Mi perfil.
  ⚠️ **El factor de `/interno` solo cuenta en `/interno`** (5-oct-2026, decisión del fundador). El
  factor de Supabase es UNO por cuenta, y el que `/interno` obliga a crear encendía el código en el
  panel y en la app del estudio. Ahora la regla A cuenta solo los factores que no se llaman
  `NOMBRE_FACTOR_INTERNO` ('Tentare Internal'): en SQL `tiene_factor_de_cuenta` (migr
  `20261005220308`), en TS `factoresVerificados`, y las guardias del navegador con
  `sesionPideCodigo` (nunca `nextLevel === 'aal2'` a secas: lo pone cualquier factor). `/interno`
  sigue exigiendo `aal2` con cualquier factor. «No volver a pedirlo en este dispositivo» viene
  MARCADO: un código por sesión del mismo móvil era «me lo pide mil veces».
  ⚠️ **«Cerrar sesión» es `signOut({ scope: 'local' })`, nunca `signOut()` a secas** (6-oct-2026):
  auth-js lo hace 'global' por defecto y revoca la sesión de la cuenta en TODOS los dispositivos
  (panel, app del estudio, Network: la cuenta es una), que caían en su siguiente renovación. Lo
  fija `lib/auth/cerrar-sesion-local.test.ts`. Y la recuperación del panel (`lib/recuperar-sesion.ts`)
  solo manda a entrar si el refresco falla con un 4xx de GoTrue: sin red o con un 5xx
  (`esFalloTransitorioDeRefresh`) la sesión sigue viva y no se toca.
  **El segundo paso por CORREO es el de por defecto** (3-oct-2026, `lib/auth/codigo-correo-reglas.ts`,
  migr `20261004141529`…`20261004191152`, `doble_factor_por_correo_1…7`): al entrar se manda un código al correo de la cuenta y la app TOTP queda
  para «No tengo acceso a mi correo». Mismo mecanismo que el dispositivo: la sesión sigue en `aal1`
  y el servidor la apunta en `sesiones_confiadas` con `origen = 'correo'` (vale lo que viva la
  sesión); `sesion_confiada_de` sigue siendo la única regla y ninguna política cambió.
  ⚠️ Activar la verificación SIGUE siendo con la app (hace falta un factor de Supabase para que
  exista la regla A y para llegar a `aal2`), y `?codigo=1` va directo a la app. ⚠️ Cuándo el correo
  no vale lo decide la BD (`correo_doble_factor_disponible`), no TS: sesión que no entró con
  contraseña (`auth.mfa_amr_claims`: Google u OTP serían el mismo factor dos veces) y cuenta que
  cambió la contraseña o el correo sin haber pasado la app después (`doble_factor_correo_bloqueos`,
  la ponen triggers de `auth.users` y la quita `/api/auth/doble-factor-correo/reabrir` solo con
  `aal2`: regla de negocio, no de reloj). El código va HMAC con `secretoRateLimit` (sin secreto,
  no se envía), atado a cuenta+sesión, 10 min, 5 intentos contados en SQL con candado.
  **La alumna y la instructora en la app del estudio** (4-oct-2026, opcional: solo quien la activa
  en Perfil → Seguridad; sin factor, cero peticiones de más). Misma regla
  (`faltaSegundoPaso`), la pone el SERVIDOR: `verificarUsuarioSupabase` corta a la sesión con factor
  sin verificar (ni `aal2` ni confiada). ⚠️ Una ruta de arranque contesta `doble_factor_requerido`
  (`usuarioSupabaseConPaso`), nunca un 401 a secas: el cliente lo leería como «sin sesión» y la
  mandaría a entrar en bucle. ⚠️ Saltárselo (`sinSegundoPaso: true`) solo `destino-post-login` e
  `/interno` (que exige `aal2` por su cuenta), y todo `.auth.getUser(` de servidor pasa por
  `pasoDeLaSesion`: lo fija `lib/auth/segundo-paso-puertas.test.ts`. Pantalla
  `app/portal/[slug]/acceso/dos-pasos` (correo con la marca del ESTUDIO por defecto, la app de códigos
  de reserva), a la que mandan las guardias, `/reservar` y el widget. Network
  (`lib/auth/segundo-paso-network.ts`) manda a `/verificar-acceso`. **Recuperación**: si la alumna
  pierde la app Y el correo, su estudio se la quita desde la ficha (Más acciones → Verificación en dos
  pasos, `lib/auth/quitar-doble-factor*.ts`), con aviso por correo y línea en Actividad. ⚠️ Nunca si la
  cuenta es del equipo de algún estudio o es alumna de otro estudio fuera de la cadena: la cuenta es
  una y quitarla desde un estudio la quita en todos.
<!-- verified-notes -->

-- Permisos de ejecución que nadie usa (revisión de las SECURITY DEFINER). Solo cambian grants: ni cuerpos ni datos.
-- Lo que queda sin `authenticated` solo lo llaman el servidor, un trigger u otra función definer.
revoke all on function public.devolver_sesion_bono_legado_por_reserva(text, text, text) from public, anon, authenticated;
grant execute on function public.devolver_sesion_bono_legado_por_reserva(text, text, text) to service_role;
revoke all on function public.devolver_sesion_bono_por_reserva(text, text) from public, anon, authenticated;
grant execute on function public.devolver_sesion_bono_por_reserva(text, text) to service_role;
revoke all on function public.reservar_matricula(text, text) from public, anon, authenticated;
grant execute on function public.reservar_matricula(text, text) to service_role;
revoke all on function public.abrir_conversacion(text, text, text, text, text, text) from public, anon, authenticated;
grant execute on function public.abrir_conversacion(text, text, text, text, text, text) to service_role;
revoke all on function public.cancelar_canje(text, text) from public, anon, authenticated;
grant execute on function public.cancelar_canje(text, text) to service_role;
revoke all on function public.propagar_foto_perfil_a_mis_sedes(text, boolean, text, boolean, text) from public, anon, authenticated;
grant execute on function public.propagar_foto_perfil_a_mis_sedes(text, boolean, text, boolean, text) to service_role;
revoke all on function public.instructora_atiende_socia(text) from public, anon, authenticated;
grant execute on function public.instructora_atiende_socia(text) to service_role;
revoke all on function public.puede_ver_datos_privados_socia() from public, anon, authenticated;
grant execute on function public.puede_ver_datos_privados_socia() to service_role;
revoke all on function public.heredar_plan_de_cadena() from public, anon, authenticated;
grant execute on function public.heredar_plan_de_cadena() to service_role;
revoke all on function public.red_experiencias_proteger_verificacion() from public, anon, authenticated;
grant execute on function public.red_experiencias_proteger_verificacion() to service_role;
revoke all on function public.red_perfiles_identidad_proteger_verificacion() from public, anon, authenticated;
grant execute on function public.red_perfiles_identidad_proteger_verificacion() to service_role;
revoke all on function public.red_perfiles_proteger_verificacion() from public, anon, authenticated;
grant execute on function public.red_perfiles_proteger_verificacion() to service_role;
revoke all on function public.red_referencias_proteger_estado() from public, anon, authenticated;
grant execute on function public.red_referencias_proteger_estado() to service_role;
revoke all on function public.red_verificaciones_proteger_estado() from public, anon, authenticated;
grant execute on function public.red_verificaciones_proteger_estado() to service_role;

-- Ayudantes de políticas RLS: las que los usan son solo `to authenticated`.
revoke all on function public.puede_configurar_negocio() from public, anon;
grant execute on function public.puede_configurar_negocio() to authenticated, service_role;
revoke all on function public.puede_gestionar_clientas() from public, anon;
grant execute on function public.puede_gestionar_clientas() to authenticated, service_role;
revoke all on function public.puede_gestionar_equipo() from public, anon;
grant execute on function public.puede_gestionar_equipo() to authenticated, service_role;
revoke all on function public.puede_gestionar_ficha_instructor(text) from public, anon;
grant execute on function public.puede_gestionar_ficha_instructor(text) to authenticated, service_role;
revoke all on function public.puede_mover_dinero() from public, anon;
grant execute on function public.puede_mover_dinero() to authenticated, service_role;
revoke all on function public.puede_ver_finanzas() from public, anon;
grant execute on function public.puede_ver_finanzas() to authenticated, service_role;

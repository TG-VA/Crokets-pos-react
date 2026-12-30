-- register_pos_device es security definer y acepta p_admin_id del cliente sin
-- comprobar que quien llama sea ese administrador: con la clave publica cualquiera
-- podia registrar un dispositivo en cualquier sucursal sin sesion (KNOWN_ISSUES.md #105).
--
-- La activacion ocurre antes del login, asi que no hay sesion a la cual ligar una
-- autorizacion de admin_action_grants. El registro lo hace ahora la edge function
-- authorize-admin-action con service role, despues de validar usuario, rol y
-- contrasena del administrador. Solo service_role ejecuta la RPC.
--
-- Orden de despliegue: edge function primero, luego instalador con el cliente nuevo
-- en todas las cajas, y al final esta migracion. Un instalador anterior llama la RPC
-- como anon y su activacion falla con 42501 una vez aplicada.
--
-- Rollback:
--   grant execute on function public.register_pos_device(text, uuid, uuid) to anon, authenticated;

revoke execute on function public.register_pos_device(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.register_pos_device(text, uuid, uuid) to service_role;

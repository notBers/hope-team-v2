-- HOPE TEAM V2 · Almacenamiento privado y catálogos
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

insert into public.areas_financieras (id, clave, nombre, responsable, instrucciones_pago, orden) values
  ('0a000000-0000-4000-8000-000000000001', 'equipo', 'Equipo', 'Tata', 'Datos bancarios del equipo por configurar.', 10),
  ('0a000000-0000-4000-8000-000000000002', 'comercial', 'Tienda y taller', 'Ursu', 'Datos bancarios de la tienda y el taller por configurar.', 20);
insert into public.modulos_area (modulo, area_id) values
  ('academia', '0a000000-0000-4000-8000-000000000001'),
  ('tienda', '0a000000-0000-4000-8000-000000000002'),
  ('taller', '0a000000-0000-4000-8000-000000000002');
insert into privado.contadores (clave, valor) values ('recibo', 0), ('matricula', 0), ('voucher', 1000);
insert into privado.politicas_cobro (unica, asiento_pendiente, pausar_reclamos) values (true, true, true);
insert into public.categorias (nombre, orden, descripcion) values
  ('Selección A', 10, 'Selección documentada en la primera aplicación.'), ('Selección B', 20, null), ('Selección C', 30, null);
insert into public.tipos_documento (nombre, orden) values ('Responsiva', 10), ('Expediente clínico', 20), ('Reglamento firmado', 30), ('Permiso de imagen y video', 40), ('Identificación oficial', 50);
insert into public.categorias_producto (nombre, orden) values ('Componentes', 10), ('Refacciones', 20), ('Accesorios', 30), ('Protección', 40), ('Equipamiento', 50), ('Ropa', 60), ('Merch', 70), ('Consumibles', 80);
insert into public.cola_envios (id, pausada) values (true, false);
insert into public.reglas_cobro (clave) values ('descuento_segundo_hermano'), ('descuento_tercer_hermano'), ('acumulacion_beneficios');
insert into public.tienda_configuracion (id, dias_reserva) values (true, 3);
insert into public.taller_configuracion (id) values (true);
insert into auth.users (id, instance_id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, confirmation_token, recovery_token, email_change_token_new, email_change)
values ('00000000-0000-4000-8000-00000000e301', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'programador-emision@sistema.invalid', '{"provider":"sistema"}', '{}', now(), now(), '', '', '', '');
insert into public.programador_emision (id, pausado, lote_maximo) values (true, true, 25);
INSERT INTO public.wa_configuracion (id, modo, pausada, pausa_motivo, alerta_centavos, tope_centavos, retencion_dias, sesion_minutos, numero_visible, portal_url, metodos_pago, version, actualizado_por, actualizado_en) VALUES (true, 'simulacion', false, NULL, 1500, 2500, 90, 10, NULL, NULL, 'Transferencia bancaria: registra el comprobante en el portal de familias. Efectivo: en la oficina del equipo.', 1, NULL, '2026-12-26 00:31:46.954797-06');
INSERT INTO public.wa_plantillas (id, clave, version, idioma, categoria, proposito, cuerpo, variables, estado_meta, estado_nota, estado_cambiado_en, estado_cambiado_por, archivada_en, creado_por, creado_en) VALUES ('bc4bce7d-0f16-40ab-ab7d-354a7fdd44f6', 'hope_saldo_pendiente', 1, 'es', 'utility', 'cobros', 'Hola, {{1}}. La cuenta de {{2}} tiene un saldo pendiente de {{3}} con vencimiento el {{4}}. Puedes revisarlo y pagar desde el portal de familias.', '{familia,alumnos,saldo,vence}', 'borrador', NULL, NULL, NULL, NULL, NULL, '2026-12-26 00:31:46.954797-06');
INSERT INTO public.wa_plantillas (id, clave, version, idioma, categoria, proposito, cuerpo, variables, estado_meta, estado_nota, estado_cambiado_en, estado_cambiado_por, archivada_en, creado_por, creado_en) VALUES ('21000893-b499-4bed-affc-c924d0206dbe', 'hope_proximo_evento', 1, 'es', 'utility', 'agenda', 'Hola, {{1}}. Recordatorio: {{2}} tiene {{3}} el {{4}} a las {{5}} en {{6}}.', '{familia,alumnos,evento,fecha,hora,lugar}', 'borrador', NULL, NULL, NULL, NULL, NULL, '2026-12-26 00:31:46.954797-06');
INSERT INTO public.wa_plantillas (id, clave, version, idioma, categoria, proposito, cuerpo, variables, estado_meta, estado_nota, estado_cambiado_en, estado_cambiado_por, archivada_en, creado_por, creado_en) VALUES ('81d00669-d435-4b96-8ffd-9e1fbdab6ce7', 'hope_pago_validado', 1, 'es', 'utility', 'pagos', 'Hola, {{1}}. Validamos tu pago de {{2}} del {{3}}. Recibo n.º {{4}}.', '{familia,importe,fecha_pago,recibo}', 'borrador', NULL, NULL, NULL, NULL, NULL, '2026-12-26 00:31:46.954797-06');
INSERT INTO public.wa_plantillas (id, clave, version, idioma, categoria, proposito, cuerpo, variables, estado_meta, estado_nota, estado_cambiado_en, estado_cambiado_por, archivada_en, creado_por, creado_en) VALUES ('80c1992f-90c8-4499-ad72-722262ad3b90', 'hope_pedido_listo', 1, 'es', 'utility', 'tienda', 'Hola, {{1}}. Tu pedido {{2}} por {{3}} está listo para retirar en la oficina del equipo.', '{familia,pedido,total}', 'borrador', NULL, NULL, NULL, NULL, NULL, '2026-12-26 00:31:46.954797-06');

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('documentos-familias', 'documentos-familias', false, 4194304, array['application/pdf', 'image/jpeg', 'image/png']),
  ('comprobantes-pagos', 'comprobantes-pagos', false, 4194304, array['application/pdf', 'image/jpeg', 'image/png']),
  ('fotos-perfil', 'fotos-perfil', false, 1048576, array['image/jpeg']),
  ('tienda', 'tienda', false, 1048576, array['image/jpeg']),
  ('galeria', 'galeria', false, 5242880, array['image/jpeg']),
  ('taller', 'taller', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;
create policy "archivos privados solo a través del servidor" on storage.objects as restrictive for all to anon, authenticated
  using (bucket_id not in ('documentos-familias', 'comprobantes-pagos', 'fotos-perfil', 'tienda', 'galeria', 'taller'))
  with check (bucket_id not in ('documentos-familias', 'comprobantes-pagos', 'fotos-perfil', 'tienda', 'galeria', 'taller'));

-- HOPE TEAM V2 · Seguridad por fila y permisos
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

ALTER TABLE public.administradores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_destinatarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_familias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.album_publicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.albumes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.alumnos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aplicaciones_pago ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.aviso_destinatarios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.avisos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.beneficios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ubicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cargos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.categorias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cola_envios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cola_eventos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.configuraciones_emision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cronograma_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cronogramas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.cuentas_financieras ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documento_versiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.documentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.emisiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.entrenadores ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envio_intentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.envios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.familia_alumnos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.familia_miembros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.familias ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fotos_perfil ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.galeria_fotos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventario_movimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.invitaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lotes_emision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matricula_planes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.matriculas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.movimientos_financieros ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operacion_cobro_aplicaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operaciones_cobro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.operaciones_saldo ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pagos_confirmaciones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedido_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.pedidos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.planes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.productos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.programador_emision ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.propuesta_lineas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.propuestas_pago ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registro_cambios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.reglas_cobro ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.series_actividad ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sesion_historial ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.sesiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tarifas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tienda_configuracion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tipos_documento ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.variantes ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_auditoria ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_configuracion ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_consentimientos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_contactos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_desafios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_entradas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_envios ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_estados ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_intentos ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_omisiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_plantillas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_presupuesto ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_regla_versiones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_reglas ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_sesiones_bot ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wa_tarifas ENABLE ROW LEVEL SECURITY;

CREATE POLICY "administración lee alumnos" ON public.alumnos FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee aplicaciones" ON public.aplicaciones_pago FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee aplicaciones de operaciones" ON public.operacion_cobro_aplicaciones FOR SELECT TO authenticated USING (operacion_id in (select id from public.operaciones_cobro));
CREATE POLICY "administración lee avisos" ON public.avisos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee beneficios" ON public.beneficios FOR SELECT TO authenticated USING (plan_id in (select id from public.planes));
CREATE POLICY "administración lee ubicaciones" ON public.ubicaciones FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee cargos" ON public.cargos FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee configuraciones de emisión" ON public.configuraciones_emision FOR SELECT TO authenticated USING (plan_id in (select id from public.planes));
CREATE POLICY "administración lee confirmaciones" ON public.pagos_confirmaciones FOR SELECT TO authenticated USING (pago_id in (select p.id from public.pagos p where p.area_id in (select privado.areas_visibles())));
CREATE POLICY "administración lee cuentas" ON public.cuentas_financieras FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee destinatarios" ON public.aviso_destinatarios FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee destinatarios de álbumes" ON public.album_destinatarios FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee documentos" ON public.documentos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee el historial" ON public.sesion_historial FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee el presupuesto" ON public.wa_presupuesto FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee el programador" ON public.programador_emision FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee el registro" ON public.registro_cambios FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()) or (area_id is null and (select privado.es_general())));
CREATE POLICY "administración lee emisiones" ON public.emisiones FOR SELECT TO authenticated USING (plan_id in (select id from public.planes));
CREATE POLICY "administración lee entrenadores" ON public.entrenadores FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee envíos" ON public.envios FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()) or (area_id is null and (select privado.administra_modulo('academia'))));
CREATE POLICY "administración lee familias" ON public.familias FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee familias de álbumes" ON public.album_familias FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee fotos" ON public.fotos_perfil FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee fotos de galería" ON public.galeria_fotos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee intentos" ON public.envio_intentos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee invitaciones" ON public.invitaciones FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee la auditoría" ON public.wa_auditoria FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee la cola" ON public.cola_envios FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee la configuración" ON public.wa_configuracion FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee las omisiones" ON public.wa_omisiones FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee las plantillas" ON public.wa_plantillas FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee las reglas" ON public.wa_reglas FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee las tarifas" ON public.wa_tarifas FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee las versiones" ON public.wa_regla_versiones FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee los consentimientos" ON public.wa_consentimientos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee los contactos" ON public.wa_contactos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee los envíos" ON public.wa_envios FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee los estados" ON public.wa_estados FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee los eventos de la cola" ON public.cola_eventos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee los intentos" ON public.wa_intentos FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee lotes" ON public.lotes_emision FOR SELECT TO authenticated USING ((area_id is null and (select privado.es_administrador())) or area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee matrículas" ON public.matriculas FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee membresías" ON public.familia_miembros FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee movimientos" ON public.movimientos_financieros FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee operaciones de cobro" ON public.operaciones_cobro FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee operaciones de saldo" ON public.operaciones_saldo FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee pagos" ON public.pagos FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee planes" ON public.planes FOR SELECT TO authenticated USING (area_id in (select privado.areas_visibles()));
CREATE POLICY "administración lee planes de matrícula" ON public.matricula_planes FOR SELECT TO authenticated USING (plan_id in (select id from public.planes));
CREATE POLICY "administración lee publicaciones de álbumes" ON public.album_publicaciones FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee reglas de cobro" ON public.reglas_cobro FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee series" ON public.series_actividad FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee tarifas" ON public.tarifas FOR SELECT TO authenticated USING (plan_id in (select id from public.planes));
CREATE POLICY "administración lee versiones" ON public.documento_versiones FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración lee vínculos" ON public.familia_alumnos FOR SELECT TO authenticated USING ((select privado.es_administrador()));
CREATE POLICY "administración lee álbumes" ON public.albumes FOR SELECT TO authenticated USING ((select privado.administra_modulo('academia')));
CREATE POLICY "administración y responsable leen el cronograma" ON public.cronogramas FOR SELECT TO authenticated USING (( SELECT privado.gestiona_sesion(cronogramas.sesion_id)));
CREATE POLICY "administración y responsable leen el historial del cronograma" ON public.cronograma_historial FOR SELECT TO authenticated USING (( SELECT privado.gestiona_sesion(cronograma_historial.sesion_id)));
CREATE POLICY "administrador ve su registro" ON public.administradores FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid())) AND ( SELECT privado.es_administrador())));
CREATE POLICY "cuentas leen categorías" ON public.categorias FOR SELECT TO authenticated USING (true);
CREATE POLICY "cuentas leen tipos de documento" ON public.tipos_documento FOR SELECT TO authenticated USING (true);
CREATE POLICY "entrenador ve su ficha" ON public.entrenadores FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid())) AND (archivado_en IS NULL)));
CREATE POLICY "familia lee los avisos publicados para ella" ON public.avisos FOR SELECT TO authenticated USING (((estado = 'publicado'::text) AND (EXISTS ( SELECT 1
   FROM public.aviso_destinatarios d
  WHERE ((d.aviso_id = avisos.id) AND (d.familia_id IN ( SELECT privado.familias_vigentes_del_usuario())))))));
CREATE POLICY "familia lee su recepción" ON public.aviso_destinatarios FOR SELECT TO authenticated USING ((familia_id IN ( SELECT privado.familias_vigentes_del_usuario())));
CREATE POLICY "familia lee sus consentimientos" ON public.wa_consentimientos FOR SELECT TO authenticated USING ((contacto_id IN ( SELECT c.id
   FROM public.wa_contactos c
  WHERE (c.familia_id IN ( SELECT privado.familias_vigentes_del_usuario())))));
CREATE POLICY "familia lee sus contactos" ON public.wa_contactos FOR SELECT TO authenticated USING ((familia_id IN ( SELECT privado.familias_vigentes_del_usuario())));
CREATE POLICY "familia ve aplicaciones de sus pagos y cargos" ON public.aplicaciones_pago FOR SELECT TO authenticated USING (((pago_id IN ( SELECT p.id
   FROM public.pagos p)) OR (cargo_id IN ( SELECT c.id
   FROM public.cargos c))));
CREATE POLICY "familia ve cargos de sus alumnos" ON public.cargos FOR SELECT TO authenticated USING ((alumno_id IN ( SELECT privado.alumnos_vigentes_del_usuario())));
CREATE POLICY "familia ve cargos de tienda de su cuenta" ON public.cargos FOR SELECT TO authenticated USING ((familia_id IN ( SELECT privado.familias_vigentes_del_usuario())));
CREATE POLICY "familia ve documentos de sus alumnos" ON public.documentos FOR SELECT TO authenticated USING ((alumno_id IN ( SELECT privado.alumnos_vigentes_del_usuario())));
CREATE POLICY "familia ve la foto vigente de sus alumnos" ON public.fotos_perfil FOR SELECT TO authenticated USING (((estado = 'vigente'::text) AND (alumno_id IN ( SELECT privado.alumnos_vigentes_del_usuario()))));
CREATE POLICY "familia ve sus pagos" ON public.pagos FOR SELECT TO authenticated USING ((familia_id IN ( SELECT privado.familias_vigentes_del_usuario())));
CREATE POLICY "familia ve versiones de sus documentos" ON public.documento_versiones FOR SELECT TO authenticated USING ((documento_id IN ( SELECT d.id
   FROM public.documentos d
  WHERE (d.alumno_id IN ( SELECT privado.alumnos_vigentes_del_usuario())))));
CREATE POLICY "líneas de propuestas y cargos visibles" ON public.propuesta_lineas FOR SELECT TO authenticated USING (((propuesta_id IN ( SELECT p.id
   FROM public.propuestas_pago p)) AND (cargo_id IN ( SELECT c.id
   FROM public.cargos c))));
CREATE POLICY "miembro ve los alumnos vinculados" ON public.alumnos FOR SELECT TO authenticated USING (((archivado_en IS NULL) AND (EXISTS ( SELECT 1
   FROM public.familia_alumnos fa
  WHERE (fa.alumno_id = alumnos.id)))));
CREATE POLICY "miembro ve los vínculos vigentes de su familia" ON public.familia_alumnos FOR SELECT TO authenticated USING ((public.vinculo_vigente(vigente_desde, revocado_en) AND (familia_id IN ( SELECT privado.familias_vigentes_del_usuario()))));
CREATE POLICY "miembro ve su familia" ON public.familias FOR SELECT TO authenticated USING ((id IN ( SELECT privado.familias_vigentes_del_usuario())));
CREATE POLICY "miembro ve sus vínculos vigentes" ON public.familia_miembros FOR SELECT TO authenticated USING (((user_id = ( SELECT auth.uid())) AND (familia_id IN ( SELECT privado.familias_vigentes_del_usuario()))));
CREATE POLICY "propuestas de pagos visibles" ON public.propuestas_pago FOR SELECT TO authenticated USING ((pago_id IN ( SELECT p.id
   FROM public.pagos p)));
CREATE POLICY "tienda: configuración" ON public.tienda_configuracion FOR SELECT TO authenticated USING (( SELECT privado.puede_ver_tienda()));
CREATE POLICY "tienda: inventario" ON public.inventario_movimientos FOR SELECT TO authenticated USING (((select privado.administra_modulo('tienda')) or (select privado.administra_modulo('taller'))));
CREATE POLICY "tienda: líneas de pedidos visibles" ON public.pedido_lineas FOR SELECT TO authenticated USING ((pedido_id IN ( SELECT p.id
   FROM public.pedidos p)));
CREATE POLICY "tienda: pedidos de la familia" ON public.pedidos FOR SELECT TO authenticated USING (((area_id in (select privado.areas_visibles())) OR (familia_id IN ( SELECT privado.familias_vigentes_del_usuario()))));
CREATE POLICY "tienda: productos" ON public.productos FOR SELECT TO authenticated USING ((( SELECT privado.es_administrador()) OR ((archivado_en IS NULL) AND ( SELECT privado.puede_ver_tienda()))));
CREATE POLICY "tienda: variantes" ON public.variantes FOR SELECT TO authenticated USING ((( SELECT privado.es_administrador()) OR ((archivado_en IS NULL) AND ( SELECT privado.puede_ver_tienda()))));
create policy "sesiones visibles" on public.sesiones for select to authenticated using (privado.sesion_visible(categoria_ids, entrenador_id));
alter table public.areas_financieras enable row level security;
alter table public.modulos_area enable row level security;
alter table public.administrador_areas enable row level security;
alter table public.entrenador_categorias enable row level security;
alter table public.mecanicos enable row level security;
alter table public.alumno_datos enable row level security;
alter table public.alumno_medico enable row level security;
alter table public.pausas_plan enable row level security;
alter table public.devoluciones enable row level security;
alter table public.categorias_producto enable row level security;
alter table public.bicicletas enable row level security;
alter table public.taller_configuracion enable row level security;
alter table public.vouchers enable row level security;
alter table public.voucher_presupuestos enable row level security;
alter table public.voucher_presupuesto_lineas enable row level security;
alter table public.voucher_eventos enable row level security;
alter table public.voucher_fotos enable row level security;
alter table public.solicitudes_servicio enable row level security;
create policy "áreas" on public.areas_financieras for select to authenticated using (true);
create policy "módulos" on public.modulos_area for select to authenticated using (true);
create policy "permisos propios o generales" on public.administrador_areas for select to authenticated using (user_id = (select auth.uid()) or (select privado.es_general()));
create policy "categorías de entrenador" on public.entrenador_categorias for select to authenticated using ((select privado.administra_modulo('academia')) or entrenador_id = (select privado.entrenador_del_usuario()));
create policy "mecánicos" on public.mecanicos for select to authenticated using ((select privado.administra_modulo('taller')) or user_id = (select auth.uid()));
create policy "datos del alumno" on public.alumno_datos for select to authenticated using ((select privado.administra_modulo('academia')) or alumno_id in (select privado.alumnos_vigentes_del_usuario()));
create policy "expediente médico" on public.alumno_medico for select to authenticated using ((select privado.administra_modulo('academia')) or alumno_id in (select privado.alumnos_vigentes_del_usuario()));
create policy "pausas" on public.pausas_plan for select to authenticated using (asignacion_id in (select id from public.matricula_planes));
create policy "devoluciones" on public.devoluciones for select to authenticated using (pago_id in (select id from public.pagos));
create policy "categorías de producto" on public.categorias_producto for select to authenticated using ((select privado.puede_ver_tienda()));
create policy "bicicletas" on public.bicicletas for select to authenticated using ((select privado.es_administrador()) or familia_id in (select privado.familias_vigentes_del_usuario()));
create policy "configuración del taller" on public.taller_configuracion for select to authenticated using ((select privado.administra_modulo('taller')));
create policy "vouchers" on public.vouchers for select to authenticated using (area_id in (select privado.areas_visibles()) or familia_id in (select privado.familias_vigentes_del_usuario()) or mecanico_id = (select privado.mecanico_del_usuario()));
create policy "presupuestos" on public.voucher_presupuestos for select to authenticated using (voucher_id in (select v.id from public.vouchers v where v.area_id in (select privado.areas_visibles()) or v.mecanico_id = (select privado.mecanico_del_usuario()) or (v.familia_id in (select privado.familias_vigentes_del_usuario()) and enviado_en is not null)));
create policy "líneas de presupuesto" on public.voucher_presupuesto_lineas for select to authenticated using (presupuesto_id in (select id from public.voucher_presupuestos));
create policy "eventos del voucher" on public.voucher_eventos for select to authenticated using (voucher_id in (select v.id from public.vouchers v where v.area_id in (select privado.areas_visibles()) or v.mecanico_id = (select privado.mecanico_del_usuario()) or (v.familia_id in (select privado.familias_vigentes_del_usuario()) and visible_cliente)));
create policy "fotos del voucher" on public.voucher_fotos for select to authenticated using (voucher_id in (select id from public.vouchers));
create policy "solicitudes de servicio" on public.solicitudes_servicio for select to authenticated using (area_id in (select privado.areas_visibles()) or familia_id in (select privado.familias_vigentes_del_usuario()));

revoke all on all tables in schema public from public, anon, authenticated;
grant select on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
revoke select on public.wa_desafios, public.wa_entradas, public.wa_sesiones_bot, public.invitaciones, public.aviso_destinatarios from authenticated;
grant select (id, familia_id, email, creado_por, creado_en, caduca_en, usada_en, usada_por, cancelada_en) on public.invitaciones to authenticated;
grant select (aviso_id, familia_id, visto_en) on public.aviso_destinatarios to authenticated;
grant usage on schema privado to authenticated, service_role;

revoke all on all functions in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema privado from public, anon, authenticated, service_role;

grant execute on function
  public.aceptar_invitacion,
  public.consultar_invitacion
to anon;

grant execute on function
  privado.administra_modulo,
  privado.alumnos_vigentes_del_usuario(),
  privado.alumnos_vigentes_del_usuario(p_usuario uuid),
  privado.areas_visibles,
  privado.cargo_en_corte,
  privado.cubierto_en,
  privado.entrenador_del_usuario,
  privado.es_administrador,
  privado.es_general,
  privado.exigir_familia_propia,
  privado.familias_vigentes_del_usuario,
  privado.gestiona_sesion,
  privado.leer_lineas,
  privado.mecanico_del_usuario,
  privado.numero_pedido,
  privado.pago_en_corte,
  privado.puede_ver_tienda,
  privado.reserva_vigente,
  privado.reservado,
  privado.saldo_libre,
  privado.sesion_visible,
  privado.texto_busqueda,
  privado.validar_corte,
  privado.validar_cursor,
  public.aceptar_invitacion,
  public.admin_ajustar_existencias,
  public.admin_albumes,
  public.admin_anular_beneficio,
  public.admin_anular_cargo,
  public.admin_anular_devolucion,
  public.admin_anular_pago,
  public.admin_anular_pausa_plan,
  public.admin_anular_plan,
  public.admin_anular_tarifa,
  public.admin_aplicar_credito,
  public.admin_aplicar_pago,
  public.admin_aplicar_saldo,
  public.admin_archivar_album,
  public.admin_archivar_alumno,
  public.admin_archivar_aviso,
  public.admin_archivar_categoria,
  public.admin_archivar_cuenta_financiera,
  public.admin_archivar_entrenador,
  public.admin_archivar_mecanico,
  public.admin_archivar_plan,
  public.admin_archivar_producto,
  public.admin_archivar_ubicacion,
  public.admin_archivar_variante,
  public.admin_asignar_mecanico,
  public.admin_asignar_plan,
  public.admin_cambiar_estado_alumno,
  public.admin_cancelar_invitacion,
  public.admin_cancelar_pedido,
  public.admin_cancelar_sesion,
  public.admin_cancelar_voucher,
  public.admin_cargo_manual,
  public.admin_categorias_entrenador,
  public.admin_cerrar_comprobante,
  public.admin_cobrar,
  public.admin_cobros,
  public.admin_completar_envio,
  public.admin_configurar_tienda,
  public.admin_corregir_alumno,
  public.admin_corregir_aplicacion,
  public.admin_corregir_familia,
  public.admin_corregir_movimiento,
  public.admin_crear_alumno,
  public.admin_crear_cuenta_financiera,
  public.admin_crear_entrenador,
  public.admin_crear_familia,
  public.admin_crear_lote_emision,
  public.admin_crear_mecanico,
  public.admin_crear_tarifa,
  public.admin_crear_ubicacion,
  public.admin_crear_voucher,
  public.admin_cuenta_familia,
  public.admin_destinatarios_album,
  public.admin_destinatarios_aviso,
  public.admin_desvincular_familia,
  public.admin_devolver_saldo,
  public.admin_elegir_portada_album,
  public.admin_emitir_cargo,
  public.admin_entregar_pedido,
  public.admin_entregar_voucher,
  public.admin_finalizar_beneficio,
  public.admin_finalizar_plan,
  public.admin_guardar_album,
  public.admin_guardar_audiencia_album,
  public.admin_guardar_aviso,
  public.admin_guardar_categoria,
  public.admin_guardar_configuracion_emision,
  public.admin_guardar_datos_alumno,
  public.admin_guardar_imagen_producto,
  public.admin_guardar_plan,
  public.admin_guardar_producto,
  public.admin_guardar_regla_cobro,
  public.admin_guardar_variante,
  public.admin_historial_envios,
  public.admin_historial_movimientos,
  public.admin_historial_pagos,
  public.admin_invitar_representante,
  public.admin_modificar_sesion,
  public.admin_nota_credito,
  public.admin_observar_pago,
  public.admin_pagos_por_registrar,
  public.admin_pausar_cola,
  public.admin_pausar_plan,
  public.admin_pausar_programador,
  public.admin_posibles_duplicados,
  public.admin_preparar_recordatorios,
  public.admin_procesar_lote,
  public.admin_programar_actividad,
  public.admin_publicar_album,
  public.admin_publicar_aviso,
  public.admin_reabrir_comprobante,
  public.admin_reasignar_pago,
  public.admin_registrar_beneficio,
  public.admin_registrar_foto_album,
  public.admin_registrar_movimiento,
  public.admin_registrar_pago_en_cuenta,
  public.admin_reintentar_emision,
  public.admin_reintentar_envio,
  public.admin_reporte_financiero,
  public.admin_representantes_familia,
  public.admin_resolver_solicitud,
  public.admin_responder_presupuesto,
  public.admin_restaurar_cuenta_financiera,
  public.admin_restaurar_sesion,
  public.admin_retirar_album,
  public.admin_retirar_foto,
  public.admin_retirar_foto_album,
  public.admin_revisar_documento,
  public.admin_tomar_envios,
  public.admin_vencer_reservas,
  public.admin_vincular_comprobante,
  public.admin_vincular_familia,
  public.admin_vista_anulacion_pago,
  public.admin_vista_cobro,
  public.admin_vista_emision,
  public.admin_vista_previa_recordatorios,
  public.admin_wa_archivar_plantilla,
  public.admin_wa_baja_contacto,
  public.admin_wa_cambiar_modo,
  public.admin_wa_cancelar_envio,
  public.admin_wa_cerrar_tarifa,
  public.admin_wa_duplicar_regla,
  public.admin_wa_estado_plantilla,
  public.admin_wa_estado_regla,
  public.admin_wa_guardar_configuracion,
  public.admin_wa_guardar_plantilla,
  public.admin_wa_guardar_regla,
  public.admin_wa_guardar_tarifa,
  public.admin_wa_historial,
  public.admin_wa_pausar,
  public.admin_wa_reintentar_envio,
  public.admin_wa_restaurar_version,
  public.administra_modulo,
  public.archivar_bicicleta,
  public.avisos_familiares,
  public.calendario_visible,
  public.catalogo_servicios,
  public.consultar_invitacion,
  public.cuentas_por_area,
  public.disponible_variante,
  public.entrenador_alumnos,
  public.es_administrador,
  public.es_entrenador,
  public.es_general,
  public.es_mecanico,
  public.familia_album,
  public.familia_albumes,
  public.familia_cancelar_pedido,
  public.familia_cancelar_solicitud,
  public.familia_cancelar_voucher,
  public.familia_confirmar_pedido,
  public.familia_destinos_pago,
  public.familia_ficha_alumno,
  public.familia_foto_album,
  public.familia_fotos_album,
  public.familia_guardar_datos_alumno,
  public.familia_marcar_aviso_visto,
  public.familia_planes,
  public.familia_puede_cambiar_foto,
  public.familia_puede_enviar_pago,
  public.familia_puede_subir_documento,
  public.familia_responder_presupuesto,
  public.familia_retirar_foto,
  public.familia_solicitar_servicio,
  public.familia_solicitar_voucher,
  public.familia_vista_pedido,
  public.familia_wa_baja,
  public.familia_wa_consentimiento,
  public.familia_wa_crear_desafio,
  public.galeria_ruta_foto,
  public.general_guardar_administrador,
  public.general_guardar_area,
  public.general_personal,
  public.gestiona_sesion,
  public.guardar_bicicleta,
  public.guardar_cronograma,
  public.historial_cargos,
  public.historial_pagos_cuenta,
  public.invitar_personal,
  public.mis_areas,
  public.resultado_pago,
  public.saldo_cargos,
  public.saldos_cuentas,
  public.saldos_familias,
  public.tablero_comercial,
  public.tablero_equipo,
  public.taller_cambiar_estado,
  public.taller_guardar_presupuesto,
  public.taller_refacciones,
  public.taller_registrar_avance,
  public.tarifa_vigente,
  public.vinculo_vigente,
  public.voucher_detalle,
  public.voucher_ruta_foto,
  public.vouchers_visibles
to authenticated;

grant execute on function
  privado.administra_modulo,
  privado.areas_visibles,
  privado.entrenador_del_usuario,
  privado.es_general,
  privado.mecanico_del_usuario,
  privado.normalizar_referencia,
  privado.sesion_visible,
  privado.texto_busqueda,
  public.aceptar_invitacion,
  public.admin_ajustar_existencias,
  public.admin_albumes,
  public.admin_anular_beneficio,
  public.admin_anular_cargo,
  public.admin_anular_devolucion,
  public.admin_anular_pago,
  public.admin_anular_pausa_plan,
  public.admin_anular_plan,
  public.admin_anular_tarifa,
  public.admin_aplicar_credito,
  public.admin_aplicar_pago,
  public.admin_aplicar_saldo,
  public.admin_archivar_album,
  public.admin_archivar_alumno,
  public.admin_archivar_aviso,
  public.admin_archivar_categoria,
  public.admin_archivar_cuenta_financiera,
  public.admin_archivar_entrenador,
  public.admin_archivar_mecanico,
  public.admin_archivar_plan,
  public.admin_archivar_producto,
  public.admin_archivar_ubicacion,
  public.admin_archivar_variante,
  public.admin_asignar_mecanico,
  public.admin_asignar_plan,
  public.admin_cambiar_estado_alumno,
  public.admin_cancelar_invitacion,
  public.admin_cancelar_pedido,
  public.admin_cancelar_sesion,
  public.admin_cancelar_voucher,
  public.admin_cargo_manual,
  public.admin_categorias_entrenador,
  public.admin_cerrar_comprobante,
  public.admin_cobrar,
  public.admin_cobros,
  public.admin_completar_envio,
  public.admin_configurar_tienda,
  public.admin_corregir_alumno,
  public.admin_corregir_aplicacion,
  public.admin_corregir_familia,
  public.admin_corregir_movimiento,
  public.admin_crear_alumno,
  public.admin_crear_cuenta_financiera,
  public.admin_crear_entrenador,
  public.admin_crear_familia,
  public.admin_crear_lote_emision,
  public.admin_crear_mecanico,
  public.admin_crear_tarifa,
  public.admin_crear_ubicacion,
  public.admin_crear_voucher,
  public.admin_cuenta_familia,
  public.admin_destinatarios_album,
  public.admin_destinatarios_aviso,
  public.admin_desvincular_familia,
  public.admin_devolver_saldo,
  public.admin_elegir_portada_album,
  public.admin_emitir_cargo,
  public.admin_entregar_pedido,
  public.admin_entregar_voucher,
  public.admin_finalizar_beneficio,
  public.admin_finalizar_plan,
  public.admin_guardar_album,
  public.admin_guardar_audiencia_album,
  public.admin_guardar_aviso,
  public.admin_guardar_categoria,
  public.admin_guardar_configuracion_emision,
  public.admin_guardar_datos_alumno,
  public.admin_guardar_imagen_producto,
  public.admin_guardar_plan,
  public.admin_guardar_producto,
  public.admin_guardar_regla_cobro,
  public.admin_guardar_variante,
  public.admin_historial_envios,
  public.admin_historial_movimientos,
  public.admin_historial_pagos,
  public.admin_invitar_representante,
  public.admin_modificar_sesion,
  public.admin_nota_credito,
  public.admin_observar_pago,
  public.admin_pagos_por_registrar,
  public.admin_pausar_cola,
  public.admin_pausar_plan,
  public.admin_pausar_programador,
  public.admin_posibles_duplicados,
  public.admin_preparar_recordatorios,
  public.admin_procesar_lote,
  public.admin_programar_actividad,
  public.admin_publicar_album,
  public.admin_publicar_aviso,
  public.admin_reabrir_comprobante,
  public.admin_reasignar_pago,
  public.admin_registrar_beneficio,
  public.admin_registrar_foto_album,
  public.admin_registrar_movimiento,
  public.admin_registrar_pago_en_cuenta,
  public.admin_reintentar_emision,
  public.admin_reintentar_envio,
  public.admin_reporte_financiero,
  public.admin_representantes_familia,
  public.admin_resolver_solicitud,
  public.admin_responder_presupuesto,
  public.admin_restaurar_cuenta_financiera,
  public.admin_restaurar_sesion,
  public.admin_retirar_album,
  public.admin_retirar_foto,
  public.admin_retirar_foto_album,
  public.admin_revisar_documento,
  public.admin_tomar_envios,
  public.admin_vencer_reservas,
  public.admin_vincular_comprobante,
  public.admin_vincular_familia,
  public.admin_vista_anulacion_pago,
  public.admin_vista_cobro,
  public.admin_vista_emision,
  public.admin_vista_previa_recordatorios,
  public.admin_wa_archivar_plantilla,
  public.admin_wa_baja_contacto,
  public.admin_wa_cambiar_modo,
  public.admin_wa_cancelar_envio,
  public.admin_wa_cerrar_tarifa,
  public.admin_wa_duplicar_regla,
  public.admin_wa_estado_plantilla,
  public.admin_wa_estado_regla,
  public.admin_wa_guardar_configuracion,
  public.admin_wa_guardar_plantilla,
  public.admin_wa_guardar_regla,
  public.admin_wa_guardar_tarifa,
  public.admin_wa_historial,
  public.admin_wa_pausar,
  public.admin_wa_reintentar_envio,
  public.admin_wa_restaurar_version,
  public.administra_modulo,
  public.archivar_bicicleta,
  public.avisos_familiares,
  public.calendario_visible,
  public.catalogo_servicios,
  public.consultar_invitacion,
  public.cuentas_por_area,
  public.disponible_variante,
  public.entrenador_alumnos,
  public.es_administrador,
  public.es_entrenador,
  public.es_general,
  public.es_mecanico,
  public.familia_album,
  public.familia_albumes,
  public.familia_cancelar_pedido,
  public.familia_cancelar_solicitud,
  public.familia_cancelar_voucher,
  public.familia_confirmar_pedido,
  public.familia_destinos_pago,
  public.familia_enviar_comprobante,
  public.familia_ficha_alumno,
  public.familia_foto_album,
  public.familia_fotos_album,
  public.familia_guardar_datos_alumno,
  public.familia_marcar_aviso_visto,
  public.familia_planes,
  public.familia_puede_cambiar_foto,
  public.familia_puede_enviar_pago,
  public.familia_puede_subir_documento,
  public.familia_registrar_comprobante,
  public.familia_registrar_documento,
  public.familia_registrar_foto,
  public.familia_responder_presupuesto,
  public.familia_retirar_foto,
  public.familia_solicitar_servicio,
  public.familia_solicitar_voucher,
  public.familia_vista_pedido,
  public.familia_wa_baja,
  public.familia_wa_consentimiento,
  public.familia_wa_crear_desafio,
  public.galeria_ruta_foto,
  public.general_guardar_administrador,
  public.general_guardar_area,
  public.general_personal,
  public.gestiona_sesion,
  public.guardar_bicicleta,
  public.guardar_cronograma,
  public.historial_cargos,
  public.historial_pagos_cuenta,
  public.invitar_personal,
  public.mis_areas,
  public.resultado_pago,
  public.saldo_cargos,
  public.saldos_cuentas,
  public.saldos_familias,
  public.servicio_comprobantes_huerfanos,
  public.servicio_ejecutar_programador,
  public.servicio_registrar_foto_voucher,
  public.servicio_vencer_reservas,
  public.servicio_wa_baja_telefono,
  public.servicio_wa_bot_consulta,
  public.servicio_wa_bot_guardar_sesion,
  public.servicio_wa_bot_identidad,
  public.servicio_wa_bot_sesion,
  public.servicio_wa_claves_en_cola,
  public.servicio_wa_completar,
  public.servicio_wa_depurar,
  public.servicio_wa_efecto,
  public.servicio_wa_encolar,
  public.servicio_wa_entrada,
  public.servicio_wa_entrada_procesada,
  public.servicio_wa_estado,
  public.servicio_wa_hechos,
  public.servicio_wa_respuesta,
  public.servicio_wa_resultado,
  public.servicio_wa_tomar,
  public.servicio_wa_verificar_codigo,
  public.tablero_comercial,
  public.tablero_equipo,
  public.taller_cambiar_estado,
  public.taller_guardar_presupuesto,
  public.taller_refacciones,
  public.taller_registrar_avance,
  public.tarifa_vigente,
  public.vinculo_vigente,
  public.voucher_detalle,
  public.voucher_ruta_foto,
  public.vouchers_visibles
to service_role;

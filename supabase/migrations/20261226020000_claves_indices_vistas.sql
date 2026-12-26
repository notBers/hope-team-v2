-- HOPE TEAM V2 · Claves, índices, vistas y disparadores
-- Base: esquema consolidado de Leones FC (0cc6cba) adaptado. Ver AUDIT.md.
set check_function_bodies = off;
set search_path = '';

ALTER TABLE ONLY privado.contadores ADD CONSTRAINT contadores_pkey PRIMARY KEY (clave);
ALTER TABLE ONLY privado.politicas_cobro ADD CONSTRAINT politicas_cobro_pkey PRIMARY KEY (unica);
ALTER TABLE ONLY public.administradores ADD CONSTRAINT administradores_pkey PRIMARY KEY (user_id);
ALTER TABLE ONLY public.album_destinatarios ADD CONSTRAINT album_destinatarios_pkey PRIMARY KEY (publicacion_id, familia_id);
ALTER TABLE ONLY public.album_familias ADD CONSTRAINT album_familias_pkey PRIMARY KEY (album_id, familia_id);
ALTER TABLE ONLY public.album_publicaciones ADD CONSTRAINT album_publicaciones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.albumes ADD CONSTRAINT albumes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.alumnos ADD CONSTRAINT alumnos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_corrige_id_key UNIQUE (corrige_id);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.aviso_destinatarios ADD CONSTRAINT aviso_destinatarios_pkey PRIMARY KEY (aviso_id, familia_id);
ALTER TABLE ONLY public.avisos ADD CONSTRAINT avisos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.beneficios ADD CONSTRAINT beneficios_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.ubicaciones ADD CONSTRAINT ubicaciones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_alumno_id_plan_id_daterange_excl EXCLUDE USING gist (alumno_id WITH =, plan_id WITH =, daterange(periodo_desde, periodo_hasta, '[]'::text) WITH &&) WHERE ((anulado_en IS NULL));
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_pedido_id_key UNIQUE (pedido_id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.categorias ADD CONSTRAINT categorias_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.cola_envios ADD CONSTRAINT cola_envios_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.cola_eventos ADD CONSTRAINT cola_eventos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.configuraciones_emision ADD CONSTRAINT configuraciones_emision_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.cronograma_historial ADD CONSTRAINT cronograma_historial_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.cronogramas ADD CONSTRAINT cronogramas_pkey PRIMARY KEY (sesion_id);
ALTER TABLE ONLY public.cuentas_financieras ADD CONSTRAINT cuentas_financieras_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.documento_versiones ADD CONSTRAINT documento_versiones_documento_id_numero_key UNIQUE (documento_id, numero);
ALTER TABLE ONLY public.documento_versiones ADD CONSTRAINT documento_versiones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.documento_versiones ADD CONSTRAINT documento_versiones_ruta_key UNIQUE (ruta);
ALTER TABLE ONLY public.documentos ADD CONSTRAINT documentos_alumno_id_tipo_id_key UNIQUE (alumno_id, tipo_id);
ALTER TABLE ONLY public.documentos ADD CONSTRAINT documentos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_alumno_id_plan_id_periodo_desde_key UNIQUE (alumno_id, plan_id, periodo_desde);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.entrenadores ADD CONSTRAINT entrenadores_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.entrenadores ADD CONSTRAINT entrenadores_user_id_key UNIQUE (user_id);
ALTER TABLE ONLY public.envio_intentos ADD CONSTRAINT envio_intentos_envio_id_numero_key UNIQUE (envio_id, numero);
ALTER TABLE ONLY public.envio_intentos ADD CONSTRAINT envio_intentos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.envios ADD CONSTRAINT envios_clave_key UNIQUE (clave);
ALTER TABLE ONLY public.envios ADD CONSTRAINT envios_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.familia_alumnos ADD CONSTRAINT familia_alumnos_pkey PRIMARY KEY (familia_id, alumno_id);
ALTER TABLE ONLY public.familia_miembros ADD CONSTRAINT familia_miembros_pkey PRIMARY KEY (familia_id, user_id);
ALTER TABLE ONLY public.familias ADD CONSTRAINT familias_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.fotos_perfil ADD CONSTRAINT fotos_perfil_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.fotos_perfil ADD CONSTRAINT fotos_perfil_ruta_key UNIQUE (ruta);
ALTER TABLE ONLY public.galeria_fotos ADD CONSTRAINT galeria_fotos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.galeria_fotos ADD CONSTRAINT galeria_fotos_ruta_key UNIQUE (ruta);
ALTER TABLE ONLY public.galeria_fotos ADD CONSTRAINT galeria_fotos_ruta_miniatura_key UNIQUE (ruta_miniatura);
ALTER TABLE ONLY public.inventario_movimientos ADD CONSTRAINT inventario_movimientos_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.inventario_movimientos ADD CONSTRAINT inventario_movimientos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.invitaciones ADD CONSTRAINT invitaciones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.invitaciones ADD CONSTRAINT invitaciones_token_hash_key UNIQUE (token_hash);
ALTER TABLE ONLY public.lotes_emision ADD CONSTRAINT lotes_emision_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.lotes_emision ADD CONSTRAINT lotes_emision_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_id_matricula_id_plan_id_key UNIQUE (id, matricula_id, plan_id);
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_matricula_id_plan_id_daterange_excl EXCLUDE USING gist (matricula_id WITH =, plan_id WITH =, daterange(vigente_desde, vigente_hasta, '[]'::text) WITH &&) WHERE ((anulado_en IS NULL));
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.matriculas ADD CONSTRAINT matriculas_id_alumno_key UNIQUE (id, alumno_id);
ALTER TABLE ONLY public.matriculas ADD CONSTRAINT matriculas_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_reemplaza_id_key UNIQUE (reemplaza_id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_revierte_id_key UNIQUE (revierte_id);
ALTER TABLE ONLY public.operacion_cobro_aplicaciones ADD CONSTRAINT operacion_cobro_aplicaciones_pkey PRIMARY KEY (aplicacion_id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_movimiento_id_key UNIQUE (movimiento_id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.operaciones_saldo ADD CONSTRAINT operaciones_saldo_pkey PRIMARY KEY (clave_operacion);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_clave_anulacion_key UNIQUE (clave_anulacion);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.pagos_confirmaciones ADD CONSTRAINT pagos_confirmaciones_pkey PRIMARY KEY (pago_id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_recibo_numero_key UNIQUE (recibo_numero);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_ruta_key UNIQUE (ruta);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_vinculado_a_key UNIQUE (vinculado_a);
ALTER TABLE ONLY public.pedido_lineas ADD CONSTRAINT pedido_lineas_pedido_id_variante_id_key UNIQUE (pedido_id, variante_id);
ALTER TABLE ONLY public.pedido_lineas ADD CONSTRAINT pedido_lineas_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_clave_cancelacion_key UNIQUE (clave_cancelacion);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_clave_operacion_key UNIQUE (clave_operacion);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_numero_key UNIQUE (numero);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.planes ADD CONSTRAINT planes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.productos ADD CONSTRAINT productos_imagen_ruta_key UNIQUE (imagen_ruta);
ALTER TABLE ONLY public.productos ADD CONSTRAINT productos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.programador_emision ADD CONSTRAINT programador_emision_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.propuesta_lineas ADD CONSTRAINT propuesta_lineas_pkey PRIMARY KEY (propuesta_id, cargo_id);
ALTER TABLE ONLY public.propuestas_pago ADD CONSTRAINT propuestas_pago_pago_id_key UNIQUE (pago_id);
ALTER TABLE ONLY public.propuestas_pago ADD CONSTRAINT propuestas_pago_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.propuestas_pago ADD CONSTRAINT propuestas_pago_sustituye_pago_id_key UNIQUE (sustituye_pago_id);
ALTER TABLE ONLY public.registro_cambios ADD CONSTRAINT registro_cambios_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.reglas_cobro ADD CONSTRAINT reglas_cobro_id_key UNIQUE (id);
ALTER TABLE ONLY public.reglas_cobro ADD CONSTRAINT reglas_cobro_pkey PRIMARY KEY (clave);
ALTER TABLE ONLY public.series_actividad ADD CONSTRAINT series_actividad_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sesion_historial ADD CONSTRAINT sesion_historial_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.sesiones ADD CONSTRAINT sesiones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tarifas ADD CONSTRAINT tarifas_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tienda_configuracion ADD CONSTRAINT tienda_configuracion_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.tipos_documento ADD CONSTRAINT tipos_documento_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.variantes ADD CONSTRAINT variantes_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.variantes ADD CONSTRAINT variantes_producto_id_nombre_key UNIQUE (producto_id, nombre);
ALTER TABLE ONLY public.wa_auditoria ADD CONSTRAINT wa_auditoria_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_configuracion ADD CONSTRAINT wa_configuracion_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_consentimientos ADD CONSTRAINT wa_consentimientos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_contactos ADD CONSTRAINT wa_contactos_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_desafios ADD CONSTRAINT wa_desafios_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_entradas ADD CONSTRAINT wa_entradas_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_entradas ADD CONSTRAINT wa_entradas_wamid_key UNIQUE (wamid);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_clave_key UNIQUE (clave);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_wamid_key UNIQUE (wamid);
ALTER TABLE ONLY public.wa_estados ADD CONSTRAINT wa_estados_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_estados ADD CONSTRAINT wa_estados_wamid_estado_key UNIQUE (wamid, estado);
ALTER TABLE ONLY public.wa_intentos ADD CONSTRAINT wa_intentos_pkey PRIMARY KEY (envio_id, numero);
ALTER TABLE ONLY public.wa_omisiones ADD CONSTRAINT wa_omisiones_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_plantillas ADD CONSTRAINT wa_plantillas_clave_version_key UNIQUE (clave, version);
ALTER TABLE ONLY public.wa_plantillas ADD CONSTRAINT wa_plantillas_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_presupuesto ADD CONSTRAINT wa_presupuesto_pkey PRIMARY KEY (mes, simulado);
ALTER TABLE ONLY public.wa_regla_versiones ADD CONSTRAINT wa_regla_versiones_pkey PRIMARY KEY (regla_id, version);
ALTER TABLE ONLY public.wa_reglas ADD CONSTRAINT wa_reglas_pkey PRIMARY KEY (id);
ALTER TABLE ONLY public.wa_sesiones_bot ADD CONSTRAINT wa_sesiones_bot_pkey PRIMARY KEY (telefono);
ALTER TABLE ONLY public.wa_tarifas ADD CONSTRAINT wa_tarifas_pkey PRIMARY KEY (id);

CREATE INDEX album_destinatarios_familia_idx ON public.album_destinatarios USING btree (familia_id, publicacion_id);
CREATE INDEX album_publicaciones_album_idx ON public.album_publicaciones USING btree (album_id, creada_en DESC);
CREATE INDEX albumes_lista_idx ON public.albumes USING btree (fecha_evento DESC, id DESC);
CREATE INDEX alumnos_categoria_idx ON public.alumnos USING btree (categoria_id);
CREATE INDEX alumnos_listado_idx ON public.alumnos USING btree (apellidos, nombres, id);
CREATE INDEX aplicaciones_pago_cargo_idx ON public.aplicaciones_pago USING btree (cargo_id);
CREATE INDEX aplicaciones_pago_pago_idx ON public.aplicaciones_pago USING btree (pago_id);
CREATE INDEX aviso_destinatarios_familia_idx ON public.aviso_destinatarios USING btree (familia_id, aviso_id);
CREATE INDEX avisos_estado_idx ON public.avisos USING btree (estado, COALESCE(publicado_en, creado_en) DESC);
CREATE INDEX avisos_publicados_idx ON public.avisos USING btree (publicado_en DESC, id DESC) WHERE (estado = 'publicado'::text);
CREATE INDEX beneficios_asignacion_idx ON public.beneficios USING btree (asignacion_id);
CREATE INDEX beneficios_matricula_idx ON public.beneficios USING btree (matricula_id);
CREATE UNIQUE INDEX ubicaciones_nombre_idx ON public.ubicaciones USING btree (lower(nombre));
CREATE INDEX cargos_alumno_idx ON public.cargos USING btree (alumno_id, periodo_desde DESC);
CREATE INDEX cargos_familia_idx ON public.cargos USING btree (familia_id) WHERE (familia_id IS NOT NULL);
CREATE UNIQUE INDEX categorias_nombre_idx ON public.categorias USING btree (lower(nombre));
CREATE INDEX configuraciones_emision_plan_idx ON public.configuraciones_emision USING btree (plan_id, vigente_desde DESC, creado_en DESC);
CREATE UNIQUE INDEX cuentas_financieras_nombre_idx ON public.cuentas_financieras USING btree (area_id, lower(nombre));
CREATE INDEX documento_versiones_estado_idx ON public.documento_versiones USING btree (estado, subido_en) WHERE (estado <> 'sustituida'::text);
CREATE UNIQUE INDEX documento_versiones_vigente_idx ON public.documento_versiones USING btree (documento_id) WHERE (estado <> 'sustituida'::text);
CREATE INDEX emisiones_cargo_idx ON public.emisiones USING btree (cargo_id) WHERE (cargo_id IS NOT NULL);
CREATE INDEX emisiones_lote_estado_idx ON public.emisiones USING btree (lote_id, estado, id);
CREATE UNIQUE INDEX entrenadores_nombre_idx ON public.entrenadores USING btree (lower(nombre));
CREATE INDEX envios_aviso_idx ON public.envios USING btree (aviso_id) WHERE (aviso_id IS NOT NULL);
CREATE INDEX envios_cola_idx ON public.envios USING btree (proximo_intento, creado_en) WHERE (estado = 'pendiente'::text);
CREATE INDEX envios_estado_historial_idx ON public.envios USING btree (estado, creado_en DESC, id DESC);
CREATE INDEX envios_historial_idx ON public.envios USING btree (creado_en DESC, id DESC);
CREATE INDEX familia_alumnos_alumno_idx ON public.familia_alumnos USING btree (alumno_id);
CREATE INDEX familia_miembros_user_idx ON public.familia_miembros USING btree (user_id);
CREATE INDEX familias_listado_idx ON public.familias USING btree (nombre, id);
CREATE INDEX fotos_perfil_alumno_idx ON public.fotos_perfil USING btree (alumno_id, subida_en DESC);
CREATE UNIQUE INDEX fotos_perfil_vigente_idx ON public.fotos_perfil USING btree (alumno_id) WHERE (estado = 'vigente'::text);
CREATE INDEX galeria_fotos_album_idx ON public.galeria_fotos USING btree (album_id, orden);
CREATE INDEX inventario_movimientos_variante_idx ON public.inventario_movimientos USING btree (variante_id, creado_en DESC);
CREATE INDEX invitaciones_familia_idx ON public.invitaciones USING btree (familia_id, creado_en DESC);
CREATE INDEX lotes_emision_creado_idx ON public.lotes_emision USING btree (creado_en DESC, id DESC);
CREATE INDEX matricula_planes_plan_idx ON public.matricula_planes USING btree (plan_id) WHERE (anulado_en IS NULL);
CREATE UNIQUE INDEX matriculas_abierta_idx ON public.matriculas USING btree (alumno_id) WHERE (fecha_baja IS NULL);
CREATE INDEX movimientos_financieros_cuenta_idx ON public.movimientos_financieros USING btree (cuenta_id, fecha);
CREATE INDEX movimientos_financieros_cuenta_orden_idx ON public.movimientos_financieros USING btree (cuenta_id, fecha DESC, registrado_en DESC, id DESC);
CREATE INDEX movimientos_financieros_orden_idx ON public.movimientos_financieros USING btree (fecha DESC, registrado_en DESC, id DESC);
CREATE INDEX movimientos_financieros_pago_idx ON public.movimientos_financieros USING btree (pago_id) WHERE (pago_id IS NOT NULL);
CREATE INDEX operacion_cobro_aplicaciones_operacion_idx ON public.operacion_cobro_aplicaciones USING btree (operacion_id);
CREATE UNIQUE INDEX operaciones_cobro_cierre_idx ON public.operaciones_cobro USING btree (pago_id) WHERE (tipo = ANY (ARRAY['comprobante'::text, 'oficina'::text]));
CREATE INDEX operaciones_cobro_familia_idx ON public.operaciones_cobro USING btree (familia_id, creado_en DESC);
CREATE INDEX operaciones_cobro_pago_idx ON public.operaciones_cobro USING btree (pago_id, creado_en);
CREATE INDEX operaciones_saldo_cargo_idx ON public.operaciones_saldo USING btree (cargo_id, creado_en DESC);
CREATE INDEX pagos_anulados_orden_idx ON public.pagos USING btree (anulado_en DESC, id DESC) WHERE (estado = 'anulado'::text);
CREATE INDEX pagos_estado_idx ON public.pagos USING btree (estado, registrado_en);
CREATE INDEX pagos_familia_fecha_idx ON public.pagos USING btree (familia_id, fecha_pago);
CREATE INDEX pagos_familia_idx ON public.pagos USING btree (familia_id, registrado_en DESC);
CREATE INDEX pagos_familia_resueltos_idx ON public.pagos USING btree (familia_id, fecha_pago DESC, id DESC) WHERE (estado = ANY (ARRAY['validado'::text, 'anulado'::text]));
CREATE INDEX pagos_familia_validados_idx ON public.pagos USING btree (familia_id, fecha_pago, id) WHERE (estado = 'validado'::text);
CREATE INDEX pagos_huella_idx ON public.pagos USING btree (huella_archivo) WHERE (huella_archivo IS NOT NULL);
CREATE INDEX pagos_observados_orden_idx ON public.pagos USING btree (registrado_en DESC, id DESC) WHERE (estado = 'observado'::text);
CREATE INDEX pagos_referencia_idx ON public.pagos USING btree (familia_id, referencia_normalizada) WHERE (referencia_normalizada IS NOT NULL);
CREATE INDEX pagos_revision_orden_idx ON public.pagos USING btree (registrado_en, id) WHERE (estado = 'en_revision'::text);
CREATE INDEX pagos_validados_orden_idx ON public.pagos USING btree (fecha_pago DESC, recibo_numero DESC, id DESC) WHERE (estado = 'validado'::text);
CREATE INDEX pedido_lineas_variante_idx ON public.pedido_lineas USING btree (variante_id);
CREATE INDEX pedidos_familia_idx ON public.pedidos USING btree (familia_id, confirmado_en DESC);
CREATE INDEX pedidos_reservas_idx ON public.pedidos USING btree (reserva_vence_en) WHERE (reserva = 'reservada'::text);
CREATE UNIQUE INDEX planes_nombre_idx ON public.planes USING btree (area_id, lower(nombre));
CREATE INDEX propuesta_lineas_cargo_idx ON public.propuesta_lineas USING btree (cargo_id);
CREATE INDEX registro_cambios_alumno_idx ON public.registro_cambios USING btree (alumno_id, creado_en);
CREATE INDEX sesion_historial_sesion_idx ON public.sesion_historial USING btree (sesion_id, id);
CREATE INDEX sesiones_entrenador_idx ON public.sesiones USING btree (entrenador_id, inicio);
CREATE INDEX sesiones_inicio_idx ON public.sesiones USING btree (inicio);
CREATE INDEX sesiones_serie_idx ON public.sesiones USING btree (serie_id, inicio);
CREATE UNIQUE INDEX tarifas_plan_desde_idx ON public.tarifas USING btree (plan_id, vigente_desde) WHERE (anulada_en IS NULL);
CREATE UNIQUE INDEX tipos_documento_nombre_idx ON public.tipos_documento USING btree (lower(nombre));
CREATE INDEX variantes_producto_idx ON public.variantes USING btree (producto_id);
CREATE INDEX wa_auditoria_fecha_idx ON public.wa_auditoria USING btree (creado_en DESC, id DESC);
CREATE INDEX wa_consentimientos_contacto_idx ON public.wa_consentimientos USING btree (contacto_id, finalidad, id DESC);
CREATE INDEX wa_contactos_telefono_idx ON public.wa_contactos USING btree (telefono) WHERE (estado = 'verificado'::text);
CREATE UNIQUE INDEX wa_contactos_vigente_idx ON public.wa_contactos USING btree (familia_id, telefono) WHERE (estado = 'verificado'::text);
CREATE INDEX wa_desafios_telefono_idx ON public.wa_desafios USING btree (telefono, creado_en DESC);
CREATE INDEX wa_desafios_usuario_idx ON public.wa_desafios USING btree (user_id, creado_en DESC);
CREATE INDEX wa_entradas_telefono_idx ON public.wa_entradas USING btree (telefono, ocurrido_en DESC);
CREATE INDEX wa_envios_familia_idx ON public.wa_envios USING btree (familia_id, creado_en DESC);
CREATE INDEX wa_envios_historial_idx ON public.wa_envios USING btree (creado_en DESC, id DESC);
CREATE INDEX wa_envios_regla_idx ON public.wa_envios USING btree (regla_id, unidad, contacto_id);
CREATE INDEX wa_envios_tomar_idx ON public.wa_envios USING btree (programado_para, id) WHERE (estado = 'pendiente'::text);
CREATE INDEX wa_envios_vigilancia_idx ON public.wa_envios USING btree (estado, bloqueado_hasta) WHERE (estado = ANY (ARRAY['enviando'::text, 'conciliar'::text]));
CREATE INDEX wa_estados_envio_idx ON public.wa_estados USING btree (envio_id, ocurrido_en);
CREATE UNIQUE INDEX wa_omisiones_unica_idx ON public.wa_omisiones USING btree (regla_id, COALESCE(familia_id, '00000000-0000-0000-0000-000000000000'::uuid), COALESCE(contacto_id, '00000000-0000-0000-0000-000000000000'::uuid), unidad, ocurrencia, motivo);
CREATE INDEX wa_tarifas_busqueda_idx ON public.wa_tarifas USING btree (prefijo, categoria, vigente_desde DESC);

ALTER TABLE ONLY public.administradores ADD CONSTRAINT administradores_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.album_destinatarios ADD CONSTRAINT album_destinatarios_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.album_destinatarios ADD CONSTRAINT album_destinatarios_publicacion_id_fkey FOREIGN KEY (publicacion_id) REFERENCES public.album_publicaciones(id);
ALTER TABLE ONLY public.album_familias ADD CONSTRAINT album_familias_album_id_fkey FOREIGN KEY (album_id) REFERENCES public.albumes(id);
ALTER TABLE ONLY public.album_familias ADD CONSTRAINT album_familias_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.album_publicaciones ADD CONSTRAINT album_publicaciones_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.album_publicaciones ADD CONSTRAINT album_publicaciones_album_id_fkey FOREIGN KEY (album_id) REFERENCES public.albumes(id);
ALTER TABLE ONLY public.album_publicaciones ADD CONSTRAINT album_publicaciones_audiencia_categoria_id_fkey FOREIGN KEY (audiencia_categoria_id) REFERENCES public.categorias(id);
ALTER TABLE ONLY public.album_publicaciones ADD CONSTRAINT album_publicaciones_portada_id_fkey FOREIGN KEY (portada_id) REFERENCES public.galeria_fotos(id);
ALTER TABLE ONLY public.albumes ADD CONSTRAINT albumes_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.albumes ADD CONSTRAINT albumes_audiencia_categoria_id_fkey FOREIGN KEY (audiencia_categoria_id) REFERENCES public.categorias(id);
ALTER TABLE ONLY public.albumes ADD CONSTRAINT albumes_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.albumes ADD CONSTRAINT albumes_portada_fk FOREIGN KEY (portada_id) REFERENCES public.galeria_fotos(id);
ALTER TABLE ONLY public.albumes ADD CONSTRAINT albumes_publicacion_fk FOREIGN KEY (publicacion_id) REFERENCES public.album_publicaciones(id);
ALTER TABLE ONLY public.alumnos ADD CONSTRAINT alumnos_categoria_id_fkey FOREIGN KEY (categoria_id) REFERENCES public.categorias(id);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_cargo_id_fkey FOREIGN KEY (cargo_id) REFERENCES public.cargos(id);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_corrige_id_fkey FOREIGN KEY (corrige_id) REFERENCES public.aplicaciones_pago(id);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.aplicaciones_pago ADD CONSTRAINT aplicaciones_pago_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.aviso_destinatarios ADD CONSTRAINT aviso_destinatarios_aviso_id_fkey FOREIGN KEY (aviso_id) REFERENCES public.avisos(id);
ALTER TABLE ONLY public.aviso_destinatarios ADD CONSTRAINT aviso_destinatarios_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.aviso_destinatarios ADD CONSTRAINT aviso_destinatarios_visto_por_fkey FOREIGN KEY (visto_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.avisos ADD CONSTRAINT avisos_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.avisos ADD CONSTRAINT avisos_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.avisos ADD CONSTRAINT avisos_publicado_por_fkey FOREIGN KEY (publicado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.beneficios ADD CONSTRAINT beneficios_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.beneficios ADD CONSTRAINT beneficios_asignacion_id_matricula_id_plan_id_fkey FOREIGN KEY (asignacion_id, matricula_id, plan_id) REFERENCES public.matricula_planes(id, matricula_id, plan_id);
ALTER TABLE ONLY public.beneficios ADD CONSTRAINT beneficios_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_asignacion_id_matricula_id_plan_id_fkey FOREIGN KEY (asignacion_id, matricula_id, plan_id) REFERENCES public.matricula_planes(id, matricula_id, plan_id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_emitido_por_fkey FOREIGN KEY (emitido_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_matricula_id_alumno_id_fkey FOREIGN KEY (matricula_id, alumno_id) REFERENCES public.matriculas(id, alumno_id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_pedido_id_fkey FOREIGN KEY (pedido_id) REFERENCES public.pedidos(id);
ALTER TABLE ONLY public.cargos ADD CONSTRAINT cargos_tarifa_id_fkey FOREIGN KEY (tarifa_id) REFERENCES public.tarifas(id);
ALTER TABLE ONLY public.cola_envios ADD CONSTRAINT cola_envios_cambiado_por_fkey FOREIGN KEY (cambiado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cola_eventos ADD CONSTRAINT cola_eventos_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cola_eventos ADD CONSTRAINT cola_eventos_envio_id_fkey FOREIGN KEY (envio_id) REFERENCES public.envios(id);
ALTER TABLE ONLY public.configuraciones_emision ADD CONSTRAINT configuraciones_emision_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.configuraciones_emision ADD CONSTRAINT configuraciones_emision_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id);
ALTER TABLE ONLY public.cronograma_historial ADD CONSTRAINT cronograma_historial_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cronograma_historial ADD CONSTRAINT cronograma_historial_sesion_id_fkey FOREIGN KEY (sesion_id) REFERENCES public.cronogramas(sesion_id);
ALTER TABLE ONLY public.cronogramas ADD CONSTRAINT cronogramas_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.cronogramas ADD CONSTRAINT cronogramas_sesion_id_fkey FOREIGN KEY (sesion_id) REFERENCES public.sesiones(id);
ALTER TABLE ONLY public.cuentas_financieras ADD CONSTRAINT cuentas_financieras_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.documento_versiones ADD CONSTRAINT documento_versiones_documento_id_fkey FOREIGN KEY (documento_id) REFERENCES public.documentos(id);
ALTER TABLE ONLY public.documento_versiones ADD CONSTRAINT documento_versiones_revisado_por_fkey FOREIGN KEY (revisado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.documento_versiones ADD CONSTRAINT documento_versiones_subido_por_fkey FOREIGN KEY (subido_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.documentos ADD CONSTRAINT documentos_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.documentos ADD CONSTRAINT documentos_tipo_id_fkey FOREIGN KEY (tipo_id) REFERENCES public.tipos_documento(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_asignacion_id_fkey FOREIGN KEY (asignacion_id) REFERENCES public.matricula_planes(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_cargo_id_fkey FOREIGN KEY (cargo_id) REFERENCES public.cargos(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_configuracion_id_fkey FOREIGN KEY (configuracion_id) REFERENCES public.configuraciones_emision(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_lote_id_fkey FOREIGN KEY (lote_id) REFERENCES public.lotes_emision(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id);
ALTER TABLE ONLY public.emisiones ADD CONSTRAINT emisiones_procesado_por_fkey FOREIGN KEY (procesado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.entrenadores ADD CONSTRAINT entrenadores_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.envio_intentos ADD CONSTRAINT envio_intentos_envio_id_fkey FOREIGN KEY (envio_id) REFERENCES public.envios(id);
ALTER TABLE ONLY public.envio_intentos ADD CONSTRAINT envio_intentos_iniciado_por_fkey FOREIGN KEY (iniciado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.envios ADD CONSTRAINT envios_aviso_id_fkey FOREIGN KEY (aviso_id) REFERENCES public.avisos(id);
ALTER TABLE ONLY public.envios ADD CONSTRAINT envios_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.envios ADD CONSTRAINT envios_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.familia_alumnos ADD CONSTRAINT familia_alumnos_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.familia_alumnos ADD CONSTRAINT familia_alumnos_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.familia_miembros ADD CONSTRAINT familia_miembros_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.familia_miembros ADD CONSTRAINT familia_miembros_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.fotos_perfil ADD CONSTRAINT fotos_perfil_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.fotos_perfil ADD CONSTRAINT fotos_perfil_cerrada_por_fkey FOREIGN KEY (cerrada_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.fotos_perfil ADD CONSTRAINT fotos_perfil_subida_por_fkey FOREIGN KEY (subida_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.galeria_fotos ADD CONSTRAINT galeria_fotos_album_id_fkey FOREIGN KEY (album_id) REFERENCES public.albumes(id);
ALTER TABLE ONLY public.galeria_fotos ADD CONSTRAINT galeria_fotos_retirada_por_fkey FOREIGN KEY (retirada_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.galeria_fotos ADD CONSTRAINT galeria_fotos_subida_por_fkey FOREIGN KEY (subida_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.inventario_movimientos ADD CONSTRAINT inventario_movimientos_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.inventario_movimientos ADD CONSTRAINT inventario_movimientos_pedido_id_fkey FOREIGN KEY (pedido_id) REFERENCES public.pedidos(id);
ALTER TABLE ONLY public.inventario_movimientos ADD CONSTRAINT inventario_movimientos_variante_id_fkey FOREIGN KEY (variante_id) REFERENCES public.variantes(id);
ALTER TABLE ONLY public.invitaciones ADD CONSTRAINT invitaciones_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.invitaciones ADD CONSTRAINT invitaciones_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.invitaciones ADD CONSTRAINT invitaciones_usada_por_fkey FOREIGN KEY (usada_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.lotes_emision ADD CONSTRAINT lotes_emision_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.lotes_emision ADD CONSTRAINT lotes_emision_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id);
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_matricula_id_fkey FOREIGN KEY (matricula_id) REFERENCES public.matriculas(id);
ALTER TABLE ONLY public.matricula_planes ADD CONSTRAINT matricula_planes_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id);
ALTER TABLE ONLY public.matriculas ADD CONSTRAINT matriculas_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.matriculas ADD CONSTRAINT matriculas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_cuenta_id_fkey FOREIGN KEY (cuenta_id) REFERENCES public.cuentas_financieras(id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_reemplaza_id_fkey FOREIGN KEY (reemplaza_id) REFERENCES public.movimientos_financieros(id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_registrado_por_fkey FOREIGN KEY (registrado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.movimientos_financieros ADD CONSTRAINT movimientos_financieros_revierte_id_fkey FOREIGN KEY (revierte_id) REFERENCES public.movimientos_financieros(id);
ALTER TABLE ONLY public.operacion_cobro_aplicaciones ADD CONSTRAINT operacion_cobro_aplicaciones_aplicacion_id_fkey FOREIGN KEY (aplicacion_id) REFERENCES public.aplicaciones_pago(id);
ALTER TABLE ONLY public.operacion_cobro_aplicaciones ADD CONSTRAINT operacion_cobro_aplicaciones_operacion_id_fkey FOREIGN KEY (operacion_id) REFERENCES public.operaciones_cobro(id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_movimiento_id_fkey FOREIGN KEY (movimiento_id) REFERENCES public.movimientos_financieros(id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_pago_vinculado_id_fkey FOREIGN KEY (pago_vinculado_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.operaciones_cobro ADD CONSTRAINT operaciones_cobro_propuesta_id_fkey FOREIGN KEY (propuesta_id) REFERENCES public.propuestas_pago(id);
ALTER TABLE ONLY public.operaciones_saldo ADD CONSTRAINT operaciones_saldo_cargo_id_fkey FOREIGN KEY (cargo_id) REFERENCES public.cargos(id);
ALTER TABLE ONLY public.operaciones_saldo ADD CONSTRAINT operaciones_saldo_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.operaciones_saldo ADD CONSTRAINT operaciones_saldo_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_anulado_por_fkey FOREIGN KEY (anulado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pagos_confirmaciones ADD CONSTRAINT pagos_confirmaciones_confirmado_por_fkey FOREIGN KEY (confirmado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pagos_confirmaciones ADD CONSTRAINT pagos_confirmaciones_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_registrado_por_fkey FOREIGN KEY (registrado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_revisado_por_fkey FOREIGN KEY (revisado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pagos ADD CONSTRAINT pagos_vinculado_a_fkey FOREIGN KEY (vinculado_a) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.pedido_lineas ADD CONSTRAINT pedido_lineas_pedido_id_fkey FOREIGN KEY (pedido_id) REFERENCES public.pedidos(id);
ALTER TABLE ONLY public.pedido_lineas ADD CONSTRAINT pedido_lineas_variante_id_fkey FOREIGN KEY (variante_id) REFERENCES public.variantes(id);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_cancelado_por_fkey FOREIGN KEY (cancelado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_confirmado_por_fkey FOREIGN KEY (confirmado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_entregado_por_fkey FOREIGN KEY (entregado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.pedidos ADD CONSTRAINT pedidos_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.productos ADD CONSTRAINT productos_archivado_por_fkey FOREIGN KEY (archivado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.productos ADD CONSTRAINT productos_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.programador_emision ADD CONSTRAINT programador_emision_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.propuesta_lineas ADD CONSTRAINT propuesta_lineas_cargo_id_fkey FOREIGN KEY (cargo_id) REFERENCES public.cargos(id);
ALTER TABLE ONLY public.propuesta_lineas ADD CONSTRAINT propuesta_lineas_propuesta_id_fkey FOREIGN KEY (propuesta_id) REFERENCES public.propuestas_pago(id);
ALTER TABLE ONLY public.propuestas_pago ADD CONSTRAINT propuestas_pago_enviada_por_fkey FOREIGN KEY (enviada_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.propuestas_pago ADD CONSTRAINT propuestas_pago_pago_id_fkey FOREIGN KEY (pago_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.propuestas_pago ADD CONSTRAINT propuestas_pago_sustituye_pago_id_fkey FOREIGN KEY (sustituye_pago_id) REFERENCES public.pagos(id);
ALTER TABLE ONLY public.registro_cambios ADD CONSTRAINT registro_cambios_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.registro_cambios ADD CONSTRAINT registro_cambios_alumno_id_fkey FOREIGN KEY (alumno_id) REFERENCES public.alumnos(id);
ALTER TABLE ONLY public.reglas_cobro ADD CONSTRAINT reglas_cobro_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.series_actividad ADD CONSTRAINT series_actividad_ubicacion_id_fkey FOREIGN KEY (ubicacion_id) REFERENCES public.ubicaciones(id);
ALTER TABLE ONLY public.series_actividad ADD CONSTRAINT series_actividad_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.series_actividad ADD CONSTRAINT series_actividad_entrenador_id_fkey FOREIGN KEY (entrenador_id) REFERENCES public.entrenadores(id);
ALTER TABLE ONLY public.sesion_historial ADD CONSTRAINT sesion_historial_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.sesion_historial ADD CONSTRAINT sesion_historial_sesion_id_fkey FOREIGN KEY (sesion_id) REFERENCES public.sesiones(id);
ALTER TABLE ONLY public.sesiones ADD CONSTRAINT sesiones_ubicacion_id_fkey FOREIGN KEY (ubicacion_id) REFERENCES public.ubicaciones(id);
ALTER TABLE ONLY public.sesiones ADD CONSTRAINT sesiones_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.sesiones ADD CONSTRAINT sesiones_entrenador_id_fkey FOREIGN KEY (entrenador_id) REFERENCES public.entrenadores(id);
ALTER TABLE ONLY public.sesiones ADD CONSTRAINT sesiones_serie_id_fkey FOREIGN KEY (serie_id) REFERENCES public.series_actividad(id);
ALTER TABLE ONLY public.tarifas ADD CONSTRAINT tarifas_anulada_por_fkey FOREIGN KEY (anulada_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.tarifas ADD CONSTRAINT tarifas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.tarifas ADD CONSTRAINT tarifas_plan_id_fkey FOREIGN KEY (plan_id) REFERENCES public.planes(id);
ALTER TABLE ONLY public.tienda_configuracion ADD CONSTRAINT tienda_configuracion_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.variantes ADD CONSTRAINT variantes_producto_id_fkey FOREIGN KEY (producto_id) REFERENCES public.productos(id);
ALTER TABLE ONLY public.wa_auditoria ADD CONSTRAINT wa_auditoria_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_configuracion ADD CONSTRAINT wa_configuracion_actualizado_por_fkey FOREIGN KEY (actualizado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_consentimientos ADD CONSTRAINT wa_consentimientos_actor_fkey FOREIGN KEY (actor) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_consentimientos ADD CONSTRAINT wa_consentimientos_contacto_id_fkey FOREIGN KEY (contacto_id) REFERENCES public.wa_contactos(id);
ALTER TABLE ONLY public.wa_contactos ADD CONSTRAINT wa_contactos_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.wa_contactos ADD CONSTRAINT wa_contactos_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_desafios ADD CONSTRAINT wa_desafios_contacto_id_fkey FOREIGN KEY (contacto_id) REFERENCES public.wa_contactos(id);
ALTER TABLE ONLY public.wa_desafios ADD CONSTRAINT wa_desafios_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.wa_desafios ADD CONSTRAINT wa_desafios_user_id_fkey FOREIGN KEY (user_id) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_contacto_id_fkey FOREIGN KEY (contacto_id) REFERENCES public.wa_contactos(id);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_plantilla_id_fkey FOREIGN KEY (plantilla_id) REFERENCES public.wa_plantillas(id);
ALTER TABLE ONLY public.wa_envios ADD CONSTRAINT wa_envios_regla_id_fkey FOREIGN KEY (regla_id) REFERENCES public.wa_reglas(id);
ALTER TABLE ONLY public.wa_estados ADD CONSTRAINT wa_estados_envio_id_fkey FOREIGN KEY (envio_id) REFERENCES public.wa_envios(id);
ALTER TABLE ONLY public.wa_intentos ADD CONSTRAINT wa_intentos_envio_id_fkey FOREIGN KEY (envio_id) REFERENCES public.wa_envios(id);
ALTER TABLE ONLY public.wa_omisiones ADD CONSTRAINT wa_omisiones_contacto_id_fkey FOREIGN KEY (contacto_id) REFERENCES public.wa_contactos(id);
ALTER TABLE ONLY public.wa_omisiones ADD CONSTRAINT wa_omisiones_familia_id_fkey FOREIGN KEY (familia_id) REFERENCES public.familias(id);
ALTER TABLE ONLY public.wa_omisiones ADD CONSTRAINT wa_omisiones_regla_id_fkey FOREIGN KEY (regla_id) REFERENCES public.wa_reglas(id);
ALTER TABLE ONLY public.wa_plantillas ADD CONSTRAINT wa_plantillas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_plantillas ADD CONSTRAINT wa_plantillas_estado_cambiado_por_fkey FOREIGN KEY (estado_cambiado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_regla_versiones ADD CONSTRAINT wa_regla_versiones_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_regla_versiones ADD CONSTRAINT wa_regla_versiones_regla_id_fkey FOREIGN KEY (regla_id) REFERENCES public.wa_reglas(id);
ALTER TABLE ONLY public.wa_reglas ADD CONSTRAINT wa_reglas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);
ALTER TABLE ONLY public.wa_tarifas ADD CONSTRAINT wa_tarifas_creado_por_fkey FOREIGN KEY (creado_por) REFERENCES auth.users(id);

-- La separación entre áreas es una propiedad de los datos: un pago no puede aplicarse a un cargo de otra área.
alter table public.cargos add constraint cargos_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.pagos add constraint pagos_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.aplicaciones_pago add constraint aplicaciones_pago_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.movimientos_financieros add constraint movimientos_financieros_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.operaciones_saldo add constraint operaciones_saldo_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.operaciones_cobro add constraint operaciones_cobro_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.cuentas_financieras add constraint cuentas_financieras_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.planes add constraint planes_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.pedidos add constraint pedidos_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.lotes_emision add constraint lotes_emision_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.envios add constraint envios_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.vouchers add constraint vouchers_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.solicitudes_servicio add constraint solicitudes_servicio_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.devoluciones add constraint devoluciones_area_fkey foreign key (area_id) references public.areas_financieras (id);
alter table public.cargos add constraint cargos_id_area_key unique (id, area_id);
alter table public.pagos add constraint pagos_id_area_key unique (id, area_id);
alter table public.movimientos_financieros add constraint movimientos_financieros_id_area_key unique (id, area_id);
alter table public.cuentas_financieras add constraint cuentas_financieras_id_area_key unique (id, area_id);
alter table public.planes add constraint planes_id_area_key unique (id, area_id);
alter table public.pedidos add constraint pedidos_id_area_key unique (id, area_id);
alter table public.vouchers add constraint vouchers_id_area_key unique (id, area_id);
alter table public.solicitudes_servicio add constraint solicitudes_servicio_id_area_key unique (id, area_id);
alter table public.aplicaciones_pago add constraint aplicaciones_pago_pago_id_misma_area foreign key (pago_id, area_id) references public.pagos (id, area_id);
alter table public.aplicaciones_pago add constraint aplicaciones_pago_cargo_id_misma_area foreign key (cargo_id, area_id) references public.cargos (id, area_id);
alter table public.movimientos_financieros add constraint movimientos_financieros_cuenta_id_misma_area foreign key (cuenta_id, area_id) references public.cuentas_financieras (id, area_id);
alter table public.movimientos_financieros add constraint movimientos_financieros_pago_id_misma_area foreign key (pago_id, area_id) references public.pagos (id, area_id);
alter table public.movimientos_financieros add constraint movimientos_financieros_revierte_id_misma_area foreign key (revierte_id, area_id) references public.movimientos_financieros (id, area_id);
alter table public.movimientos_financieros add constraint movimientos_financieros_reemplaza_id_misma_area foreign key (reemplaza_id, area_id) references public.movimientos_financieros (id, area_id);
alter table public.operaciones_saldo add constraint operaciones_saldo_cargo_id_misma_area foreign key (cargo_id, area_id) references public.cargos (id, area_id);
alter table public.operaciones_cobro add constraint operaciones_cobro_pago_id_misma_area foreign key (pago_id, area_id) references public.pagos (id, area_id);
alter table public.operaciones_cobro add constraint operaciones_cobro_pago_vinculado_id_misma_area foreign key (pago_vinculado_id, area_id) references public.pagos (id, area_id);
alter table public.operaciones_cobro add constraint operaciones_cobro_movimiento_id_misma_area foreign key (movimiento_id, area_id) references public.movimientos_financieros (id, area_id);
alter table public.pagos add constraint pagos_vinculado_a_misma_area foreign key (vinculado_a, area_id) references public.pagos (id, area_id);
alter table public.cargos add constraint cargos_plan_id_misma_area foreign key (plan_id, area_id) references public.planes (id, area_id);
alter table public.cargos add constraint cargos_pedido_id_misma_area foreign key (pedido_id, area_id) references public.pedidos (id, area_id);
alter table public.cargos add constraint cargos_voucher_id_misma_area foreign key (voucher_id, area_id) references public.vouchers (id, area_id);
alter table public.cargos add constraint cargos_solicitud_id_misma_area foreign key (solicitud_id, area_id) references public.solicitudes_servicio (id, area_id);
alter table public.vouchers add constraint vouchers_cargo_id_misma_area foreign key (cargo_id, area_id) references public.cargos (id, area_id);
alter table public.solicitudes_servicio add constraint solicitudes_servicio_plan_id_misma_area foreign key (plan_id, area_id) references public.planes (id, area_id);
alter table public.solicitudes_servicio add constraint solicitudes_servicio_cargo_id_misma_area foreign key (cargo_id, area_id) references public.cargos (id, area_id);
alter table public.devoluciones add constraint devoluciones_pago_id_misma_area foreign key (pago_id, area_id) references public.pagos (id, area_id);
alter table public.devoluciones add constraint devoluciones_movimiento_id_misma_area foreign key (movimiento_id, area_id) references public.movimientos_financieros (id, area_id);
create unique index cargos_un_voucher_vigente on public.cargos (voucher_id) where voucher_id is not null and anulado_en is null;
create unique index cargos_una_solicitud_vigente on public.cargos (solicitud_id) where solicitud_id is not null and anulado_en is null;
create unique index presupuesto_uno_abierto on public.voucher_presupuestos (voucher_id) where estado in ('borrador', 'enviado');
create unique index presupuesto_uno_aprobado on public.voucher_presupuestos (voucher_id) where estado = 'aprobado';
create unique index variantes_sku_idx on public.variantes (sku) where sku is not null;
create unique index mecanicos_nombre_idx on public.mecanicos (lower(nombre));
create unique index matriculas_una_abierta on public.matriculas (alumno_id) where fecha_baja is null;
alter table public.alumnos add constraint alumnos_matricula_key unique (matricula);
alter table public.administrador_areas add foreign key (user_id) references public.administradores (user_id);
alter table public.entrenador_categorias add foreign key (entrenador_id) references public.entrenadores (id), add foreign key (categoria_id) references public.categorias (id);
alter table public.alumno_datos add foreign key (alumno_id) references public.alumnos (id);
alter table public.alumno_medico add foreign key (alumno_id) references public.alumnos (id);
alter table public.pausas_plan add foreign key (asignacion_id) references public.matricula_planes (id);
alter table public.productos add foreign key (categoria_id) references public.categorias_producto (id);
alter table public.bicicletas add foreign key (familia_id) references public.familias (id), add foreign key (alumno_id) references public.alumnos (id);
alter table public.vouchers add foreign key (familia_id) references public.familias (id), add foreign key (alumno_id) references public.alumnos (id), add foreign key (bicicleta_id) references public.bicicletas (id), add foreign key (plan_id) references public.planes (id);
alter table public.voucher_presupuesto_lineas add foreign key (variante_id) references public.variantes (id);
alter table public.inventario_movimientos add foreign key (voucher_id) references public.vouchers (id);
alter table public.solicitudes_servicio add foreign key (familia_id) references public.familias (id), add foreign key (alumno_id) references public.alumnos (id), add foreign key (asignacion_id) references public.matricula_planes (id);
create index cargos_area_abiertos_idx on public.cargos (area_id, vence_el) where anulado_en is null;
create index pagos_area_estado_idx on public.pagos (area_id, estado, registrado_en);
create index pagos_cuenta_area_idx on public.pagos (familia_id, area_id) where estado = 'validado';
create index movimientos_area_idx on public.movimientos_financieros (area_id, fecha desc);
create index devoluciones_pago_idx on public.devoluciones (pago_id);
create index vouchers_estado_idx on public.vouchers (area_id, estado);
create index vouchers_familia_idx on public.vouchers (familia_id);
create index vouchers_mecanico_idx on public.vouchers (mecanico_id);
create index voucher_eventos_idx on public.voucher_eventos (voucher_id, id);
create index voucher_fotos_idx on public.voucher_fotos (voucher_id);
create index presupuesto_lineas_idx on public.voucher_presupuesto_lineas (presupuesto_id, orden);
create index bicicletas_familia_idx on public.bicicletas (familia_id);
create index solicitudes_area_idx on public.solicitudes_servicio (area_id, estado, creado_en);
create index solicitudes_familia_idx on public.solicitudes_servicio (familia_id, creado_en desc);
create index sesiones_inicio_idx2 on public.sesiones (inicio, fin);
create index alumnos_categoria_idx2 on public.alumnos (categoria_id);
create index registro_area_idx on public.registro_cambios (area_id, creado_en desc);

CREATE VIEW public.pedidos_resumen WITH (security_invoker='true') AS
 SELECT p.id,
    p.numero,
    privado.numero_pedido(p.numero) AS numero_texto,
    p.familia_id,
    p.area_id,
    f.nombre AS familia,
    p.estado,
    p.reserva,
    p.reserva_vence_en,
    p.total_centavos,
    p.confirmado_en,
    p.entregado_en,
    p.cancelado_en,
    p.motivo_cancelacion,
    p.cancelado_por_vencimiento,
    c.id AS cargo_id,
    a.aplicado AS aplicado_centavos,
        CASE
            WHEN (c.anulado_en IS NULL) THEN (c.importe_centavos - a.aplicado)
            ELSE 0
        END AS pendiente_centavos,
        CASE
            WHEN (c.anulado_en IS NOT NULL) THEN 'anulado'::text
            WHEN (a.aplicado >= c.importe_centavos) THEN 'pagado'::text
            WHEN (a.aplicado > 0) THEN 'parcial'::text
            ELSE 'pendiente'::text
        END AS pago,
    ((p.estado = 'confirmado'::text) AND (p.reserva = 'reservada'::text) AND privado.reserva_vigente(p.id)) AS reserva_vigente,
        CASE
            WHEN ((p.estado = 'entregado'::text) AND (a.aplicado < c.importe_centavos)) THEN 'Se entregó y el pago ya no lo cubre: revisa el pago anulado.'::text
            WHEN ((p.estado = 'confirmado'::text) AND (privado.cubierto_en(c.id) IS NOT NULL) AND (a.aplicado < c.importe_centavos)) THEN 'El pago que lo cubría se anuló: confirma la transferencia antes de entregar.'::text
            WHEN ((p.estado = 'cancelado'::text) AND p.cancelado_por_vencimiento AND (EXISTS ( SELECT 1
               FROM public.pagos x
              WHERE ((x.familia_id = p.familia_id) AND (x.area_id = p.area_id) AND (x.estado = 'validado'::text) AND (x.revisado_en > p.cancelado_en) AND (x.revisado_en <= (p.cancelado_en + '7 days'::interval)) AND (( SELECT COALESCE(sum(y.importe_centavos), (0)::bigint) AS "coalesce"
                       FROM public.aplicaciones_pago y
                      WHERE (y.pago_id = x.id)) < x.importe_centavos))))) THEN 'Llegó una transferencia después de liberar la reserva: decide con la familia si se repone el pedido o queda como saldo a favor.'::text
            ELSE NULL::text
        END AS revision
   FROM (((public.pedidos p
     JOIN public.familias f ON ((f.id = p.familia_id)))
     JOIN public.cargos c ON (((c.pedido_id = p.id) AND (c.pedido_id IS NOT NULL))))
     CROSS JOIN LATERAL ( SELECT (COALESCE(sum(ap.importe_centavos), (0)::bigint))::integer AS aplicado
           FROM public.aplicaciones_pago ap
          WHERE (ap.cargo_id = c.id)) a);

CREATE VIEW public.resumen_lotes_emision AS
SELECT
    NULL::uuid AS id,
    NULL::text AS origen,
    NULL::date AS fecha_referencia,
    NULL::uuid AS plan_id,
    NULL::text AS plan,
    NULL::date AS periodo_desde,
    NULL::integer AS candidatos,
    NULL::uuid AS creado_por,
    NULL::timestamp with time zone AS creado_en,
    NULL::integer AS pendientes,
    NULL::integer AS emitidos,
    NULL::integer AS cubiertos,
    NULL::integer AS becas,
    NULL::integer AS omitidos,
    NULL::integer AS revisiones,
    NULL::integer AS fallidos,
    NULL::integer AS importe_centavos,
    NULL::integer AS aplicado_centavos,
    NULL::integer AS pendiente_centavos;

CREATE OR REPLACE VIEW public.resumen_lotes_emision WITH (security_invoker='true') AS
 SELECT l.id,
    l.origen,
    l.fecha_referencia,
    l.plan_id,
    p.nombre AS plan,
    l.periodo_desde,
    l.candidatos,
    l.creado_por,
    l.creado_en,
    (count(e.id) FILTER (WHERE (e.estado = 'pendiente'::text)))::integer AS pendientes,
    (count(e.id) FILTER (WHERE (e.estado = 'emitido'::text)))::integer AS emitidos,
    (count(e.id) FILTER (WHERE (e.estado = 'cubierto'::text)))::integer AS cubiertos,
    (count(e.id) FILTER (WHERE (e.estado = 'beca'::text)))::integer AS becas,
    (count(e.id) FILTER (WHERE (e.estado = 'omitido'::text)))::integer AS omitidos,
    (count(e.id) FILTER (WHERE (e.estado = 'revision'::text)))::integer AS revisiones,
    (count(e.id) FILTER (WHERE (e.estado = 'fallido'::text)))::integer AS fallidos,
    (COALESCE(sum(e.importe_centavos) FILTER (WHERE (e.estado = 'emitido'::text)), (0)::bigint))::integer AS importe_centavos,
    (COALESCE(sum(e.aplicado_centavos) FILTER (WHERE (e.estado = 'emitido'::text)), (0)::bigint))::integer AS aplicado_centavos,
    (COALESCE(sum(e.pendiente_centavos) FILTER (WHERE (e.estado = 'emitido'::text)), (0)::bigint))::integer AS pendiente_centavos
   FROM ((public.lotes_emision l
     LEFT JOIN public.planes p ON ((p.id = l.plan_id)))
     LEFT JOIN public.emisiones e ON ((e.lote_id = l.id)))
  GROUP BY l.id, p.nombre;

CREATE TRIGGER aplicaciones_pago_inmutables BEFORE DELETE OR UPDATE ON public.aplicaciones_pago FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER aplicaciones_pago_validado BEFORE INSERT ON public.aplicaciones_pago FOR EACH ROW EXECUTE FUNCTION privado.exigir_pago_validado_aplicacion();
CREATE TRIGGER aplicaciones_pedido_vigente BEFORE INSERT ON public.aplicaciones_pago FOR EACH ROW EXECUTE FUNCTION privado.exigir_pedido_vigente_aplicacion();
CREATE TRIGGER aviso_destinatarios_sin_borrado BEFORE DELETE ON public.aviso_destinatarios FOR EACH ROW EXECUTE FUNCTION privado.conservar_avisos();
CREATE TRIGGER avisos_publicados_fijos BEFORE UPDATE ON public.avisos FOR EACH ROW EXECUTE FUNCTION privado.fijar_aviso_publicado();
CREATE TRIGGER avisos_sin_borrado BEFORE DELETE ON public.avisos FOR EACH ROW EXECUTE FUNCTION privado.conservar_avisos();
CREATE TRIGGER cargos_sin_borrado BEFORE DELETE ON public.cargos FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER cargos_tienda_anulacion BEFORE UPDATE OF anulado_en ON public.cargos FOR EACH ROW EXECUTE FUNCTION privado.exigir_cancelacion_pedido();
CREATE TRIGGER cola_eventos_sin_cambios BEFORE DELETE OR UPDATE ON public.cola_eventos FOR EACH ROW EXECUTE FUNCTION privado.conservar_avisos();
CREATE TRIGGER configuraciones_emision_inmutables BEFORE DELETE OR UPDATE ON public.configuraciones_emision FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER cronograma_historial_sin_cambios BEFORE DELETE OR UPDATE ON public.cronograma_historial FOR EACH ROW EXECUTE FUNCTION privado.impedir_borrado();
CREATE TRIGGER cronogramas_sin_borrado BEFORE DELETE ON public.cronogramas FOR EACH ROW EXECUTE FUNCTION privado.impedir_borrado();
CREATE TRIGGER cuentas_financieras_sin_borrado BEFORE DELETE ON public.cuentas_financieras FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_caja();
CREATE TRIGGER envio_intentos_sin_borrado BEFORE DELETE ON public.envio_intentos FOR EACH ROW EXECUTE FUNCTION privado.conservar_avisos();
CREATE TRIGGER envios_sin_borrado BEFORE DELETE ON public.envios FOR EACH ROW EXECUTE FUNCTION privado.conservar_avisos();
CREATE TRIGGER movimientos_financieros_inmutables BEFORE DELETE OR UPDATE ON public.movimientos_financieros FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_caja();
CREATE CONSTRAINT TRIGGER movimientos_financieros_pago_unico AFTER INSERT ON public.movimientos_financieros DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN ((new.pago_id IS NOT NULL)) EXECUTE FUNCTION privado.comprobar_pago_en_caja();
CREATE TRIGGER movimientos_financieros_pago_validado BEFORE INSERT ON public.movimientos_financieros FOR EACH ROW EXECUTE FUNCTION privado.exigir_pago_validado_caja();
CREATE TRIGGER operacion_cobro_aplicaciones_inmutables BEFORE DELETE OR UPDATE ON public.operacion_cobro_aplicaciones FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE CONSTRAINT TRIGGER operaciones_cobro_coherentes AFTER INSERT ON public.operaciones_cobro DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION privado.comprobar_operacion_cobro();
CREATE TRIGGER operaciones_cobro_inmutables BEFORE DELETE OR UPDATE ON public.operaciones_cobro FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER operaciones_saldo_inmutables BEFORE DELETE OR UPDATE ON public.operaciones_saldo FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE CONSTRAINT TRIGGER pagos_cierre_propuesta AFTER UPDATE OF estado ON public.pagos DEFERRABLE INITIALLY DEFERRED FOR EACH ROW WHEN (((new.estado = 'validado'::text) AND (old.estado IS DISTINCT FROM 'validado'::text))) EXECUTE FUNCTION privado.exigir_cierre_propuesta();
CREATE TRIGGER pagos_confirmaciones_inmutables BEFORE DELETE OR UPDATE ON public.pagos_confirmaciones FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER pagos_sin_borrado BEFORE DELETE ON public.pagos FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER propuesta_lineas_inmutables BEFORE DELETE OR UPDATE ON public.propuesta_lineas FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE CONSTRAINT TRIGGER propuestas_pago_coherentes AFTER INSERT ON public.propuestas_pago DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION privado.comprobar_propuesta();
CREATE TRIGGER propuestas_pago_inmutables BEFORE DELETE OR UPDATE ON public.propuestas_pago FOR EACH ROW EXECUTE FUNCTION privado.impedir_cambio_movimiento();
CREATE TRIGGER sesion_historial_sin_cambios BEFORE DELETE OR UPDATE ON public.sesion_historial FOR EACH ROW EXECUTE FUNCTION privado.impedir_borrado();
CREATE TRIGGER sesiones_sin_borrado BEFORE DELETE ON public.sesiones FOR EACH ROW EXECUTE FUNCTION privado.impedir_borrado();
CREATE TRIGGER wa_auditoria_inmutable BEFORE DELETE OR UPDATE ON public.wa_auditoria FOR EACH ROW EXECUTE FUNCTION privado.wa_solo_agregar();
CREATE TRIGGER wa_consentimientos_inmutables BEFORE DELETE OR UPDATE ON public.wa_consentimientos FOR EACH ROW EXECUTE FUNCTION privado.wa_solo_agregar();
CREATE TRIGGER wa_regla_versiones_inmutables BEFORE DELETE OR UPDATE ON public.wa_regla_versiones FOR EACH ROW EXECUTE FUNCTION privado.wa_solo_agregar();

create trigger aplicaciones_pago_area before insert on public.aplicaciones_pago for each row execute function privado.completar_area();
create trigger movimientos_financieros_area before insert on public.movimientos_financieros for each row execute function privado.completar_area();
create trigger operaciones_saldo_area before insert on public.operaciones_saldo for each row execute function privado.completar_area();
create trigger operaciones_cobro_area before insert on public.operaciones_cobro for each row execute function privado.completar_area();
create trigger registro_area before insert on public.registro_cambios for each row execute function privado.area_del_registro();
create trigger devoluciones_sin_borrado before delete on public.devoluciones for each row execute function privado.impedir_cambio_movimiento();
create trigger vouchers_sin_borrado before delete on public.vouchers for each row execute function privado.impedir_borrado();
create trigger voucher_eventos_inmutables before update or delete on public.voucher_eventos for each row execute function privado.impedir_borrado();

# Especificación y contrato de la base

## Quién ve qué
| Rol | Espacio | Alcance |
| --- | --- | --- |
| Administración general | `/admin/general` + áreas que se le otorguen | Personal, permisos, áreas, auditoría. El dinero de un área solo si tiene fila en `administrador_areas`. |
| Tata (área `equipo`, módulo `academia`) | `/admin` | Alumnos, cuentas, categorías, calendario, documentos, avisos, galería, planes, cobros, caja y reportes del equipo |
| Ursu (área `comercial`, módulos `tienda` y `taller`) | `/admin` | Clientes, taller, vouchers, pedidos, inventario, servicios, cobros, caja y reportes comerciales |
| Rider o familia | `/portal` | Lo suyo, con las dos cuentas separadas |
| Entrenador | `/entrenador` | Calendario, plan de sesión y alumnos de sus categorías (contacto de emergencia y si hay alertas médicas, sin expediente) |
| Mecánico | `/mecanico` | Solo vouchers asignados. Cotiza si `puede_cotizar` |

Una **cuenta** (`familias`) es quien paga: una familia con menores, un adulto solo o un cliente sin alumnos. En la interfaz se dice «cuenta», no «familia», salvo que se hable de una familia.

## Funciones que cambiaron respecto a Leones
- Parámetro nuevo final `p_area uuid default null` en: `admin_cobrar`, `admin_aplicar_credito`, `admin_registrar_pago` (interna), `admin_crear_cuenta_financiera`, `admin_crear_lote_emision`, `admin_vista_emision`, `admin_vista_cobro`, `admin_preparar_recordatorios`, `admin_vista_previa_recordatorios` (si es nulo y la cuenta gestiona dos áreas, falla) y en las lecturas `admin_cobros`, `admin_historial_pagos`, `admin_historial_movimientos`, `admin_pagos_por_registrar`, `admin_posibles_duplicados`, `admin_cuenta_familia`, `admin_reporte_financiero`, `saldo_cargos`, `saldos_familias`, `saldos_cuentas`, `historial_cargos`, `historial_pagos_cuenta` (nulo = todas las que puede consultar).
- `admin_cuenta_familia` devuelve además `areas: [{area_id, nombre, credito_centavos, pendiente_centavos}]`.
- `admin_guardar_plan(p_id, p_nombre, p_tipo, p_periodicidad, p_area, p_descripcion, p_solicitable, p_modo)`; modo `directo | aprobacion | voucher`. `planes` tiene `area_id, descripcion, solicitable, modo_solicitud`.
- `familia_destinos_pago(p_familia, p_area)`: con área, un objeto con `area {id, clave, nombre, responsable, instrucciones_pago}`; sin área, un arreglo con uno por área.
- `familia_enviar_comprobante(..., p_clave, p_area)`: `p_area` obligatorio en anticipos y ayuda; mezclar cargos de dos áreas falla.
- `cuentas_por_area(p_familia)`: resumen del portal `[{area_id, clave, nombre, responsable, pendiente_centavos, vencido_centavos, a_favor_centavos, en_revision_centavos, cargos, proximo_vencimiento}]`.
- `familia_planes()` devuelve también `area_id, tipo, en_pausa_hasta`.
- Cargos: `origen` = `academia | tienda | taller | servicio | manual`, con `voucher_id`, `solicitud_id`. Todos menos `academia` llevan `familia_id`.
- Pagos: `medio` admite `nota_credito` (no mueve dinero). Nuevas: `admin_nota_credito(p_cargo, p_importe_centavos, p_motivo, p_clave)`, `admin_devolver_saldo(p_pago, p_importe_centavos, p_cuenta, p_fecha, p_motivo, p_clave)`, `admin_anular_devolucion(p_devolucion, p_motivo, p_clave)`, `admin_cargo_manual(p_familia, p_area, p_concepto, p_importe_centavos, p_vence, p_motivo, p_clave)`. Tabla `devoluciones`.
- Reporte: `areas`, y en `totales` `devoluciones` y `notas_credito`. Cuadre: pagos validados = en caja + sin registrar + notas de crédito; saldo a favor = validado − aplicado − devuelto.

## Alumnos, categorías y personal
- `alumnos`: `matricula` (`HOPE-0001`, automática), `estado` `activo | suspendido | baja`. Sin `grupo` ni `categoria` en texto: usa `categoria_id`. `admin_crear_alumno(p_nombres, p_apellidos, p_categoria, p_familia)` abre la matrícula.
- `admin_cambiar_estado_alumno(p_alumno, p_estado, p_motivo)`, `admin_guardar_datos_alumno(p_alumno, p_datos)` y `familia_guardar_datos_alumno` con claves `fecha_nacimiento, telefono, emergencia_nombre, emergencia_telefono, emergencia_parentesco, tipo_sangre, alergias, condiciones, medicamentos, seguro` (guarda el conjunto completo). Tablas `alumno_datos`, `alumno_medico`.
- `admin_pausar_plan(p_asignacion, p_desde, p_hasta, p_motivo)`, `admin_anular_pausa_plan(p_pausa)`, tabla `pausas_plan`.
- `admin_guardar_categoria(p_id, p_nombre, p_orden, p_descripcion)`. `admin_categorias_entrenador(p_entrenador, p_categorias uuid[])`, tabla `entrenador_categorias`. `entrenador_alumnos()`.
- `familia_ficha_alumno(p_alumno)` → `categoria, matricula, estado, planes`.
- `invitar_personal(p_email, p_personal)` con `{rol: administrador|entrenador|mecanico, nombre, general?, areas?: [{area_id, nivel}], ficha_id?}` → `{invitacion_id, token, caduca_en}`. `general_personal()`, `general_guardar_administrador(p_usuario, p_nombre, p_general, p_areas, p_activo)`, `general_guardar_area(p_area, p_nombre, p_responsable, p_instrucciones, p_bloquea)`.
- Audiencias de avisos: `academia | categoria | familia`. De álbumes: `academia | categoria | familias`, columna `audiencia_categoria_id`, parámetro `p_categoria`.

## Calendario (informativo)
- Tipos: `entrenamiento | rodada | carrera | competencia | campamento | evento`. Todo menos entrenamiento exige título. Duración de 15 min a 14 días.
- `sesiones`: `categoria_ids uuid[]` (vacío = todo el equipo), `ubicacion_id` y `entrenador_id` opcionales, `punto_encuentro`, `descripcion`. Sin choques de cancha.
- `admin_programar_actividad(p_id, p_tipo, p_categorias, p_titulo, p_fecha, p_hora, p_duracion, p_ubicacion, p_entrenador, p_hasta, p_dias, p_punto, p_descripcion)`; `admin_modificar_sesion(p_sesion, p_version, p_alcance, p_fecha, p_hora, p_duracion, p_ubicacion, p_entrenador, p_titulo, p_motivo, p_punto, p_descripcion, p_categorias)`; `admin_crear_ubicacion(p_id, p_nombre, p_enlace)`, `admin_archivar_ubicacion(p_ubicacion, p_archivar)`.
- `calendario_visible(p_desde, p_hasta)` → `id, serie_id, tipo, titulo, inicio, fin, estado, motivo_cancelacion, excepcion, version, cambiada, categoria_ids, categorias text[], ubicacion_id, ubicacion, enlace, punto_encuentro, descripcion, entrenador_id, entrenador, alumnos text[]` (máx. 62 días).

## Servicios
`catalogo_servicios()`, `familia_solicitar_servicio(p_familia, p_alumno, p_plan, p_cantidad, p_fecha, p_nota, p_clave)`, `familia_cancelar_solicitud(p_solicitud)`, `admin_resolver_solicitud(p_solicitud, p_aprobar, p_motivo, p_desde)`. Tabla `solicitudes_servicio` (`solicitada | aprobada | rechazada | cancelada | atendida`). Único → cargo; recurrente → plan del alumno; modo voucher → abre un voucher.

## Taller
`solicitado → en_revision → cotizado → aprobado → en_proceso → listo → entregado`, o `cancelado`. Un cambio de presupuesto durante el trabajo requiere otra autorización.
- `guardar_bicicleta(p_id, p_familia, p_alumno, p_datos{marca, modelo, tipo, anio, talla, rodada, color, serie, notas})`, `archivar_bicicleta(p_id, p_archivar)`. Tipos `xc trail enduro dh dirt electrica infantil otra`.
- `familia_solicitar_voucher(p_familia, p_alumno, p_bicicleta, p_titulo, p_descripcion, p_fecha, p_clave)`, `admin_crear_voucher(p_familia, p_alumno, p_bicicleta, p_tipo, p_titulo, p_descripcion, p_fecha, p_clave)`.
- `vouchers_visibles(p_grupo activos|sin_abrir|revision|trabajo|listos|historial|todos, p_texto, p_mecanico, p_familia, p_limite, p_desplazamiento)` → `{total, por_estado, filas[]}`; `voucher_detalle(p_voucher)` → todo lo que ese rol puede ver, con `acceso admin|mecanico|familia`, `puede_cotizar`, `dinero`, `presupuestos[].lineas[]`, `eventos[]`, `fotos[]`; nulo si no hay acceso.
- `admin_asignar_mecanico(p_voucher, p_version, p_mecanico, p_prometido)`, `taller_cambiar_estado(p_voucher, p_version, p_estado, p_mensaje)`, `taller_registrar_avance(p_voucher, p_mensaje, p_visible)`, `taller_guardar_presupuesto(p_voucher, p_version, p_diagnostico, p_lineas[{tipo mano_obra|refaccion, descripcion, variante_id?, cantidad, precio_centavos}], p_nota, p_enviar, p_clave)`, `taller_refacciones(p_texto)`.
- `familia_responder_presupuesto(p_presupuesto, p_aprobar, p_motivo, p_clave)`, `admin_responder_presupuesto(p_presupuesto, p_aprobar, p_constancia, p_clave)`, `admin_cancelar_voucher(p_voucher, p_motivo, p_clave)`, `familia_cancelar_voucher(...)`, `admin_entregar_voucher(p_voucher, p_version, p_recibe, p_motivo_adeudo)`.
- Fotos: JPEG en el cubo privado `taller`, ruta `<voucher>/<uuid>.jpg`; `servicio_registrar_foto_voucher(p_usuario, p_voucher, p_ruta, p_momento solicitud|recepcion|diagnostico|trabajo|entrega, p_ancho, p_alto)` con la clave del servidor; `voucher_ruta_foto(p_foto)` con la sesión.
- `admin_crear_mecanico(p_id, p_nombre, p_puede_cotizar)`, `admin_archivar_mecanico(p_mecanico, p_archivar)`.

## Tienda
`productos`: `marca, categoria_id` → `categorias_producto`. `variantes`: `sku` único, `minimo`. `admin_guardar_producto(p_id, p_nombre, p_descripcion, p_marca, p_categoria)`, `admin_guardar_variante(p_id, p_producto, p_nombre, p_precio_centavos, p_existencias, p_sku)`. Con adeudo vencido del área no se confirma un pedido ni se piden servicios (`areas_financieras.bloquea_vencidos`).

## Tableros
`tablero_equipo()` y `tablero_comercial()`: por cobrar, vencido, por revisar, cobrado del mes, meses[], comprobantes[] y lo propio de cada operación.

## Accesos y clientes externos
- `admin_accesos()`: una fila por cuenta activa con su estado (`con_acceso | invitada | caducada | sin_invitar | sin_correo`).
- `admin_crear_enlace_contrasena(p_usuario)` → `{token, email, caduca_en}`; `consultar_enlace_contrasena(p_token)`; `usar_enlace_contrasena(p_token, p_password)` cierra las sesiones abiertas. `admin_cambiar_acceso_contacto(p_familia, p_usuario, p_activo)`.
- `admin_guardar_contacto_cuenta(p_familia, p_correo, p_telefono, p_externa)`. Una cuenta con alumnos no puede ser externa.

## Correos
- Cola e historial en `correos` (`en_cola | enviando | enviado | fallido | cancelado`). Nadie lee la tabla directamente.
- Con sesión: `admin_correos()`, `admin_enviar_invitacion(p_clave, p_familia, p_email)`, `enviar_invitacion_personal(p_clave, p_email, p_personal)`, `admin_enviar_contrasena(p_clave, p_usuario)`, `admin_invitar_todos(p_clave, p_recordar)`, `admin_reintentar_correo(p_correo)`, `general_enviar_prueba(p_clave)`.
- Solo servidor: `servicio_solicitar_correo(p_email, p_origen)`, `servicio_tomar_correo(p_transporte, p_dia, p_mes)`, `servicio_confirmar_correo(p_correo, p_resultado, p_motivo)`.
- «Por invitar»: tiene correo y nunca tuvo enlace. «Por recordar»: su último enlace tiene 48 horas o más y no ha entrado. Los correos del personal solo los ve la administración general.
- Los envíos a todos dejan libres 20 correos del tope diario para contraseñas.

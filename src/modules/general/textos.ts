// Registro de cambios en lenguaje claro.

export const textoEntidad: Record<string, string> = {
  administrador: "Administración",
  album: "Álbum",
  alumno: "Rider",
  aplicacion_pago: "Aplicación de pago",
  area: "Área",
  beneficio: "Beneficio",
  cargo: "Cargo",
  categoria: "Categoría",
  cuenta_financiera: "Cuenta de dinero",
  documento: "Documento",
  emision: "Cobro automático",
  entrenador: "Entrenador",
  familia: "Cuenta",
  familia_alumno: "Vínculo con rider",
  foto: "Foto",
  invitacion: "Invitación",
  lote_emision: "Lote de cobros",
  matricula_plan: "Plan de rider",
  mecanico: "Mecánico",
  movimiento_financiero: "Movimiento de dinero",
  operacion_cobro: "Cobro",
  pago: "Pago",
  pedido: "Pedido",
  plan: "Plan o servicio",
  producto: "Producto",
  programador_emision: "Programación de cobros",
  regla_cobro: "Regla de cobro",
  serie_actividad: "Serie de actividades",
  solicitud: "Solicitud de servicio",
  tarifa: "Tarifa",
  tienda: "Configuración de tienda",
  ubicacion: "Ubicación",
  variante: "Variante",
  voucher: "Voucher de taller",
};

const textoAccion: Record<string, string> = {
  aceptar_invitacion: "Aceptó su invitación",
  actualizar_datos: "Actualizó datos",
  ampliar_lote: "Amplió el lote",
  anular_beneficio: "Anuló un beneficio",
  anular_devolucion: "Anuló una devolución",
  anular_pago: "Anuló un pago",
  anular_plan: "Anuló un plan",
  aprobar_solicitud: "Aprobó la solicitud",
  archivar: "Archivó",
  archivar_album: "Archivó el álbum",
  archivar_cuenta: "Archivó la cuenta de dinero",
  archivar_entrenador: "Archivó al entrenador",
  archivar_producto: "Archivó el producto",
  archivar_ubicacion: "Archivó la ubicación",
  archivar_variante: "Archivó la variante",
  asignar_categorias: "Asignó categorías",
  asignar_mecanico: "Asignó mecánico",
  asignar_plan: "Asignó un plan",
  cambiar_estado: "Cambió el estado",
  cambiar_imagen: "Cambió la imagen",
  cambiar_permisos: "Cambió permisos",
  cancelar_invitacion: "Canceló la invitación",
  cancelar_pedido: "Canceló el pedido",
  cancelar_voucher: "Canceló el voucher",
  configurar_area: "Configuró el área",
  configurar_reserva: "Cambió los días de reserva",
  confirmar_pedido: "Confirmó un pedido",
  corregir: "Corrigió",
  corregir_aplicacion: "Corrigió una aplicación de pago",
  corregir_familia: "Corrigió la cuenta",
  crear: "Creó",
  crear_album: "Creó un álbum",
  crear_cuenta: "Creó una cuenta de dinero",
  crear_entrenador: "Creó un entrenador",
  crear_familia: "Creó una cuenta",
  crear_lote: "Creó un lote de cobros",
  crear_producto: "Creó un producto",
  crear_ubicacion: "Creó una ubicación",
  crear_variante: "Creó una variante",
  crear_voucher: "Abrió un voucher",
  desvincular_familia: "Desvinculó de la cuenta",
  devolver_saldo: "Devolvió saldo",
  editar_album: "Editó el álbum",
  editar_producto: "Editó el producto",
  editar_variante: "Editó la variante",
  emitir_cargo: "Emitió un cargo",
  entregar_pedido: "Entregó el pedido",
  entregar_voucher: "Entregó el voucher",
  enviar_comprobante: "Envió un comprobante",
  finalizar_beneficio: "Finalizó un beneficio",
  finalizar_plan: "Finalizó un plan",
  guardar_mecanico: "Guardó un mecánico",
  invitar: "Invitó",
  invitar_personal: "Invitó a una persona del equipo",
  nota_credito: "Aplicó una nota de crédito",
  observar_pago: "Observó un comprobante",
  pausar_plan: "Pausó un plan",
  quitar_pausa: "Quitó una pausa",
  rechazar_solicitud: "Rechazó la solicitud",
  registrar_movimiento: "Registró un movimiento",
  restaurar: "Restauró",
  solicitar_servicio: "Solicitó un servicio",
  subir_foto: "Subió una foto",
  vencer_reserva: "Venció la reserva de un pedido",
};

export const accionClara = (accion: string) => textoAccion[accion] ?? capitalizar(accion.replaceAll("_", " "));
export const entidadClara = (entidad: string) => textoEntidad[entidad] ?? capitalizar(entidad.replaceAll("_", " "));

function capitalizar(t: string) {
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Solo datos que una persona reconoce; los identificadores no se muestran.
export function resumenDetalle(detalle: Record<string, unknown>): string {
  const campos: [string, string][] = [
    ["nombre", "Nombre"],
    ["email", "Correo"],
    ["rol", "Rol"],
    ["motivo", "Motivo"],
    ["concepto", "Concepto"],
    ["numero", "Número"],
  ];
  return campos
    .flatMap(([clave, etiqueta]) => {
      const v = detalle?.[clave];
      return typeof v === "string" || typeof v === "number" ? [`${etiqueta}: ${v}`] : [];
    })
    .join(" · ");
}

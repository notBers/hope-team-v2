import type { Grupo } from "../../shared/navegacion";
import type { Area } from "./tipos";

export type Pendientes = { comprobantes?: number; documentos?: number; vouchers?: number; pedidos?: number; solicitudes?: number };

// El menú sigue al área activa: Tata ve la operación deportiva, Ursu la comercial.
// Los permisos los decide la base; esto solo evita ofrecer lo que no sirve.
export function gruposAdministracion(area: Area | null, general: boolean, p: Pendientes = {}, whatsapp = false): Grupo[] {
  const grupos: Grupo[] = [];
  const academia = area?.modulos.includes("academia");
  const tienda = area?.modulos.includes("tienda");
  const taller = area?.modulos.includes("taller");
  if (area) grupos.push({ enlaces: [{ href: "/admin", texto: "Resumen", icono: "tablero", exacto: true }] });
  if (academia)
    grupos.push({
      titulo: "Equipo",
      enlaces: [
        { href: "/admin/alumnos", texto: "Alumnos", icono: "alumnos" },
        { href: "/admin/familias", texto: "Cuentas", icono: "usuario" },
        { href: "/admin/accesos", texto: "Accesos", icono: "personal" },
        { href: "/admin/organizacion", texto: "Categorías y staff", icono: "capas" },
        { href: "/admin/calendario", texto: "Calendario", icono: "calendario" },
        { href: "/admin/documentos", texto: "Documentos", icono: "documento", cuenta: p.documentos },
      ],
    });
  if (taller || tienda)
    grupos.push({
      titulo: "Operación",
      enlaces: [
        ...(taller ? [{ href: "/admin/taller", texto: "Taller", icono: "llave", cuenta: p.vouchers } as const] : []),
        ...(tienda
          ? ([
              { href: "/admin/tienda/pedidos", texto: "Pedidos", icono: "bolsa", cuenta: p.pedidos },
              { href: "/admin/tienda", texto: "Productos e inventario", icono: "paquete" },
            ] as const)
          : []),
        { href: "/admin/familias", texto: "Clientes", icono: "usuario" },
        { href: "/admin/accesos", texto: "Accesos", icono: "personal" },
      ],
    });
  if (area)
    grupos.push({
      titulo: "Dinero",
      enlaces: [
        { href: "/admin/pagos", texto: "Cobros", icono: "tarjeta", cuenta: p.comprobantes },
        { href: "/admin/planes", texto: academia ? "Planes y servicios" : "Servicios", icono: "lista" },
        { href: "/admin/servicios", texto: "Solicitudes", icono: "servicio", cuenta: p.solicitudes },
        ...(academia ? [{ href: "/admin/emision", texto: "Cobro automático", icono: "repetir" } as const] : []),
        { href: "/admin/caja-bancos", texto: "Caja y bancos", icono: "billetera" },
        { href: "/admin/reportes", texto: "Reportes", icono: "grafico" },
      ],
    });
  if (academia)
    grupos.push({
      titulo: "Comunicación",
      enlaces: [
        { href: "/admin/avisos", texto: "Avisos", icono: "campana" },
        { href: "/admin/galeria", texto: "Galería", icono: "imagen" },
        ...(whatsapp ? [{ href: "/admin/whatsapp", texto: "WhatsApp", icono: "mensaje" } as const] : []),
      ],
    });
  if (general)
    grupos.push({
      titulo: "General",
      enlaces: [
        { href: "/admin/general", texto: "Consolidado", icono: "montana", exacto: true },
        { href: "/admin/general/personal", texto: "Personal y permisos", icono: "personal" },
        { href: "/admin/general/areas", texto: "Áreas", icono: "engrane" },
        { href: "/admin/general/correo", texto: "Correo", icono: "mensaje" },
        { href: "/admin/general/auditoria", texto: "Auditoría", icono: "historial" },
      ],
    });
  return grupos;
}

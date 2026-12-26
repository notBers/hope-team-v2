import type { Grupo } from "../../../shared/navegacion";

// Catorce destinos agrupados según D020.
export const gruposAdministracion: Grupo[] = [
  {
    titulo: "Academia",
    enlaces: [
      { href: "/admin/alumnos", texto: "Alumnos", icono: "alumnos" },
      { href: "/admin/familias", texto: "Familias", icono: "casa" },
      { href: "/admin/organizacion", texto: "Categorías y grupos", icono: "capas" },
      { href: "/admin/documentos", texto: "Documentos", icono: "documento" },
      { href: "/admin/calendario", texto: "Calendario", icono: "calendario" },
    ],
  },
  {
    titulo: "Comunicación",
    enlaces: [
      { href: "/admin/avisos", texto: "Avisos", icono: "campana" },
      { href: "/admin/whatsapp", texto: "WhatsApp", icono: "mensaje" },
      { href: "/admin/galeria", texto: "Galería", icono: "imagen" },
    ],
  },
  {
    titulo: "Finanzas",
    enlaces: [
      { href: "/admin/planes", texto: "Planes", icono: "lista" },
      { href: "/admin/emision", texto: "Emisión", icono: "repetir" },
      { href: "/admin/pagos", texto: "Pagos", icono: "tarjeta" },
      { href: "/admin/caja-bancos", texto: "Caja y bancos", icono: "billetera" },
      { href: "/admin/tienda", texto: "Tienda", icono: "bolsa" },
      { href: "/admin/reportes", texto: "Reportes", icono: "grafico" },
    ],
  },
];

import Link from "next/link";

// Pestañas de Pagos, iguales en la lista de cargos y en las bandejas.
const pestanas = [
  { clave: "en_revision", texto: "Por revisar", href: "/admin/pagos" },
  { clave: "cobros", texto: "Por cobrar", href: "/admin/pagos/cobros" },
  { clave: "validado", texto: "Pagos validados", href: "/admin/pagos?estado=validado" },
  { clave: "observado", texto: "Corrección pedida", href: "/admin/pagos?estado=observado" },
  { clave: "vinculado", texto: "Vinculados", href: "/admin/pagos?estado=vinculado" },
  { clave: "anulado", texto: "Anulados", href: "/admin/pagos?estado=anulado" },
  { clave: "repetidos", texto: "Posibles repetidos", href: "/admin/pagos?estado=repetidos" },
] as const;

export type PestanaPagos = (typeof pestanas)[number]["clave"];

export function PestanasPagos({ actual, repetidos = 0 }: { actual: PestanaPagos; repetidos?: number }) {
  return (
    <nav className="admin-tabs" aria-label="Secciones de pagos">
      {pestanas.map((p) => (
        <Link key={p.clave} href={p.href} aria-current={p.clave === actual ? "page" : undefined}>
          {p.texto}
          {p.clave === "repetidos" && repetidos > 0 ? ` (${repetidos})` : ""}
        </Link>
      ))}
    </nav>
  );
}

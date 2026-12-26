import Link from "next/link";

// Pestañas de Pagos fuera de la página de bandejas (Cobros). La página de
// bandejas pinta las suyas con sus filtros; el orden y los textos son los mismos.
const pestanas = [
  { clave: "en_revision", texto: "Por revisar", href: "/admin/pagos" },
  { clave: "cobros", texto: "Cobros", href: "/admin/pagos/cobros" },
  { clave: "validado", texto: "Validados", href: "/admin/pagos?estado=validado" },
  { clave: "observado", texto: "Corrección pedida", href: "/admin/pagos?estado=observado" },
  { clave: "vinculado", texto: "Vinculados", href: "/admin/pagos?estado=vinculado" },
  { clave: "anulado", texto: "Anulados", href: "/admin/pagos?estado=anulado" },
  { clave: "repetidos", texto: "Posibles repetidos", href: "/admin/pagos?estado=repetidos" },
] as const;

export function PestanasPagos({ actual }: { actual: (typeof pestanas)[number]["clave"] }) {
  return (
    <nav className="admin-tabs" aria-label="Estado de los pagos">
      {pestanas.map((p) => (
        <Link key={p.clave} href={p.href} aria-current={p.clave === actual ? "page" : undefined}>
          {p.texto}
        </Link>
      ))}
    </nav>
  );
}

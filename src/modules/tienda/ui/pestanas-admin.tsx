import Link from "next/link";

const pestanas = [
  { href: "/admin/tienda", texto: "Productos" },
  { href: "/admin/tienda/inventario", texto: "Inventario" },
  { href: "/admin/tienda/pedidos", texto: "Pedidos" },
] as const;

export function PestanasTienda({ actual }: { actual: (typeof pestanas)[number]["href"] }) {
  return (
    <nav className="admin-tabs" aria-label="Secciones de la tienda">
      {pestanas.map((p) => (
        <Link key={p.href} href={p.href} aria-current={p.href === actual ? "page" : undefined}>
          {p.texto}
        </Link>
      ))}
    </nav>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { leerCatalogo } from "../../../../modules/tienda/lectura-catalogo";
import { VistaCarrito } from "../../../../modules/tienda/ui/vista-carrito";

export const metadata: Metadata = { title: "Carrito" };

export default async function CarritoPage() {
  const { supabase, user } = await exigirSesionFamiliar("/portal/tienda/carrito");
  const { catalogo } = await leerCatalogo(supabase);
  return (
    <main className="shell admin-page tnd">
      <Link className="back-link" href="/portal/tienda">
        Seguir viendo
      </Link>
      <h1>Carrito</h1>
      <VistaCarrito cuenta={user.id} catalogo={catalogo} />
    </main>
  );
}

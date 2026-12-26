import Link from "next/link";
import { Marca } from "../shared/marca";
import { Topografia } from "../shared/topografia";

export default function PaginaNoDisponible() {
  return (
    <main className="fuera-ruta">
      <Topografia />
      <Marca />
      <h1>Por aquí no hay sendero</h1>
      <p>La página no existe o tu cuenta no tiene acceso.</p>
      <Link className="primary-action admin-button" href="/">
        Volver al inicio
      </Link>
    </main>
  );
}

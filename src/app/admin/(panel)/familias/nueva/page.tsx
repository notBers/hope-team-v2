import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { crearFamilia } from "../../../../../modules/academia/admin/acciones";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { maximoTexto } from "../../../../../modules/academia/admin/validacion";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Nueva familia | Administración Leones FC" };

export default async function NuevaFamiliaPage() {
  await exigirAdministrador("/admin/familias/nueva");

  return (
    <main className="shell admin-page">
      <Link className="back-link" href="/admin/familias">Volver a familias</Link>
      <h1>Nueva familia</h1>
      <section className="admin-card admin-block" aria-label="Datos de la familia">
        <FormularioAccion accion={crearFamilia} boton="Crear familia" enviando="Creando…" etiqueta="Crear familia">
          <input type="hidden" name="id" value={randomUUID()} />
          <div className="field">
            <label htmlFor="familia-nueva-nombre">Nombre de la familia</label>
            <input id="familia-nueva-nombre" name="nombre" required maxLength={maximoTexto} />
          </div>
        </FormularioAccion>
      </section>
    </main>
  );
}

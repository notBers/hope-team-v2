import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { crearFamilia } from "../../../../../modules/academia/admin/acciones";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { maximoTexto } from "../../../../../modules/academia/admin/validacion";
import { exigirArea } from "../../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Nueva cuenta" };

export default async function NuevaCuentaPage() {
  const { puedeGestionar } = await exigirArea("/admin/familias/nueva");
  if (!puedeGestionar) notFound();

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/familias">
        Volver a la lista
      </Link>
      <h1>Nueva cuenta</h1>
      <p className="admin-lead">De una persona adulta o de una familia. Después podrás invitar a quien la usará.</p>
      <FormularioAccion accion={crearFamilia} boton="Crear cuenta" enviando="Creando…" etiqueta="Crear cuenta">
        <input type="hidden" name="id" value={randomUUID()} />
        <div className="field">
          <label htmlFor="cuenta-nueva-nombre">Nombre de la cuenta</label>
          <input id="cuenta-nueva-nombre" name="nombre" required maxLength={maximoTexto} />
        </div>
      </FormularioAccion>
    </main>
  );
}

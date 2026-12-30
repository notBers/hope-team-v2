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
  const { area, puedeGestionar } = await exigirArea("/admin/familias/nueva");
  if (!puedeGestionar) notFound();

  // Ursu recibe sobre todo a gente de fuera: la casilla llega marcada en su área.
  const comercial = !area.modulos.includes("academia");

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/familias">
        Volver a la lista
      </Link>
      <h1>{comercial ? "Nuevo cliente" : "Nueva cuenta"}</h1>
      <FormularioAccion accion={crearFamilia} boton="Crear cuenta" enviando="Creando…" etiqueta="Crear cuenta">
        <input type="hidden" name="id" value={randomUUID()} />
        <div className="field">
          <label htmlFor="cuenta-nueva-nombre">Nombre de la cuenta</label>
          <input id="cuenta-nueva-nombre" name="nombre" required maxLength={maximoTexto} />
        </div>
        <div className="field-pair">
          <div className="field">
            <label htmlFor="cuenta-correo">Correo</label>
            <input id="cuenta-correo" name="correo" type="email" autoComplete="off" />
          </div>
          <div className="field">
            <label htmlFor="cuenta-telefono">Teléfono</label>
            <input id="cuenta-telefono" name="telefono" type="tel" autoComplete="off" />
          </div>
        </div>
        <label className="choice">
          <input type="checkbox" name="externa" value="si" defaultChecked={comercial} /> Cliente externo (no es alumno del equipo)
        </label>
      </FormularioAccion>
    </main>
  );
}

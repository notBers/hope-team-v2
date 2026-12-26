import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { listarCategorias } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { programarActividad } from "../../../../../modules/actividad/calendario/acciones";
import { CamposHorario } from "../../../../../modules/actividad/calendario/campos";
import { listarEntrenadores, listarUbicaciones } from "../../../../../modules/actividad/calendario/datos";
import { nombresDias } from "../../../../../modules/actividad/calendario/fechas";
import { textoTipo, tipos } from "../../../../../modules/actividad/calendario/validacion";
import { exigirArea } from "../../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Programar actividad" };

export default async function ProgramarActividadPage() {
  const { supabase, puedeGestionar } = await exigirArea("/admin/calendario/nueva", "academia");
  if (!puedeGestionar) notFound();
  const [categorias, ubicaciones, entrenadores] = await Promise.all([listarCategorias(supabase), listarUbicaciones(supabase), listarEntrenadores(supabase)]);

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/calendario">
        Volver al calendario
      </Link>
      <h1>Programar actividad</h1>
      <FormularioAccion accion={programarActividad} boton="Programar" enviando="Programando…" etiqueta="Programar actividad">
        <input type="hidden" name="id" value={randomUUID()} />
        <div className="field">
          <label htmlFor="actividad-tipo">Tipo</label>
          <select id="actividad-tipo" name="tipo" defaultValue="entrenamiento">
            {tipos.map((t) => (
              <option key={t} value={t}>
                {textoTipo[t]}
              </option>
            ))}
          </select>
        </div>
        <CamposHorario prefijo="actividad" categorias={categorias} ubicaciones={ubicaciones} entrenadores={entrenadores} />
        <fieldset>
          <legend>Repetir cada semana</legend>
          <div className="field">
            <label htmlFor="actividad-hasta">Hasta (vacío para una sola fecha)</label>
            <input id="actividad-hasta" name="hasta" type="date" />
          </div>
          <div className="choice-row" role="group" aria-label="Días">
            {nombresDias.map((nombre, i) => (
              <label key={nombre} className="choice">
                <input type="checkbox" name="dias" value={i + 1} /> {nombre}
              </label>
            ))}
          </div>
          <p className="field-help">Sin marcar días, se repite el mismo día de la semana.</p>
        </fieldset>
      </FormularioAccion>
      <p className="field-help">
        ¿Falta una ubicación o un entrenador? <Link className="enlace" href="/admin/organizacion">Categorías y staff</Link>
      </p>
    </main>
  );
}

import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { listarCategorias, listarGrupos } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { programarActividad } from "../../../../../modules/actividad/calendario/acciones";
import { CamposHorario } from "../../../../../modules/actividad/calendario/campos";
import { listarCanchas, listarEntrenadores } from "../../../../../modules/actividad/calendario/datos";
import { nombresDias } from "../../../../../modules/actividad/calendario/fechas";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Programar actividad | Administración Leones FC" };

export default async function ProgramarActividadPage() {
  const { supabase } = await exigirAdministrador("/admin/calendario/nueva");
  const [categorias, grupos, canchas, entrenadores] = await Promise.all([
    listarCategorias(supabase),
    listarGrupos(supabase),
    listarCanchas(supabase),
    listarEntrenadores(supabase),
  ]);
  const activos = grupos.filter((g) => g.archivado_en === null);
  const bloques = categorias
    .filter((c) => c.archivado_en === null)
    .map((categoria) => ({ categoria, grupos: activos.filter((g) => g.categoria_id === categoria.id) }))
    .filter((b) => b.grupos.length > 0);

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/calendario">
        Volver al calendario
      </Link>
      <h1>Programar actividad</h1>
      <p className="admin-lead">Las horas son de Quito. Si creas una serie, después puedes cambiar cualquier fecha sin tocar las demás.</p>
      <section className="admin-card" aria-label="Datos de la actividad">
        <FormularioAccion accion={programarActividad} boton="Programar" enviando="Programando…" etiqueta="Programar actividad">
          <input type="hidden" name="id" value={randomUUID()} />
          <fieldset>
            <legend>Tipo</legend>
            <label className="choice">
              <input type="radio" name="tipo" value="entrenamiento" defaultChecked /> Entrenamiento
            </label>
            <label className="choice">
              <input type="radio" name="tipo" value="partido" /> Partido
            </label>
          </fieldset>
          <div className="field">
            <label htmlFor="actividad-grupo">Grupo</label>
            <select id="actividad-grupo" name="grupo" required defaultValue="">
              <option value="" disabled>
                Elige un grupo
              </option>
              {bloques.map(({ categoria, grupos }) => (
                <optgroup key={categoria.id} label={categoria.nombre}>
                  {grupos.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.nombre}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          </div>
          <CamposHorario prefijo="actividad" canchas={canchas} entrenadores={entrenadores} />
          <fieldset>
            <legend>Repetir cada semana</legend>
            <div className="field">
              <label htmlFor="actividad-hasta">Hasta (vacío para una sola fecha)</label>
              <input id="actividad-hasta" name="hasta" type="date" />
            </div>
            <div className="choice-row" role="group" aria-label="Días" aria-describedby="actividad-dias-ayuda">
              {nombresDias.map((nombre, i) => (
                <label key={nombre} className="choice">
                  <input type="checkbox" name="dias" value={i + 1} /> {nombre}
                </label>
              ))}
            </div>
            <p id="actividad-dias-ayuda" className="field-help">
              Si no marcas ningún día, se repite el mismo día de la semana de la primera fecha.
            </p>
          </fieldset>
        </FormularioAccion>
      </section>
    </main>
  );
}

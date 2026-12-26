import type { Metadata } from "next";
import { exigirEntrenador } from "../../../../modules/cuenta/sesion";
import { iniciales } from "../../../../modules/fotos/reglas";

export const metadata: Metadata = { title: "Alumnos" };

type Alumno = {
  id: string;
  nombre: string;
  matricula: string;
  categoria: string;
  estado: string;
  emergencia_nombre: string | null;
  emergencia_telefono: string | null;
  emergencia_parentesco: string | null;
  tiene_alertas: boolean;
};

export default async function AlumnosEntrenadorPage() {
  const { supabase } = await exigirEntrenador("/entrenador/alumnos");
  const { data, error } = await supabase.rpc("entrenador_alumnos");
  if (error) throw new Error(`No se pudieron cargar los alumnos: ${error.message}`);
  const alumnos = data as Alumno[];
  const categorias = [...new Set(alumnos.map((a) => a.categoria))];

  return (
    <main className="shell admin-page">
      <h1>Alumnos</h1>
      {alumnos.length === 0 ? (
        <p className="empty-note">No tienes alumnos en tus categorías. Pide a la administración que te asigne una.</p>
      ) : (
        categorias.map((categoria) => (
          <section key={categoria} className="seccion" aria-label={categoria}>
            <h2>{categoria}</h2>
            <ul className="filas">
              {alumnos
                .filter((a) => a.categoria === categoria)
                .map((a) => {
                  const [nombres, ...apellidos] = a.nombre.split(" ");
                  return (
                    <li key={a.id} className="fila fila-alumno">
                      <span className="fila-inicial" aria-hidden="true">
                        {iniciales(nombres, apellidos.join(" "))}
                      </span>
                      <div className="fila-cuerpo">
                        <strong>{a.nombre}</strong>
                        <span className="muted">
                          {a.matricula}
                          {a.emergencia_nombre ? ` · ${a.emergencia_nombre}${a.emergencia_parentesco ? ` (${a.emergencia_parentesco})` : ""}` : ""}
                        </span>
                        {a.tiene_alertas ? <span className="estado-tag" data-tono="alerta">Tiene alertas médicas: pide el detalle a la administración</span> : null}
                        {a.estado === "suspendido" ? <span className="estado-tag" data-tono="peligro">Suspendido</span> : null}
                      </div>
                      {a.emergencia_telefono ? (
                        <a className="secondary-action admin-button" href={`tel:${a.emergencia_telefono.replace(/[^\d+]/g, "")}`} aria-label={`Llamar al contacto de emergencia de ${a.nombre}`}>
                          Llamar
                        </a>
                      ) : (
                        <span className="muted">Sin teléfono de emergencia</span>
                      )}
                    </li>
                  );
                })}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}

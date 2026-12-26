import { randomUUID } from "node:crypto";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { crearAlumno } from "../../../../../modules/academia/admin/acciones";
import { CamposAlumno, CamposMedicos, CamposPersonales, ElegirCuenta } from "../../../../../modules/academia/admin/campos";
import { listarCategorias, listarFamilias } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { exigirArea } from "../../../../../modules/areas/areas";

export const metadata: Metadata = { title: "Nuevo alumno" };

export default async function NuevoAlumnoPage() {
  const { supabase, puedeGestionar } = await exigirArea("/admin/alumnos/nuevo", "academia");
  if (!puedeGestionar) notFound();
  const [categorias, familias] = await Promise.all([listarCategorias(supabase), listarFamilias(supabase)]);
  const activas = categorias.filter((c) => c.archivado_en === null);

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/alumnos">
        Volver a alumnos
      </Link>
      <h1>Nuevo alumno</h1>
      {activas.length === 0 ? (
        <p className="empty-note">
          Primero crea una categoría en{" "}
          <Link className="enlace" href="/admin/organizacion">
            Categorías y staff
          </Link>
          .
        </p>
      ) : (
        <FormularioAccion accion={crearAlumno} boton="Crear alumno" enviando="Creando…" etiqueta="Nuevo alumno">
          <CamposAlumno categorias={activas} />
          <ElegirCuenta familias={familias.filter((f) => f.archivado_en === null)} claveNueva={randomUUID()} />
          <details className="admin-details">
            <summary>Datos y contacto de emergencia (opcional)</summary>
            <CamposPersonales />
          </details>
          <details className="admin-details">
            <summary>Expediente médico (opcional)</summary>
            <p className="field-help">Acceso restringido: solo el área deportiva y la cuenta del alumno.</p>
            <CamposMedicos />
          </details>
        </FormularioAccion>
      )}
    </main>
  );
}

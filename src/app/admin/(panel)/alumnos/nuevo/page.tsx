import type { Metadata } from "next";
import Link from "next/link";
import { crearAlumno } from "../../../../../modules/academia/admin/acciones";
import { CamposAlumno, SelectorFamilia, SelectorGrupo } from "../../../../../modules/academia/admin/campos";
import { gruposPorCategoria, listarCategorias, listarFamilias, listarGrupos } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Nuevo alumno | Administración Leones FC" };

export default async function NuevoAlumnoPage() {
  const { supabase } = await exigirAdministrador("/admin/alumnos/nuevo");
  const [categorias, grupos, familias] = await Promise.all([listarCategorias(supabase), listarGrupos(supabase), listarFamilias(supabase)]);

  return (
    <main className="shell admin-page admin-narrow">
      <Link className="back-link" href="/admin/alumnos">
        Volver a alumnos
      </Link>
      <h1>Nuevo alumno</h1>
      <p className="admin-lead">Si todavía no sabes la familia o el grupo, déjalos vacíos y complétalos después desde la ficha del alumno.</p>
      <FormularioAccion accion={crearAlumno} boton="Crear alumno" enviando="Creando…" etiqueta="Nuevo alumno">
        <CamposAlumno categorias={categorias.filter((c) => c.archivado_en === null)} />
        <SelectorFamilia familias={familias.filter((f) => f.archivado_en === null)} opcional />
        <SelectorGrupo bloques={gruposPorCategoria(categorias, grupos)} etiqueta="Grupo en Puembo" opcional />
      </FormularioAccion>
    </main>
  );
}

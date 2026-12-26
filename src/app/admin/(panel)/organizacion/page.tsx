import type { Metadata } from "next";
import {
  archivarCategoria,
  archivarGrupo,
  guardarCategoria,
  guardarGrupo,
} from "../../../../modules/academia/admin/acciones";
import { listarCategorias, listarGrupos, type Categoria } from "../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import { maximoTexto } from "../../../../modules/academia/admin/validacion";
import { exigirAdministrador } from "../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Categorías y grupos | Administración Leones FC" };

function SelectorCategoria({ id, categorias, valor }: { id: string; categorias: Categoria[]; valor?: string }) {
  return (
    <div className="field">
      <label htmlFor={id}>Categoría</label>
      <select id={id} name="categoria" required defaultValue={valor ?? ""}>
        <option value="" disabled>
          Elige una categoría
        </option>
        {categorias.map((c) => (
          <option key={c.id} value={c.id}>
            {c.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}

export default async function OrganizacionPage() {
  const { supabase } = await exigirAdministrador("/admin/organizacion");
  const [categorias, grupos] = await Promise.all([listarCategorias(supabase), listarGrupos(supabase)]);
  const activas = categorias.filter((c) => c.archivado_en === null);
  const nombreCategoria = new Map(categorias.map((c) => [c.id, c.nombre]));

  return (
    <main className="shell admin-page">
      <h1>Categorías y grupos</h1>

      <section className="admin-block" aria-labelledby="categorias-titulo">
        <h2 id="categorias-titulo">Categorías</h2>
        <ul className="admin-rows" aria-label="Categorías">
          {categorias.map((c) => (
            <li key={c.id} className={c.archivado_en ? "is-archived" : undefined}>
              <FormularioAccion
                accion={guardarCategoria}
                boton="Guardar"
                enviando="Guardando…"
                variante="secundario"
                etiqueta={`Categoría ${c.nombre}`}
                className="admin-inline"
                deshabilitado={c.archivado_en !== null}
              >
                <input type="hidden" name="id" value={c.id} />
                <div className="field field-grow">
                  <label htmlFor={`cat-${c.id}-nombre`}>Nombre</label>
                  <input id={`cat-${c.id}-nombre`} name="nombre" defaultValue={c.nombre} maxLength={maximoTexto} required disabled={c.archivado_en !== null} />
                </div>
                <div className="field field-small">
                  <label htmlFor={`cat-${c.id}-orden`}>Orden</label>
                  <input id={`cat-${c.id}-orden`} name="orden" type="number" min={0} max={999} defaultValue={c.orden} disabled={c.archivado_en !== null} />
                </div>
              </FormularioAccion>
              <FormularioAccion
                accion={archivarCategoria.bind(null, c.id, c.archivado_en === null)}
                boton={c.archivado_en ? "Restaurar" : "Archivar"}
                enviando="Guardando…"
                variante="secundario"
                etiqueta={`${c.archivado_en ? "Restaurar" : "Archivar"} ${c.nombre}`}
                className="admin-row-action"
              />
            </li>
          ))}
        </ul>
        <p className="field-help">
          Puedes archivar una categoría cuando ya no tenga grupos activos. Dejará de aparecer para alumnos nuevos; quienes ya la tienen la conservan.
        </p>
        <h3>Nueva categoría</h3>
        <FormularioAccion accion={guardarCategoria} boton="Crear categoría" enviando="Creando…" etiqueta="Nueva categoría" className="admin-inline" limpiarAlGuardar>
          <input type="hidden" name="id" value="" />
          <div className="field field-grow">
            <label htmlFor="cat-nueva-nombre">Nombre</label>
            <input id="cat-nueva-nombre" name="nombre" maxLength={maximoTexto} required />
          </div>
          <div className="field field-small">
            <label htmlFor="cat-nueva-orden">Orden</label>
            <input id="cat-nueva-orden" name="orden" type="number" min={0} max={999} defaultValue={0} />
          </div>
        </FormularioAccion>
      </section>

      <section className="admin-block" aria-labelledby="grupos-titulo">
        <h2 id="grupos-titulo">Grupos en Puembo</h2>
        {grupos.length === 0 ? <p className="empty-note">Todavía no hay grupos.</p> : null}
        <ul className="admin-rows" aria-label="Grupos">
          {grupos.map((g) => {
            const archivado = g.archivado_en !== null;
            const categoriaArchivada = !activas.some((c) => c.id === g.categoria_id);
            return (
              <li key={g.id} className={archivado ? "is-archived" : undefined}>
                <FormularioAccion
                  accion={guardarGrupo}
                  boton="Guardar"
                  enviando="Guardando…"
                  variante="secundario"
                  etiqueta={`Grupo ${g.nombre}`}
                  className="admin-inline"
                  deshabilitado={archivado}
                >
                  <input type="hidden" name="id" value={g.id} />
                  <div className="field field-grow">
                    <label htmlFor={`grupo-${g.id}-nombre`}>Nombre</label>
                    <input id={`grupo-${g.id}-nombre`} name="nombre" defaultValue={g.nombre} maxLength={maximoTexto} required disabled={archivado} />
                  </div>
                  {categoriaArchivada ? (
                    <p className="field field-grow muted">Categoría archivada: {nombreCategoria.get(g.categoria_id)}</p>
                  ) : (
                    <SelectorCategoria id={`grupo-${g.id}-categoria`} categorias={activas} valor={g.categoria_id} />
                  )}
                </FormularioAccion>
                <FormularioAccion
                  accion={archivarGrupo.bind(null, g.id, !archivado)}
                  boton={archivado ? "Restaurar" : "Archivar"}
                  enviando="Guardando…"
                  variante="secundario"
                  etiqueta={`${archivado ? "Restaurar" : "Archivar"} ${g.nombre}`}
                  className="admin-row-action"
                />
              </li>
            );
          })}
        </ul>
        <p className="field-help">
          Puedes archivar un grupo cuando ya no tenga alumnos. Dejará de aparecer en matrículas y actividades nuevas; sus sesiones y su historial se conservan.
        </p>
        <h3>Nuevo grupo</h3>
        <FormularioAccion accion={guardarGrupo} boton="Crear grupo" enviando="Creando…" etiqueta="Nuevo grupo" className="admin-inline" limpiarAlGuardar>
          <input type="hidden" name="id" value="" />
          <div className="field field-grow">
            <label htmlFor="grupo-nuevo-nombre">Nombre</label>
            <input id="grupo-nuevo-nombre" name="nombre" maxLength={maximoTexto} required />
          </div>
          <SelectorCategoria id="grupo-nuevo-categoria" categorias={activas} />
        </FormularioAccion>
      </section>
    </main>
  );
}

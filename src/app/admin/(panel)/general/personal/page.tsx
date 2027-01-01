import { claveDeCorreo } from "../../../../../modules/correo/config";
import type { Metadata } from "next";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { crearEnlaceContrasena } from "../../../../../modules/cuenta/enlace/acciones";
import { CrearEnlace } from "../../../../../modules/cuenta/enlace/crear-enlace";
import { exigirGeneral } from "../../../../../modules/cuenta/sesion";
import { guardarAdministrador, invitarPersonal } from "../../../../../modules/general/acciones";
import { leerPersonal, listarAreas, type Entrenador } from "../../../../../modules/general/datos";
import { InvitarPersonal } from "../../../../../modules/general/ui/invitar";
import { CamposPermisos } from "../../../../../modules/general/ui/permisos";

export const metadata: Metadata = { title: "Personal y permisos" };

function Fichas({ titulo, fichas, vacio }: { titulo: string; fichas: (Entrenador & { puede_cotizar?: boolean })[]; vacio: string }) {
  return (
    <section className="admin-block" aria-label={titulo}>
      <h2>{titulo}</h2>
      {fichas.length === 0 ? (
        <p className="empty-note">{vacio}</p>
      ) : (
        <table className="admin-table" aria-label={titulo}>
          <thead>
            <tr>
              <th scope="col">Nombre</th>
              <th scope="col">Acceso</th>
              <th scope="col">Estado</th>
            </tr>
          </thead>
          <tbody>
            {fichas.map((f) => (
              <tr key={f.id}>
                <th scope="row">
                  {f.nombre}
                  {f.puede_cotizar ? <span className="tenue"> · cotiza</span> : null}
                </th>
                <td data-etiqueta="Acceso">
                  {f.email ?? "Sin cuenta todavía"}
                  {f.user_id && f.email && f.activo ? <CrearEnlace accion={crearEnlaceContrasena.bind(null, f.user_id)} boton="Cambiar contraseña" etiqueta={`Cambiar contraseña de ${f.nombre}`} tipo="contrasena" /> : null}
                </td>
                <td data-etiqueta="Estado">
                  <span className="estado-tag" data-tono={f.activo ? "ok" : "peligro"}>
                    {f.activo ? "Activo" : "Archivado"}
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default async function PersonalPage() {
  const { supabase, user } = await exigirGeneral("/admin/general/personal");
  const [personal, areas] = await Promise.all([leerPersonal(supabase), listarAreas(supabase)]);
  const sinCuenta = (l: Entrenador[]) => l.filter((f) => f.activo && !f.email).map((f) => ({ id: f.id, nombre: f.nombre }));
  const nombreArea = new Map(areas.map((a) => [a.id, a.nombre]));

  return (
    <main className="shell admin-page">
      <h1>Personal y permisos</h1>

      <section aria-labelledby="admins">
        <h2 id="admins">Administración</h2>
        <ul className="document-list">
          {personal.administradores.map((a) => (
            <li key={a.user_id} className="admin-card document-card">
              <div className="document-heading">
                <h3>{a.nombre}</h3>
                <span className="estado-tag" data-tono={a.activo ? "ok" : "peligro"}>
                  {a.activo ? "Activo" : "Revocado"}
                </span>
              </div>
              <p className="document-file">
                <span>
                  {a.email}
                  {a.user_id === user.id ? " · tú" : ""}
                </span>
                <span>
                  {[a.general ? "Acceso general" : null, ...a.areas.map((p) => `${nombreArea.get(p.area_id) ?? "Área"}: ${p.nivel === "gestion" ? "gestión" : "consulta"}`)].filter(Boolean).join(" · ") || "Sin áreas"}
                </span>
              </p>
              {a.activo && a.user_id !== user.id ? <CrearEnlace accion={crearEnlaceContrasena.bind(null, a.user_id)} boton="Cambiar contraseña" etiqueta={`Cambiar contraseña de ${a.nombre}`} tipo="contrasena" /> : null}
              <details>
                <summary>Editar permisos</summary>
                <FormularioAccion accion={guardarAdministrador.bind(null, a.user_id)} boton="Guardar permisos" enviando="Guardando…" etiqueta={`Permisos de ${a.nombre}`}>
                  <div className="field">
                    <label htmlFor={`nombre-${a.user_id}`}>Nombre</label>
                    <input id={`nombre-${a.user_id}`} name="nombre" maxLength={80} required defaultValue={a.nombre} />
                  </div>
                  <CamposPermisos prefijo={a.user_id} areas={areas} actuales={a.areas} />
                  <label className="choice">
                    <input type="checkbox" name="general" value="si" defaultChecked={a.general} /> Acceso general
                  </label>
                  <label className="choice">
                    <input type="checkbox" name="activo" value="si" defaultChecked={a.activo} /> Acceso activo (desmárcalo para revocar)
                  </label>
                  {a.user_id === user.id ? <p className="field-help">No puedes quitarte tu propio acceso general.</p> : null}
                </FormularioAccion>
              </details>
            </li>
          ))}
        </ul>
      </section>

      <section className="admin-card admin-block" aria-labelledby="invitar">
        <h2 id="invitar">Invitar</h2>
        <InvitarPersonal accion={invitarPersonal} areas={areas} entrenadores={sinCuenta(personal.entrenadores)} mecanicos={sinCuenta(personal.mecanicos)} clave={claveDeCorreo(process.env)} />
      </section>

      <Fichas titulo="Entrenadores" fichas={personal.entrenadores} vacio="Todavía no hay entrenadores." />
      <Fichas titulo="Mecánicos" fichas={personal.mecanicos} vacio="Todavía no hay mecánicos." />
    </main>
  );
}

import type { Metadata } from "next";
import Link from "next/link";
import { exigirArea } from "../../../../modules/areas/areas";
import { crearEnlaceAlta, crearEnlaceContrasena } from "../../../../modules/cuenta/enlace/acciones";
import { CrearEnlace } from "../../../../modules/cuenta/enlace/crear-enlace";
import { construirRuta, valor } from "../../../../shared/listados";

export const metadata: Metadata = { title: "Accesos" };

type Estado = "con_acceso" | "invitada" | "caducada" | "sin_invitar" | "sin_correo";
type Fila = {
  id: string;
  nombre: string;
  externa: boolean;
  correo: string | null;
  alumnos: string[];
  contactos: { user_id: string; email: string; ultimo_ingreso: string | null }[];
  invitacion_email: string | null;
  invitacion_caduca: string | null;
  estado: Estado;
};

const etapas: { valor: Estado; texto: string; tono: string }[] = [
  { valor: "sin_invitar", texto: "Por invitar", tono: "oro" },
  { valor: "invitada", texto: "Invitadas", tono: "acero" },
  { valor: "caducada", texto: "Enlace vencido", tono: "alerta" },
  { valor: "sin_correo", texto: "Sin correo", tono: "peligro" },
  { valor: "con_acceso", texto: "Con acceso", tono: "ok" },
];
const dia = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", day: "numeric", month: "short" });

export default async function AccesosPage({ searchParams }: PageProps<"/admin/accesos">) {
  const { supabase, puedeGestionar } = await exigirArea("/admin/accesos");
  const p = await searchParams;
  const { data, error } = puedeGestionar ? await supabase.rpc("admin_accesos") : { data: [], error: null };
  if (error) throw new Error(`No se pudieron leer los accesos: ${error.message}`);
  const filas = (data ?? []) as Fila[];
  const pedida = etapas.find((e) => e.valor === valor(p, "ver"));
  const visibles = pedida ? filas.filter((f) => f.estado === pedida.valor) : filas;

  return (
    <main className="shell admin-page">
      <h1>Accesos</h1>
      {!puedeGestionar ? (
        <p className="empty-note">Tu cuenta solo puede consultar.</p>
      ) : (
        <>
          <nav className="admin-tabs" aria-label="Estado del acceso">
            <Link href="/admin/accesos" aria-current={pedida ? undefined : "page"}>
              Todas ({filas.length})
            </Link>
            {etapas.map((e) => (
              <Link key={e.valor} href={construirRuta("/admin/accesos", { ver: e.valor })} aria-current={pedida?.valor === e.valor ? "page" : undefined}>
                {e.texto} ({filas.filter((f) => f.estado === e.valor).length})
              </Link>
            ))}
          </nav>
          {visibles.length === 0 ? (
            <p className="empty-note">No hay cuentas aquí.</p>
          ) : (
            <ul className="filas" aria-label="Cuentas y accesos">
              {visibles.map((f) => {
                const etapa = etapas.find((e) => e.valor === f.estado)!;
                const correo = f.correo ?? f.invitacion_email;
                return (
                  <li key={f.id} className="fila fila-acceso">
                    <div className="fila-cuerpo">
                      <Link className="enlace" href={`/admin/familias/${f.id}`}>
                        {f.nombre}
                      </Link>
                      <span className="muted">{f.externa ? "Cliente externo" : f.alumnos.join(", ") || "Sin alumnos"}</span>
                    </div>
                    <span className="estado-tag" data-tono={etapa.tono}>
                      {f.estado === "con_acceso" ? "Con acceso" : f.estado === "invitada" ? `Invitada, vence el ${dia.format(new Date(f.invitacion_caduca!))}` : f.estado === "sin_invitar" ? "Por invitar" : etapa.texto}
                    </span>
                    {f.estado === "con_acceso" ? (
                      f.contactos.map((c) => (
                        <div key={c.user_id} className="acceso-contacto">
                          <span className="muted">
                            {c.email} · {c.ultimo_ingreso ? `entró el ${dia.format(new Date(c.ultimo_ingreso))}` : "no ha entrado"}
                          </span>
                          <CrearEnlace accion={crearEnlaceContrasena.bind(null, c.user_id)} boton="Cambiar contraseña" etiqueta={`Cambiar contraseña de ${c.email}`} tipo="contrasena" />
                        </div>
                      ))
                    ) : correo ? (
                      <div className="acceso-contacto">
                        <span className="muted">{correo}</span>
                        <CrearEnlace accion={crearEnlaceAlta.bind(null, f.id, correo)} boton={f.estado === "sin_invitar" ? "Crear enlace" : "Crear otro enlace"} etiqueta={`Crear enlace para ${f.nombre}`} tipo="alta" />
                      </div>
                    ) : (
                      <Link className="secondary-action admin-button boton-chico" href={`/admin/familias/${f.id}#contacto`}>
                        Agregar correo
                      </Link>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </>
      )}
    </main>
  );
}

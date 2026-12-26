import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import {
  archivarAlumno,
  asignarGrupo,
  corregirAlumno,
  desvincularFamilia,
  vincularFamilia,
} from "../../../../../modules/academia/admin/acciones";
import { AvisoCreado } from "../../../../../modules/academia/admin/aviso-creado";
import { CamposAlumno, SelectorFamilia, SelectorGrupo } from "../../../../../modules/academia/admin/campos";
import {
  gruposPorCategoria,
  listarCategorias,
  listarFamilias,
  listarGrupos,
  obtenerAlumno,
} from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { describirCambio } from "../../../../../modules/academia/admin/registro";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { leerRetorno } from "../../../../../modules/academia/admin/listados";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { listarTiposDocumento } from "../../../../../modules/documentos/datos";
import { retirarFotoAdmin } from "../../../../../modules/fotos/acciones";
import { obtenerFotoVigente } from "../../../../../modules/fotos/datos";
import { FotoAlumno } from "../../../../../modules/fotos/foto-alumno";
import { historialCargos, ultimasOperacionesSaldo } from "../../../../../modules/finanzas/cobros/datos";
import { leerCursor, textoCursor } from "../../../../../modules/finanzas/historial";
import { SeccionCargos } from "../../../../../modules/finanzas/cobros/seccion-cargos";
import { listarPlanes, obtenerAcuerdos } from "../../../../../modules/finanzas/planes/datos";
import { SeccionAcuerdos } from "../../../../../modules/finanzas/planes/seccion-acuerdos";
import { hoyEnQuito } from "../../../../../modules/finanzas/planes/vigencia";

export const metadata: Metadata = { title: "Alumno | Administración Leones FC" };

export default async function AlumnoAdminPage({ params, searchParams }: PageProps<"/admin/alumnos/[id]">) {
  const { id } = await params;
  const { creado, volver, cargos: cursorCargos } = await searchParams;
  const { supabase } = await exigirAdministrador(`/admin/alumnos/${id}`);
  const alumno = await obtenerAlumno(supabase, id);
  if (!alumno) notFound();
  const hastaCargo = leerCursor(typeof cursorCargos === "string" ? cursorCargos : undefined);
  const [categorias, grupos, familias, tipos, planes, acuerdos, abiertos, resueltos, foto] = await Promise.all([
    listarCategorias(supabase),
    listarGrupos(supabase),
    listarFamilias(supabase),
    listarTiposDocumento(supabase),
    listarPlanes(supabase),
    obtenerAcuerdos(supabase, alumno.id),
    historialCargos(supabase, { alumno: alumno.id, abiertos: true, extra: 100 }),
    historialCargos(supabase, { alumno: alumno.id, abiertos: false, hasta: hastaCargo }),
    obtenerFotoVigente(supabase, alumno.id),
  ]);
  const hoy = hoyEnQuito();
  const operacionesSaldo = await ultimasOperacionesSaldo(supabase, abiertos.filas.map((c) => c.id));
  // «Cargar más» del historial de cargos: conserva el retorno al listado.
  const ultimoCargo = resueltos.filas.at(-1);
  const masCargos =
    resueltos.mas && ultimoCargo
      ? `/admin/alumnos/${alumno.id}?${new URLSearchParams({
          ...(typeof volver === "string" ? { volver } : {}),
          cargos: textoCursor({ fecha: ultimoCargo.periodo_desde, id: ultimoCargo.id })!,
        }).toString()}#cargo-${ultimoCargo.id}`
      : null;

  const archivado = alumno.archivadoEn !== null;
  const retorno = leerRetorno(typeof volver === "string" ? volver : undefined);
  const vinculadas = new Set(alumno.familias.map((f) => f.id));
  const familiasDisponibles = familias.filter((f) => f.archivado_en === null && !vinculadas.has(f.id));
  const bloques = gruposPorCategoria(categorias, grupos)
    .map((b) => ({ ...b, grupos: b.grupos.filter((g) => g.id !== alumno.grupoActual?.id) }))
    .filter((b) => b.grupos.length > 0);
  const nombres = {
    familias: new Map(familias.map((f) => [f.id, f.nombre])),
    grupos: new Map(grupos.map((g) => [g.id, g.nombre])),
    categorias: new Map(categorias.map((c) => [c.id, c.nombre])),
    tipos: new Map(tipos.map((t) => [t.id, t.nombre])),
    planes: new Map(planes.map((p) => [p.id, p.nombre])),
  };

  return (
    <main className="shell admin-page">
      <Link className="back-link" href={retorno?.href ?? (archivado ? "/admin/alumnos?estado=archivados" : "/admin/alumnos")}>
        {retorno?.texto ?? "Volver a alumnos"}
      </Link>
      <div className="admin-heading ficha-encabezado">
        <FotoAlumno foto={foto} nombres={alumno.nombres} apellidos={alumno.apellidos} />
        <div>
          <h1>
            {alumno.nombres} {alumno.apellidos}
          </h1>
          <p className="admin-lead">
            {alumno.categoria}
            {alumno.grupoActual ? ` · ${alumno.grupoActual.nombre}` : " · Sin grupo"}
            {archivado ? <span className="status-tag">Archivado</span> : null}
          </p>
        </div>
      </div>
      {creado === "1" ? <AvisoCreado /> : null}
      {archivado ? (
        <p className="admin-notice archived-note">
          Archivado el {formatearFecha(alumno.archivadoEn!)}. Las familias no lo ven. Restáuralo para corregir sus datos, vínculos o grupo.
        </p>
      ) : null}

      <div className="admin-sections">
        <section className="admin-card" aria-labelledby="datos-titulo">
          <h2 id="datos-titulo">Datos</h2>
          <FormularioAccion
            accion={corregirAlumno.bind(null, alumno.id)}
            boton="Guardar corrección"
            enviando="Guardando…"
            etiqueta="Datos del alumno"
            deshabilitado={archivado}
          >
            <fieldset disabled={archivado}>
              <CamposAlumno categorias={categorias.filter((c) => c.archivado_en === null)} valores={alumno} />
            </fieldset>
          </FormularioAccion>
        </section>

        <section className="admin-card" aria-labelledby="grupo-titulo">
          <h2 id="grupo-titulo">Matrícula y grupo</h2>
          {alumno.matricula && alumno.grupoActual ? (
            <p className="admin-fact">
              Matriculado en {alumno.matricula.sede} desde {formatearFecha(alumno.matricula.desde)}. Grupo actual: <strong>{alumno.grupoActual.nombre}</strong>.
            </p>
          ) : (
            <p className="admin-fact">Sin matrícula en Puembo. Al elegir un grupo queda matriculado.</p>
          )}
          {!archivado ? (
            bloques.length > 0 ? (
              <FormularioAccion
                accion={asignarGrupo.bind(null, alumno.id)}
                boton={alumno.grupoActual ? "Cambiar de grupo" : "Matricular"}
                enviando="Guardando…"
                etiqueta="Grupo"
                limpiarAlGuardar
              >
                <SelectorGrupo bloques={bloques} etiqueta={alumno.grupoActual ? "Nuevo grupo" : "Grupo"} id="cambio-grupo" />
              </FormularioAccion>
            ) : (
              <p className="empty-note">No hay otro grupo activo al que moverlo. Puedes crear uno en Categorías y grupos.</p>
            )
          ) : null}
          {alumno.historialGrupos.length > 0 ? (
            <>
              <h3>Historial de grupos</h3>
              <ol className="admin-history" aria-label="Historial de grupos">
                {alumno.historialGrupos.map((a) => (
                  <li key={a.id}>
                    <strong>{a.nombre}</strong>
                    <span>
                      {formatearFecha(a.desde)} – {a.hasta ? formatearFecha(a.hasta) : "actual"}
                    </span>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </section>

        <section className="admin-card" aria-labelledby="familia-titulo">
          <h2 id="familia-titulo">Familia</h2>
          {alumno.familias.length === 0 ? (
            <p className="admin-fact">Ninguna familia ve todavía a este alumno. Vincúlalo con su familia para que aparezca en su portal.</p>
          ) : (
            <ul className="admin-links" aria-label="Familias vinculadas">
              {alumno.familias.map((f) => (
                <li key={f.id}>
                  <div>
                    <strong>{f.nombre}</strong>
                    <span className="muted">Desde {formatearFecha(f.desde)}</span>
                  </div>
                  {!archivado ? (
                    <FormularioAccion
                      accion={desvincularFamilia.bind(null, alumno.id)}
                      boton="Desvincular"
                      enviando="Desvinculando…"
                      variante="secundario"
                      etiqueta={`Desvincular ${f.nombre}`}
                    >
                      <input type="hidden" name="familia" value={f.id} />
                      <p className="field-help">
                        {f.nombre} dejará de ver a {alumno.nombres} en su portal en el momento: calendario, asistencia, documentos, pagos y fotos.
                      </p>
                    </FormularioAccion>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
          {!archivado && familiasDisponibles.length > 0 ? (
            <FormularioAccion
              accion={vincularFamilia.bind(null, alumno.id)}
              boton="Vincular familia"
              enviando="Vinculando…"
              variante="secundario"
              etiqueta="Vincular familia"
              limpiarAlGuardar
            >
              <SelectorFamilia familias={familiasDisponibles} id="vincular-familia" />
            </FormularioAccion>
          ) : null}
        </section>

        <section className="admin-card" aria-labelledby="foto-titulo">
          <h2 id="foto-titulo">Foto de perfil</h2>
          <p className="admin-fact">
            {foto
              ? `Cargada por la familia el ${formatearFecha(foto.subida_en)}. Puedes retirarla si la familia lo pide o si no es adecuada.`
              : "Todavía no tiene foto. La familia puede subirla desde Documentos."}
          </p>
          {/* Montado también sin foto: así se anuncia el resultado del retiro. */}
          <FormularioAccion
            accion={retirarFotoAdmin.bind(null, alumno.id)}
            boton="Retirar foto"
            enviando="Retirando…"
            variante="secundario"
            etiqueta="Retirar foto"
            limpiarAlGuardar
            deshabilitado={!foto}
          >
            <fieldset disabled={!foto}>
              <div className="field">
                <label htmlFor="motivo-foto">Motivo del retiro</label>
                <input id="motivo-foto" name="motivo" maxLength={300} required />
              </div>
            </fieldset>
          </FormularioAccion>
        </section>

        <SeccionAcuerdos
          alumnoId={alumno.id}
          hoy={hoy}
          editable={!archivado}
          matriculado={alumno.matricula !== null}
          planes={planes}
          asignaciones={acuerdos.planes}
          beneficios={acuerdos.beneficios}
        />

        <SeccionCargos
          alumnoId={alumno.id}
          hoy={hoy}
          editable={!archivado}
          planes={planes}
          asignaciones={acuerdos.planes}
          abiertos={abiertos.filas}
          historial={resueltos}
          masHistorial={masCargos}
          operacionesSaldo={operacionesSaldo}
        />

        <section className="admin-card" aria-labelledby="archivo-titulo">
          <h2 id="archivo-titulo">Archivo</h2>
          <p className="admin-fact">
            {archivado
              ? "Restaurar devuelve al alumno a la lista activa con su matrícula, grupo y vínculos."
              : "Archivar lo oculta a las familias y lo saca de la lista activa. No borra datos ni historial."}
          </p>
          <FormularioAccion
            accion={archivarAlumno.bind(null, alumno.id, !archivado)}
            boton={archivado ? "Restaurar alumno" : "Archivar alumno"}
            enviando={archivado ? "Restaurando…" : "Archivando…"}
            variante="secundario"
            etiqueta="Archivo"
          />
        </section>

        <section className="admin-card admin-card-wide" aria-labelledby="historial-titulo">
          <h2 id="historial-titulo">Historial de cambios</h2>
          <ol className="admin-history" aria-label="Historial de cambios">
            {alumno.registro.map((r) => (
              <li key={r.id}>
                <strong>{describirCambio(r.accion, r.detalle, nombres)}</strong>
                <span>{formatearFecha(r.creado_en)}</span>
              </li>
            ))}
          </ol>
          {alumno.registro.length === 0 ? <p className="empty-note">Sin cambios registrados desde la plataforma.</p> : null}
        </section>
      </div>
    </main>
  );
}

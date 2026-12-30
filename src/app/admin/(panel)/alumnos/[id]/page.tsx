import { diaEnMexico } from "../../../../../modules/actividad/calendario/fechas";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { textoEstadoAlumno, tonoEstadoAlumno } from "../../../../../modules/academia/alumnos";
import {
  anularPausa,
  archivarAlumno,
  cambiarEstadoAlumno,
  corregirAlumno,
  desvincularFamilia,
  guardarDatosAlumno,
  pausarPlan,
  vincularFamilia,
} from "../../../../../modules/academia/admin/acciones";
import { AvisoCreado } from "../../../../../modules/academia/admin/aviso-creado";
import { CamposAlumno, CamposMedicos, CamposPersonales, SelectorFamilia } from "../../../../../modules/academia/admin/campos";
import { listarBicicletas, listarCategorias, listarFamilias, listarPausas, obtenerAlumno } from "../../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { leerRetorno } from "../../../../../modules/academia/admin/listados";
import { describirCambio } from "../../../../../modules/academia/admin/registro";
import { maximoMotivoEstado } from "../../../../../modules/academia/admin/validacion";
import { formatearFecha } from "../../../../../modules/academia/admin/vigencia";
import { ListaBicicletas } from "../../../../../modules/academia/bicicletas";
import { edad, obtenerDatosPersonales } from "../../../../../modules/academia/datos-personales";
import { hoyEnMexico } from "../../../../../modules/actividad/calendario/fechas";
import { exigirArea } from "../../../../../modules/areas/areas";
import { fichasDelAlumno, listarDocumentosFamilia, listarTiposDocumento } from "../../../../../modules/documentos/datos";
import { etiquetaEstado } from "../../../../../modules/documentos/estado";
import { historialCargos, ultimasOperacionesSaldo } from "../../../../../modules/finanzas/cobros/datos";
import { SeccionCargos } from "../../../../../modules/finanzas/cobros/seccion-cargos";
import { leerCursor, textoCursor } from "../../../../../modules/finanzas/historial";
import { listarPlanes, obtenerAcuerdos } from "../../../../../modules/finanzas/planes/datos";
import { SeccionAcuerdos } from "../../../../../modules/finanzas/planes/seccion-acuerdos";
import { formatearDia } from "../../../../../modules/finanzas/planes/vigencia";
import { retirarFotoAdmin } from "../../../../../modules/fotos/acciones";
import { obtenerFotoVigente } from "../../../../../modules/fotos/datos";
import { FotoAlumno } from "../../../../../modules/fotos/foto-alumno";

export const metadata: Metadata = { title: "Alumno" };

const secciones = [
  ["resumen", "Resumen"],
  ["datos", "Datos y emergencia"],
  ["medico", "Médico"],
  ["plan", "Plan y acuerdos"],
  ["cargos", "Cargos"],
  ["bicicletas", "Bicicletas"],
  ["documentos", "Documentos"],
  ["historial", "Historial"],
] as const;

export default async function AlumnoAdminPage({ params, searchParams }: PageProps<"/admin/alumnos/[id]">) {
  const { id } = await params;
  const { creado, volver, cargos: cursorCargos } = await searchParams;
  const { supabase, area, puedeGestionar } = await exigirArea(`/admin/alumnos/${id}`, "academia");
  const alumno = await obtenerAlumno(supabase, id);
  if (!alumno) notFound();
  const hastaCargo = leerCursor(typeof cursorCargos === "string" ? cursorCargos : undefined);
  const [categorias, familias, datos, tipos, documentos, planes, acuerdos, abiertos, resueltos, bicicletas, foto] = await Promise.all([
    listarCategorias(supabase),
    listarFamilias(supabase),
    obtenerDatosPersonales(supabase, alumno.id),
    listarTiposDocumento(supabase),
    listarDocumentosFamilia(supabase, alumno.id),
    listarPlanes(supabase, area.id),
    obtenerAcuerdos(supabase, alumno.id),
    historialCargos(supabase, { alumno: alumno.id, abiertos: true, extra: 100, area: area.id }),
    historialCargos(supabase, { alumno: alumno.id, abiertos: false, hasta: hastaCargo, area: area.id }),
    listarBicicletas(supabase, { alumno: alumno.id }),
    obtenerFotoVigente(supabase, alumno.id),
  ]);
  const hoy = hoyEnMexico();
  const [operacionesSaldo, pausas] = await Promise.all([
    ultimasOperacionesSaldo(supabase, abiertos.filas.map((c) => c.id)),
    listarPausas(supabase, acuerdos.planes.map((p) => p.id)),
  ]);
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
  const editable = puedeGestionar && !archivado;
  const retorno = leerRetorno(typeof volver === "string" ? volver : undefined);
  const vinculadas = new Set(alumno.familias.map((f) => f.id));
  const disponibles = familias.filter((f) => f.archivado_en === null && !vinculadas.has(f.id));
  const nombres = {
    familias: new Map(familias.map((f) => [f.id, f.nombre])),
    categorias: new Map(categorias.map((c) => [c.id, c.nombre])),
    tipos: new Map(tipos.map((t) => [t.id, t.nombre])),
    planes: new Map(planes.map((p) => [p.id, p.nombre])),
  };
  const nombrePlan = (asignacion: string) => nombres.planes.get(acuerdos.planes.find((p) => p.id === asignacion)?.plan_id ?? "") ?? "Plan";
  const pausables = acuerdos.planes.filter((p) => p.anulado_en === null && (p.vigente_hasta === null || p.vigente_hasta >= hoy));
  const anios = edad(datos.fecha_nacimiento, hoy);
  const dato = (etiqueta: string, valor: string) => (
    <div>
      <dt>{etiqueta}</dt>
      <dd>{valor || <span className="muted">Sin dato</span>}</dd>
    </div>
  );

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
            {alumno.matricula} · {alumno.categoria}{" "}
            <span className="estado-tag" data-tono={archivado ? "acero" : tonoEstadoAlumno[alumno.estado]}>
              {archivado ? "Archivado" : textoEstadoAlumno[alumno.estado]}
            </span>
          </p>
        </div>
      </div>
      {creado === "1" || creado === "sin-datos" ? <AvisoCreado sinDatos={creado === "sin-datos"} /> : null}
      {archivado ? (
        <p className="aviso-alerta">
          Archivado el {formatearFecha(alumno.archivadoEn!)}. Su cuenta no lo ve. Restáuralo para corregir sus datos o vínculos.
        </p>
      ) : null}
      <nav className="admin-tabs ficha-indice" aria-label="Secciones de la ficha">
        {secciones.map(([ancla, texto]) => (
          <a key={ancla} href={`#${ancla}`}>
            {texto}
          </a>
        ))}
      </nav>

      <section id="resumen" className="seccion" aria-labelledby="resumen-titulo">
        <h2 id="resumen-titulo">Resumen</h2>
        <dl className="datos">
          {dato("Categoría", alumno.categoria)}
          {dato("Edad", anios === null ? "" : `${anios} años`)}
          {dato("En el equipo desde", datos.fecha_ingreso ? formatearDia(datos.fecha_ingreso) : alumno.inscripcion ? formatearDia(diaEnMexico(alumno.inscripcion.desde)) : "")}
          {dato("Contacto de emergencia", [datos.emergencia_nombre, datos.emergencia_telefono].filter(Boolean).join(" · "))}
        </dl>

        <h3>Cuenta</h3>
        {alumno.familias.length === 0 ? (
          <p className="empty-note">Sin cuenta. Nadie lo ve en el portal.</p>
        ) : (
          <ul className="filas" aria-label="Cuentas vinculadas">
            {alumno.familias.map((f) => (
              <li key={f.id} className="fila">
                <div className="fila-cuerpo">
                  <Link className="enlace" href={`/admin/familias/${f.id}`}>
                    {f.nombre}
                  </Link>
                  <span className="muted">Desde {formatearFecha(f.desde)}</span>
                </div>
                {editable ? (
                  <details className="admin-details">
                    <summary>Desvincular</summary>
                    <FormularioAccion
                      accion={desvincularFamilia.bind(null, alumno.id)}
                      boton="Desvincular"
                      enviando="Desvinculando…"
                      variante="secundario"
                      etiqueta={`Desvincular ${f.nombre}`}
                    >
                      <input type="hidden" name="familia" value={f.id} />
                      <p className="field-help">La cuenta dejará de ver a {alumno.nombres} en ese momento.</p>
                    </FormularioAccion>
                  </details>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {editable && disponibles.length > 0 ? (
          <details className="admin-details">
            <summary>Vincular cuenta</summary>
            <FormularioAccion
              accion={vincularFamilia.bind(null, alumno.id)}
              boton="Vincular"
              enviando="Vinculando…"
              variante="secundario"
              etiqueta="Vincular cuenta"
              limpiarAlGuardar
            >
              <SelectorFamilia familias={disponibles} id="vincular-cuenta" />
            </FormularioAccion>
          </details>
        ) : null}

        {editable ? (
          <details className="admin-details">
            <summary>Cambiar estado</summary>
            <FormularioAccion
              accion={cambiarEstadoAlumno.bind(null, alumno.id)}
              boton="Cambiar estado"
              enviando="Guardando…"
              variante="secundario"
              etiqueta="Estado del alumno"
              limpiarAlGuardar
            >
              <div className="field">
                <label htmlFor="estado-nuevo">Nuevo estado</label>
                <select id="estado-nuevo" name="estado" required defaultValue="">
                  <option value="" disabled>
                    Elige un estado
                  </option>
                  {(["activo", "suspendido", "baja"] as const)
                    .filter((e) => e !== alumno.estado)
                    .map((e) => (
                      <option key={e} value={e}>
                        {textoEstadoAlumno[e]}
                      </option>
                    ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="estado-motivo">Motivo</label>
                <input id="estado-motivo" name="motivo" maxLength={maximoMotivoEstado} required />
              </div>
            </FormularioAccion>
          </details>
        ) : null}
        {puedeGestionar ? (
          <details className="admin-details">
            <summary>{archivado ? "Restaurar" : "Archivar"}</summary>
            <p className="field-help">
              {archivado ? "Vuelve a la lista con sus datos y vínculos." : "Sale de las listas y su cuenta deja de verlo. No borra datos ni historial."}
            </p>
            <FormularioAccion
              accion={archivarAlumno.bind(null, alumno.id, !archivado)}
              boton={archivado ? "Restaurar alumno" : "Archivar alumno"}
              enviando={archivado ? "Restaurando…" : "Archivando…"}
              variante="secundario"
              etiqueta="Archivo"
            />
          </details>
        ) : null}

        <h3>Foto de perfil</h3>
        <p className="muted">{foto ? `Subida por la cuenta el ${formatearFecha(foto.subida_en)}.` : "Sin foto. La cuenta puede subirla desde su portal."}</p>
        {/* Montado también sin foto: así se anuncia el resultado del retiro. */}
        {puedeGestionar ? (
          <details className="admin-details">
            <summary>Retirar foto</summary>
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
          </details>
        ) : null}
      </section>

      <section id="datos" className="seccion" aria-labelledby="datos-titulo">
        <h2 id="datos-titulo">Datos y emergencia</h2>
        {editable ? (
          <>
            <FormularioAccion accion={corregirAlumno.bind(null, alumno.id)} boton="Guardar nombre y categoría" enviando="Guardando…" etiqueta="Datos del alumno">
              <CamposAlumno categorias={categorias.filter((c) => c.archivado_en === null)} valores={alumno} />
            </FormularioAccion>
            <FormularioAccion accion={guardarDatosAlumno.bind(null, alumno.id, "personales")} boton="Guardar datos" enviando="Guardando…" etiqueta="Datos y emergencia">
              <CamposPersonales valores={datos} conIngreso />
            </FormularioAccion>
          </>
        ) : (
          <dl className="datos">
            {dato("Apodo", datos.apodo)}
            {dato("Fecha de ingreso", datos.fecha_ingreso ? formatearDia(datos.fecha_ingreso) : "")}
            {dato("Fecha de nacimiento", datos.fecha_nacimiento ? formatearDia(datos.fecha_nacimiento) : "")}
            {dato("Teléfono", datos.telefono)}
            {dato("Madre", datos.madre)}
            {dato("Padre", datos.padre)}
            {dato("Contacto de emergencia", datos.emergencia_nombre)}
            {dato("Teléfono de emergencia", datos.emergencia_telefono)}
            {dato("Parentesco", datos.emergencia_parentesco)}
          </dl>
        )}
      </section>

      <section id="medico" className="seccion" aria-labelledby="medico-titulo">
        <h2 id="medico-titulo">Expediente médico</h2>
        <p className="aviso-alerta">Solo lo ven Hope Team y la cuenta del alumno.</p>
        {editable ? (
          <FormularioAccion accion={guardarDatosAlumno.bind(null, alumno.id, "medicos")} boton="Guardar expediente" enviando="Guardando…" etiqueta="Expediente médico">
            <CamposMedicos valores={datos} />
          </FormularioAccion>
        ) : (
          <dl className="datos">
            {dato("Tipo de sangre", datos.tipo_sangre)}
            {dato("Hospital de preferencia", datos.hospital)}
            {dato("Seguro", datos.seguro)}
            {dato("Póliza", datos.poliza)}
            {dato("Alergias", datos.alergias)}
            {dato("Condiciones o lesiones", datos.condiciones)}
            {dato("Medicamentos", datos.medicamentos)}
          </dl>
        )}
      </section>

      <div id="plan" className="seccion">
        <SeccionAcuerdos
          alumnoId={alumno.id}
          hoy={hoy}
          editable={editable}
          matriculado={alumno.inscripcion !== null}
          planes={planes}
          asignaciones={acuerdos.planes}
          beneficios={acuerdos.beneficios}
        />
        <h3>Pausas</h3>
        {pausas.length === 0 ? (
          <p className="empty-note">Sin pausas registradas.</p>
        ) : (
          <ul className="filas" aria-label="Pausas del plan">
            {pausas.map((p) => (
              <li key={p.id} className="fila">
                <div className="fila-cuerpo">
                  <strong>
                    {nombrePlan(p.asignacion_id)}: {formatearDia(p.desde)} – {formatearDia(p.hasta)}
                  </strong>
                  <span className="muted">
                    {p.motivo}
                    {p.anulada_en ? " · Anulada" : ""}
                  </span>
                </div>
                {editable && !p.anulada_en ? (
                  <FormularioAccion
                    accion={anularPausa.bind(null, alumno.id, p.id)}
                    boton="Anular pausa"
                    enviando="Anulando…"
                    variante="secundario"
                    etiqueta={`Anular pausa desde ${formatearDia(p.desde)}`}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {editable && pausables.length > 0 ? (
          <details className="admin-details">
            <summary>Pausar plan</summary>
            {pausables.map((a) => (
              <FormularioAccion
                key={a.id}
                accion={pausarPlan.bind(null, alumno.id, a.id)}
                boton={`Pausar ${nombrePlan(a.id)}`}
                enviando="Guardando…"
                variante="secundario"
                etiqueta={`Pausar ${nombrePlan(a.id)}`}
                limpiarAlGuardar
              >
                <div className="field-pair">
                  <div className="field">
                    <label htmlFor={`pausa-desde-${a.id}`}>Desde</label>
                    <input id={`pausa-desde-${a.id}`} name="desde" type="date" required />
                  </div>
                  <div className="field">
                    <label htmlFor={`pausa-hasta-${a.id}`}>Hasta</label>
                    <input id={`pausa-hasta-${a.id}`} name="hasta" type="date" required />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor={`pausa-motivo-${a.id}`}>Motivo</label>
                  <input id={`pausa-motivo-${a.id}`} name="motivo" maxLength={maximoMotivoEstado} required />
                </div>
              </FormularioAccion>
            ))}
          </details>
        ) : null}
      </div>

      <div id="cargos" className="seccion">
        <SeccionCargos
          alumnoId={alumno.id}
          hoy={hoy}
          editable={editable}
          planes={planes}
          asignaciones={acuerdos.planes}
          abiertos={abiertos.filas}
          historial={resueltos}
          masHistorial={masCargos}
          operacionesSaldo={operacionesSaldo}
        />
      </div>

      <section id="bicicletas" className="seccion" aria-labelledby="bicicletas-titulo">
        <h2 id="bicicletas-titulo">Bicicletas</h2>
        <ListaBicicletas bicicletas={bicicletas} vacio="Sin bicicletas registradas." />
      </section>

      <section id="documentos" className="seccion" aria-labelledby="documentos-titulo">
        <h2 id="documentos-titulo">Documentos</h2>
        {tipos.length === 0 ? (
          <p className="empty-note">No se piden documentos.</p>
        ) : (
          <ul className="filas">
            {fichasDelAlumno(tipos, documentos, alumno.id).map(({ tipo, vigente }) => (
              <li key={tipo.id} className="fila">
                <div className="fila-cuerpo">
                  <strong>{tipo.nombre}</strong>
                  <span className="muted">{vigente ? etiquetaEstado[vigente.estado] : "Falta"}</span>
                </div>
                {vigente ? (
                  <a className="secondary-action admin-button boton-chico" href={`/archivos/${vigente.id}`} target="_blank" rel="noopener">
                    Abrir
                  </a>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        <Link className="enlace" href="/admin/documentos">
          Revisar documentos pendientes
        </Link>
      </section>

      <section id="historial" className="seccion" aria-labelledby="historial-titulo">
        <h2 id="historial-titulo">Historial del registro</h2>
        {alumno.registro.length === 0 ? (
          <p className="empty-note">Sin cambios registrados.</p>
        ) : (
          <ol className="admin-history" aria-label="Historial de cambios">
            {alumno.registro.map((r) => (
              <li key={r.id}>
                <strong>{describirCambio(r.accion, r.detalle, nombres)}</strong>
                <span>{formatearFecha(r.creado_en)}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </main>
  );
}

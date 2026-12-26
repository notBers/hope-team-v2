import type { SupabaseClient } from "@supabase/supabase-js";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { guardarDatosDeMiAlumno } from "../../../../modules/academia/admin/acciones";
import { CamposMedicos, CamposPersonales } from "../../../../modules/academia/admin/campos";
import { listarBicicletas } from "../../../../modules/academia/admin/datos";
import { FormularioAccion } from "../../../../modules/academia/admin/formulario-accion";
import {
  type Alumno,
  listarAlumnosVinculados,
  obtenerAlumnoVinculado,
  obtenerResumenAlumno,
  textoEstadoAlumno,
  tonoEstadoAlumno,
} from "../../../../modules/academia/alumnos";
import { ListaBicicletas } from "../../../../modules/academia/bicicletas";
import { obtenerDatosPersonales } from "../../../../modules/academia/datos-personales";
import { exigirSesionFamiliar } from "../../../../modules/cuenta/sesion";
import { fichasDelAlumno, listarDocumentosFamilia, listarTiposDocumento } from "../../../../modules/documentos/datos";
import { ListaDocumentos } from "../../../../modules/documentos/lista-cuenta";
import { obtenerFotoVigente, type FotoVigente } from "../../../../modules/fotos/datos";
import { FotoAlumno } from "../../../../modules/fotos/foto-alumno";
import { TarjetaFoto } from "../../../../modules/fotos/tarjeta-foto";

export const metadata: Metadata = { title: "Perfil" };

export default async function AlumnoPage({ params }: PageProps<"/portal/alumnos/[id]">) {
  const { id } = await params;
  const { supabase } = await exigirSesionFamiliar(`/portal/alumnos/${id}`);
  // Un alumno ajeno y uno inexistente responden igual: no se revela si existe.
  const alumno = await obtenerAlumnoVinculado(supabase, id);
  if (!alumno) notFound();

  const foto = await obtenerFotoVigente(supabase, alumno.id);

  return (
    <main className="shell admin-page">
      <section className="welcome ficha-encabezado" aria-labelledby="student-title">
        <FotoAlumno foto={foto} nombres={alumno.nombres} apellidos={alumno.apellidos} tamano="grande" />
        <div>
          <h1 id="student-title">
            {alumno.nombres} {alumno.apellidos}
          </h1>
          <p>
            {alumno.matricula} · {alumno.categoria}{" "}
            <span className="estado-tag" data-tono={tonoEstadoAlumno[alumno.estado]}>
              {textoEstadoAlumno[alumno.estado]}
            </span>
          </p>
        </div>
      </section>

      <Suspense
        fallback={
          <p className="loading-note ficha-cargando" role="status">
            Cargando la ficha del alumno…
          </p>
        }
      >
        <DetalleAlumno supabase={supabase} alumno={alumno} foto={foto} />
      </Suspense>
    </main>
  );
}

// El resto se consulta después de confirmar el vínculo: un alumno ajeno
// responde 404 antes de que empiece la carga.
async function DetalleAlumno({ supabase, alumno, foto }: { supabase: SupabaseClient; alumno: Alumno; foto: FotoVigente | null }) {
  const [resumen, alumnos, datos, tipos, documentos, bicicletas] = await Promise.all([
    obtenerResumenAlumno(supabase, alumno.id),
    listarAlumnosVinculados(supabase),
    obtenerDatosPersonales(supabase, alumno.id),
    listarTiposDocumento(supabase),
    listarDocumentosFamilia(supabase, alumno.id),
    listarBicicletas(supabase, { alumno: alumno.id }),
  ]);
  // El vínculo pudo revocarse entre las dos lecturas: se responde como ajeno.
  if (!resumen) notFound();

  return (
    <>
      {alumnos.length > 1 ? (
        <nav className="admin-tabs student-tabs ficha-alumnos" aria-label="Cambiar de alumno">
          {alumnos.map((a) => (
            <Link key={a.id} href={`/portal/alumnos/${a.id}`} aria-current={a.id === alumno.id ? "page" : undefined}>
              {a.nombres} {a.apellidos}
            </Link>
          ))}
        </nav>
      ) : null}
      <p className="muted">
        {resumen.planes.length > 0 ? `${resumen.planes.length > 1 ? "Planes" : "Plan"}: ${resumen.planes.join(" · ")}` : "Sin plan asignado"} ·{" "}
        <Link className="enlace" href={`/portal/pagos#alumno-${alumno.id}`}>
          Pagos
        </Link>{" "}
        ·{" "}
        <Link className="enlace" href="/portal/calendario">
          Calendario
        </Link>
      </p>

      <section className="seccion" aria-labelledby="ficha-datos">
        <h2 id="ficha-datos">Datos y emergencia</h2>
        <FormularioAccion accion={guardarDatosDeMiAlumno.bind(null, alumno.id)} boton="Guardar datos" enviando="Guardando…" etiqueta="Datos del alumno">
          <CamposPersonales valores={datos} />
          {/* La base guarda el conjunto completo: ambos grupos van en el mismo formulario. */}
          <details className="admin-details">
            <summary>Expediente médico</summary>
            <p className="field-help">Acceso restringido: solo tu cuenta y el área deportiva.</p>
            <CamposMedicos valores={datos} />
          </details>
        </FormularioAccion>
      </section>

      <section className="seccion" aria-labelledby="ficha-foto">
        <h2 id="ficha-foto" className="sr-only">
          Foto
        </h2>
        <TarjetaFoto alumno={alumno} foto={foto} />
      </section>

      <section className="seccion" aria-labelledby="ficha-documentos">
        <h2 id="ficha-documentos">Documentos</h2>
        <ListaDocumentos alumno={alumno} fichas={fichasDelAlumno(tipos, documentos, alumno.id)} />
      </section>

      <section className="seccion" aria-labelledby="ficha-bicicletas">
        <h2 id="ficha-bicicletas">Bicicletas</h2>
        <ListaBicicletas bicicletas={bicicletas} vacio="Sin bicicletas registradas." />
      </section>
    </>
  );
}

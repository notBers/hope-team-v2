import { formatearFecha } from "../academia/admin/vigencia";
import { guardarFoto, retirarFotoFamilia } from "./acciones";
import type { FotoVigente } from "./datos";
import { FotoAlumno } from "./foto-alumno";
import { PanelFoto } from "./panel-foto";

type Props = { alumno: { id: string; nombres: string; apellidos: string }; foto: FotoVigente | null };

// Tarjeta «Foto de perfil» de Documentos: la familia la carga, la sustituye o
// la retira. El cambio es directo y se ve en las fichas familiar y administrativa.
export function TarjetaFoto({ alumno, foto }: Props) {
  return (
    <section className="admin-card document-card foto-card" aria-labelledby="foto-titulo">
      <div className="document-heading">
        <h3 id="foto-titulo">Foto de perfil</h3>
        <span className={`status-tag ${foto ? "is-aprobada" : "is-falta"}`}>{foto ? "Visible en la ficha" : "Sin foto"}</span>
      </div>
      <div className="foto-card-cuerpo">
        <FotoAlumno foto={foto} nombres={alumno.nombres} apellidos={alumno.apellidos} tamano="grande" />
        <div>
          {foto ? <p className="muted">Guardada el {formatearFecha(foto.subida_en)}. Solo tu familia y la administración del club pueden verla.</p> : null}
          <PanelFoto
            guardar={guardarFoto.bind(null, alumno.id)}
            retirar={retirarFotoFamilia.bind(null, alumno.id)}
            tieneFoto={foto !== null}
            nombre={alumno.nombres}
          />
        </div>
      </div>
    </section>
  );
}

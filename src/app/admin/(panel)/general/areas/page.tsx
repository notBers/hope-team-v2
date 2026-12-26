import type { Metadata } from "next";
import { FormularioAccion } from "../../../../../modules/academia/admin/formulario-accion";
import { EtiquetaArea } from "../../../../../modules/areas/selector-area";
import { exigirGeneral } from "../../../../../modules/cuenta/sesion";
import { guardarArea } from "../../../../../modules/general/acciones";
import { listarAreas } from "../../../../../modules/general/datos";

export const metadata: Metadata = { title: "Áreas" };

const modulos: Record<string, string> = { academia: "Academia", tienda: "Tienda", taller: "Taller" };

export default async function AreasPage() {
  const { supabase } = await exigirGeneral("/admin/general/areas");
  const areas = await listarAreas(supabase);
  return (
    <main className="shell admin-page">
      <h1>Áreas</h1>
      <div className="admin-sections">
        {areas.map((a) => (
          <section key={a.id} className="admin-card" aria-labelledby={`area-${a.id}`}>
            <h2 id={`area-${a.id}`}>
              <EtiquetaArea area={a} />
            </h2>
            <p className="admin-fact">Atiende: {a.modulos.map((m) => modulos[m] ?? m).join(" y ") || "ningún módulo"}</p>
            <FormularioAccion accion={guardarArea.bind(null, a.id)} boton="Guardar" enviando="Guardando…" etiqueta={`Configurar ${a.nombre}`}>
              <div className="field">
                <label htmlFor={`nombre-${a.id}`}>Nombre</label>
                <input id={`nombre-${a.id}`} name="nombre" maxLength={60} required defaultValue={a.nombre} />
              </div>
              <div className="field">
                <label htmlFor={`resp-${a.id}`}>Responsable</label>
                <input id={`resp-${a.id}`} name="responsable" maxLength={60} required defaultValue={a.responsable} />
              </div>
              <div className="field">
                <label htmlFor={`inst-${a.id}`}>Instrucciones de pago</label>
                <textarea id={`inst-${a.id}`} name="instrucciones" maxLength={600} rows={4} defaultValue={a.instrucciones_pago ?? ""} />
              </div>
              <label className="choice">
                <input type="checkbox" name="bloquea" value="si" defaultChecked={a.bloquea_vencidos} /> Con adeudos vencidos, no aceptar pedidos ni solicitudes nuevas
              </label>
            </FormularioAccion>
          </section>
        ))}
      </div>
    </main>
  );
}

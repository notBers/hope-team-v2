import type { Metadata } from "next";
import { exigirArea } from "../../../../../modules/areas/areas";
import { simularMensaje, simularReglasFicticias } from "../../../../../modules/whatsapp/acciones";
import { categoriasReales } from "../../../../../modules/whatsapp/datos";
import { crearMundoFicticio } from "../../../../../modules/whatsapp/ficticio";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { enMexico } from "../../../../../modules/whatsapp/tiempo";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";
import { Simulador } from "../../../../../modules/whatsapp/ui/simulador";

export const metadata: Metadata = { title: "Simulador de WhatsApp" };

export default async function SimuladorPage() {
  const { supabase } = await exigirArea("/admin/whatsapp/simulador", "academia");
  const [config, categorias] = await Promise.all([leerConfiguracion(supabase), categoriasReales(supabase)]);
  const ahora = new Date();
  const local = enMexico(ahora);
  const mundo = crearMundoFicticio(ahora, categorias, 6);
  return (
    <main className="shell admin-page">
      <h1>Simulador</h1>
      <p className="admin-lead">Prueba el bot y las reglas con cuentas y saldos inventados, adelantando el reloj si hace falta. Nada de lo que hagas aquí se guarda ni se envía.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp/simulador" modo={config.modo} pausada={config.pausada} />
      <Simulador telefonos={mundo.telefonos} relojInicial={`${local.fecha}T${local.hora}`} conversar={simularMensaje} reglas={simularReglasFicticias} />
    </main>
  );
}

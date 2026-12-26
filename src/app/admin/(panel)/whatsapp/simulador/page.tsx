import type { Metadata } from "next";
import { exigirAdministrador } from "../../../../../modules/cuenta/sesion";
import { simularMensaje, simularReglasFicticias } from "../../../../../modules/whatsapp/acciones";
import { gruposReales } from "../../../../../modules/whatsapp/datos";
import { crearMundoFicticio } from "../../../../../modules/whatsapp/ficticio";
import { leerConfiguracion } from "../../../../../modules/whatsapp/servidor";
import { enQuito } from "../../../../../modules/whatsapp/tiempo";
import { SeccionesWhatsApp } from "../../../../../modules/whatsapp/ui/secciones";
import { Simulador } from "../../../../../modules/whatsapp/ui/simulador";

export const metadata: Metadata = { title: "Simulador de WhatsApp | Administración Leones FC" };

export default async function SimuladorPage() {
  const { supabase } = await exigirAdministrador("/admin/whatsapp/simulador");
  const [config, grupos] = await Promise.all([leerConfiguracion(supabase), gruposReales(supabase)]);
  const ahora = new Date();
  const local = enQuito(ahora);
  const mundo = crearMundoFicticio(ahora, grupos, 6);
  return (
    <main className="shell admin-page">
      <h1>Simulador</h1>
      <p className="admin-lead">Prueba el bot y las reglas con familias y saldos inventados, adelantando el reloj si hace falta. Nada de lo que hagas aquí se guarda ni se envía.</p>
      <SeccionesWhatsApp actual="/admin/whatsapp/simulador" modo={config.modo} pausada={config.pausada} />
      <Simulador telefonos={mundo.telefonos} relojInicial={`${local.fecha}T${local.hora}`} conversar={simularMensaje} reglas={simularReglasFicticias} />
    </main>
  );
}

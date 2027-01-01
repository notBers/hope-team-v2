import type { Metadata } from "next";
import { enviarPrueba } from "../../../../../modules/correo/acciones";
import { correoListo, direccionPublica, transporteDe } from "../../../../../modules/correo/config";
import { leerCorreos } from "../../../../../modules/correo/datos";
import { BotonCorreo } from "../../../../../modules/correo/ui/boton-correo";
import { PanelDominio } from "../../../../../modules/correo/ui/dominio";
import { exigirGeneral } from "../../../../../modules/cuenta/sesion";

export const metadata: Metadata = { title: "Correo" };

export default async function CorreoPage() {
  const { supabase, user } = await exigirGeneral("/admin/general/correo");
  const transporte = transporteDe(process.env);
  const activo = correoListo(process.env);
  const correos = activo ? await leerCorreos(supabase) : null;
  return (
    <main className="shell admin-page">
      <h1>Correo</h1>
      {activo && transporte && correos ? (
        <section className="seccion" aria-labelledby="envio">
          <h2 id="envio">Envío activado con {transporte.nombre}</h2>
          <dl className="datos-correo">
            <div>
              <dt>Sale de</dt>
              <dd>{transporte.remitente.replace(/^.*<(.+)>$/, "$1")}</dd>
            </div>
            <div>
              <dt>Últimas 24 horas</dt>
              <dd>
                {correos.ultimas_24_horas} de {transporte.dia}
              </dd>
            </div>
            <div>
              <dt>Los enlaces abren</dt>
              <dd>{direccionPublica(process.env)}</dd>
            </div>
          </dl>
          <BotonCorreo accion={enviarPrueba.bind(null, crypto.randomUUID())} boton="Enviarme una prueba" variante="principal" />
          <p className="field-help">Llega a {user.email}.</p>
        </section>
      ) : (
        <section className="seccion" aria-labelledby="activar">
          <h2 id="activar">Activar el envío con Gmail</h2>
          <ol className="access-pasos">
            <li>En la cuenta de Google del equipo, activa la verificación en dos pasos.</li>
            <li>
              Entra a <a className="enlace" href="https://myaccount.google.com/apppasswords" target="_blank" rel="noreferrer">myaccount.google.com/apppasswords</a> y crea una contraseña con el nombre Hope Team.
            </li>
            <li>En Vercel, abre el proyecto hope-team-v2, Settings, Environment Variables.</li>
            <li>Agrega GMAIL_USUARIO con el correo y GMAIL_CLAVE_APP con las 16 letras.</li>
            <li>En Deployments, abre el menú del primero y elige Redeploy.</li>
          </ol>
          <p className="field-help">Mientras tanto, Accesos crea los enlaces para enviarlos por WhatsApp.</p>
        </section>
      )}
      {process.env.RESEND_API_KEY ? (
        <section className="seccion" aria-labelledby="resend">
          <h2 id="resend">Dominio en Resend</h2>
          <PanelDominio inicial={process.env.RESEND_DOMINIO ?? "hopeteam.app"} />
        </section>
      ) : null}
    </main>
  );
}

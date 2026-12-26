import Link from "next/link";
import { presencia, variablesMeta } from "../meta";

const secciones = [
  { href: "/admin/whatsapp", texto: "Resumen" },
  { href: "/admin/whatsapp/reglas", texto: "Reglas" },
  { href: "/admin/whatsapp/plantillas", texto: "Plantillas" },
  { href: "/admin/whatsapp/historial", texto: "Historial" },
  { href: "/admin/whatsapp/tarifas", texto: "Tarifas" },
  { href: "/admin/whatsapp/contactos", texto: "Contactos" },
  { href: "/admin/whatsapp/simulador", texto: "Simulador" },
  { href: "/admin/whatsapp/diagnostico", texto: "Diagnóstico" },
] as const;

// Estado real de la conexión con Meta: sin credenciales no sale ningún mensaje.
function ConexionMeta() {
  const presentes: Record<string, boolean> = presencia();
  const faltan = variablesMeta.filter((v) => v !== "WA_ALLOW_TEST_SEND" && !presentes[v]);
  return faltan.length > 0 ? (
    <p className="aviso-alerta">
      <strong>Meta: no conectado.</strong> No se envía ningún mensaje por WhatsApp. Falta en el servidor: {faltan.join(", ")}.
    </p>
  ) : (
    <p className="admin-fact">Las credenciales de Meta están cargadas. Compruébalas en Diagnóstico.</p>
  );
}

// Pestañas del canal. La conexión, el modo y la pausa se repiten en cada sección.
export function SeccionesWhatsApp({ actual, modo, pausada }: { actual: (typeof secciones)[number]["href"]; modo: "simulacion" | "pruebas"; pausada: boolean }) {
  return (
    <>
      <ConexionMeta />
      <p className="wa-modo" role="status">
        <span className={`status-tag wa-modo-${modo}`}>{modo === "simulacion" ? "Simulación" : "Pruebas con Meta"}</span>
        {pausada ? <span className="status-tag wa-pausa">En pausa</span> : null}
        <span>{modo === "simulacion" ? "Ningún mensaje sale del servidor." : "Solo se envía a la lista autorizada de prueba."} Producción no está disponible.</span>
      </p>
      <nav className="admin-tabs wa-secciones" aria-label="Secciones de WhatsApp">
        {secciones.map((s) => (
          <Link key={s.href} href={s.href} aria-current={s.href === actual ? "page" : undefined}>
            {s.texto}
          </Link>
        ))}
      </nav>
    </>
  );
}

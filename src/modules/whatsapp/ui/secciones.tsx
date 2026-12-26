import Link from "next/link";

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

// Pestañas del canal. El modo y la pausa se repiten arriba en cada sección.
export function SeccionesWhatsApp({ actual, modo, pausada }: { actual: (typeof secciones)[number]["href"]; modo: "simulacion" | "pruebas"; pausada: boolean }) {
  return (
    <>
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

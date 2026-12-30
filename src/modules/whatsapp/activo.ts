import "server-only";
import { notFound } from "next/navigation";

// WhatsApp espera la cuenta de Meta: sin WHATSAPP_ACTIVO=1 no aparece en ningún menú ni responde.
export const whatsappActivo = () => process.env.WHATSAPP_ACTIVO === "1";

export function exigirWhatsapp() {
  if (!whatsappActivo()) notFound();
}

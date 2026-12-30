import type { ReactNode } from "react";
import { exigirWhatsapp } from "../../../../modules/whatsapp/activo";

export const dynamic = "force-dynamic";

export default function WhatsappLayout({ children }: { children: ReactNode }) {
  exigirWhatsapp();
  return children;
}

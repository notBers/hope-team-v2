import { redirect } from "next/navigation";

// Igual que /familia: la raíz del espacio de responsables lleva a su calendario.
export default function EntrenadorPage() {
  redirect("/entrenador/calendario");
}

import { redirect } from "next/navigation";

// La raíz del portal familiar lleva al inicio. El acceso la usa como destino
// tras iniciar sesión (`siguiente=/familia`); sin esta página respondía 404.
export default function FamiliaPage() {
  redirect("/familia/inicio");
}

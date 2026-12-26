import { servirFoto } from "../../../../modules/galeria/servir";

export async function GET(_request: Request, { params }: RouteContext<"/galeria/miniatura/[id]">) {
  const { id } = await params;
  return servirFoto(id, true);
}

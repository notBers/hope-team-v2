import { Icono, type NombreIcono } from "../../../shared/iconos";
import { normalizarBusqueda } from "../../../shared/listados";

const iconos: Record<string, NombreIcono> = {
  componentes: "engrane",
  refacciones: "llave",
  accesorios: "paquete",
  proteccion: "escudo",
  equipamiento: "bici",
  ropa: "usuario",
  merch: "bolsa",
  consumibles: "repetir",
};

// Foto del producto o, si todavía no hay, un marcador que lo dice. El marcador
// cambia por categoría y no simula ser el producto.
export function FotoProducto({ id, nombre, categoria, conFoto, grande = false }: { id: string; nombre: string; categoria: string | null; conFoto: boolean; grande?: boolean }) {
  if (conFoto) {
    return (
      <span className="tnd-foto">
        {/* eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el permiso */}
        <img src={`/tienda/imagen/${id}`} alt={grande ? nombre : ""} width={640} height={800} loading={grande ? "eager" : "lazy"} />
      </span>
    );
  }
  const slug = normalizarBusqueda(categoria ?? "").replace(/[^a-z]/g, "");
  return (
    <span className="tnd-foto tnd-marcador" data-categoria={slug || "otros"}>
      <Icono nombre={iconos[slug] ?? "imagen"} tamano={grande ? 56 : 36} />
      <span className="tnd-marcador-categoria">{categoria ?? "Sin categoría"}</span>
      <span className="tnd-marcador-nota">Foto pendiente</span>
    </span>
  );
}

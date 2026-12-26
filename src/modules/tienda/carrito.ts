import { maximaCantidad, maximoLineas, type Linea } from "./validacion";

// Carrito por cuenta en el navegador. Solo guarda variante y cantidad: precios y
// existencias siempre vienen de la base. Si el almacenamiento no está disponible
// (modo privado, cuota llena) dura lo que dure la pestaña.

export const claveCarrito = (cuenta: string) => `hope_carrito_${cuenta}`;

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function leerGuardado(texto: string | null): Linea[] {
  if (!texto) return [];
  try {
    const datos: unknown = JSON.parse(texto);
    if (!Array.isArray(datos)) return [];
    const vistas = new Set<string>();
    return datos
      .flatMap((x: Partial<Linea> | null) => {
        const { variante, cantidad } = x ?? {};
        if (typeof variante !== "string" || !uuid.test(variante) || vistas.has(variante)) return [];
        if (typeof cantidad !== "number" || !Number.isInteger(cantidad) || cantidad < 1) return [];
        vistas.add(variante);
        return [{ variante, cantidad: Math.min(cantidad, maximaCantidad) }];
      })
      .slice(0, maximoLineas);
  } catch {
    return [];
  }
}

// Cambia la cantidad de una variante; cero la quita. `tope` es lo disponible.
export function ponerCantidad(lineas: Linea[], variante: string, cantidad: number, tope = maximaCantidad): Linea[] {
  const limite = Math.min(maximaCantidad, Math.max(0, tope));
  const final = Math.max(0, Math.min(Math.trunc(cantidad) || 0, limite));
  if (final === 0) return lineas.filter((l) => l.variante !== variante);
  if (lineas.some((l) => l.variante === variante)) return lineas.map((l) => (l.variante === variante ? { variante, cantidad: final } : l));
  return lineas.length >= maximoLineas ? lineas : [...lineas, { variante, cantidad: final }];
}

export function agregarAlCarrito(lineas: Linea[], variante: string, cantidad: number, tope: number): Linea[] {
  const previa = lineas.find((l) => l.variante === variante)?.cantidad ?? 0;
  return ponerCantidad(lineas, variante, previa + cantidad, tope);
}

type Almacen = Pick<Storage, "getItem" | "setItem">;

export function crearAlmacen(clave: string, almacen: () => Almacen) {
  let memoria: string | null = null;
  let falla = false;
  let crudo: string | null = null;
  let lineas: Linea[] = [];
  const oyentes = new Set<() => void>();
  function texto(): string | null {
    if (falla) return memoria;
    try {
      return almacen().getItem(clave);
    } catch {
      falla = true;
      return memoria;
    }
  }
  return {
    // Misma referencia mientras no cambie lo guardado (useSyncExternalStore).
    leer(): Linea[] {
      const actual = texto();
      if (actual !== crudo) {
        crudo = actual;
        lineas = leerGuardado(actual);
      }
      return lineas;
    },
    guardar(nuevas: Linea[]) {
      memoria = JSON.stringify(nuevas);
      try {
        almacen().setItem(clave, memoria);
        falla = false;
      } catch {
        falla = true;
      }
      oyentes.forEach((avisar) => avisar());
    },
    suscribir(avisar: () => void) {
      oyentes.add(avisar);
      return () => {
        oyentes.delete(avisar);
      };
    },
  };
}

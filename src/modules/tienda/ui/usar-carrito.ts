"use client";

import { useMemo, useSyncExternalStore } from "react";
import { claveCarrito, crearAlmacen } from "../carrito";
import type { Linea } from "../validacion";

const almacenes = new Map<string, ReturnType<typeof crearAlmacen>>();

function almacenDe(cuenta: string) {
  const clave = claveCarrito(cuenta);
  let almacen = almacenes.get(clave);
  if (!almacen) {
    almacen = crearAlmacen(clave, () => window.localStorage);
    almacenes.set(clave, almacen);
  }
  return almacen;
}

// `lineas` es null hasta que el navegador lee lo guardado.
export function useCarrito(cuenta: string) {
  const almacen = useMemo(() => almacenDe(cuenta), [cuenta]);
  const lineas = useSyncExternalStore<Linea[] | null>(
    (avisar) => {
      const soltar = almacen.suscribir(avisar);
      window.addEventListener("storage", avisar);
      return () => {
        soltar();
        window.removeEventListener("storage", avisar);
      };
    },
    () => almacen.leer(),
    () => null,
  );
  return { lineas, cambiar: (accion: (actuales: Linea[]) => Linea[]) => almacen.guardar(accion(almacen.leer())) };
}

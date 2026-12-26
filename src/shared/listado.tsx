import Form from "next/form";
import Link from "next/link";
import type { ReactNode } from "react";
import { TAMANO_PAGINA, totalPaginas } from "./listados";

// Piezas comunes de los listados administrativos con páginas de servidor.

// Formulario GET con navegación del cliente: buscar o cambiar un filtro vuelve a la primera página porque no envía «pagina».
export function FormularioBusqueda({
  ruta,
  etiqueta,
  q,
  ocultos,
  restablecer,
  children,
}: {
  ruta: string;
  etiqueta: string;
  q: string;
  ocultos?: Record<string, string>;
  restablecer: string | null;
  children?: ReactNode;
}) {
  return (
    <Form className="admin-filters list-search" action={ruta} role="search" aria-label={etiqueta}>
      {Object.entries(ocultos ?? {}).map(([nombre, v]) => (
        <input key={nombre} type="hidden" name={nombre} value={v} />
      ))}
      <div className="field list-search-text">
        <label htmlFor="buscar-q">{etiqueta}</label>
        <input id="buscar-q" name="q" type="search" defaultValue={q} maxLength={80} autoComplete="off" spellCheck={false} />
      </div>
      {children}
      <div className="list-search-actions">
        <button type="submit" className="secondary-action admin-button">
          Buscar
        </button>
        {restablecer ? (
          <Link className="list-reset" href={restablecer}>
            Restablecer
          </Link>
        ) : null}
      </div>
    </Form>
  );
}

export function SelectorFiltro({
  id,
  nombre,
  etiqueta,
  valor,
  opciones,
  todas,
}: {
  id: string;
  nombre: string;
  etiqueta: string;
  valor: string | null;
  opciones: { id: string; nombre: string }[];
  todas: string;
}) {
  return (
    <div className="field">
      <label htmlFor={id}>{etiqueta}</label>
      <select id={id} name={nombre} defaultValue={valor ?? ""}>
        <option value="">{todas}</option>
        {opciones.map((o) => (
          <option key={o.id} value={o.id}>
            {o.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}

// Recuento anunciado a lectores de pantalla cuando cambia la búsqueda o la página.
export function ResumenResultados({ total, pagina, unidad }: { total: number; pagina: number; unidad: [string, string] }) {
  const desde = (pagina - 1) * TAMANO_PAGINA + 1;
  const hasta = Math.min(pagina * TAMANO_PAGINA, total);
  const nombre = total === 1 ? unidad[0] : unidad[1];
  return (
    <p className="list-summary" role="status">
      {total === 0 ? null : total <= TAMANO_PAGINA ? `${total} ${nombre}` : `${desde}–${hasta} de ${total} ${nombre}`}
    </p>
  );
}

export function Paginacion({
  pagina,
  total,
  enlace,
  etiqueta,
}: {
  pagina: number;
  total: number;
  enlace: (pagina: number) => string;
  etiqueta: string;
}) {
  const paginas = totalPaginas(total);
  if (paginas <= 1) return null;
  return (
    <nav className="pagination" aria-label={etiqueta}>
      {pagina > 1 ? (
        <Link className="secondary-action admin-button" href={enlace(pagina - 1)} rel="prev">
          Anterior
        </Link>
      ) : (
        <span className="secondary-action admin-button" aria-disabled="true">
          Anterior
        </span>
      )}
      <p className="pagination-position">
        Página {pagina} de {paginas}
      </p>
      {pagina < paginas ? (
        <Link className="secondary-action admin-button" href={enlace(pagina + 1)} rel="next">
          Siguiente
        </Link>
      ) : (
        <span className="secondary-action admin-button" aria-disabled="true">
          Siguiente
        </span>
      )}
    </nav>
  );
}

// Pie de un historial de lectura: cuántas filas se ven y el enlace para traer
// las siguientes. El enlace lleva el cursor en la URL y el ancla de la última
// fila ya vista; es una navegación completa para que VolverAFila lleve la
// vista y el foco a esa fila y se siga leyendo desde ahí con teclado.
export function CargarMas({
  mostradas,
  total,
  href,
  tope,
  que,
  textoTope = "Para ver más, elige un año.",
}: {
  mostradas: number;
  total: number;
  href: string | null;
  tope: boolean;
  que: string;
  textoTope?: string;
}) {
  if (total === 0) return null;
  return (
    <div className="cargar-mas">
      <p role="status">
        {mostradas === total ? `${total} ${que}` : `${mostradas} de ${total} ${que}`}
      </p>
      {tope ? (
        <p className="admin-fact">{textoTope}</p>
      ) : href ? (
        <a className="secondary-action admin-button" href={href}>
          Cargar más
        </a>
      ) : null}
    </div>
  );
}

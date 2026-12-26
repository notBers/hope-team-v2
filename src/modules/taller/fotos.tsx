import { momentos } from "./validacion";
import { textoMomento } from "./estados";
import type { Foto } from "./tipos";

export function FotosTrabajo({ fotos, vacio = "Todavía no hay fotos." }: { fotos: Foto[]; vacio?: string }) {
  if (fotos.length === 0) return <p className="muted">{vacio}</p>;
  return (
    <div className="tll-fotos">
      {momentos
        .filter((m) => fotos.some((f) => f.momento === m))
        .map((m) => (
          <section key={m}>
            <h3>{textoMomento[m]}</h3>
            <ul>
              {fotos
                .filter((f) => f.momento === m)
                .map((f, i) => (
                  <li key={f.id}>
                    <a href={`/taller/foto/${f.id}`} target="_blank" rel="noopener">
                      {/* eslint-disable-next-line @next/next/no-img-element -- la imagen privada se sirve tras comprobar el acceso */}
                      <img src={`/taller/foto/${f.id}`} alt={`${textoMomento[m]}, foto ${i + 1}`} width={f.ancho} height={f.alto} loading="lazy" />
                    </a>
                  </li>
                ))}
            </ul>
          </section>
        ))}
    </div>
  );
}

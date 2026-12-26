import { textoTipoBici } from "./estados";
import type { Bicicleta } from "./tipos";
import { tiposBici } from "./validacion";

// Campos de una bicicleta, para el alta en mostrador, en el portal y al editar.
export function CamposBici({ bici, prefijo = "bici", completos = true }: { bici?: Bicicleta; prefijo?: string; completos?: boolean }) {
  const campo = (nombre: keyof Bicicleta & string, etiqueta: string, maximo: number, extra?: { inputMode?: "numeric"; placeholder?: string }) => (
    <div className="field">
      <label htmlFor={`${prefijo}-${nombre}`}>{etiqueta}</label>
      <input id={`${prefijo}-${nombre}`} name={nombre} maxLength={maximo} defaultValue={bici?.[nombre] ?? ""} autoComplete="off" {...extra} />
    </div>
  );
  return (
    <>
      <div className="tll-campos">
        {campo("marca", "Marca", 60, { placeholder: "Trek, Specialized…" })}
        {campo("modelo", "Modelo", 80, { placeholder: "Marlin 7" })}
        <div className="field">
          <label htmlFor={`${prefijo}-tipo`}>Tipo</label>
          <select id={`${prefijo}-tipo`} name="tipo_bici" defaultValue={bici?.tipo ?? "trail"}>
            {tiposBici.map((t) => (
              <option key={t} value={t}>
                {textoTipoBici[t]}
              </option>
            ))}
          </select>
        </div>
        {campo("color", "Color", 40)}
      </div>
      {completos ? (
        <details>
          <summary>Más datos de la bici</summary>
          <div className="tll-campos">
            {campo("anio", "Año", 4, { inputMode: "numeric" })}
            {campo("talla", "Talla", 20, { placeholder: "M, 17″…" })}
            {campo("rodada", "Rodada", 20, { placeholder: "29" })}
            {campo("serie", "Número de serie", 60)}
          </div>
          <div className="field">
            <label htmlFor={`${prefijo}-notas`}>Notas</label>
            <textarea id={`${prefijo}-notas`} name="notas" rows={2} maxLength={500} defaultValue={bici?.notas ?? ""} />
          </div>
        </details>
      ) : null}
    </>
  );
}

// Elegir una bici de la cuenta o registrar una nueva. Los campos de la nueva se
// muestran solo al elegirla (CSS), sin JavaScript.
export function ElegirBici({ bicis, idNueva, preferida }: { bicis: Bicicleta[]; idNueva: string; preferida?: string }) {
  const marcada = bicis.find((b) => b.id === preferida)?.id ?? bicis[0]?.id;
  return (
    <fieldset className="tll-bicis">
      <legend>Bicicleta</legend>
      {bicis.map((b) => (
        <label key={b.id} className="tll-bici-opcion">
          <input type="radio" name="bicicleta" value={b.id} defaultChecked={b.id === marcada} />
          <span>
            {b.marca} {b.modelo}
            <small>{[textoTipoBici[b.tipo], b.color, b.talla && `Talla ${b.talla}`].filter(Boolean).join(" · ")}</small>
          </span>
        </label>
      ))}
      <label className="tll-bici-opcion">
        <input type="radio" name="bicicleta" value="nueva" defaultChecked={bicis.length === 0} />
        <span>Otra bici</span>
      </label>
      <input type="hidden" name="bici_nueva" value={idNueva} />
      <div className="tll-bici-nueva">
        <CamposBici prefijo="nueva" />
      </div>
    </fieldset>
  );
}

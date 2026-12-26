"use client";

// Editor visual de reglas: construye la definición tipada (disparador,
// audiencia con grupos Y/O, exclusiones, plantilla, calendario y frecuencia).
// El servidor vuelve a validar todo; aquí no se escribe código ni SQL.

import { useActionState, useId, useState, startTransition, type FormEvent } from "react";
import { FormularioAccion } from "../../academia/admin/formulario-accion";
import type { EstadoFormulario } from "../../academia/admin/acciones";
import type { EstadoSimulacion } from "../acciones";
import { definicionInicial, describirDisparador } from "../definicion";
import {
  disparadoresPorProposito,
  propositos,
  textoCategoria,
  textoDeMotivo,
  textoDisparador,
  textoEstadoMeta,
  textoProposito,
  textoVariable,
  type Condicion,
  type Definicion,
  type Disparador,
  type EstadoMeta,
  type Grupo,
  type Proposito,
  type TipoDisparador,
} from "../tipos";

export type PlantillaOpcion = { clave: string; version: number; proposito: string; estado_meta: EstadoMeta; variables: string[]; cuerpo: string; categoria: "utility" | "marketing" | "authentication"; idioma: string };
export type OpcionesEditor = { grupos: { id: string; nombre: string; categoria: string }[]; categorias: { id: string; nombre: string }[]; familias: { id: string; nombre: string }[] };

type Props = {
  id: string | null;
  version: number | null;
  nombre: string;
  proposito: Proposito;
  definicion: Definicion | null;
  plantillas: PlantillaOpcion[];
  opciones: OpcionesEditor;
  editable: boolean;
  guardar: (previo: EstadoFormulario, form: FormData) => Promise<EstadoFormulario>;
  simular: (previo: EstadoSimulacion, form: FormData) => Promise<EstadoSimulacion>;
};

const dias = ["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"];
const campos = { familia: "Familia", grupo: "Grupo", categoria: "Categoría", deuda: "Deuda pendiente", mora_dias: "Días de mora", tipo_evento: "Tipo de evento" } as const;
type Campo = keyof typeof campos;
const deAgenda = ["antes_evento", "despues_evento", "evento_cambiado", "evento_cancelado"];

function condicionNueva(campo: Campo, opciones: OpcionesEditor): Condicion {
  switch (campo) {
    case "familia":
      return { tipo: "condicion", campo, op: "en", valor: opciones.familias.slice(0, 1).map((f) => f.id) };
    case "grupo":
      return { tipo: "condicion", campo, op: "en", valor: opciones.grupos.slice(0, 1).map((g) => g.id) };
    case "categoria":
      return { tipo: "condicion", campo, op: "en", valor: opciones.categorias.slice(0, 1).map((c) => c.id) };
    case "deuda":
      return { tipo: "condicion", campo, op: "mayor_o_igual", valor: 100 };
    case "mora_dias":
      return { tipo: "condicion", campo, op: "mayor_o_igual", valor: 1 };
    case "tipo_evento":
      return { tipo: "condicion", campo, op: "es", valor: "partido" };
  }
}

function disparadorNuevo(tipo: TipoDisparador, hoy: string): Disparador {
  switch (tipo) {
    case "fecha":
      return { tipo, fecha: hoy, hora: "09:00" };
    case "recurrencia":
      return { tipo, desde: hoy, hora: "09:00", cada: 1, unidad: "semanas" };
    case "vencimiento":
      return { tipo, momento: "antes", dias: 3 };
    case "antes_evento":
    case "despues_evento":
      return { tipo, cantidad: 1, unidad: "dias" };
    default:
      return { tipo } as Disparador;
  }
}

function CondicionEditor({ c, opciones, disparador, cambiar, quitar, ruta }: { c: Condicion; opciones: OpcionesEditor; disparador: string; cambiar: (c: Condicion) => void; quitar: () => void; ruta: string }) {
  const lista = c.campo === "familia" ? opciones.familias : c.campo === "grupo" ? opciones.grupos.map((g) => ({ id: g.id, nombre: g.categoria ? `${g.nombre} (${g.categoria})` : g.nombre })) : c.campo === "categoria" ? opciones.categorias : [];
  return (
    <li className="wa-condicion">
      <div className="field">
        <label htmlFor={`${ruta}-campo`}>Dato</label>
        <select id={`${ruta}-campo`} value={c.campo} onChange={(e) => cambiar(condicionNueva(e.target.value as Campo, opciones))}>
          {(Object.keys(campos) as Campo[])
            .filter((k) => k !== "tipo_evento" || deAgenda.includes(disparador))
            .map((k) => (
              <option key={k} value={k}>
                {campos[k]}
              </option>
            ))}
        </select>
      </div>
      {c.campo === "familia" || c.campo === "grupo" || c.campo === "categoria" ? (
        <>
          <div className="field">
            <label htmlFor={`${ruta}-op`}>Condición</label>
            <select id={`${ruta}-op`} value={c.op} onChange={(e) => cambiar({ ...c, op: e.target.value as "en" | "no_en" })}>
              <option value="en">es alguno de</option>
              <option value="no_en">no es ninguno de</option>
            </select>
          </div>
          <div className="field wa-valores">
            <label htmlFor={`${ruta}-valor`}>{campos[c.campo]}</label>
            <select
              id={`${ruta}-valor`}
              multiple
              size={Math.min(5, Math.max(2, lista.length))}
              value={c.valor}
              onChange={(e) => cambiar({ ...c, valor: [...e.target.selectedOptions].map((o) => o.value) })}
            >
              {lista.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.nombre}
                </option>
              ))}
            </select>
          </div>
        </>
      ) : null}
      {c.campo === "deuda" ? (
        <>
          <div className="field">
            <label htmlFor={`${ruta}-op`}>Condición</label>
            <select id={`${ruta}-op`} value={c.op} onChange={(e) => cambiar({ ...c, op: e.target.value as "mayor_o_igual" | "menor" })}>
              <option value="mayor_o_igual">al menos</option>
              <option value="menor">menos de</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${ruta}-valor`}>Importe (USD)</label>
            <input
              id={`${ruta}-valor`}
              type="number"
              min={0}
              step="0.01"
              value={(c.valor / 100).toFixed(2)}
              onChange={(e) => cambiar({ ...c, valor: Math.max(0, Math.round(Number(e.target.value || 0) * 100)) })}
            />
          </div>
        </>
      ) : null}
      {c.campo === "mora_dias" ? (
        <div className="field">
          <label htmlFor={`${ruta}-valor`}>Al menos (días)</label>
          <input id={`${ruta}-valor`} type="number" min={0} max={365} value={c.valor} onChange={(e) => cambiar({ ...c, valor: Math.max(0, Math.trunc(Number(e.target.value || 0))) })} />
        </div>
      ) : null}
      {c.campo === "tipo_evento" ? (
        <div className="field">
          <label htmlFor={`${ruta}-valor`}>Es</label>
          <select id={`${ruta}-valor`} value={c.valor} onChange={(e) => cambiar({ ...c, valor: e.target.value as "partido" | "entrenamiento" })}>
            <option value="partido">Partido</option>
            <option value="entrenamiento">Entrenamiento</option>
          </select>
        </div>
      ) : null}
      <button type="button" className="secondary-action admin-button wa-quitar" onClick={quitar} aria-label={`Quitar condición de ${campos[c.campo].toLowerCase()}`}>
        Quitar
      </button>
    </li>
  );
}

function GrupoEditor({ g, nivel, opciones, disparador, cambiar, quitar, ruta, titulo }: { g: Grupo; nivel: number; opciones: OpcionesEditor; disparador: string; cambiar: (g: Grupo) => void; quitar?: () => void; ruta: string; titulo: string }) {
  const actualizar = (i: number, e: Grupo | Condicion | null) => cambiar({ ...g, elementos: e === null ? g.elementos.filter((_, j) => j !== i) : g.elementos.map((x, j) => (j === i ? e : x)) });
  return (
    <fieldset className={`wa-grupo wa-nivel-${nivel}`}>
      <legend>{titulo}</legend>
      <div className="wa-grupo-cabecera">
        <div className="field">
          <label htmlFor={`${ruta}-union`}>Se cumple cuando</label>
          <select id={`${ruta}-union`} value={g.union} onChange={(e) => cambiar({ ...g, union: e.target.value as "y" | "o" })}>
            <option value="y">se cumplen todas (Y)</option>
            <option value="o">se cumple alguna (O)</option>
          </select>
        </div>
        {quitar ? (
          <button type="button" className="secondary-action admin-button wa-quitar" onClick={quitar}>
            Quitar grupo
          </button>
        ) : null}
      </div>
      {g.elementos.length === 0 ? <p className="empty-note">{nivel === 1 && titulo === "Audiencia" ? "Sin condiciones: todas las familias con número confirmado y autorización." : "Grupo vacío."}</p> : null}
      <ul className="wa-elementos">
        {g.elementos.map((e, i) =>
          e.tipo === "grupo" ? (
            <li key={i}>
              <GrupoEditor g={e} nivel={nivel + 1} opciones={opciones} disparador={disparador} cambiar={(x) => actualizar(i, x)} quitar={() => actualizar(i, null)} ruta={`${ruta}-${i}`} titulo={`Subgrupo ${i + 1}`} />
            </li>
          ) : (
            <CondicionEditor key={i} c={e} opciones={opciones} disparador={disparador} cambiar={(x) => actualizar(i, x)} quitar={() => actualizar(i, null)} ruta={`${ruta}-${i}`} />
          ),
        )}
      </ul>
      <div className="wa-acciones-grupo">
        <button type="button" className="secondary-action admin-button" disabled={g.elementos.length >= 12} onClick={() => cambiar({ ...g, elementos: [...g.elementos, condicionNueva("grupo", opciones)] })}>
          Añadir condición
        </button>
        {nivel < 3 ? (
          <button type="button" className="secondary-action admin-button" disabled={g.elementos.length >= 12} onClick={() => cambiar({ ...g, elementos: [...g.elementos, { tipo: "grupo", union: g.union === "y" ? "o" : "y", elementos: [] }] })}>
            Añadir subgrupo
          </button>
        ) : null}
      </div>
    </fieldset>
  );
}

function vistaPrevia(cuerpo: string, variables: string[]) {
  return cuerpo.replace(/\{\{(\d+)\}\}/g, (_, n: string) => `[${textoVariable[variables[Number(n) - 1]] ?? `variable ${n}`}]`);
}

function ResultadoSimulacion({ estado }: { estado: EstadoSimulacion }) {
  if (estado.error) return <p className="form-alert" role="alert">{estado.error}</p>;
  const r = estado.resumen;
  if (!r) return null;
  return (
    <div className="wa-simulacion" role="status">
      <p className="admin-fact">
        <strong>
          {r.mensajes} {r.mensajes === 1 ? "mensaje" : "mensajes"} a {r.familias} {r.familias === 1 ? "familia" : "familias"}
        </strong>{" "}
        en los próximos 30 días · {r.contactos} {r.contactos === 1 ? "número" : "números"} · máximo {r.maximoPorFamilia} por familia · {r.duplicados} ya en la cola
      </p>
      <p className="admin-fact">
        Costo estimado: {r.sinTarifa > 0 ? `${r.sinTarifa} mensajes sin tarifa vigente (no se enviarían)` : `US$ ${(r.costoMicros / 1_000_000).toFixed(4)}`}
        {r.categoria ? ` · categoría ${textoCategoria[r.categoria].toLowerCase()}` : ""}
        {!r.plantillaAprobada ? " · la plantilla no está aprobada: la regla no puede activarse" : ""}
      </p>
      {r.porDia.length > 0 ? (
        <table className="admin-table wa-tabla-compacta">
          <caption>Mensajes por día</caption>
          <thead>
            <tr>
              <th scope="col">Día</th>
              <th scope="col">Mensajes</th>
            </tr>
          </thead>
          <tbody>
            {r.porDia.map((d) => (
              <tr key={d.dia}>
                <th scope="row">{d.dia}</th>
                <td data-etiqueta="Mensajes">{d.mensajes}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {r.omisiones.length > 0 ? (
        <table className="admin-table wa-tabla-compacta">
          <caption>Exclusiones y motivos</caption>
          <thead>
            <tr>
              <th scope="col">Motivo</th>
              <th scope="col">Casos</th>
              <th scope="col">Familias (muestra)</th>
            </tr>
          </thead>
          <tbody>
            {r.omisiones.map((o) => (
              <tr key={o.motivo}>
                <th scope="row">{textoDeMotivo(o.motivo)}</th>
                <td data-etiqueta="Casos">{o.total}</td>
                <td data-etiqueta="Familias">{o.familias.join(", ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {r.destinatarios.length > 0 ? (
        <details>
          <summary>Destinatarios ({r.destinatarios.length})</summary>
          <ul className="wa-destinatarios">
            {r.destinatarios.slice(0, 200).map((d) => (
              <li key={d.familia + d.primero}>
                {d.familia}: {d.mensajes} {d.mensajes === 1 ? "mensaje" : "mensajes"}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
      {r.ejemplo ? (
        <p className="admin-fact">
          Ejemplo para {r.ejemplo.familia}: {Object.entries(r.ejemplo.variables).map(([k, v]) => `${textoVariable[k] ?? k}: ${v}`).join(" · ")}
        </p>
      ) : null}
    </div>
  );
}

export function EditorRegla({ id, version, nombre: nombreInicial, proposito: propositoInicial, definicion: inicial, plantillas, opciones, editable, guardar, simular }: Props) {
  const hoy = new Date().toISOString().slice(0, 10);
  const deProposito = (p: Proposito) => plantillas.filter((x) => x.proposito === p);
  const [proposito, setProposito] = useState<Proposito>(propositoInicial);
  const [nombre, setNombre] = useState(nombreInicial);
  const [d, setD] = useState<Definicion>(inicial ?? definicionInicial(propositoInicial, deProposito(propositoInicial)[0]?.clave ?? ""));
  const [simulacion, simularAhora, simulando] = useActionState<EstadoSimulacion, FormData>(simular, {});
  const idBase = useId();
  const plantilla = plantillas.find((p) => p.clave === d.plantilla);
  const json = JSON.stringify(d);

  function cambiarProposito(p: Proposito) {
    setProposito(p);
    setD(definicionInicial(p, deProposito(p)[0]?.clave ?? ""));
  }

  function enviarSimulacion(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const datos = new FormData(e.currentTarget);
    startTransition(() => simularAhora(datos));
  }

  const cal = d.calendario;
  const disp = d.disparador;
  const repetible = disp.tipo === "vencimiento" || disp.tipo === "fecha";

  return (
    <div className="wa-editor">
      <fieldset className="wa-bloque" disabled={!editable}>
        <legend>1. Qué y cuándo</legend>
        <div className="wa-fila">
          <div className="field">
            <label htmlFor={`${idBase}-nombre`}>Nombre de la regla</label>
            <input id={`${idBase}-nombre`} value={nombre} maxLength={80} onChange={(e) => setNombre(e.target.value)} required />
          </div>
          <div className="field">
            <label htmlFor={`${idBase}-proposito`}>Propósito</label>
            <select id={`${idBase}-proposito`} value={proposito} disabled={id !== null} onChange={(e) => cambiarProposito(e.target.value as Proposito)}>
              {propositos.map((p) => (
                <option key={p} value={p}>
                  {textoProposito[p]}
                </option>
              ))}
            </select>
          </div>
          <div className="field">
            <label htmlFor={`${idBase}-disparador`}>Se envía</label>
            <select id={`${idBase}-disparador`} value={disp.tipo} onChange={(e) => setD({ ...d, disparador: disparadorNuevo(e.target.value as TipoDisparador, hoy), frecuencia: { ...d.frecuencia, maximo: 1 } })}>
              {disparadoresPorProposito[proposito].map((t) => (
                <option key={t} value={t}>
                  {textoDisparador[t]}
                </option>
              ))}
            </select>
          </div>
        </div>
        <div className="wa-fila">
          {disp.tipo === "fecha" ? (
            <>
              <div className="field">
                <label htmlFor={`${idBase}-fecha`}>Fecha</label>
                <input id={`${idBase}-fecha`} type="date" value={disp.fecha} onChange={(e) => setD({ ...d, disparador: { ...disp, fecha: e.target.value } })} />
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-hora`}>Hora (Quito)</label>
                <input id={`${idBase}-hora`} type="time" value={disp.hora} onChange={(e) => setD({ ...d, disparador: { ...disp, hora: e.target.value } })} />
              </div>
            </>
          ) : null}
          {disp.tipo === "recurrencia" ? (
            <>
              <div className="field">
                <label htmlFor={`${idBase}-desde`}>Desde</label>
                <input id={`${idBase}-desde`} type="date" value={disp.desde} onChange={(e) => setD({ ...d, disparador: { ...disp, desde: e.target.value } })} />
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-cada`}>Cada</label>
                <input id={`${idBase}-cada`} type="number" min={1} max={12} value={disp.cada} onChange={(e) => setD({ ...d, disparador: { ...disp, cada: Math.trunc(Number(e.target.value || 1)) } })} />
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-unidad`}>Unidad</label>
                <select id={`${idBase}-unidad`} value={disp.unidad} onChange={(e) => setD({ ...d, disparador: { ...disp, unidad: e.target.value as "dias" | "semanas" | "meses" } })}>
                  <option value="dias">días</option>
                  <option value="semanas">semanas</option>
                  <option value="meses">meses</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-hora`}>Hora (Quito)</label>
                <input id={`${idBase}-hora`} type="time" value={disp.hora} onChange={(e) => setD({ ...d, disparador: { ...disp, hora: e.target.value } })} />
              </div>
            </>
          ) : null}
          {disp.tipo === "vencimiento" ? (
            <>
              <div className="field">
                <label htmlFor={`${idBase}-dias`}>Días</label>
                <input id={`${idBase}-dias`} type="number" min={0} max={60} value={disp.dias} onChange={(e) => setD({ ...d, disparador: { ...disp, dias: Math.trunc(Number(e.target.value || 0)) } })} />
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-momento`}>Respecto al vencimiento</label>
                <select id={`${idBase}-momento`} value={disp.momento} onChange={(e) => setD({ ...d, disparador: { ...disp, momento: e.target.value as "antes" | "despues" } })}>
                  <option value="antes">antes</option>
                  <option value="despues">después</option>
                </select>
              </div>
            </>
          ) : null}
          {disp.tipo === "antes_evento" || disp.tipo === "despues_evento" ? (
            <>
              <div className="field">
                <label htmlFor={`${idBase}-cantidad`}>Cantidad</label>
                <input id={`${idBase}-cantidad`} type="number" min={1} max={disp.unidad === "horas" ? 72 : 30} value={disp.cantidad} onChange={(e) => setD({ ...d, disparador: { ...disp, cantidad: Math.trunc(Number(e.target.value || 1)) } })} />
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-unidad`}>Unidad</label>
                <select id={`${idBase}-unidad`} value={disp.unidad} onChange={(e) => setD({ ...d, disparador: { ...disp, unidad: e.target.value as "horas" | "dias" } })}>
                  <option value="horas">horas</option>
                  <option value="dias">días</option>
                </select>
              </div>
            </>
          ) : null}
        </div>
        <p className="admin-fact">{describirDisparador(disp)}.{proposito === "cobros" ? " Se detiene en cuanto la deuda queda pagada o compensada; los hermanos van en un solo mensaje por cuenta." : ""}</p>
      </fieldset>

      <fieldset className="wa-bloque" disabled={!editable}>
        <legend>2. A quién</legend>
        <GrupoEditor g={d.audiencia} nivel={1} opciones={opciones} disparador={disp.tipo} cambiar={(g) => setD({ ...d, audiencia: g })} ruta={`${idBase}-aud`} titulo="Audiencia" />
        {d.exclusiones ? (
          <GrupoEditor g={d.exclusiones} nivel={1} opciones={opciones} disparador={disp.tipo} cambiar={(g) => setD({ ...d, exclusiones: g })} quitar={() => setD({ ...d, exclusiones: null })} ruta={`${idBase}-exc`} titulo="Exclusiones" />
        ) : (
          <button type="button" className="secondary-action admin-button" onClick={() => setD({ ...d, exclusiones: { tipo: "grupo", union: "o", elementos: [condicionNueva("familia", opciones)] } })}>
            Añadir exclusiones
          </button>
        )}
        <p className="admin-fact">Solo reciben los números confirmados desde el portal con autorización para este tipo de mensaje. Una baja se aplica de inmediato.</p>
      </fieldset>

      <fieldset className="wa-bloque" disabled={!editable}>
        <legend>3. Mensaje</legend>
        <div className="field">
          <label htmlFor={`${idBase}-plantilla`}>Plantilla</label>
          <select id={`${idBase}-plantilla`} value={d.plantilla} onChange={(e) => setD({ ...d, plantilla: e.target.value })}>
            {deProposito(proposito).length === 0 ? <option value="">No hay plantillas para este propósito</option> : null}
            {deProposito(proposito).map((p) => (
              <option key={p.clave} value={p.clave}>
                {p.clave} · v{p.version} · {textoEstadoMeta[p.estado_meta]}
              </option>
            ))}
          </select>
        </div>
        {plantilla ? (
          <div className="wa-vista-previa" aria-label="Vista previa del mensaje">
            <p>{vistaPrevia(plantilla.cuerpo, plantilla.variables)}</p>
            <p className="admin-fact">
              {plantilla.idioma} · {textoCategoria[plantilla.categoria]} · {textoEstadoMeta[plantilla.estado_meta]}
              {plantilla.estado_meta !== "aprobada" ? " · hasta que Meta la apruebe, la regla solo puede quedar en borrador" : ""}
            </p>
          </div>
        ) : null}
      </fieldset>

      <fieldset className="wa-bloque" disabled={!editable}>
        <legend>4. Calendario y frecuencia</legend>
        <div className="wa-fila">
          <div className="field">
            <label htmlFor={`${idBase}-cal-desde`}>Vigente desde</label>
            <input id={`${idBase}-cal-desde`} type="date" value={cal.desde ?? ""} onChange={(e) => setD({ ...d, calendario: { ...cal, desde: e.target.value || null } })} />
          </div>
          <div className="field">
            <label htmlFor={`${idBase}-cal-hasta`}>Hasta</label>
            <input id={`${idBase}-cal-hasta`} type="date" value={cal.hasta ?? ""} onChange={(e) => setD({ ...d, calendario: { ...cal, hasta: e.target.value || null } })} />
          </div>
          <div className="field">
            <label htmlFor={`${idBase}-hora-desde`}>Enviar desde (Quito)</label>
            <input id={`${idBase}-hora-desde`} type="time" value={cal.hora_desde} onChange={(e) => setD({ ...d, calendario: { ...cal, hora_desde: e.target.value } })} />
          </div>
          <div className="field">
            <label htmlFor={`${idBase}-hora-hasta`}>Enviar hasta (Quito)</label>
            <input id={`${idBase}-hora-hasta`} type="time" value={cal.hora_hasta} onChange={(e) => setD({ ...d, calendario: { ...cal, hora_hasta: e.target.value } })} />
          </div>
        </div>
        <fieldset className="choice-row wa-dias">
          <legend>Días permitidos</legend>
          {dias.map((nombreDia, i) => (
            <label key={nombreDia} className="choice">
              <input
                type="checkbox"
                checked={cal.dias.includes(i + 1)}
                onChange={(e) => setD({ ...d, calendario: { ...cal, dias: e.target.checked ? [...cal.dias, i + 1].sort() : cal.dias.filter((x) => x !== i + 1) } })}
              />{" "}
              {nombreDia}
            </label>
          ))}
        </fieldset>
        <div className="wa-silencios">
          <p className="admin-fact">Períodos de silencio (vacaciones, feriados): no se envía nada.</p>
          {cal.silencios.map((s, i) => (
            <div key={i} className="wa-fila">
              <div className="field">
                <label htmlFor={`${idBase}-sil-${i}-desde`}>Silencio {i + 1} desde</label>
                <input id={`${idBase}-sil-${i}-desde`} type="date" value={s.desde} onChange={(e) => setD({ ...d, calendario: { ...cal, silencios: cal.silencios.map((x, j) => (j === i ? { ...x, desde: e.target.value } : x)) } })} />
              </div>
              <div className="field">
                <label htmlFor={`${idBase}-sil-${i}-hasta`}>Hasta</label>
                <input id={`${idBase}-sil-${i}-hasta`} type="date" value={s.hasta} onChange={(e) => setD({ ...d, calendario: { ...cal, silencios: cal.silencios.map((x, j) => (j === i ? { ...x, hasta: e.target.value } : x)) } })} />
              </div>
              <button type="button" className="secondary-action admin-button wa-quitar" onClick={() => setD({ ...d, calendario: { ...cal, silencios: cal.silencios.filter((_, j) => j !== i) } })}>
                Quitar
              </button>
            </div>
          ))}
          <button type="button" className="secondary-action admin-button" disabled={cal.silencios.length >= 12} onClick={() => setD({ ...d, calendario: { ...cal, silencios: [...cal.silencios, { desde: hoy, hasta: hoy }] } })}>
            Añadir silencio
          </button>
        </div>
        <div className="wa-fila">
          <div className="field">
            <label htmlFor={`${idBase}-maximo`}>Envíos por ocurrencia</label>
            <input id={`${idBase}-maximo`} type="number" min={1} max={repetible ? 5 : 1} value={d.frecuencia.maximo} disabled={!repetible} onChange={(e) => setD({ ...d, frecuencia: { ...d.frecuencia, maximo: Math.trunc(Number(e.target.value || 1)) } })} />
          </div>
          <div className="field">
            <label htmlFor={`${idBase}-intervalo`}>Días entre repeticiones</label>
            <input id={`${idBase}-intervalo`} type="number" min={1} max={60} value={d.frecuencia.intervalo_dias} disabled={!repetible || d.frecuencia.maximo === 1} onChange={(e) => setD({ ...d, frecuencia: { ...d.frecuencia, intervalo_dias: Math.trunc(Number(e.target.value || 1)) } })} />
          </div>
        </div>
      </fieldset>

      {editable ? (
        <FormularioAccion accion={guardar} boton={id ? "Guardar nueva versión" : "Crear regla en borrador"} enviando="Guardando…" etiqueta="Guardar regla">
          <input type="hidden" name="nombre" value={nombre} />
          <input type="hidden" name="proposito" value={proposito} />
          <input type="hidden" name="definicion" value={json} />
          {version !== null ? <input type="hidden" name="version" value={version} /> : null}
          <div className="field">
            <label htmlFor={`${idBase}-nota`}>Nota del cambio (opcional)</label>
            <input id={`${idBase}-nota`} name="nota" maxLength={200} autoComplete="off" />
          </div>
        </FormularioAccion>
      ) : null}

      <section className="wa-bloque" aria-labelledby={`${idBase}-sim`}>
        <h2 id={`${idBase}-sim`}>Simulación de 30 días</h2>
        <p className="admin-fact">Usa los datos de hoy y el mismo motor que la cola. No escribe nada ni envía mensajes.</p>
        <form onSubmit={enviarSimulacion} aria-label="Simular 30 días" className="admin-form">
          <input type="hidden" name="nombre" value={nombre || "Simulación"} />
          <input type="hidden" name="proposito" value={proposito} />
          <input type="hidden" name="definicion" value={json} />
          <div className="admin-form-actions">
            <button type="submit" className="secondary-action admin-button" disabled={simulando}>
              {simulando ? "Simulando…" : "Simular 30 días"}
            </button>
          </div>
        </form>
        <ResultadoSimulacion estado={simulacion} />
      </section>
    </div>
  );
}

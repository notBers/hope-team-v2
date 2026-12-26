"use client";

import { useRouter } from "next/navigation";
import { useId, useRef, useState, type FormEvent } from "react";
import { maximoPorEnvio, tamanoMaximoEntrada, tiposAceptados } from "./reglas";

type Resultado = { nombre: string; estado: "pendiente" | "subiendo" | "ok" | "error"; mensaje?: string };

// Carga varias fotos de una vez. Cada archivo se envía por separado: un fallo
// no detiene el resto y la lista dice qué pasó con cada uno.
export function CargadorFotos({ albumId }: { albumId: string }) {
  const router = useRouter();
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const [resultados, setResultados] = useState<Resultado[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [aviso, setAviso] = useState<string | null>(null);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const archivos = Array.from(entrada.current?.files ?? []);
    if (archivos.length === 0) {
      setAviso("Elige al menos una foto.");
      return;
    }
    if (archivos.length > maximoPorEnvio) {
      setAviso(`Elige como máximo ${maximoPorEnvio} fotos por envío.`);
      return;
    }
    setAviso(null);
    setEnviando(true);
    const lista: Resultado[] = archivos.map((a) => ({ nombre: a.name, estado: "pendiente" }));
    setResultados([...lista]);
    for (const [i, archivo] of archivos.entries()) {
      lista[i] = { ...lista[i], estado: "subiendo" };
      setResultados([...lista]);
      if (archivo.size > tamanoMaximoEntrada) {
        lista[i] = { ...lista[i], estado: "error", mensaje: "La foto pesa más de 10 MB." };
        setResultados([...lista]);
        continue;
      }
      const datos = new FormData();
      datos.append("foto", archivo);
      try {
        const r = await fetch(`/api/galeria/${albumId}/fotos`, { method: "POST", body: datos });
        const cuerpo = (await r.json().catch(() => ({}))) as { error?: string };
        lista[i] = r.ok ? { ...lista[i], estado: "ok" } : { ...lista[i], estado: "error", mensaje: cuerpo.error ?? "No se pudo subir la foto." };
      } catch {
        lista[i] = { ...lista[i], estado: "error", mensaje: "Sin conexión. Vuelve a intentarlo." };
      }
      setResultados([...lista]);
    }
    setEnviando(false);
    if (entrada.current) entrada.current.value = "";
    router.refresh();
  }

  const subidas = resultados.filter((r) => r.estado === "ok").length;
  const fallidas = resultados.filter((r) => r.estado === "error").length;
  const terminado = !enviando && resultados.length > 0;

  return (
    <form className="admin-form galeria-cargador" onSubmit={enviar} aria-label="Añadir fotos" noValidate>
      <div className="field">
        <label htmlFor={`${id}-fotos`}>Fotos</label>
        <input ref={entrada} id={`${id}-fotos`} name="fotos" type="file" accept={tiposAceptados} multiple disabled={enviando} aria-describedby={`${id}-ayuda`} />
        <p id={`${id}-ayuda`} className="field-help">
          JPG, PNG o WebP de hasta 10 MB, hasta {maximoPorEnvio} por envío. Se guardan sin datos de ubicación ni de la cámara.
        </p>
      </div>
      <div className="admin-form-actions">
        <button type="submit" className="primary-action admin-button" disabled={enviando}>
          {enviando ? "Subiendo…" : "Subir fotos"}
        </button>
        {aviso ? (
          <p className="form-alert" role="alert">
            {aviso}
          </p>
        ) : null}
        {terminado ? (
          <p className={fallidas > 0 ? "form-alert" : "form-ok"} role="status">
            {subidas === 1 ? "1 foto subida" : `${subidas} fotos subidas`}
            {fallidas > 0 ? `; ${fallidas} con error. Revisa la lista.` : "."}
          </p>
        ) : null}
      </div>
      {resultados.length > 0 ? (
        <ul className="galeria-resultados" aria-label="Resultado de cada foto">
          {resultados.map((r, i) => (
            <li key={`${r.nombre}-${i}`} className={`is-${r.estado}`}>
              <span className="galeria-resultado-nombre">{r.nombre}</span>
              <span>{r.estado === "ok" ? "Subida" : r.estado === "error" ? r.mensaje : r.estado === "subiendo" ? "Subiendo…" : "En espera"}</span>
            </li>
          ))}
        </ul>
      ) : null}
    </form>
  );
}

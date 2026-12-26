"use client";

import { useRouter } from "next/navigation";
import { useId, useState, type ChangeEvent } from "react";
import { Icono } from "../../shared/iconos";
import { subirFoto } from "./acciones";
import { textoMomento } from "./estados";
import { reducirFoto } from "./reducir-foto";
import type { Momento } from "./tipos";

// Cámara o galería. Cada foto se envía por separado al elegirla: si una falla,
// las demás siguen.
export function SubirFotos({ voucherId, momentos, inicial }: { voucherId: string; momentos: Momento[]; inicial?: Momento }) {
  const router = useRouter();
  const id = useId();
  const [momento, setMomento] = useState<Momento>(inicial ?? momentos[0]);
  const [avance, setAvance] = useState<string | null>(null);
  const [resultado, setResultado] = useState<{ error?: string; ok?: string }>({});

  async function elegir(evento: ChangeEvent<HTMLInputElement>) {
    const entrada = evento.currentTarget;
    const archivos = Array.from(entrada.files ?? []).slice(0, 8);
    if (archivos.length === 0) return;
    setResultado({});
    let subidas = 0;
    let fallo: string | undefined;
    for (const [i, archivo] of archivos.entries()) {
      setAvance(archivos.length === 1 ? "Subiendo foto…" : `Subiendo ${i + 1} de ${archivos.length}…`);
      const datos = new FormData();
      datos.set("momento", momento);
      datos.set("foto", await reducirFoto(archivo));
      try {
        const salida = await subirFoto(voucherId, datos);
        if ("error" in salida) fallo = salida.error;
        else subidas++;
      } catch {
        fallo = "Sin conexión. Vuelve a intentarlo.";
      }
    }
    entrada.value = "";
    setAvance(null);
    setResultado({ error: fallo, ok: subidas > 0 ? (subidas === 1 ? "Foto guardada." : `${subidas} fotos guardadas.`) : undefined });
    router.refresh();
  }

  const ocupado = avance !== null;
  return (
    <div className="tll-subir">
      {momentos.length > 1 ? (
        <div className="field">
          <label htmlFor={`${id}-momento`}>Momento</label>
          <select id={`${id}-momento`} value={momento} onChange={(e) => setMomento(e.target.value as Momento)}>
            {momentos.map((m) => (
              <option key={m} value={m}>
                {textoMomento[m]}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div className="tll-subir-botones">
        <label className="secondary-action admin-button tll-archivo" data-ocupado={ocupado || undefined}>
          <Icono nombre="camara" tamano={18} />
          Tomar foto
          <input type="file" accept="image/*" capture="environment" onChange={elegir} disabled={ocupado} />
        </label>
        <label className="secondary-action admin-button tll-archivo" data-ocupado={ocupado || undefined}>
          <Icono nombre="imagen" tamano={18} />
          Elegir fotos
          <input type="file" accept="image/*" multiple onChange={elegir} disabled={ocupado} />
        </label>
      </div>
      <p role="status" className="field-help">
        {avance ?? resultado.ok ?? ""}
      </p>
      {resultado.error ? (
        <p className="form-alert" role="alert">
          {resultado.error}
        </p>
      ) : null}
    </div>
  );
}

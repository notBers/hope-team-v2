"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { solicitarTrabajo, subirFoto } from "./acciones";
import { reducirFoto } from "./reducir-foto";

const maximo = 6;

// Alta desde el portal: primero se crea el voucher y luego suben las fotos, una
// por una. Si una foto falla, el trabajo ya quedó pedido y se dice.
export function SolicitudDeServicio({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [fotos, setFotos] = useState<{ archivo: File; url: string }[]>([]);
  const [estado, setEstado] = useState<string | null>(null);
  const [fallo, setFallo] = useState<string | null>(null);
  const [creado, setCreado] = useState<string | null>(null);

  useEffect(() => () => fotos.forEach((f) => URL.revokeObjectURL(f.url)), [fotos]);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    setFallo(null);
    setEstado("Enviando tu solicitud…");
    try {
      const salida = await solicitarTrabajo(new FormData(formulario));
      if ("error" in salida) {
        setEstado(null);
        setFallo(salida.error);
        const campo = salida.campo ? formulario.elements.namedItem(salida.campo) : null;
        if (campo instanceof HTMLElement) campo.focus();
        return;
      }
      let perdidas = 0;
      for (const [i, foto] of fotos.entries()) {
        setEstado(`Subiendo foto ${i + 1} de ${fotos.length}…`);
        const datos = new FormData();
        datos.set("momento", "solicitud");
        datos.set("foto", await reducirFoto(foto.archivo));
        const subida = await subirFoto(salida.id, datos).catch(() => ({ error: "Sin conexión." }));
        if ("error" in subida) perdidas++;
      }
      if (perdidas > 0) {
        setEstado(null);
        setCreado(salida.id);
        setFallo(`Tu solicitud se envió, pero ${perdidas === 1 ? "una foto no subió" : `${perdidas} fotos no subieron`}. Puedes agregarlas desde el trabajo.`);
        return;
      }
      router.push(`/portal/taller/${salida.id}`);
    } catch {
      setEstado(null);
      setFallo("No se pudo enviar. Revisa tu conexión e inténtalo de nuevo.");
    }
  }

  return (
    <form className="admin-form tll-alta" onSubmit={enviar} noValidate>
      {children}
      <div className="field">
        <label htmlFor="fotos-solicitud">Fotos (opcional, hasta {maximo})</label>
        <input
          id="fotos-solicitud"
          type="file"
          accept="image/*"
          multiple
          onChange={(e) => setFotos(Array.from(e.target.files ?? []).slice(0, maximo).map((archivo) => ({ archivo, url: URL.createObjectURL(archivo) })))}
        />
        {fotos.length > 0 ? (
          <ul className="tll-previas" aria-label="Fotos elegidas">
            {fotos.map((f, i) => (
              <li key={f.url}>
                {/* eslint-disable-next-line @next/next/no-img-element -- vista local del archivo elegido */}
                <img src={f.url} alt={`Foto elegida ${i + 1}`} />
              </li>
            ))}
          </ul>
        ) : null}
      </div>
      <div className="admin-form-actions">
        {creado ? (
          <button type="button" className="primary-action admin-button" onClick={() => router.push(`/portal/taller/${creado}`)}>
            Ver mi solicitud
          </button>
        ) : (
          <button type="submit" className="primary-action admin-button" disabled={estado !== null}>
            Pedir servicio
          </button>
        )}
        <p role="status" className="muted">
          {estado}
        </p>
        {fallo ? (
          <p className="form-alert" role="alert">
            {fallo}
          </p>
        ) : null}
      </div>
    </form>
  );
}

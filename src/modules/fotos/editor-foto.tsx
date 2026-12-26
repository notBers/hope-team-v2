"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { tamanoMaximoFoto, tiposFotoAceptados } from "./reglas";

type Seleccion = { url: string; ancho: number; alto: number };
// Centro del recorte en fracciones de la imagen y acercamiento (1 = encuadre completo).
type Encuadre = { cx: number; cy: number; zoom: number };

const zoomMaximo = 4;
const tiposPermitidos = ["image/jpeg", "image/png", "image/webp"];

function limitar(valor: number, minimo: number, maximo: number) {
  return Math.min(maximo, Math.max(minimo, valor));
}

// Tamaño del recorte 3:4 en fracciones de la imagen para un acercamiento.
function tamanoRecorte(seleccion: Seleccion, zoom: number) {
  const ancha = seleccion.ancho * 4 > seleccion.alto * 3;
  const cw = ancha ? (3 * seleccion.alto) / (4 * seleccion.ancho) : 1;
  const ch = ancha ? 1 : (4 * seleccion.ancho) / (3 * seleccion.alto);
  return { cw: cw / zoom, ch: ch / zoom };
}

function ajustar(seleccion: Seleccion, encuadre: Encuadre): Encuadre {
  const zoom = limitar(encuadre.zoom, 1, zoomMaximo);
  const { cw, ch } = tamanoRecorte(seleccion, zoom);
  return { zoom, cx: limitar(encuadre.cx, cw / 2, 1 - cw / 2), cy: limitar(encuadre.cy, ch / 2, 1 - ch / 2) };
}

const redondear = (valor: number) => String(Math.round(valor * 1e6) / 1e6);

// Selector con recorte 3:4: la imagen se mueve arrastrando o con las flechas y
// se acerca con el control deslizante. El marco es la vista previa del
// resultado; el servidor aplica el mismo recorte a la imagen original.
export function EditorFoto({ etiqueta, alCambiar }: { etiqueta: string; alCambiar?: () => void }) {
  const id = useId();
  const entrada = useRef<HTMLInputElement>(null);
  const marco = useRef<HTMLDivElement>(null);
  const arrastre = useRef<{ x: number; y: number; inicio: Encuadre } | null>(null);
  const [seleccion, setSeleccion] = useState<Seleccion | null>(null);
  const [encuadre, setEncuadre] = useState<Encuadre>({ cx: 0.5, cy: 0.5, zoom: 1 });
  const [aviso, setAviso] = useState<string | null>(null);

  // Al guardar, el formulario se reinicia: se descarta la selección.
  useEffect(() => {
    const formulario = entrada.current?.form;
    if (!formulario) return;
    const limpiar = () => setSeleccion(null);
    // Al enviar, el aviso local deja paso a la respuesta del servidor.
    const enviar = () => setAviso(null);
    formulario.addEventListener("reset", limpiar);
    formulario.addEventListener("submit", enviar);
    return () => {
      formulario.removeEventListener("reset", limpiar);
      formulario.removeEventListener("submit", enviar);
    };
  }, []);

  useEffect(() => () => {
    if (seleccion) URL.revokeObjectURL(seleccion.url);
  }, [seleccion]);

  function descartar(mensaje: string | null) {
    setSeleccion(null);
    setAviso(mensaje);
    if (entrada.current) entrada.current.value = "";
  }

  function elegir() {
    alCambiar?.();
    const archivo = entrada.current?.files?.[0];
    if (!archivo) return descartar(null);
    if (!tiposPermitidos.includes(archivo.type)) return descartar("Elige una foto en JPG, PNG o WebP.");
    if (archivo.size > tamanoMaximoFoto) return descartar("La foto pesa más de 4 MB. Elige una más liviana.");
    const url = URL.createObjectURL(archivo);
    const imagen = new Image();
    imagen.onload = () => {
      setAviso(null);
      setEncuadre({ cx: 0.5, cy: 0.5, zoom: 1 });
      setSeleccion({ url, ancho: imagen.naturalWidth, alto: imagen.naturalHeight });
    };
    imagen.onerror = () => {
      URL.revokeObjectURL(url);
      descartar("No pudimos abrir la foto. Elige otra imagen.");
    };
    imagen.src = url;
  }

  function mover(dx: number, dy: number, desde: Encuadre) {
    if (!seleccion) return;
    const { cw, ch } = tamanoRecorte(seleccion, desde.zoom);
    setEncuadre(ajustar(seleccion, { ...desde, cx: desde.cx + dx * cw, cy: desde.cy + dy * ch }));
  }

  function teclado(evento: KeyboardEvent<HTMLDivElement>) {
    const paso = evento.shiftKey ? 0.2 : 0.05;
    const direcciones: Record<string, [number, number]> = {
      ArrowLeft: [-paso, 0],
      ArrowRight: [paso, 0],
      ArrowUp: [0, -paso],
      ArrowDown: [0, paso],
    };
    const direccion = direcciones[evento.key];
    if (direccion) {
      evento.preventDefault();
      mover(direccion[0], direccion[1], encuadre);
    } else if ((evento.key === "+" || evento.key === "-") && seleccion) {
      evento.preventDefault();
      setEncuadre(ajustar(seleccion, { ...encuadre, zoom: encuadre.zoom + (evento.key === "+" ? 0.25 : -0.25) }));
    }
  }

  function empezarArrastre(evento: PointerEvent<HTMLDivElement>) {
    evento.currentTarget.setPointerCapture(evento.pointerId);
    arrastre.current = { x: evento.clientX, y: evento.clientY, inicio: encuadre };
  }

  function arrastrar(evento: PointerEvent<HTMLDivElement>) {
    const actual = arrastre.current;
    const caja = marco.current;
    if (!actual || !caja) return;
    // Arrastrar la imagen hacia la derecha muestra lo que está a su izquierda.
    const dx = -(evento.clientX - actual.x) / caja.clientWidth;
    const dy = -(evento.clientY - actual.y) / caja.clientHeight;
    mover(dx, dy, actual.inicio);
  }

  const recorte = seleccion ? tamanoRecorte(seleccion, encuadre.zoom) : null;

  return (
    <div className="editor-foto">
      <div className="field">
        <label htmlFor={`${id}-foto`}>{etiqueta}</label>
        <input
          ref={entrada}
          id={`${id}-foto`}
          name="foto"
          type="file"
          accept={tiposFotoAceptados}
          onChange={elegir}
          aria-describedby={`${id}-ayuda`}
        />
        <p id={`${id}-ayuda`} className="muted">
          JPG, PNG o WebP, hasta 4 MB. Se guarda recortada en vertical y sin datos de ubicación.
        </p>
        {aviso ? (
          <p className="form-alert" role="alert">
            {aviso}
          </p>
        ) : null}
      </div>
      {seleccion && recorte ? (
        <div className="editor-foto-recorte">
          <div
            ref={marco}
            className="editor-foto-marco"
            role="group"
            tabIndex={0}
            aria-label="Vista previa del recorte"
            aria-describedby={`${id}-mover`}
            onKeyDown={teclado}
            onPointerDown={empezarArrastre}
            onPointerMove={arrastrar}
            onPointerUp={() => (arrastre.current = null)}
            onPointerCancel={() => (arrastre.current = null)}
          >
            {/* Vista local del archivo elegido: todavía no se ha subido. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={seleccion.url}
              alt=""
              draggable={false}
              style={{
                width: `${100 / recorte.cw}%`,
                height: `${100 / recorte.ch}%`,
                left: `${(-(encuadre.cx - recorte.cw / 2) / recorte.cw) * 100}%`,
                top: `${(-(encuadre.cy - recorte.ch / 2) / recorte.ch) * 100}%`,
              }}
            />
          </div>
          <div className="editor-foto-controles">
            <p id={`${id}-mover`} className="muted">
              Arrastra la foto o usa las flechas para encuadrarla.
            </p>
            <div className="field">
              <label htmlFor={`${id}-zoom`}>Acercar</label>
              <input
                id={`${id}-zoom`}
                type="range"
                min={1}
                max={zoomMaximo}
                step={0.05}
                value={encuadre.zoom}
                onChange={(e) => setEncuadre(ajustar(seleccion, { ...encuadre, zoom: Number(e.target.value) }))}
              />
            </div>
            <button type="button" className="secondary-action admin-button" onClick={() => descartar(null)}>
              Cancelar
            </button>
          </div>
          <input type="hidden" name="recorte_x" value={redondear(encuadre.cx - recorte.cw / 2)} />
          <input type="hidden" name="recorte_y" value={redondear(encuadre.cy - recorte.ch / 2)} />
          <input type="hidden" name="recorte_ancho" value={redondear(recorte.cw)} />
          <input type="hidden" name="recorte_alto" value={redondear(recorte.ch)} />
        </div>
      ) : null}
    </div>
  );
}

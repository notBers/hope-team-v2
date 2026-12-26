"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icono, type NombreIcono } from "./iconos";
import { Marca } from "./marca";

export type Enlace = {
  href: string;
  texto: string;
  icono: NombreIcono;
  // Rutas que pertenecen a esta sección sin colgar de su href (p. ej. la ficha de un alumno desde Inicio).
  tambien?: string[];
};
export type Grupo = { titulo?: string; enlaces: Enlace[] };
export type Cuenta = { rol: string; identificador?: string | null; cerrarSesion: () => Promise<void> };

const ESCRITORIO = "(min-width: 1001px)";

function esActivo(ruta: string, enlace: Enlace) {
  return [enlace.href, ...(enlace.tambien ?? [])].some((base) => ruta === base || ruta.startsWith(`${base}/`));
}

function enfocar(elemento: HTMLElement) {
  if (!elemento.hasAttribute("tabindex")) elemento.setAttribute("tabindex", "-1");
  elemento.focus();
}

function BloqueCuenta({ cuenta }: { cuenta: Cuenta }) {
  return (
    <div className="cuenta">
      <strong>{cuenta.rol}</strong>
      {cuenta.identificador ? <span title={cuenta.identificador}>{cuenta.identificador}</span> : null}
      <form action={cuenta.cerrarSesion}>
        <button type="submit" className="cuenta-salir">
          <Icono nombre="salir" />
          <span className="cuenta-salir-texto">Cerrar sesión</span>
        </button>
      </form>
    </div>
  );
}

function Enlaces({ grupos, ruta, alElegir }: { grupos: Grupo[]; ruta: string; alElegir: (href: string) => void }) {
  return grupos.map((grupo, i) => (
    <div key={grupo.titulo ?? i} className="nav-grupo">
      {grupo.titulo ? <p className="nav-titulo">{grupo.titulo}</p> : null}
      <ul>
        {grupo.enlaces.map((enlace) => (
          <li key={enlace.href}>
            <Link
              href={enlace.href}
              aria-current={esActivo(ruta, enlace) ? "page" : undefined}
              onNavigate={() => alElegir(enlace.href)}
            >
              <Icono nombre={enlace.icono} />
              <span>{enlace.texto}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  ));
}

// Estructura autenticada de administración y familias (D020, T015):
// lateral desde 1001 px; por debajo, «Menú» (administración) o barra inferior con «Más» (familias).
export function PanelRol({
  variante,
  etiqueta,
  grupos,
  fijosMovil,
  cuenta,
  children,
}: {
  variante: "admin" | "familia";
  etiqueta: string;
  grupos: Grupo[];
  // Familias: hrefs visibles en la barra inferior. El resto va en «Más».
  fijosMovil?: string[];
  cuenta: Cuenta;
  children: ReactNode;
}) {
  const ruta = usePathname();
  const dialogo = useRef<HTMLDialogElement>(null);
  const disparador = useRef<HTMLButtonElement | null>(null);
  const pendienteTitulo = useRef<{ destino: string; anterior: HTMLElement | null } | null>(null);
  const [abierto, setAbierto] = useState(false);

  const todos = grupos.flatMap((g) => g.enlaces);
  const fijos = (fijosMovil ?? []).map((href) => todos.find((e) => e.href === href)).filter((e): e is Enlace => !!e);
  const gruposMenu: Grupo[] =
    variante === "familia" ? [{ enlaces: todos.filter((e) => !fijosMovil?.includes(e.href)) }] : grupos;
  const masActivo = variante === "familia" && gruposMenu[0].enlaces.some((e) => esActivo(ruta, e));
  const textoBoton = variante === "familia" ? "Más" : "Menú";
  const tituloMenu = variante === "familia" ? "Más opciones" : "Menú de administración";

  // El título definitivo puede aparecer después del cambio de ruta si hay una pantalla de carga.
  useEffect(() => {
    const pendiente = pendienteTitulo.current;
    if (!pendiente) return;
    pendienteTitulo.current = null;
    if (pendiente.destino !== ruta) return;
    const contenido = document.getElementById("contenido");
    if (!contenido) return;

    const enfocarTituloNuevo = () => {
      const titulo = contenido.querySelector<HTMLElement>("h1");
      if (!titulo || titulo === pendiente.anterior) return false;
      enfocar(titulo);
      return true;
    };

    if (enfocarTituloNuevo()) return;
    const observador = new MutationObserver(() => {
      if (enfocarTituloNuevo()) observador.disconnect();
    });
    observador.observe(contenido, { childList: true, subtree: true });
    return () => observador.disconnect();
  }, [ruta]);

  // Si la ventana pasa a escritorio con el menú abierto, se cierra.
  useEffect(() => {
    const consulta = window.matchMedia(ESCRITORIO);
    const alCambiar = () => {
      if (consulta.matches) dialogo.current?.close();
    };
    consulta.addEventListener("change", alCambiar);
    return () => consulta.removeEventListener("change", alCambiar);
  }, []);

  function abrir(boton: HTMLButtonElement) {
    disparador.current = boton;
    dialogo.current?.showModal();
    setAbierto(true);
    dialogo.current?.querySelector<HTMLElement>(".menu-cerrar")?.focus();
  }

  // Escape, el botón Cerrar y elegir una sección pasan por aquí.
  function alCerrar() {
    setAbierto(false);
    disparador.current?.focus();
  }

  function alElegir(href: string) {
    const titulo = document.querySelector<HTMLElement>("#contenido h1");
    disparador.current = null;
    pendienteTitulo.current = href === ruta ? null : { destino: href, anterior: titulo };
    if (dialogo.current?.open) dialogo.current.close();
    if (href === ruta) {
      const destino = titulo ?? document.getElementById("contenido");
      if (destino) enfocar(destino);
    }
  }

  return (
    <div className="panel-rol" data-variante={variante}>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <div className="lateral">
        <Marca />
        <nav aria-label={etiqueta}>
          <Enlaces grupos={grupos} ruta={ruta} alElegir={alElegir} />
        </nav>
        <BloqueCuenta cuenta={cuenta} />
      </div>
      <header className="cabecera-movil">
        <Marca />
        {variante === "admin" ? (
          <button
            type="button"
            className="menu-boton"
            aria-haspopup="dialog"
            aria-expanded={abierto}
            aria-controls="menu-movil"
            onClick={(e) => abrir(e.currentTarget)}
          >
            <Icono nombre="menu" />
            Menú
          </button>
        ) : (
          <span className="cabecera-rol">{cuenta.rol}</span>
        )}
      </header>
      <div id="contenido" className="contenido" tabIndex={-1}>
        {children}
      </div>
      {variante === "familia" ? (
        <nav className="barra-inferior" aria-label={etiqueta}>
          <ul>
            {fijos.map((enlace) => (
              <li key={enlace.href}>
                <Link
                  href={enlace.href}
                  aria-current={esActivo(ruta, enlace) ? "page" : undefined}
                  onNavigate={() => alElegir(enlace.href)}
                >
                  <Icono nombre={enlace.icono} />
                  <span>{enlace.texto}</span>
                </Link>
              </li>
            ))}
            <li>
              <button
                type="button"
                aria-haspopup="dialog"
                aria-expanded={abierto}
                aria-controls="menu-movil"
                aria-current={masActivo ? "true" : undefined}
                onClick={(e) => abrir(e.currentTarget)}
              >
                <Icono nombre="menu" />
                <span>{textoBoton}</span>
              </button>
            </li>
          </ul>
        </nav>
      ) : null}
      <dialog id="menu-movil" ref={dialogo} className="menu-movil" aria-labelledby="menu-movil-titulo" onClose={alCerrar}>
        <div className="menu-cabecera">
          <Marca />
          <button type="button" className="menu-cerrar" onClick={() => dialogo.current?.close()}>
            <Icono nombre="cerrar" />
            Cerrar
          </button>
        </div>
        <h2 id="menu-movil-titulo" className="menu-titulo">
          {tituloMenu}
        </h2>
        <nav aria-label={variante === "familia" ? "Más secciones" : etiqueta}>
          <Enlaces grupos={gruposMenu} ruta={ruta} alElegir={alElegir} />
        </nav>
        <BloqueCuenta cuenta={cuenta} />
      </dialog>
    </div>
  );
}

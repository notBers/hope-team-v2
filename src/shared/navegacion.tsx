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
  // Rutas que pertenecen a esta sección sin colgar de su href.
  tambien?: string[];
  // Pendientes reales que esperan una acción de esta cuenta.
  cuenta?: number;
  exacto?: boolean;
};
export type Grupo = { titulo?: string; enlaces: Enlace[] };
export type Cuenta = { rol: string; identificador?: string | null; cerrarSesion: () => Promise<void> };

const ESCRITORIO = "(min-width: 1001px)";

function esActivo(ruta: string, enlace: Enlace) {
  if (enlace.exacto) return ruta === enlace.href;
  return [enlace.href, ...(enlace.tambien ?? [])].some((base) => ruta === base || ruta.startsWith(`${base}/`));
}

// Con varias secciones que comparten prefijo, gana la más específica.
function activoDe(ruta: string, enlaces: Enlace[]) {
  return enlaces.filter((e) => esActivo(ruta, e)).sort((a, b) => b.href.length - a.href.length)[0]?.href;
}

function enfocar(elemento: HTMLElement) {
  if (!elemento.hasAttribute("tabindex")) elemento.setAttribute("tabindex", "-1");
  elemento.focus();
}

function BloqueCuenta({ cuenta }: { cuenta: Cuenta }) {
  return (
    <div className="cuenta">
      <div className="cuenta-datos">
        <strong>{cuenta.rol}</strong>
        {cuenta.identificador ? <span title={cuenta.identificador}>{cuenta.identificador}</span> : null}
        <Link href="/contrasena" className="cuenta-contrasena">
          Cambiar contraseña
        </Link>
      </div>
      <form action={cuenta.cerrarSesion}>
        <button type="submit" className="cuenta-salir" title="Cerrar sesión">
          <Icono nombre="salir" />
          <span className="cuenta-salir-texto">Cerrar sesión</span>
        </button>
      </form>
    </div>
  );
}

function Contador({ n }: { n?: number }) {
  return n ? (
    <span className="nav-cuenta">
      {n > 99 ? "99+" : n}
      <span className="sr-only"> pendientes</span>
    </span>
  ) : null;
}

function Enlaces({ grupos, activo, alElegir }: { grupos: Grupo[]; activo?: string; alElegir: (href: string) => void }) {
  return grupos.map((grupo, i) => (
    <div key={grupo.titulo ?? i} className="nav-grupo">
      {grupo.titulo ? <p className="nav-titulo">{grupo.titulo}</p> : null}
      <ul>
        {grupo.enlaces.map((enlace) => (
          <li key={enlace.href}>
            <Link href={enlace.href} title={enlace.texto} aria-current={activo === enlace.href ? "page" : undefined} onNavigate={() => alElegir(enlace.href)}>
              <Icono nombre={enlace.icono} />
              <span className="nav-texto">{enlace.texto}</span>
              <Contador n={enlace.cuenta} />
            </Link>
          </li>
        ))}
      </ul>
    </div>
  ));
}

// Estructura autenticada: lateral plegable desde 1001 px; por debajo, «Menú»
// (administración) o barra inferior con «Más» (rider, entrenador y mecánico).
export function PanelRol({
  variante,
  etiqueta,
  grupos,
  fijosMovil,
  cuenta,
  encabezado,
  plegado = false,
  children,
}: {
  variante: "admin" | "movil";
  etiqueta: string;
  grupos: Grupo[];
  // Hrefs visibles en la barra inferior. El resto va en «Más».
  fijosMovil?: string[];
  cuenta: Cuenta;
  // Selector de área u otro contexto, bajo la marca.
  encabezado?: ReactNode;
  plegado?: boolean;
  children: ReactNode;
}) {
  const ruta = usePathname();
  const dialogo = useRef<HTMLDialogElement>(null);
  const disparador = useRef<HTMLButtonElement | null>(null);
  const pendienteTitulo = useRef<{ destino: string; anterior: HTMLElement | null } | null>(null);
  const [abierto, setAbierto] = useState(false);
  const [compacto, setCompacto] = useState(plegado);

  const todos = grupos.flatMap((g) => g.enlaces);
  const activo = activoDe(ruta, todos);
  const conBarra = variante === "movil";
  const fijos = (fijosMovil ?? []).map((href) => todos.find((e) => e.href === href)).filter((e): e is Enlace => !!e);
  const gruposMenu: Grupo[] = conBarra
    ? grupos.map((g) => ({ ...g, enlaces: g.enlaces.filter((e) => !fijosMovil?.includes(e.href)) })).filter((g) => g.enlaces.length > 0)
    : grupos;
  const restantes = gruposMenu.flatMap((g) => g.enlaces);
  const masActivo = conBarra && restantes.some((e) => e.href === activo);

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

  function plegar() {
    const nuevo = !compacto;
    setCompacto(nuevo);
    document.cookie = `hope_lateral=${nuevo ? "1" : "0"}; path=/; max-age=31536000; samesite=lax`;
  }

  return (
    <div className="panel-rol" data-variante={variante} data-plegado={compacto ? "" : undefined}>
      <a className="saltar" href="#contenido">
        Saltar al contenido
      </a>
      <aside className="lateral">
        <div className="lateral-cabeza">
          <Link href={todos[0]?.href ?? "/"} aria-label="Hope Team, ir al inicio">
            <Marca compacta={compacto} />
          </Link>
          <button type="button" className="lateral-plegar" aria-pressed={compacto} aria-label={compacto ? "Mostrar el menú completo" : "Plegar el menú"} onClick={plegar}>
            <Icono nombre="lateral" tamano={18} />
          </button>
        </div>
        {encabezado ? <div className="lateral-contexto">{encabezado}</div> : null}
        <nav aria-label={etiqueta}>
          <Enlaces grupos={grupos} activo={activo} alElegir={alElegir} />
        </nav>
        <BloqueCuenta cuenta={cuenta} />
      </aside>
      <header className="cabecera-movil">
        <Marca />
        {conBarra ? (
          <span className="cabecera-rol">{cuenta.rol}</span>
        ) : (
          <button type="button" className="menu-boton" aria-haspopup="dialog" aria-expanded={abierto} aria-controls="menu-movil" onClick={(e) => abrir(e.currentTarget)}>
            <Icono nombre="menu" />
            Menú
          </button>
        )}
      </header>
      <div id="contenido" className="contenido" tabIndex={-1}>
        {children}
      </div>
      {conBarra ? (
        <nav className="barra-inferior" aria-label={etiqueta}>
          <ul>
            {fijos.map((enlace) => (
              <li key={enlace.href}>
                <Link href={enlace.href} aria-current={activo === enlace.href ? "page" : undefined} onNavigate={() => alElegir(enlace.href)}>
                  <Icono nombre={enlace.icono} />
                  <span>{enlace.texto}</span>
                  <Contador n={enlace.cuenta} />
                </Link>
              </li>
            ))}
            <li>
              <button type="button" aria-haspopup="dialog" aria-expanded={abierto} aria-controls="menu-movil" aria-current={masActivo ? "true" : undefined} onClick={(e) => abrir(e.currentTarget)}>
                <Icono nombre="menu" />
                <span>{restantes.length > 0 ? "Más" : "Cuenta"}</span>
              </button>
            </li>
          </ul>
        </nav>
      ) : null}
      <dialog id="menu-movil" ref={dialogo} className="menu-movil" aria-labelledby="menu-movil-titulo" onClose={alCerrar}>
        <div className="menu-cabecera">
          <h2 id="menu-movil-titulo" className="menu-titulo">
            {conBarra ? "Más" : "Menú"}
          </h2>
          <button type="button" className="menu-cerrar" onClick={() => dialogo.current?.close()}>
            <Icono nombre="cerrar" />
            Cerrar
          </button>
        </div>
        {encabezado}
        <nav aria-label={conBarra ? "Más secciones" : etiqueta}>
          <Enlaces grupos={gruposMenu} activo={activo} alElegir={alElegir} />
        </nav>
        <BloqueCuenta cuenta={cuenta} />
      </dialog>
    </div>
  );
}

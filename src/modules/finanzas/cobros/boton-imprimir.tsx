"use client";

export function BotonImprimir() {
  return (
    <button type="button" className="secondary-action admin-button fin-sin-imprimir" onClick={() => window.print()}>
      Imprimir
    </button>
  );
}

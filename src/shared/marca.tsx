import Image from "next/image";

// Escudo a 64 px de alto visible y nombre del club. El despeje alrededor del
// escudo (al menos un cuarto de su ancho visible, unos 12 px) lo da `.marca`.
export function Marca() {
  return (
    <div className="marca">
      <Image className="marca-escudo" src="/escudo.png" alt="" width={581} height={765} priority />
      <span>Leones FC</span>
    </div>
  );
}

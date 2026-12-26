import Image from "next/image";

// El logotipo oficial se usa completo y sin alterar. En espacios de menos de
// 80 px solo el aro topográfico, que es la «O» del propio logotipo.
export function Marca({ compacta = false }: { compacta?: boolean }) {
  return (
    <span className="marca">
      {compacta ? <Image src="/marca/aro.png" alt="Hope Team" width={36} height={36} priority /> : <Image className="marca-logo" src="/marca/hope-team.png" alt="Hope Team" width={1200} height={413} priority />}
    </span>
  );
}

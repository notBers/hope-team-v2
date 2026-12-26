import { iniciales } from "./reglas";
import { urlFoto, type FotoVigente } from "./datos";

type Props = {
  foto: FotoVigente | null;
  nombres: string;
  apellidos: string;
  tamano?: "grande" | "mediana";
};

// Foto vigente o, sin foto, las iniciales en un marco del mismo tamaño 3:4.
export function FotoAlumno({ foto, nombres, apellidos, tamano = "mediana" }: Props) {
  const nombre = `${nombres} ${apellidos}`;
  return (
    <span className={`foto-alumno foto-${tamano}`}>
      {foto ? (
        // La URL privada lleva la versión y se valida con la sesión: sin optimizador de imágenes.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={urlFoto(foto)} alt={`Foto de ${nombre}`} width={foto.ancho} height={foto.alto} />
      ) : (
        <span className="foto-iniciales" role="img" aria-label={`${nombre} sin foto`}>
          {iniciales(nombres, apellidos)}
        </span>
      )}
    </span>
  );
}

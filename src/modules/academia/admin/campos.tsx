import type { DatosPersonales } from "../datos-personales";
import type { Categoria, Familia } from "./datos";
import { maximoTexto } from "./validacion";

// Campos compartidos por el alta, la ficha administrativa y la ficha de la
// cuenta. Los identificadores llevan prefijo para convivir en una página.

export function CamposAlumno({
  categorias,
  valores,
}: {
  categorias: Categoria[];
  valores?: { nombres: string; apellidos: string; categoriaId: string; categoria: string };
}) {
  const categoriaActualArchivada = valores && !categorias.some((c) => c.id === valores.categoriaId);
  return (
    <>
      <div className="field-pair">
        <div className="field">
          <label htmlFor="alumno-nombres">Nombres</label>
          <input id="alumno-nombres" name="nombres" required maxLength={maximoTexto} defaultValue={valores?.nombres} autoComplete="off" />
        </div>
        <div className="field">
          <label htmlFor="alumno-apellidos">Apellidos</label>
          <input id="alumno-apellidos" name="apellidos" required maxLength={maximoTexto} defaultValue={valores?.apellidos} autoComplete="off" />
        </div>
      </div>
      <div className="field">
        <label htmlFor="alumno-categoria">Categoría</label>
        <select id="alumno-categoria" name="categoria" required defaultValue={valores?.categoriaId ?? ""}>
          <option value="" disabled>
            Elige una categoría
          </option>
          {categoriaActualArchivada ? <option value={valores.categoriaId}>{valores.categoria} (archivada)</option> : null}
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>
              {c.nombre}
            </option>
          ))}
        </select>
      </div>
    </>
  );
}

function Campo({ nombre, etiqueta, valores, maximo, tipo = "text", modo }: {
  nombre: keyof DatosPersonales;
  etiqueta: string;
  valores?: Partial<DatosPersonales>;
  maximo?: number;
  tipo?: string;
  modo?: "tel";
}) {
  return (
    <div className="field">
      <label htmlFor={`dato-${nombre}`}>{etiqueta}</label>
      <input id={`dato-${nombre}`} name={nombre} type={tipo} inputMode={modo} maxLength={maximo} defaultValue={valores?.[nombre]} autoComplete="off" />
    </div>
  );
}

export function CamposPersonales({ valores, conIngreso = false }: { valores?: Partial<DatosPersonales>; conIngreso?: boolean }) {
  return (
    <>
      {conIngreso ? (
        <div className="field-pair">
          <Campo nombre="apodo" etiqueta="Apodo" maximo={60} valores={valores} />
          <Campo nombre="fecha_ingreso" etiqueta="Fecha de ingreso" tipo="date" valores={valores} />
        </div>
      ) : (
        <Campo nombre="apodo" etiqueta="Apodo" maximo={60} valores={valores} />
      )}
      <div className="field-pair">
        <Campo nombre="fecha_nacimiento" etiqueta="Fecha de nacimiento" tipo="date" valores={valores} />
        <Campo nombre="telefono" etiqueta="Teléfono del alumno" tipo="tel" maximo={20} valores={valores} />
      </div>
      <div className="field-pair">
        <Campo nombre="madre" etiqueta="Nombre de la madre" maximo={120} valores={valores} />
        <Campo nombre="padre" etiqueta="Nombre del padre" maximo={120} valores={valores} />
      </div>
      <fieldset>
        <legend>Contacto de emergencia</legend>
        <Campo nombre="emergencia_nombre" etiqueta="Nombre" maximo={120} valores={valores} />
        <div className="field-pair">
          <Campo nombre="emergencia_telefono" etiqueta="Teléfono" tipo="tel" maximo={60} valores={valores} />
          <Campo nombre="emergencia_parentesco" etiqueta="Parentesco" maximo={40} valores={valores} />
        </div>
      </fieldset>
    </>
  );
}

export function CamposMedicos({ valores }: { valores?: Partial<DatosPersonales> }) {
  const largo = (nombre: keyof DatosPersonales, etiqueta: string, maximo: number) => (
    <div className="field">
      <label htmlFor={`dato-${nombre}`}>{etiqueta}</label>
      <textarea id={`dato-${nombre}`} name={nombre} rows={2} maxLength={maximo} defaultValue={valores?.[nombre]} />
    </div>
  );
  return (
    <>
      <div className="field-pair">
        <Campo nombre="tipo_sangre" etiqueta="Tipo de sangre" maximo={5} valores={valores} />
        <Campo nombre="hospital" etiqueta="Hospital de preferencia" maximo={160} valores={valores} />
      </div>
      <div className="field-pair">
        <Campo nombre="seguro" etiqueta="Seguro de gastos médicos" maximo={200} valores={valores} />
        <Campo nombre="poliza" etiqueta="Número de póliza" maximo={80} valores={valores} />
      </div>
      {largo("alergias", "Alergias", 500)}
      {largo("condiciones", "Condiciones o lesiones", 500)}
      {largo("medicamentos", "Medicamentos", 500)}
    </>
  );
}

export function SelectorFamilia({ familias, id = "alumno-familia", requerido = true }: { familias: Familia[]; id?: string; requerido?: boolean }) {
  return (
    <div className="field">
      <label htmlFor={id}>Cuenta</label>
      <select id={id} name="familia" defaultValue="" required={requerido}>
        <option value="" disabled={requerido}>
          Elige una cuenta
        </option>
        {familias.map((f) => (
          <option key={f.id} value={f.id}>
            {f.nombre}
          </option>
        ))}
      </select>
    </div>
  );
}

// Quién paga: una cuenta existente o una nueva para un adulto o una familia.
export function ElegirCuenta({ familias, claveNueva }: { familias: Familia[]; claveNueva: string }) {
  return (
    <fieldset className="cuenta-alta">
      <legend>Cuenta</legend>
      <input type="hidden" name="cuenta_id" value={claveNueva} />
      <label className="choice">
        <input type="radio" name="cuenta" value="individual" /> Nueva cuenta individual (adulto)
      </label>
      <label className="choice">
        <input type="radio" name="cuenta" value="familia" /> Nueva cuenta de familia
      </label>
      <div className="field cuenta-si-familia">
        <label htmlFor="cuenta-nombre">Nombre de la cuenta</label>
        <input id="cuenta-nombre" name="cuenta_nombre" maxLength={maximoTexto} placeholder="Familia Hernández" />
      </div>
      <label className="choice">
        <input type="radio" name="cuenta" value="existente" /> Cuenta que ya existe
      </label>
      <div className="cuenta-si-existente">
        <SelectorFamilia familias={familias} requerido={false} />
      </div>
      <label className="choice">
        <input type="radio" name="cuenta" value="ninguna" defaultChecked /> Elegir después
      </label>
    </fieldset>
  );
}

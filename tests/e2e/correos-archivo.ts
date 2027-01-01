import { tmpdir } from "node:os";
import { join } from "node:path";

// Aquí deja el servidor de prueba los correos que enviaría.
export const archivoCorreos = join(tmpdir(), "hope-e2e-correos.jsonl");

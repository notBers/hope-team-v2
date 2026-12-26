import { NextResponse, type NextRequest } from "next/server";
import { createSupabaseServerClient } from "../../../shared/supabase/server";

// Enlace del correo de recuperación. Acepta el formato de plantilla con
// token_hash (sirve aunque el correo se abra en otro dispositivo) y el
// predeterminado de Supabase con code (mismo navegador). Solo lleva a la
// pantalla de contraseña nueva; si el enlace no sirve, a pedir otro.
export async function GET(request: NextRequest) {
  const { searchParams } = request.nextUrl;
  const tokenHash = searchParams.get("token_hash");
  const tipo = searchParams.get("type");
  const code = searchParams.get("code");
  const supabase = await createSupabaseServerClient();

  let valido = false;
  if (tokenHash && tipo === "recovery" && /^[A-Za-z0-9_-]{8,200}$/.test(tokenHash)) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
    valido = !error;
  } else if (code && /^[A-Za-z0-9_-]{8,200}$/.test(code)) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    valido = !error;
  }

  // Redirección relativa: se queda en el mismo origen por el que llegó el
  // enlace, donde quedó guardada la sesión.
  return new NextResponse(null, { status: 303, headers: { Location: valido ? "/recuperar/nueva" : "/recuperar?enlace=invalido" } });
}

import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { readSupabaseConfig } from "./shared/supabase/config";

// Renueva la sesión y protege las rutas familiares, administrativas y de responsables antes de renderizar.
// Los archivos privados (/archivos, /comprobantes, /fotos, /galeria, /tienda/imagen) y los recibos solo renuevan la sesión: responden 404 sin ella.
export async function proxy(request: NextRequest) {
  const { url, publishableKey } = readSupabaseConfig();
  let response = NextResponse.next({ request });
  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll(cookiesToSet, headers) {
        for (const { name, value } of cookiesToSet) request.cookies.set(name, value);
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) response.cookies.set(name, value, options);
        for (const [key, value] of Object.entries(headers)) response.headers.set(key, value);
      },
    },
  });

  const { data } = await supabase.auth.getUser();
  const ruta = request.nextUrl.pathname;
  const acceso = ruta.startsWith("/familia")
    ? "/acceso"
    : esRutaAdministrativa(ruta)
      ? "/admin/acceso"
      : esRutaEntrenador(ruta)
        ? "/entrenador/acceso"
        : null;
  if (!data.user && acceso) {
    const login = request.nextUrl.clone();
    login.pathname = acceso;
    login.search = "";
    login.searchParams.set("siguiente", ruta);
    return NextResponse.redirect(login);
  }
  return response;
}

function esRutaAdministrativa(ruta: string) {
  return (ruta === "/admin" || ruta.startsWith("/admin/")) && !ruta.startsWith("/admin/acceso");
}

function esRutaEntrenador(ruta: string) {
  return (ruta === "/entrenador" || ruta.startsWith("/entrenador/")) && !ruta.startsWith("/entrenador/acceso");
}

export const config = { matcher: ["/familia/:path*", "/acceso", "/recuperar/:path*", "/auth/:path*", "/admin", "/admin/:path*", "/entrenador", "/entrenador/:path*", "/archivos/:path*", "/comprobantes/:path*", "/fotos/:path*", "/galeria/:path*", "/recibos/:path*", "/tienda/imagen/:path*"] };

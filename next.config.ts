import type { NextConfig } from "next";

// Los documentos familiares llegan por una acción de servidor. El límite cubre
// un archivo de 4 MiB y el resto del formulario.
const nextConfig: NextConfig = {
  agentRules: false,
  // Las pruebas de navegador compilan aparte para no pisar el .next de un servidor en marcha.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // Los guiones SQL viajan con la ruta que instala la base de demostración.
  outputFileTracingIncludes: { "/api/demo/instalacion": ["./supabase/migrations/*.sql", "./scripts/demo/*.sql"] },
  poweredByHeader: false,
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'" },
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=()" },
      ],
    },
  ],
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};

export default nextConfig;

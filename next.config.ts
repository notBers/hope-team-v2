import type { NextConfig } from "next";

// Los documentos familiares llegan por una acción de servidor. El límite cubre
// un archivo de 4 MiB y el resto del formulario.
const nextConfig: NextConfig = {
  agentRules: false,
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};

export default nextConfig;

import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/archivo/wdth.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Hope Team", template: "%s · Hope Team" },
  description: "Academia y equipo de ciclismo de montaña.",
  icons: { icon: "/marca/aro.png", apple: "/marca/aro.png" },
  robots: { index: false, follow: false },
};

export const viewport: Viewport = { themeColor: "#050506", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="es-MX">
      <body>{children}</body>
    </html>
  );
}

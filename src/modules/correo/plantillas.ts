// Los correos de Hope Team. Tablas y estilos en línea: es lo que entienden Gmail, Outlook y el correo del iPhone.

export type TipoCorreo = "invitacion" | "recordatorio" | "contrasena" | "prueba";
export type Mensaje = { asunto: string; html: string; texto: string };

const vence = new Intl.DateTimeFormat("es-MX", { timeZone: "America/Mexico_City", weekday: "long", day: "numeric", month: "long" });

const textos: Record<TipoCorreo, { asunto: string; titulo: string; cuerpo: (destino: string) => string; boton: string }> = {
  invitacion: {
    asunto: "Tu acceso a Hope Team",
    titulo: "Tu acceso está listo",
    cuerpo: (destino) => `Elige tu contraseña para entrar. Tu usuario es ${destino}.`,
    boton: "Elegir mi contraseña",
  },
  recordatorio: {
    asunto: "Falta tu contraseña de Hope Team",
    titulo: "Te falta un paso",
    cuerpo: (destino) => `Tu cuenta ya está lista y solo falta que elijas tu contraseña. Tu usuario es ${destino}.`,
    boton: "Elegir mi contraseña",
  },
  contrasena: {
    asunto: "Cambia tu contraseña de Hope Team",
    titulo: "Elige otra contraseña",
    cuerpo: (destino) => `Es para la cuenta ${destino}. Si no lo pediste, no hagas nada: tu contraseña sigue igual.`,
    boton: "Cambiar mi contraseña",
  },
  prueba: {
    asunto: "Prueba de correo de Hope Team",
    titulo: "El correo funciona",
    cuerpo: () => "Hope Team ya puede enviar invitaciones y enlaces de contraseña.",
    boton: "Abrir Hope Team",
  },
};

const escapar = (v: string) => v.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function componer(correo: { tipo: TipoCorreo; destino: string; token: string | null; caduca: string | null }, base: string): Mensaje {
  const t = textos[correo.tipo];
  const enlace = correo.tipo === "prueba" ? `${base}/acceso` : `${base}/${correo.tipo === "contrasena" ? "contrasena" : "invitacion"}/${correo.token}`;
  const limite = correo.caduca ? `El enlace sirve una vez y vence el ${vence.format(new Date(correo.caduca))}.` : "";
  const cuerpo = t.cuerpo(correo.destino);
  const fuente = "font-family:Archivo,'Helvetica Neue',Helvetica,Arial,sans-serif";
  const html = `<!doctype html>
<html lang="es-MX">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${escapar(t.asunto)}</title>
<style>
@media (prefers-color-scheme: dark) {
  .lienzo { background: #050506 !important; }
  .hoja { background: #121515 !important; }
  .titulo { color: #f4f4f5 !important; }
  .cuerpo { color: #d5dada !important; }
  .nota, .nota a { color: #a9b0b0 !important; }
  .raya { border-color: #232929 !important; }
}
</style>
</head>
<body class="lienzo" style="margin:0;padding:0;background:#eceeee;-webkit-text-size-adjust:100%">
<div style="display:none;max-height:0;overflow:hidden">${escapar(cuerpo)}</div>
<table role="presentation" class="lienzo" width="100%" cellpadding="0" cellspacing="0" border="0" style="background:#eceeee">
<tr><td align="center" style="padding:24px 12px">
<table role="presentation" class="hoja" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:520px;background:#ffffff">
<tr><td style="background:#050506;font-size:0;line-height:0"><img src="${base}/marca/correo.png" width="520" alt="Hope Team" style="display:block;width:100%;height:auto;border:0;color:#ffffff;${fuente};font-size:24px;line-height:80px;text-align:center"></td></tr>
<tr><td style="padding:32px 28px 30px">
<h1 class="titulo" style="margin:0 0 12px;${fuente};font-size:26px;line-height:32px;font-weight:700;color:#0a0b0b">${escapar(t.titulo)}</h1>
<p class="cuerpo" style="margin:0 0 26px;${fuente};font-size:16px;line-height:25px;color:#2c3232;word-break:break-word">${escapar(cuerpo)}</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0"><tr><td align="center" bgcolor="#d7a935" style="background:#d7a935;border-radius:3px">
<a href="${enlace}" style="display:block;padding:16px 20px;${fuente};font-size:17px;line-height:22px;font-weight:700;color:#0a0903;text-decoration:none">${escapar(t.boton)}</a>
</td></tr></table>
${
  limite
    ? `<p class="nota raya" style="margin:28px 0 0;padding:18px 0 0;border-top:1px solid #dfe3e3;${fuente};font-size:13px;line-height:20px;color:#5b6363">${escapar(limite)} Si el botón no abre, copia esta dirección en tu navegador:<br><a href="${enlace}" style="color:#5b6363;word-break:break-all">${enlace}</a></p>`
    : ""
}
</td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;
  const texto = [t.titulo, cuerpo, `${t.boton}:\n${enlace}`, limite].filter(Boolean).join("\n\n");
  return { asunto: t.asunto, html, texto };
}

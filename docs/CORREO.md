# Correo

La aplicación envía invitaciones, recordatorios y enlaces de contraseña. Sin las variables de abajo no ofrece enviar nada y Accesos sigue creando enlaces a mano.

## Activar con Gmail
Sirve con el dominio de Vercel. Conviene una cuenta del equipo, no una personal: las familias ven esa dirección y ahí llegan sus respuestas y los avisos de correos que no existen.

1. En la cuenta de Google: Seguridad, Verificación en dos pasos, activar.
2. Abrir https://myaccount.google.com/apppasswords, escribir el nombre `Hope Team` y crear la contraseña. Google muestra 16 letras una sola vez.
3. En Vercel: proyecto `hope-team-v2`, Settings, Environment Variables. Agregar para Production `GMAIL_USUARIO` (el correo) y `GMAIL_CLAVE_APP` (las 16 letras; los espacios no importan).
4. Deployments, menú del primero, Redeploy.
5. En la aplicación: Administración general, Correo, **Enviarme una prueba**.

Tope de Gmail: 500 al día. La aplicación se detiene en 450 y continúa después. Cambiar la contraseña de Google borra la clave de aplicación: hay que crear otra.

## Pasar a Resend con dominio propio
1. Comprar `hopeteam.app` y añadirlo al proyecto en Vercel, Settings, Domains.
2. En Resend, crear una clave con permiso **Full access** y guardarla en Vercel como `RESEND_API_KEY`. Redeploy.
3. Administración general, Correo, **Registrar y comprobar**. Copiar los registros DNS al dominio (en Vercel, Domains, `hopeteam.app`).
4. Volver a comprobar hasta que diga Comprobado.
5. Poner `RESEND_DOMINIO=hopeteam.app` y `URL_APLICACION=https://hopeteam.app`. Redeploy. Desde ahí los correos salen de `hola@hopeteam.app`.
6. En Domains, redirigir `hopeteam.vercel.app` a `hopeteam.app`. Los enlaces ya enviados siguen sirviendo.
7. Enviar una prueba y repartir los manuales con la dirección nueva.

Topes del plan gratuito: 100 al día y 3,000 al mes. La aplicación se detiene en 95 y 2,900.

## Si un correo no sale
Accesos, pestaña Correos, muestra el motivo y el botón Reintentar. «Enviado» significa que Gmail o Resend lo aceptó; si la dirección no existe, el rebote llega a la cuenta de Gmail.

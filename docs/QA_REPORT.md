# Informe de calidad (26 de diciembre de 2026)

Todo se ejecutó en local. Lo que depende del sitio publicado está marcado como pendiente.

| Prueba | Resultado |
|---|---|
| pgTAP: RLS, dinero, áreas, taller, tienda, concurrencia | 2403 comprobaciones, 48 archivos, 0 fallos |
| Unitarias | 341 de 341 |
| Navegador, contra compilación de producción | 50 de 50, sin omitidas (corrida en un clon limpio) |
| Lint, tipos y compilación | Sin errores |
| axe, WCAG 2.1 A y AA, unas 90 pantallas a 1366 px | 0 infracciones; 227 contrastes no decidibles en las 60 pantallas de la segunda corrida |
| Instalación completa de la base por la ruta del despliegue | Correcta en una base local vacía |
| GitHub Actions (lint, tipos, unitarias, pgTAP, compilación y navegador) | Correcta en `main`, corrida 51919637260 |
| Lectura y escritura cruzadas por la API REST con siete sesiones (sin cuenta, Tata, Ursu, entrenador, dos mecánicos, rider) | Ningún registro ajeno; ninguna escritura directa |
| Sitio publicado | **Pendiente** |

La línea base de Leones pasaba 2030 comprobaciones antes de transformarla.

## Revisión visual
Ronda 1: 1366 y 390 px, todas las rutas principales por rol. Ronda 2: las mismas tras corregir, y 1920 y 820 px en las pantallas clave. Sin desborde horizontal en la última pasada.

## Defectos reales corregidos
- Cambiar el total de un presupuesto aprobado fallaba siempre.
- La cuenta familiar podía leer notas internas de coincidencia de pagos.
- El equipo podía leer pedidos e inventario comerciales, y crear un servicio que abría trabajo y cargo del taller.
- Quien solo tenía consulta podía escribir planes de sesión y bicicletas; cualquier administrador cancelaba invitaciones de personal.
- Un mecánico sin permiso de cotizar podía retirar un presupuesto enviado.
- Repetir una devolución con la misma clave y otros datos se aceptaba en silencio.
- Ursu podía abrir la página de cobro automático.
- Claves foráneas duplicadas volvían ambiguas las lecturas de pagos, recibos y pedidos (error 500).
- La ficha del alumno en administración fallaba por el formato de una fecha.

## Límites
- La API local imita a Supabase; las lecturas anidadas deben repetirse contra el proyecto alojado.
- No hubo prueba de carga ni revisión con lector de pantalla.

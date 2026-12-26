# Sistema visual

**Idea.** El relieve. El aro del logotipo está lleno de curvas de nivel: de ahí salen la única textura (`<Topografia/>`), y del corte de las letras HOPE sale la única forma propia (la esquina recortada). Lo demás es tipografía, líneas y datos.

No hay manual de imagen en el repositorio original; se recuperaron sus tokens (`#050506`, `#0B0D0D`, `#D7A935`, `#F4F4F5`), el logotipo oficial y las fotos de servicio. Si aparece el manual, manda.

## Reglas
- **Tokens** en `src/estilos/tokens.css`: `--fondo --s1 --s2 --s3 --linea --linea-fuerte --texto --tenue --oro --ok --alerta --peligro --acero` y sus fondos. Nunca un hex en un componente.
- **Archivo** variable, una familia. Titulares con `font-stretch: 116%`; cifras con `92%` y `tabular-nums`. h1 de 28 px en escritorio y 24 en móvil; nada más grande en administración.
- **Dorado = acción o atención.** Botón principal, sección activa, contadores, un dato clave por pantalla. Nunca texto corrido ni bordes decorativos.
- **Planos y líneas**, no tarjetas flotantes. Una lista son filas con separador. Nada de tarjeta dentro de tarjeta. Sin sombras, sin degradados decorativos, radio 3 px o ninguno.
- **Esquina recortada** (`clip-path`, `--corte`): botón principal, marcas de estado y la pieza protagonista de una pantalla. No en todo.
- **Topografía**: acceso, encabezado del portal, vacíos grandes y 404. Nunca detrás de texto denso.
- **Áreas**: `<EtiquetaArea/>`, marca dorada para el equipo, acero para tienda y taller (`data-area`).
- **Estados**: `<span className="estado-tag" data-tono="ok|alerta|peligro|oro|acero">`: texto claro y marca de color.
- **Densidad**: administración compacta (filas de 44 a 56 px, texto de 14 a 15). Portal con más aire. Mecánico: objetivos táctiles de 48 px.
- **Movimiento**: 130 ms en hover y foco. Paneles 180 ms. Nada más se anima. Respeta movimiento reducido.
- **Prohibido**: mayúsculas con espaciado como rótulo, píldoras, emojis, subtítulos que repiten el título, texto de relleno, cifras inventadas.

## Clases
`shell admin-page` (marco), `encabezado` + `encabezado-acciones` (título y acciones), `admin-lead` (solo si aporta), `admin-tabs`, `admin-table` (con `data-etiqueta` por celda para móvil), `document-list`/`document-card` (filas), `admin-card` (bloque), `vacio`, `field`, `primary-action admin-button`, `secondary-action admin-button`, `boton-chico`, `boton-peligro`, `form-alert`, `form-ok`, `aviso-alerta`, `esqueleto`, `cargando`, `back-link`.
Archivos: `base.css` (estructura heredada), `sistema.css` (identidad), y uno por experiencia: `portal.css`, `tablero.css`, `taller.css`, `tienda.css`.

## Voz
Español de México, de tú, breve. «Subir comprobante», no «Gestione sus comprobantes». Un error dice qué pasó y qué hacer. Sin frases de mercadotecnia en pantallas de trabajo.

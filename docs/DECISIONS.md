# Decisiones

1. **Origen.** Leones FC `0cc6cba6b082ec8b3fbad10fcbff8f0cfe13ff1d` (main, PR 48). Hope Team original `5096267a18297d7cbc5aa9c7f33256522668c1ec`. Ambos repositorios son del mismo dueño y no se encontró ninguna licencia ni cláusula de cesión que lo impida; conviene confirmar el contrato con Leones antes de vender.
2. **Esquema consolidado.** Las 34 migraciones de Leones se aplicaron, se verificaron (2030 pruebas) y se volcaron a un esquema único ya adaptado: sin historia de fútbol y con una sola versión de cada función.
3. **Área como dato, no como filtro.** `areas_financieras` + claves foráneas compuestas `(id, area_id)`: PostgreSQL rechaza aplicar un pago a un cargo de otra área aunque una función tuviera un error. `modulos_area` dice qué área responde por academia, tienda y taller.
4. **La administración general no ve dinero por ser general.** Cada área se otorga con nivel `consulta` o `gestion`.
5. **Un comprobante, un área.** El archivo repetido se detecta entre áreas sin revelar importes de la otra.
6. **Cambio de presupuesto:** se anula el cargo, lo pagado vuelve al saldo a favor del área y el cargo nuevo lo toma. Un índice único impide dos cargos vigentes por voucher.
7. **Nota de crédito** = pago interno que no mueve caja; **devolución** = salida de caja ligada al pago. Las dos se anulan con historial.
8. **Mecánico:** solo lo asignado. En la app original podía tomar trabajos sin asignar; se cambió por el requisito de acceso autorizado.
9. **Adeudo vencido** bloquea pedidos, vouchers y servicios de esa área (regla original), configurable por área.
10. **Demostración:** pensión, transporte, alimentación, entrenamiento personalizado y campamentos pertenecen al equipo; servicios mecánicos y especiales, a tienda y taller. Se cambia en Planes y servicios.
11. **Categorías iniciales:** Selección A, B y C, las documentadas en la app original.
12. **Moneda:** solo MXN; tope por operación $500,000.
13. **Accesos (30 dic 2026):** sin correo propio no hay recuperación automática. La administración crea enlaces de un solo uso: 7 días para el alta, 48 horas para cambiar la contraseña. Un área no puede cambiar la de otro administrador; eso es de la administración general.
14. **Cliente externo:** es una cuenta normal con una marca. Se ve en Clientes, Accesos y Taller; en su portal no aparecen calendario, plan ni secciones de alumno. Deja de ser externo al vincularle un alumno.
15. **WhatsApp y envíos simulados:** ocultos en producción por decisión del propietario, sin borrar el módulo.
16. **Cobro automático dentro de la base** con `pg_cron`, para no depender de secretos ni del plan de Vercel.
17. **Ficha del alumno:** incluye apodo, fecha de ingreso, padre, madre, hospital y póliza. La fecha de ingreso solo la cambia la administración. «Ninguna» no cuenta como alerta médica.
18. **Correo (1 ene 2027):** lo envía la aplicación, no Supabase. Empieza con el Gmail del equipo porque Resend exige un dominio comprobado; cuando exista, Resend toma el relevo por variables. La base decide a quién se escribe, guarda la cola y crea el enlace al momento de enviarlo, así que ningún enlace queda guardado. Un envío interrumpido se marca como fallido y no se repite solo, para no mandar dos.
19. **Primera vez y contraseña olvidada** responden siempre lo mismo para no revelar quién tiene cuenta. Por correo: 1 por minuto, 3 por hora y 6 al día.

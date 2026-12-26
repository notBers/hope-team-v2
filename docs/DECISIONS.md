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

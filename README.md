# Hope Team V2

Plataforma de la academia y equipo de MTB Hope Team: alumnos, calendario, planes, cobros, tienda, taller y servicios, con el dinero del equipo (Tata) y el de tienda y taller (Ursu) separado en la base de datos.

Next.js 16, React 19, TypeScript y Supabase. Requiere Node 22 o posterior.

```bash
npm ci
PILA_NOMBRE=demo scripts/pila-local/pila.sh iniciar   # PostgreSQL 17 y API local, sin Docker
PUERTO_API=55321 npm run -s db:env                     # escribe .env.local
echo DEMO_ACTIVA=1 >> .env.local
npm run demo                                           # datos ficticios; la contraseña queda en .env.demo
npm run dev                                            # http://localhost:3000
scripts/demo/archivos.sh                               # imágenes de muestra
```

Pruebas: `npm run lint`, `npm run typecheck`, `npm test`, `scripts/pila-local/pila.sh prueba` (sin `PILA_NOMBRE`) y `npm run test:e2e`.

Documentación: [estado](docs/STATE.md), [funciones y contrato](docs/SPEC.md), [decisiones](docs/DECISIONS.md), [diseño](docs/DESIGN_SYSTEM.md), [auditoría de origen](docs/AUDIT.md), [calidad](docs/QA_REPORT.md), [despliegue](docs/DEPLOYMENT.md) y [entrega](docs/HANDOFF.md).

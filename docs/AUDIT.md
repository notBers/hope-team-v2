# Auditoría de origen

## Repositorios de solo lectura
| Repositorio | Commit auditado | Uso |
|---|---|---|
| `leonesfc` | `0cc6cba6b082ec8b3fbad10fcbff8f0cfe13ff1d` (main, PR 48) | Base técnica |
| `hope-team-app` | `5096267a18297d7cbc5aa9c7f33256522668c1ec` | Reglas de negocio, marca e imágenes |

Ninguno se modificó. No se copiaron usuarios, comprobantes, secretos, cuentas bancarias ni configuración activa. Ambos repositorios son del mismo propietario que encargó este proyecto; no se encontró una licencia que restrinja la reutilización. Si Leones tiene un contrato que ceda el código a su cliente, conviene confirmarlo antes de la venta.

## Qué se reutilizó de Leones
Sesión y acceso con Supabase, matrículas y cuentas, vigencia de planes y beneficios, emisión por lotes, motor de comprobantes (parciales, anticipos, coincidencias, idempotencia), caja y bancos, reportes y Excel, avisos con destinatarios congelados, galería privada, documentos versionados, tienda con reserva, núcleo de WhatsApp en simulación y la forma de probar SQL.

## Qué se recuperó de Hope Team
Vouchers con diagnóstico, presupuesto, refacciones y mecánicos; servicios (pensión, transporte, comida, personalizados); categorías Selección A/B/C; logotipo, aro topográfico, paleta negro y dorado e imágenes. No existe un manual de marca: se partió de los tokens y archivos del repositorio.

## Qué se retiró
Casa hogar, sedes y canchas, subgrupos, asistencia, términos de fútbol, zona horaria y moneda de Ecuador, identidad de Leones.

## Defectos de la base heredada o de la transformación que las pruebas destaparon
Ver `QA_REPORT.md`.

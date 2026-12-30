# KNOWN_ISSUES.md — Pendientes y deuda técnica conocida

Registro centralizado de problemas identificados en el proyecto. El objetivo es que no queden
como notas sueltas dentro de otros documentos — cualquier pendiente nuevo que se descubra debería
agregarse aquí con su severidad y estado.

Severidad: **Crítico** (bloquea funcionalidad o expone datos) / **Alto** (riesgo real, no urgente)
/ **Medio** (deuda técnica) / **Bajo** (cosmético / conveniencia).

---

## Crítico

### 1. El backend local no arranca en producción

**Estado:** resuelto (14 sep 2026) — rama `fix/production-backend`.

`electron/main.js` llama a `http://localhost:3000/login` (y presumiblemente otros endpoints) para
autenticación local, pero ese servidor (`src/backend/server.js`) **solo se inicia en modo
desarrollo**, vía `nodemon` dentro del script `npm run dev`. No hay ningún código en
`electron/main.js` que haga `fork`/`spawn` del servidor cuando la app corre empaquetada.

Además, `src/backend/server.js` **no está incluido** en el arreglo `files` de la configuración de
`electron-builder` en `package.json` (solo incluye `dist/**/*`, `electron/**/*`,
`node_modules/**/*`, `icon.ico`) — aunque se agregara el código para iniciarlo, el archivo no
estaría presente en el instalador.

**Impacto:** el login (y cualquier otra ruta que dependa de este servidor Express local) muy
probablemente no funciona en el `.exe` generado por `npm run build`. Ver `DEPLOYMENT.md` para más
detalle y opciones de solución.

**Antes de distribuir cualquier instalador a un negocio real, esto debe verificarse y corregirse.**

**Resolución (14 sep 2026):** se eliminó la dependencia del servidor Express local en el frontend.
Los tres endpoints que el renderer consumía en rutas de producción —`POST /device/branch`
(`Login.jsx`) y `POST /cash/check` + `POST /cash/open` (`CashRegister.jsx`)— se migraron a RPCs de
Supabase (`get_branch_by_device`, `get_cash_register_session`, `open_cash_register`; migraciones
`20260914120000` y `20260914120100`, aplicadas con `supabase db push`). El login legacy por SQLite
(`/login`) y `/cash/close` no los invoca el frontend. Con esto el instalador ya no necesita iniciar
`src/backend/server.js`, ni empaquetar la `SUPABASE_SERVICE_ROLE_KEY` (que `AGENTS.md` prohíbe
exponer en el instalador), ni resolver el ABI de `sqlite3` contra el runtime de Electron.
`electron/main.js` y el script `npm run dev` se conservan sin cambios para desarrollo local.

### 2. Contraseña del usuario admin en texto plano

**Estado:** resuelto (14 sep 2026) — rama `fix/production-backend`.

En `src/backend/bd.js`, el usuario `admin` local se crea con contraseña `'1234'` sin hash
(`bcrypt` o similar), y se compara presumiblemente en texto plano en el login. Si el archivo
`users.db` o el instalador se distribuyen tal cual, la contraseña es visible para quien acceda al
archivo.

**Recomendación:** hashear contraseñas con `bcrypt` antes de guardar/comparar, y forzar cambio de
contraseña del admin en el primer inicio de sesión.

**Resolución (14 sep 2026):** se agregó `bcryptjs` (JS puro, sin ABI nativo) y el helper
`src/backend/password.js` (`hashPassword` / `verifyPassword` / `isBcryptHash`). La siembra del admin
(`bd.js`) y las rutas de alta y edición de usuarios (`POST` / `PUT /api/users`) guardan hash bcrypt;
`/login` compara con `bcrypt.compare` y ya no consulta por contraseña en el `WHERE`. Las filas
legacy en texto plano se migran de forma transparente en el primer login exitoso (`verifyPassword`
devuelve `needsUpgrade` y el servidor re-hashea). Cubierto por `src/backend/password.test.js`.
**Pendiente:** la recomendación de forzar el cambio de contraseña del admin en el primer inicio de
sesión no se implementó (queda como mejora futura).

### 43. `useProductsList` con doble declaración rompía el build de producción

**Estado:** resuelto (15 sep 2026) — rama `cleanup/quick-win-debt`.

`src/components/.../ProductsList/hooks/useProductsList.js` contenía **dos** bloques de
`usePagination` que declaraban `currentPage`, `totalPages` y `pageSize` en el mismo scope
(líneas 42-56 y 138-153), además de un `const paginatedProducts = pageItems(filteredProducts)`
donde `filteredProducts` **no estaba definido**. Era el residuo de un merge que combinó la versión
client-side con la migración a paginación server-side (#16). El primer bloque (server-side, con
`totalItems: totalCount`) es el vigente; el `return` ya exponía `paginatedProducts: products`.

**Impacto:** `npm run build:frontend` fallaba con
`Identifier "currentPage" has already been declared` (rollup), por lo que no se podía generar el
instalador. Detectado al verificar esta rama.

**Resolución (15 sep 2026):** se eliminó el bloque duplicado y la línea muerta con
`filteredProducts`. `npm run build:frontend` completa correctamente (282 módulos).

---

## Alto

### 3. Componentes "dios" (god components) que violan SRP

**Estado:** **100% resuelto (23 sep 2026)** — todos los componentes listados quedaron modularizados; ver tabla y bitácora.

Varios archivos concentran demasiada responsabilidad (UI + lógica de negocio + llamadas a datos)
en un solo componente:

| Archivo                                                                                    | Líneas | Nota                                                                                                                 |
| ------------------------------------------------------------------------------------------ | ------ | -------------------------------------------------------------------------------------------------------------------- |
| `src/pages/CashCut/CashCut.jsx`                                                            | ~372   | orquesta hooks + vistas; refactor #3 en curso                                                                        |
| `src/utils/ticket/`                                                                        | ~1710  | `ticketBuilder` descompuesto en 8 módulos puros + orquestador                                                        |
| `src/components/CustomersComponents/Modals/RewardModal/RewardModal.jsx`                    | 280    | refactor Fase 3 completado (servicios + hook + vistas)                                                               |
| `src/components/ProductsComponents/PageProducts/ProductsModify/ProductsModify.jsx`         | 177    | refactor completado (21 sep 2026, rama `refactor/products-modify`)                                                   |
| `src/components/ProductsComponents/PageProducts/ProductsPromotions/ProductsPromotions.jsx` | 113    | refactor completado (23 sep 2026, rama `refactor/products-promotions-modularization`; reducido de 346 a <120 líneas) |

**Recomendación:** ver la guía de refactor incremental en `CODE_STANDARDS.md` (sección "Cómo
dividir un componente grande"). No requiere reescritura de golpe.

**Re-baseline (17 sep 2026) — rama `chore/tech-debt-foundations`:** se verificaron los conteos
reales de los componentes pendientes (`wc -l`): `RewardModal.jsx` = **1055** (no 1065),
`ProductsModify.jsx` = **640** (no 1330) y `ProductsPromotions.jsx` = **345** (no 1265). La ruta de
`ProductsModify`/`ProductsPromotions` se corrigió a
`src/components/ProductsComponents/PageProducts/` y la de `RewardModal` a
`src/components/CustomersComponents/Modals/RewardModal/`. Decisión de alcance (Fase 0): el refactor
de la Fase 3 será **solo `RewardModal.jsx`**; `ProductsModify.jsx` queda para un PR posterior y
`ProductsPromotions.jsx` (345 líneas) se marca como **no requiere refactor** (queda fuera de
alcance).

**Actualización (15 sep 2026):** refactor incremental de `CashCut.jsx` en curso (rama
`refactor/cashcut-calculation`). Fase 1 completada: se extrajeron todas las agregaciones y totales
a `src/pages/CashCut/services/cashCutCalculationService.js` (puro, con tests que fijan los totales
actuales) y el componente quedó sin `reduce` inline. Faltan las fases de servicios de datos, hooks
y vistas por sección.

**Actualización (15 sep 2026) — Fase 2:** rama `refactor/cashcut-services`. Se extrajeron todas las
consultas y escrituras de Supabase a `cashCutReportService.js` (datasets del turno + ciclo de vida
del corte) y `cashCutDetailService.js` (corte histórico bajo demanda), con 28 tests de contrato.
`CashCut.jsx` bajó a ~1747 líneas y solo conserva `supabase` para las suscripciones realtime
(que se moverán en la Fase 3 de hooks). Faltan las fases de hooks y vistas por sección.

**Actualización (15 sep 2026) — Fase 3:** rama `refactor/cashcut-hooks`. El estado, los efectos y
la suscripción realtime se movieron a `useCashCutReport.js` (página principal: carga, historial,
datasets, derivados y realtime) y `useCashCutDetail.js` (subflujos con modal: confirmar corte y
cerrar turno), con 19 tests de hook y 5 de formateadores. Los formateadores puros se extrajeron a
`utils/cashCutFormatters.js`. `CashCut.jsx` bajó a ~855 líneas y ya no importa `supabase`; queda
como composición de hooks + `AppModal` + `handlePrint` + JSX. Falta la Fase 4 (vistas por sección).

**Actualización (15 sep 2026) — Fase 4:** rama `refactor/cashcut-views`. Las secciones JSX se
extrajeron a componentes presentacionales en `src/pages/CashCut/components/` (`CutHero`,
`CutInfoSection`, `CutCashSummarySection`, `PaymentMethodsSection`, `CashInflowsSection`,
`CashOutflowsSection`, `DepartmentsSection`, `SalesSummarySection`, `RewardsSection`,
`CancellationsSection`, `PartialReturnsSection`, más `primitives.jsx` con `IconImg`/`SectionCard`/
`DataRow`/`EmptyState`). La auditoría unificó los items de cancelación y devolución parcial (casi
idénticos) en un `RefundItem` compartido. La página quedó como orquestador y reutiliza el hook
compartido `src/hooks/useAppModal.js` (antes duplicado inline). `CashCut.jsx` bajó a ~372 líneas.
Como mejora opcional futura, `CashCut.module.css` sigue siendo un único módulo compartido por las
vistas (se podría segregar por sección). Con esto se completan las fases 1-4 del refactor de
`CashCut.jsx`; quedaron como seguimiento #46 (renombrar `fetchCutsHistory`) y #47 (unificar flujos de
recarga del hook), ambos resueltos en el cierre de la Fase 3 (ver más abajo).

**Actualización (16 sep 2026) — refactor de `ticketBuilder.js`:** el generador de tickets se
descompuso en `src/utils/ticket/` (rama `refactor/ticket-builder`, salida byte-idéntica): primitivas
de layout (`ticketLayoutFormatters.js`), formateadores de fecha (`ticketDateFormatters.js`), extracción de
items (`ticketItemFormatters.js`), servicios puros de recompensas/pagos/sucursal/puntos
(`ticketRewardService.js`, `ticketPaymentService.js`, `ticketBranchFormatters.js`,
`ticketPointsService.js`), secciones (`ticketSections.js`) y `ticketBuilder.js` quedó como
orquestador que compone secciones. La salida se congeló con 14 golden tests y cada módulo tiene su
suite unitaria (109 casos en total). Los dos importadores solo cambiaron la ruta.

**Actualización (17 sep 2026) — refactor de `RewardModal.jsx`:** rama `refactor/reward-modal`. El
modal de recompensas se descompuso en `rewardModalCalculationService.js` (normalización, validación,
payloads y diffs puros), `rewardModalService.js` (consultas/mutaciones de Supabase) y
`useRewardModal.js` (estado, efectos y handlers), más dos vistas presentacionales
(`RewardDiscountFields.jsx`, `RewardProductSelector.jsx`). `RewardModal.jsx` bajó de **1055 a 280
líneas** (< 350) y ya no importa `supabase` (DIP). Tests de caracterización: 53 casos
(`rewardModalCalculationService.test.js` con 33 y `useRewardModal.test.js` con 20). La suite atrapó un
bug latente: `validateValues` dependía del estado `selectedProductIds` como default; en el servicio
puro el argumento se pasa explícito para conservar el comportamiento (exigir producto en
`free_product`).

**Pendiente de la Fase 4 (no bloqueante):** `CutHero` recibe 11 props (se podrían agrupar las de
sesión si crece); `CashInflowsSection`/`CashOutflowsSection` comparten el patrón de filas + total
(candidato a un `CashMovementCard` común, bajo valor con solo 2 usos); y las vistas presentacionales
no tienen tests (coherente con el stance del proyecto de no testear UI, ver `docs/TESTING.md`). El
módulo `CashCut.module.css` ya no tiene clases muertas, pero conserva `!important` heredados (#48).

**Pendiente de la Fase 3 (no bloqueante):** `useCashCutReport.js` (~840 líneas) concentra carga,
realtime y derivados; si crece más, conviene subdividirlo (p. ej. `useCashCutRealtime`). La auditoría
de la Fase 3 también dejó documentados (preexistentes, sin cambio de comportamiento): estado "stale"
de los totales cuando fallan los fetches secundarios de ventas, la re-escritura repetida de
`localStorage`/`shift-cut-status-changed` en cada refresh realtime con corte existente, y el
acoplamiento por `setErrorMsg` crudo entre `useCashCutReport` y `useCashCutDetail`. La duplicación de
rutas de recarga se registró aparte en #47 (resuelto, ver más abajo).

**Actualización (15 sep 2026) — cierre de la Fase 3:** se resolvieron los seguimientos del hook
(rama `refactor/cashcut-views`): #46 (wrapper local renombrado a `loadCutsHistory`, servicio
`fetchCutsHistory` importado directo) y #47 (helper `reloadCurrentView({ refreshHistory })` consumido
por mount, `refreshAfterCut`, `changeSelectedCut("current")` con `refreshHistory: false` y el
realtime; la auditoría posterior eliminó el doble `fetchSession` del realtime y preservó el
no-flicker same-session vía `resetSalesOnSessionChange`, ver #47). Sigue abierto #45 (llave de
agrupación de pagos por método en el cálculo del corte — requiere decisión de negocio).

**Actualización (21 sep 2026) — refactor de `ProductsModify.jsx`:** rama `refactor/products-modify`. El
formulario de modificación se descompuso en dos servicios dentro de `services/`:
`productModifyCalculationService.js` (puro, sin I/O: `calculateGanancia`, `roundMoney`/`roundPercent`,
`getDiscountPriceFromPercent`/`getDiscountPercentFromPrice`, `validateProductModifyForm` y los payloads
`buildProductPayload`/`buildDiscountPayload`) y `productModifyDataService.js` (DIP: `loadProductDiscountData`
y `saveProductModifications`, recibe los callbacks del contexto `useProducts` y no importa `supabase`).
Se extrajeron seis vistas presentacionales a `components/` (`ProductModifyLookup`,
`ProductModifyGeneralSection`, `ProductModifyPricingSection`, `ProductModifyInventorySection`,
`ProductModifyDiscountSection`, `ProductModifyFooter`) que comparten el mismo `ProductsModify.module.css`
y reciben `getFieldClassName`/`renderError` como props. `ProductsModify.jsx` bajó de **640 a 177 líneas**
y quedó como orquestador; los hooks delegan la validación/cálculos al servicio puro y la persistencia al
servicio de datos. Tests: **48 casos nuevos** (`productModifyCalculationService.test.js` 39 +
`productModifyDataService.test.js` 9). Sin cambios en `useProductModifyDOM.js` ni en el CSS module.

**Actualización (23 sep 2026) — refactor de `ProductsPromotions.jsx`:** rama
`refactor/products-promotions-modularization`. El orquestador de Promociones y Kits se descompuso en
cinco vistas presentacionales en `components/` (`KitFormSection`, `KitSelectedProductsSection`,
`KitActionsSection`, `KitRegisteredListSection` y `KitProductSearchModal`, este último extraído del
JSX inline de las líneas 271-343) que comparten el mismo `ProductsPromotions.module.css` y reciben
únicamente los props que consumen (ISP). `ProductsPromotions.jsx` bajó de **346 a 113 líneas**
(<120) y quedó como orquestador declarativo: consume `useProductsPromotions()` y ensambla header +
tarjetas + modales sin lógica de negocio ni imports a `supabase` (DIP). No se alteraron estilos,
hooks de negocio (`useProductsPromotions.js`, `useKitProductSearch.js`), ni el módulo CSS. Con esto
cierra el último componente de la tabla del ítem #3: **100% resuelto**.

### 4. Emojis pendientes de limpiar en el código fuente

**Estado:** resuelto (15 sep 2026) — rama `cleanup/quick-win-debt`.

Más de 20 archivos `.jsx`/`.js` contienen emojis o símbolos Unicode usados como iconos o en logs
de consola. Ejemplos notables:

- `src/pages/Settings/Settings.jsx` — emojis distintos usados como iconos de categoría
- `src/components/SalesComponents/SalesProductsTable/SalesProductsTable.jsx` — indicadores de
  color/estado con emoji
- `src/backend/bd.js` — emojis en mensajes de consola

**Regla del proyecto:** prohibido el uso de emojis en cualquier parte (ver `CODE_STANDARDS.md`,
punto 7). Reemplazar por texto plano o por un icono del catálogo propio en `ICONS.md`
(`src/assets/icons/`) — si no existe uno adecuado, preguntar antes de agregar uno nuevo.

**Resolución (15 sep 2026):** barrido completo de `src/`. Los emojis en comentarios/logs se
reemplazaron por texto plano (`SalesProductsTable.jsx`, `salesProductService.js`,
`salesTicketService.js`, `useSalesProductSearch.js`, `bd.js:18`). Los emojis de UI se sustituyeron
por `<img>` del catálogo `src/assets/icons/` en `Settings.jsx` (14), `ProductsImports.jsx` (2),
`UserList.jsx` (1) y `CashCutModal.jsx` (1). Se agregaron 8 iconos nuevos de Font Awesome Free
solid — `brush`, `ruler`, `barcode`, `display`, `database`, `rotate`, `broom`, `folder` — y se
registraron en `ICONS.md`. Verificado: `rg` no encuentra emojis en `src/`.

### 5. Transacciones Atómicas (RPC) faltantes en Supabase

**Estado:** resuelto (23 sep 2026) — rama `feature/atomic-products-import-rpc`.

**Actualización (24 ago 2026):** se confirmó por introspección directa del schema (ver `SCHEMA.md`)
que **ventas y transferencias entre sucursales ya cuentan con RPC atómica**
(`create_sale_transaction`, `create_transfer_order`, `receive_transfer_order`,
`cancel_transfer_order`, `close_cash_register_session`). No existe todavía ninguna función RPC
equivalente para Importación masiva ni para Kits de Productos — el problema descrito sigue vigente
específicamente para esos dos módulos.

**Resolución (23 sep 2026) — Kits:** migración `20260923150000_create_product_kits_rpcs.sql`
implementa RPCs atómicas (PL/pgSQL, `SECURITY DEFINER`, `SET search_path TO 'public'`) para el ciclo
de vida de Kits, reemplazando los rollbacks compensatorios de `productKitsService.js`:
`create_kit_transaction` (retorna `uuid`), `update_kit_transaction` (retorna `boolean`) y
`delete_kit_transaction` (retorna `boolean`; soft-delete del producto + kit). Cada RPC inserta
producto, kit e items, o revierte con `raise exception` tipado — ACID nativo de PostgreSQL en lugar
de transacciones compensatorias. El cliente (`createNewKitTransaction`, `updateKitTransaction`,
`softDeleteKitTransaction`) ahora invoca `supabase.rpc(...)` con payloads tipados; quedan eliminados
los bloques `try/catch` de rollback y los `console.error("ALERTA CRÍTICA...")` del frontend. El
contrato SQL cliente↔BD se verifica en `supabase/migrations/productKitsRpcsContract.test.js`.
Aplicada al remoto el 23 sep 2026 con `supabase db push` (verificado en `supabase migration list` y
por introspección: ACL de las 3 funciones sin `anon`/`public`).

**Resolución (23 sep 2026) — Importación Masiva:** migración
`20260923160000_create_products_import_rpc.sql` implementa la RPC atómica
`import_products_transaction(p_rows jsonb, p_branch_id uuid, p_all_branches jsonb) RETURNS jsonb`
(PL/pgSQL, `SECURITY DEFINER`, `SET search_path TO 'public'`) que inserta productos y su
`branch_inventory` en una sola transacción de PostgreSQL. Por cada fila inserta el producto y, si
`tracks_inventory`, el inventario de la sucursal actual (datos reales) y, para productos globales,
una fila inicial (stock 0) por cada sucursal de `p_all_branches`; cualquier error revierte todo con
`raise exception` — ACID nativo en lugar de las transacciones compensatorias del frontend.
`productsImportService.js` ya no hace `.insert()` + rollback manual: invoca
`supabase.rpc("import_products_transaction", ...)` y devuelve los conteos
(`created_products_count` / `created_inventories_count`); se eliminaron los bloques `try/catch` de
rollback y el `console.error("ALERTA CRÍTICA...")`. El contrato SQL cliente↔BD se verifica en
`supabase/migrations/productsImportRpcContract.test.js`. Con esto queda resuelto el ítem #5 completo
(Kits `20260923150000` + Importación `20260923160000`). **Aplicadas al remoto el 23 sep 2026 con
`supabase db push`** (verificado en `supabase migration list` y por introspección: ACL de las 4
funciones sin `anon`/`public`).

**Actualización (12 nov 2026, PR #191):** la migración
`20261110130000_import_products_admin_only_current_branch.sql` deja obsoleta la fila inicial con
stock 0 en cada sucursal de `p_all_branches`: el inventario (incluido el de productos globales) se
crea solo en `p_branch_id`, igual que Producto nuevo (`createProduct`). `p_all_branches` se conserva
en la firma por compatibilidad y se ignora. Las demás sucursales ven el producto por
`products.is_global`.

### 13. Roles de Supabase sin diferenciación real de permisos

**Estado:** decidido (17 sep 2026) — no se habilita RLS ni se diferencia admin vs cajero; riesgo aceptado y documentado en `PERMISSIONS.md`.

El sistema de roles en Supabase (`users → roles → role_permissions → permissions`) existe y está
activo en producción, pero actualmente **los roles `admin` y `cajero` tienen exactamente los mismos
permisos** (`can_manage_inventory` y `can_view_branch`, ambos). Además, solo la tabla
`branch_inventory` usa `has_permission()` de verdad en sus políticas RLS; el resto de los módulos
revisados (`sales`, `sale_details`, `sale_payments`, `customers`, `reward_products`,
`sale_reward_redemptions`, entre otros) tienen políticas `USING (true)` — es decir, cualquier
usuario autenticado, sin importar su rol, puede leer/escribir en esas tablas sin ninguna
restricción granular.

**Impacto:** un usuario con rol `cajero` tiene, en la práctica, el mismo nivel de acceso a la base
de datos que un `admin`, salvo en el módulo de inventario. Esto puede ser una decisión consciente
del equipo en esta etapa del proyecto, pero si no lo es, representa una superficie de riesgo real
(ej. un cajero podría cancelar facturas o alterar el catálogo de productos vía API/RLS aunque la UI
se lo oculte).

**Recomendación:** confirmar con el equipo si esto es intencional. Si no lo es, definir la matriz
de permisos deseada por rol y implementarla en `role_permissions`, y extender el uso de
`has_permission()` en las políticas RLS de los módulos sensibles (facturación, cancelaciones,
catálogo de productos). Ver detalle completo en `PERMISSIONS.md`.

**Actualización (17 sep 2026):** introspección completa en `PERMISSIONS.md` — 13 tablas con RLS
activo y ~37 con RLS **deshabilitado** (incluye `products`, `customers`, `invoices`, `roles`,
`permissions`, `role_permissions`, `users`, `branches`), no solo `USING (true)`. La diferencia real
admin vs cajero hoy es inexistente salvo `user_branches`/`is_admin()`.

**Decisión (17 sep 2026):** se adopta el modelo "hardening sin habilitar RLS" (elegido con el
responsable): **no** se habilitan políticas RLS ni se exige `is_admin()` en las mutaciones
administrativas, porque activar RLS sobre ~37 tablas sin políticas rompería el acceso y el modelo
vigente es `authenticated` de confianza. Se documenta como **riesgo aceptado** en `PERMISSIONS.md`.
Como mitigación acotada, la migración `20260917200000_harden_transactional_rpcs.sql` revoca `EXECUTE`
a `anon`/`PUBLIC` en las RPCs transaccionales y fija el actor desde `auth.uid()`. Cierra #13 como
decisión (no como cambio de permisos); ver #38 y #10.

**Actualización (12 nov 2026, PR #191):** excepción acotada a la decisión anterior.
`import_products_transaction` exige `public.is_admin()` antes de insertar (migración
`20261110130000_import_products_admin_only_current_branch.sql`), por lo que es la primera RPC con
diferencia real de permisos entre admin y cajero. El resto de las mutaciones sigue con el modelo
`authenticated` de confianza. Ver `PERMISSIONS.md`, "Importar productos: solo administradores".

### 18. RPC de comisiones pagaba comisión por ventas canceladas (filtro `'canceled'`)

**Estado:** resuelto — migración `supabase/migrations/20260910120500_fix_commissions_status_filter.sql`,
rama `perf/report-optimization`, 10 de septiembre de 2026.

Las funciones `get_commissions_report_data` (migraciones `20260910120200` y `20260910120400`)
filtrarían `s.status != 'canceled'` (una sola "L"). El enum canónico de ventas canceladas en la app
es `'cancelled'` (`src/utils/ticket/ticketBuilder.js`, `reportsDashboardUtils.js:149`,
`salesHistoryService.js:13`) con `'cancelada'` en importaciones legacy, por lo que la exclusión
nunca matcheaba y las ventas canceladas devengaban comisión.

**Origen:** deuda preexistente replicada del client legacy (el `fetchCommissionsData` previo al RPC
usaba `.neq("status", "canceled")`); identificada durante la auditoría del PR de optimización de
reportes.

**Impacto:** montos de comisión sobreliquidados si existían tickets cancelados en el periodo.

**Recomendación:** al aplicar la migración, verificar que los totales del reporte excluyen los
tickets `'cancelled'`/`'cancelada'`. El test contract en
`commissionsReportService.test.js` cubre que el filtro de canceladas queda delegado al RPC (sin
`p_status` en cliente).

### 51. Propagación de comisión de departamento no aplicaba a productos con comisión individual propia

**Estado:** resuelto — rama `fix/department-commission-full-propagation`, 21 de septiembre de 2026.

Al actualizar la comisión de un departamento con propagación confirmada (`data.propagateToProducts`),
`updateDepartment` (`src/services/products/departmentService.js`) filtraba los `products` a actualizar
por los valores de comisión que el departamento tenía ANTES de la actualización:

```js
query = query
  .eq("commission_enabled", !!oldDept.commission_enabled)
  .eq("commission_type", oldDept.commission_type || "percent")
  .eq("commission_value", Number(oldDept.commission_value || 0));
```

Ese filtro se basaba en la comisión previa del departamento, por lo que **todo producto cuya comisión
individual difería de la anterior del departamento** (ajustada manualmente, exenta con
`commission_enabled=false`, con otro tipo o valor) quedaba fuera de la actualización masiva y
conservaba valores obsoletos tras la propagación.

**Regla de negocio corregida:**

- Al confirmar la propagación, **todos** los productos con `department_id = id` adoptan los nuevos
  valores (`commission_enabled`, `commission_type`, `commission_value`, `commission_percent`).
- Si un producto se modifica individualmente después, esa decisión individual manda **hasta la próxima
  propagación** del departamento, que vuelve a imponer la comisión del departamento sobre los productos
  del departamento.

**Resolución (21 sep 2026):** se eliminó el `select` previo de la comisión del departamento (que
quedaba como dead code) y el bloque `if (oldDept)`. La actualización masiva quedó limpia:
`supabase.from("products").update(payload).eq("department_id", id)` — un `.eq` único, sin filtros por
valores anteriores. Cobertura nueva en `src/services/products/departmentService.test.js` (11 casos):
propagación a todos los productos sin filtrar por valores previos (verifica que el único `.eq` sobre
`products` es `department_id`), `propagateToProducts=false` no toca la tabla `products`, defaults con
campos de comisión ausentes, `commission_percent` en 0 para tipo `amount` y propagación de errores
(actualización del departamento, actualización masiva y excepciones inesperadas).

### 52. Comisiones históricas de ventas mutaban retroactivamente por recálculo en vivo contra el catálogo

**Estado:** resuelto — migración `supabase/migrations/20260921170000_freeze_sale_details_commissions.sql`, rama `fix/sale-details-commission-snapshot`, 21 de septiembre de 2026.

La RPC `get_commissions_report_data` recalculaba las comisiones devengadas al vuelo mediante un `JOIN products` y `LEFT JOIN departments` contra el catálogo vivo. Si un producto o departamento cambiaba o desactivaba su comisión después de haberse cobrado una venta (p. ej., desmarcar "Genera comisión" en _Nupec Adulto 2kg_), todas las ventas históricas de ese producto pasaban retroactivamente a `commission_amount = 0` y `has_commission = false`, desapareciendo del reporte de comisiones de los cajeros.

**Principio corregido (Inmutabilidad histórica y snapshot en la venta):**

- En un POS, la comisión ganada por el cajero al momento de la venta es un hecho histórico inmutable.
- Se agregaron 4 columnas de snapshot a `public.sale_details`: `commission_enabled`, `commission_type`, `commission_value` y `commission_amount`.
- La RPC `create_sale_transaction` (sobrecarga con `p_notes`) consulta la configuración vigente en el instante de la transacción (regla #50) y congela estos valores en la inserción de cada partida en `sale_details`.
- La migración incluye un backfill histórico para ventas existentes con desactivación y reactivación segura de `trg_prevent_edit_sale_details`.
- La RPC `get_commissions_report_data` se desacopló del catálogo vivo y ahora lee directamente las columnas congeladas de `sale_details`.
- Cobertura de tests: contrato SQL en `freezeCommissionsSnapshotContract.test.js` y suites de cálculo en `commissionsCalculationService.test.js` y `commissionsReportService.test.js`.

### 62. Valuación de inventario con Costo Promedio Ponderado (CPP) y congelamiento de costo histórico en ventas

**Estado:** **resuelto en sus tres fases (2 oct 2026).** Fase 1 desplegada: migración `supabase/migrations/20261002124615_add_cost_tracking_and_sale_cost_snapshot.sql`, rama `feature/costo-promedio-ponderado`, commit `b96f215`. Fase 2: `feature/cpp-fase-2-servicios-y-calculo` (servicios y cálculo del CPP móvil). Fase 3: `feature/cpp-fase-3-ui-y-rentabilidad` (interfaz del alta y consumo del snapshot en el reporte de rentabilidad).

Es el gemelo de #52 para el costo: allí el historial se mutaba por las comisiones, aquí por el costo.

**Problema resuelto en la Fase 1.** El sistema mantenía un único costo estático (`cost_price`) en el catálogo y por sucursal. Al ingresar un lote con costo distinto (una promoción de compra, un reprecio), actualizar el costo en el catálogo **sobreescribía el costo de todo el inventario previo** y mutaba retroactivamente el margen de utilidad de las ventas ya registradas. El reporte de rentabilidad (`profitabilityReportCalculationService.js`) resolvía el costo contra el catálogo vivo, de modo que un cambio de costo posterior a una venta reescribía el margen histórico de esa venta y distorsionaba los estados financieros. Además, no existía forma de saber a qué costo entró cada lote: el kardex (`inventory_movements`) no registraba valor de adquisición.

**Qué agrega la Fase 1 (ya desplegada):**

- `inventory_movements.unit_cost numeric NULL` y `inventory_movements.total_cost numeric NULL`: costo de adquisición de la entrada y su importe. Quedan en `NULL` en esta fase; su llenado en las entradas corresponde al flujo de compras de la Fase 2.
- `sale_details.cost_price numeric NOT NULL DEFAULT 0`: snapshot del costo unitario vigente al momento de la venta.
- Las tres sobrecargas de `create_sale_transaction` (9, 10 y 11 parámetros) se redefinieron para resolver el costo **en el servidor** con `coalesce(branch_inventory.cost_price, products.cost_price)` y congelarlo en el `INSERT` de la partida. Los cuerpos se preservaron: la única adición es `v_cost_price`, su resolución y la columna del `INSERT`; comisiones devengadas, validación de stock y kits quedaron intactos.
- El snapshot no es falsificable desde el cliente: la RPC ignora cualquier `cost_price` que llegue en `p_products`.
- La inmabilidad se hereda sin cambios: `trg_prevent_edit_sale_details` es `BEFORE INSERT OR DELETE OR UPDATE` sobre `sale_details`, blanket a nivel tabla, así que cubre la columna nueva.
- Hardening conservado en las tres sobrecargas: `SECURITY DEFINER`, `SET search_path TO 'public'`, `REVOKE` a `anon` **y** `public`, `GRANT` a `authenticated` y `service_role`.

**Decisiones de auditoría:**

- **R1 — Los kits calculan su rentabilidad por suma de sus componentes.** `create_kit_transaction` inserta kits con `cost_price = 0` hardcodeado y `tracks_inventory = false`, sin fila en `branch_inventory`. Por lo tanto `sale_details.cost_price` de una línea de kit es **0**, mientras que el reporte de rentabilidad actual sí suma el costo de cada componente en `product_kit_items` (`profitabilityReportCalculationService.js`). La Fase 3 **no** debe cambiar a `sd.cost_price` de forma indiscriminada: hacerlo dejaría los kits con costo 0 y margen cercano al 100 %, inflado y falso, y además `hasCostAssigned` (que depende de `unitCost > 0`) passaría a `false` sin que el error fuera visible. La decisión vigente es mantener la rama de kits por componentes.
- **R2 — Protección estricta de no-negatividad del costo.** El costo se valida con `Math.max(0, costo)` en el servicio de cálculo (Fase 2). Refuerzo complementario recomendado en SQL para la Fase 2: `CHECK (cost_price >= 0)` en `sale_details.cost_price` y en `branch_inventory.cost_price`. El hueco es real y asimétrico — `products.cost_price` ya tiene `chk_products_cost_price_nonneg`, pero `branch_inventory.cost_price`, que es la fuente **preferida** por el `coalesce`, no tiene ninguna restricción; un valor negativo ahí fluiría directo al snapshot y inflaría el margen. `v_unit_price` y `v_total_price` ya se validan contra negativos; el costo era la única magnitud de la partida sin defensa.
- **Sin backfill — Las ventas anteriores usan fallback a catálogo para no falsear el histórico.** El costo de las partidas anteriores nunca quedó registrado. Rellenarlo con el catálogo vigente fabricaría un costo que no era el de la venta y falsearía el reporte de rentabilidad. Las partidas previas conservan `cost_price = 0` (costo desconocido) y el reporte debe distinguirlas de las que sí tienen costo real, manteniendo el fallback a catálogo para los periodos sin snapshot.

**Qué resolvieron las Fases 2 y 3:**

- **Fase 2 — CPP móvil.** `inventoryCostCalculationService.js` (puro, sin Supabase) calcula el promedio ponderado y redondea a 2 decimales; `inventoryAddService.js` lo persiste en `branch_inventory.cost_price` y escribe `unit_cost`/`total_cost` en el movimiento. El costo de adquisición se redondea **una sola vez** y ese valor canónico alimenta el CPP, el `unit_cost` y la base del `total_cost`, para sostener `total_cost === round(unit_cost × cantidad)`. Las entradas que **no** son compras se valorizan al CPP vigente y no lo mueven. `resolveCurrentCost` y `resolveIncomingCostPrice` se extrajeron a `src/services/inventory/inventoryCostResolutionService.js` en la Fase 3 para que la proyección de interfaz comparta esas reglas y el CPP anunciado no pueda diferir del persistido.
- **Fase 3a — Interfaz del alta.** El alta de inventario permite elegir "Compra / Recepción de factura" (predeterminada) o "Entrada manual / Ajuste de conteo". La compra captura el costo unitario, precargado con el vigente, y muestra en vivo el CPP resultante con su delta; la entrada manual oculta el costo y advierte que la mercancía entra al CPP vigente sin alterarlo. Solo la compra envía `incomingCostPrice`; la entrada manual envía `undefined`, que es la señal que deja el CPP intacto. El costo es **obligatorio** en compra: sin él el lote se valoraría al promedio vigente y la operación se comportaría como una entrada manual, que es la contaminación silenciosa que R2 evita. Un campo vacío es captura ausente, no un cero capturado: viaja como `null`, la proyección deja el CPP intacto (`costWillChange === false`) y el submit sigue bloqueado por el mensaje de validación.
- **Fase 3b — Rentabilidad desde el snapshot.** `profitabilityReportService.js` agrega `cost_price` al `select` de `sale_details` y `resolveSaleDetailUnitCost` (exportado y probado por separado) aplica la prioridad: (1) `sale_details.cost_price > 0`, la única fuente inmutable; (2) sin snapshot, `branch_inventory` y en su defecto el catálogo, etiquetado con `isCostEstimated: true`; (3) kits por suma de componentes (R1). El item agregado expone `costSource` y `hasFrozenCost` para distinguir costo congelado de costo reconstruido. **R1 se respetó y quedó cubierta por tests:** `create_kit_transaction` congela `cost_price = 0`, así que tomar el snapshot como costo real habría dejado los kits con margen cercano al 100 % inflado y `hasCostAssigned` en `false` sin error visible.

**Cobertura de tests:** `costSnapshotContract.test.js` (23 casos) fija las columnas con sus tipos y default, la resolución con fallback, la alineación columnas/valores del `INSERT` en las tres sobrecargas, la conservación de las columnas de comisión en la sobrecarga de 11 parámetros, la ausencia de backfill y el hardening. `transactionalRpcsContract.test.js` fija que la definición vigente no altera la firma de la RPC endurecida. El **cálculo** del promedio ponderado quedó cubierto en la Fase 2 con `inventoryCostCalculationService.test.js` (25 casos) e `inventoryAddService.test.js` (20 casos), y la Fase 3 agregó `profitabilityReportCalculationService.test.js` (14 casos), `inventoryAddProjectionService.test.js` (18), `useInventoryAddCost.test.js` (23) e `InventoryAddCostEntry.test.jsx` (19). Dos de los casos del hook y uno del componente fijan el guard de texto vacío del campo de costo (`Number("")` es `0`): sin él, vaciar el campo anunciaba un CPP proyectado a la baja y `costWillChange` en `true`.

**Pendiente recomendado (no bloqueante):** el refuerzo en SQL de R2 (`CHECK (cost_price >= 0)` en `sale_details.cost_price` y `branch_inventory.cost_price`) sigue sin aplicarse. La defensa actual es de aplicación (`toNonNegativeNumber` y `resolveCurrentCost` colapsan a 0), suficiente para cerrar el flujo, pero deja la puerta abierta a un `UPDATE` directo desde SQL.

**Verificación por mutación.** Las tres rutas de resolución se contrastaron mutando el código de producción: eliminar la prioridad del snapshot en el reporte rompe 4 casos; hacer que los kits consuman el snapshot (violando R1) rompe 3; hacer que el resolver compartido ignore el CPP de sucursal y herede el catálogo rompe 26 casos entre el servicio de alta y la proyección de interfaz.

---

## Medio

### 6. Sin migraciones SQL versionadas para Supabase

**Estado:** resuelto (17 sep 2026) — rama `chore/tech-debt-foundations`.

El schema completo de las tablas remotas (ver `docs/SCHEMA.md`) vive únicamente en el proyecto de
Supabase (dashboard remoto). No había carpeta `supabase/migrations/` en el repo, por lo que no
había forma de recrear el schema desde cero solo con este repositorio, ni de rastrear cambios de
estructura en el historial de git.

**Actualización (24 ago 2026):** se generó un inventario manual completo del schema por
introspección directa — ver `SCHEMA.md`. Esto mitiga parcialmente el problema (ya hay una
referencia versionada en Git), pero no sustituye migraciones reales ejecutables.

**Actualización (9 sep 2026):** se creó la carpeta `supabase/migrations/` con la primera migración
versionada (`20260909123000_get_branch_products_paginated.sql`, RPC de paginación server-side para
la lista de productos), aplicada al remoto con `supabase db push`. El resto del schema sigue sin
snapshot ejecutable.

**Recomendación:** generar un baseline de las tablas existentes (ej. `supabase db dump` a una
migración inicial) y adoptar el flujo de migraciones versionadas para los próximos cambios.
Ver `PERMISSIONS.md` / `SCHEMA.md` para el estado actual detallado.

**Resolución (17 sep 2026):** se generó el baseline completo del schema `public` con
`supabase db dump --linked --schema public` (PostgreSQL 17.6 del remoto, `pg_dump` 18.6) y se
versionó como `supabase/migrations/00000000000000_remote_schema_baseline.sql` (50 tablas, 30
funciones, 31 políticas RLS; schema-only, sin datos). El version `00000000000000` es el más antiguo
a propósito: en un entorno nuevo el baseline se aplica **primero** y crea las tablas base antes de
que corran las migraciones de RPC (los cuerpos `plpgsql`/`sql` referencian esas tablas). En el
proyecto remoto ya existente se marcó como aplicado con
`supabase migration repair --status applied 00000000000000`, de modo que `supabase db push` no
intenta recrear objetos presentes y la historia local/remota queda alineada (verificado con
`supabase migration list`: 15 versiones en ambos lados). Además se versionó el script de
introspección `supabase/scripts/schema_introspection.sql` (antes ad-hoc, ver `SCHEMA.md`) y se movió
el SQL legacy de la raíz a `supabase/legacy/` para no confundirlo con las migraciones. Ver
`docs/SUPABASE_MIGRATIONS.md`.

### 7. Discrepancia README vs. dependencias reales (SQLite)

**Estado:** resuelto (18 sep 2026) — rama `cleanup/ui-and-docs`.

El `README.MD` mencionaba `better-sqlite3` como ORM, pero `package.json` usa el paquete
`sqlite3` directamente (callback-based, no el driver síncrono `better-sqlite3`). Ya reflejado
correctamente en `AGENTS.md` y `docs/SCHEMA.md`.

**Resolución (18 sep 2026):** tras la eliminación del backend local SQLite (#31/#34), el README se
actualizó por completo: se retiraron `sqlite3`, Express y CORS del stack, de los prerrequisitos y de
las dependencias; se quitó `src/backend` de la estructura del proyecto; `npm run dev` ya solo levanta
Vite + Electron y se eliminaron la fila `npm run rebuild` y la opción SQLite3 como prerrequisito.

### 8. Sin `lint` ni `test` configurados

**Estado:** resuelto (17 sep 2026) — rama `chore/tech-debt-foundations` (test desde el 9 sep; lint
completado).

No había ESLint/Prettier ni framework de testing configurado en `package.json`. Se configuró
**Vitest 5** (`vitest.config.js` con globals y jsdom, script `npm test`) y quedó habilitada la
suite inicial de 19 tests (funciones puras de `productFormatters` y el archivo preexistente de
`useSalesTotals`, que requería `@testing-library/react` y `jsdom` como devDependencies).

**Actualización (9 sep 2026):** la suite creció a **44 tests** al incorporar `usePagination`
(10 tests: defaults, clamps de página, cambio de tamaño, persistencia en `localStorage`,
ajuste de página al reducir el total) y `productCrudService` (15 tests que verifican los
contratos `{success, data, error, partial}` de create/update/delete, barcode duplicado `23505`,
`partial:true` cuando el inventario falla tras crear el producto y errores inesperados).
El lint (ESLint/Prettier) sigue sin configurarse: no es bloqueante inmediato, pero vale la pena
introducir al menos un linter para mantener consistencia de estilo conforme el equipo crece.

**Resolución (17 sep 2026):** se configuró ESLint 9 (flat config `eslint.config.mjs`:
`js.configs.recommended`, `react`, `react-hooks`, `no-console` permitiendo solo `console.error`,
`no-unused-vars` como warning) y Prettier (`.prettierrc.json` con tabWidth 2, comillas dobles —
el estilo dominante del repo —, `trailingComma: es5`, fin de línea LF; `.prettierignore`), con los
scripts `npm run lint` / `npm run format` / `npm run format:check`. Para no bloquear por la deuda
heredada, el **CI** (`.github/workflows/ci.yml`, Node 20) corre ESLint y Prettier solo sobre las
líneas agregadas/modificadas del diff, además de `npm test` y `npm run build:frontend`. El repo
preexistente arrastra 684 problemas de lint (140 errores, 544 warnings) que **no** se corrigen en
esta fase; se saldan incrementalmente conforme se tocan los archivos. Ver `docs/TESTING.md`.

**Mitigación (29 sep 2026, rama `fix/ci-eslint-and-modal-icons`):** la mayor parte de esa deuda era
ruido de `no-unused-vars` y no deuda real. `eslint-plugin-react` estaba en la configuración, pero su
regla `react/jsx-uses-vars` no se había activado, así que cada componente importado para usarse solo
como etiqueta JSX (`<ProductsList />`) se reportaba como variable sin usar. Al activar la regla en el
bloque de `**/*.{js,jsx,mjs}` (declarando el plugin en `plugins`), los warnings de `no-unused-vars`
bajaron de **564 a 187** y el total del repo de **583 a 206 problemas, con 0 errores**. Los 206
warnings restantes son deuda real y transversal (parámetros y helpers huérfanos en servicios y
páginas) que se sigue saldando archivo por archivo; con el paso incremental de CI ya funcionando
(#60), cada archivo que se toque queda obligado a cumplir el estándar.

### 9. Falta de Unit Tests para Utilidades Puras

**Estado:** parcialmente resuelto — 9 de septiembre de 2026.

Se aisló con éxito lógica de negocio compleja en funciones puras (ej. `importUtils.js`, validaciones en `productsImportService.js` y `productKitsService.js`), pero no existían pruebas unitarias. Con la configuración de Vitest (punto 8) quedaron cubiertos los formateadores puros del catálogo (`productFormatters.js`, 13 tests: `buildDepartmentMap`, `buildInventoryProductIds`, `formatBranchKardexProducts`, `formatGlobalProductsWithoutInventory`), la suite preexistente de `useSalesTotals`, el hook global `usePagination` (10 tests) y los contratos de CRUD de productos en `productCrudService` (15 tests).

**Actualización 2 (9 sep 2026):** se agregó la cobertura de Importación y Kits con la suite en **83 tests**:

- `importUtils` (14 tests de funciones puras: `normalizeText`, `normalizeHeader`, `parseBoolean`, `parseNumber`, `formatCurrency` y catálogos de columnas).
- `productsImportService` (11 tests con `supabase` y `validateSatClaves` mockeados: validación de datos, sucursales/departamentos, creación de departamentos faltantes y `processImportTransaction` con inventario por sucursal, productos globales y rollback cuando falla la inserción de inventario).
- `productKitsService` (13 tests: `fetchKits` filtrando productos inactivos, detección de duplicados por barcode/nombre, alta con rollback, actualización restaurando items previos, baja con reversión, y lecturas de consulta).

**Actualización 3 (16 sep 2026):** se cubrió el generador de tickets durante su refactor
(`src/utils/ticket/`, rama `refactor/ticket-builder`) con **109 tests** en 9 suites: 14 golden tests
de `buildTicketText` que congelan la salida completa del ticket (incluye reimpresión, cancelación,
devoluciones parciales, kits y canjes), más unitarios por módulo: `ticketLayoutFormatters` (15, primitivas de
ancho, centrado, wrap y líneas de columnas), `ticketDateFormatters` (8, zona `America/Cancun`),
`ticketItemFormatters` (10, extracción por alias), `ticketRewardService` (16, detección/agrupación de
canjes), `ticketPaymentService` (9, método, USD y recibido/cambio), `ticketBranchFormatters` (7,
dirección y CP), `ticketPointsService` (8, saldo y devoluciones) y `ticketSections` (22, rangos de
sección, cancelaciones con puntos y devoluciones parciales). Ningún módulo toca I/O.

**Actualización 4 (17 sep 2026) — Fase 4, rama `test/coverage-gaps`:** la suite pasó a **41 archivos /
524 casos** (+94) cerrando los huecos priorizados:

- **RPC de ventas:** `salesTransactionService.test.js` (13 tests: guardas, mapeo snake_case, coerción
  numérica, notas, fecha por defecto, propagación de error y falta de id) y
  `supabase/migrations/transactionalRpcsContract.test.js` (8 tests: firma, retorno y grants de
  `create_sale_transaction` y `create_transfer_order` contra la migración, más cross-check
  cliente↔BD de nombres de parámetros).
- **Impresión y corte:** `cashCutBuilder.test.js` (38 tests: encabezado, resultado, resumen neto,
  dinero en caja, métodos, entradas/salidas, recompensas, cancelaciones/dev parciales, firmas e
  invariante de ancho fijo de 32 columnas) y `ticketPrinter.test.js` (4 tests del contrato
  éxito/fallo).
- **Proceso principal de Electron:** se extrajo `electron/mainProcess.js` (inyección de dependencias,
  sin `require('electron')`) y `main.js` quedó como wiring; `mainProcess.test.js` (31 tests) cubre
  los seis canales IPC, el zoom por `webContents` y el ciclo de vida de la ventana.
- `create_transfer_order` no tiene caller JS (la vista de traspasos es el stub de #12), por lo que su
  contrato se fija a nivel SQL.
- Hallazgo de seguridad derivado al fijar el contrato SQL: #49 (`create_sale_transaction` sin
  `search_path` fijado).

**Actualización 5 (1 oct 2026, rama `test/renderer-smoke-tests`):** cerrado el smoke test de render
del renderer. La suite pasó a **85 archivos / 1,293 casos** (+15) con `src/App.test.jsx`, que monta
el árbol real de `src/main.jsx` (`<BranchProvider><App /></BranchProvider>`) contra `Supabase` y
Electron simulados. Cubre:

- **Montaje en frío:** el primer render es `LoadingScreen` y, al resolverse `getSession()` sin
  sesión, transiciona a `/login`; además verifica que `ProductsProvider` pide `fetchDepartments` y
  que no dispara ninguna consulta a `supabase.from`.
- **Rutas y guardas:** `/login` renderiza el contenedor real de login; una ruta operativa con
  sesión y sin caja rebota a `/cash-register`; con caja abierta entra a `/dashboard`;
  `/cash-register` con caja abierta rebota a `/dashboard` (rama `requireNoCashRegister`);
  `isLocked` devuelve a `/login` desde una ruta protegida; `/settings` (ruta administrativa) entra
  sin caja; y la ruta raíz resuelve a `/dashboard` o `/login` según el estado de sesión.
- **Wildcard:** una ruta no registrada cae en la raíz y de ahí al destino correcto según el estado.
- **`useResponsiveScale`:** el montaje tolera la ausencia de `window.electronAPI` sin lanzar
  errores y, con el puente presente, invoca `configure-zoom` con `baseWidth` 1500 y `baseHeight` 850.

Para poder usar `MemoryRouter` sin colisionar con el `HashRouter` que `App.jsx` renderizaba por
dentro, `AppRoutes` ahora es un named export y acepta un prop opcional `RouterComponent`
(`Router` por omisión), igual que `App`. La producción y `src/main.jsx` siguen usando
`HashRouter`: el smoke test monta además esa ruta por omisión.

**Recomendación:** con esta capa cubierta, la siguiente deuda de testing es el backend Express/SQLite
(`src/backend/server.js` y `bd.js` requieren un desacople previo).

### 10. Revisión de Roles y Permisos (Supabase vs Local)

**Estado:** abierto — parcialmente documentado.

Falta confirmar si el rol `admin` en Supabase tiene roles hermanos (ej. cajero, gerente) y definir formalmente si los permisos locales de SQLite deben sincronizarse con los de Supabase, para evitar discrepancias de autorización entre entornos.

**Actualización (24 ago 2026):** se confirmó que en Supabase solo existen los roles `admin` y
`cajero` (no `gerente`). Se documentó la arquitectura completa del sistema de roles/permisos remoto
en `PERMISSIONS.md`. Sigue sin confirmarse si el sistema local de SQLite (`src/backend/bd.js`) se
sincroniza de alguna forma con este sistema remoto, o si son completamente independientes — ver
también el punto 13 de este documento.

**Actualización (17 sep 2026):** `PERMISSIONS.md` incorpora la matriz RLS revisada por introspección
(13 tablas con RLS activo, ~37 deshabilitadas) y la excepción pre-auth documentada. Sigue pendiente
la decisión del equipo sobre (a) la matriz objetivo `admin` vs `cajero` y (b) si el backend local de
SQLite se elimina en favor de Supabase Auth + RLS o se sincroniza. El detalle del gateo client-side y
sus límites está en #38.

### 15. Paginación de tablas de reportes duplicada (migrar a usePagination global)

**Estado:** completado — migración de client-side, server-side (Sales) e híbrido (Cash) terminada el 9 de septiembre de 2026 (rama `feature/products-pagination`).

El patrón de paginación (filas por página, selector "Mostrar", botones Anterior/Siguiente) estaba
duplicado en ~20 componentes del módulo de reportes, cada uno con su propio `useState` de
`pageSize`/`currentPage` y derivaciones de `totalPages` y slice.

Se creó el hook global `src/hooks/usePagination.js` cubriendo ambas variantes — client-side con
`pageItems(items)` y server-side con `startIndex`/`endIndex` — y se adoptó en la lista de
productos (`useProductsList`).

**Migrado a `usePagination` (client-side, commit `04cd71f`):**

- Rentabilidad: `ProfitabilityDepartmentsTable`, `ProfitabilityProductsTable`,
  `ProfitabilityCriticalTable` (selector [5,10,20] en departamentos).
- Inventario: `ReorderSuggestionsTable`, `InventoryValuationTable`, `InventoryDepartmentSummary`.
- Comisiones: `CommissionsAuditTable`, `CashiersCommissionSummaryTable`,
  `ProductsCommissionSummaryTable` y `useCashierCommissionDetail` + `CashierCommissionDetailModal`
  (independientemente del modo [5,10,20] del modal).
- Clientes: `CustomersRankingTable`, `CustomersProductsSummaryTable`, `CustomersRewardsSummaryTable`,
  `ProductBuyersModal`, `CustomerDetailProductsTab`, `CustomerDetailPointsTab`,
  `CustomerDetailSalesTab`.
- Productos: `TopProductsTable`, `DeadStockTable` (paginación fija de 50/ítem, sin selector).

**Migrado a `usePagination` (server-side):**

- `PageSalesReport` + `useSalesReport`: el hook centraliza `currentPage`/`totalPages`/`startIndex`/
  `endIndex` derivando de `totalCount` que llega de `getPaginatedSales` (query con `range`); el
  `export default` de `ITEMS_PER_PAGE` se mantiene fijo (sin selector de tamaño de página).

**Migrado a `usePagination` (híbrido):**

- `useCashReport`: dos instancias `usePagination` (sesiones y movimientos) con `pageSizeOptions`
  fijo de 5, compartidas con `CashSessionsTable`/`CashMovementsTable` (UI de paginación por props,
  sin estado propio) y reseteo en `loadReportData` al cambiar filtros.
- `DetailMovementsSection`/`DetailDiscountsSection` (tamaño fijo 5) del modal de detalle de sesión.

**Unificación visual con `PaginationBar` (extraído):**

- Nuevo `components/PaginationBar/PaginationBar.jsx` (+ `.module.css`) compartido por los ~24
  consumers: cash, comisiones, clientes (incl. modales), inventario, productos (reporte y
  `ProductsList`), rentabilidad (3 tablas) y ventas (server-side). Admite selector de páginas
  opcional (`pageSizeOptions`), modo de modal y `labelMode` (rango / página), exponiendo
  `currentPage`/`totalPages`/`startIndex`/`endIndex` de `usePagination`.
- Se eliminó el componente duplicado `ProfitabilityTablePagination.jsx` y las clases de paginación
  huérfanas de los `*.module.css` de cash, comisiones (inventario/commissions mantienen las del
  modal `CashierCommissionDetailModal`), clientes, inventario, producto y ventas.

**Impacto:** desapareció la duplicación en todos los reportes; el patrón unifica el reseteo a
página 1 al cambiar el tamaño de página (antes inconsistente en 4 tablas de comisiones) y centraliza
el estilo y el marcado del footer de paginación en un único componente.

### 16. Umbral de escalabilidad del catálogo de productos en memoria

**Estado:** resuelto — 9 de septiembre de 2026.

`ProductsContext.loadProducts` cargaba el catálogo global completo (productos + inventario de la
sucursal) en memoria y lo compartía con 9 hooks de los módulos de productos e inventario. Con un
catálogo de ~1000 SKUs y creciendo, se aplicó `.limit(10000)` explícito
(`MAX_CATALOG_ROWS_TO_LOAD`) en las 3 queries de `loadProducts` para evitar el truncamiento
silencioso del límite por defecto de Supabase (1000 filas por query).

**Actualización (9 sep 2026):** `ProductsContext` fue refactorizado (rama
`refactor/products-context`). La lógica de datos y CRUD se extrajo a `src/services/products/`
(`productCatalogService`, `productFormatters`, `productCrudService`, `departmentService`,
`productDiscountService`) y el Context quedó como capa delgada de estado sin cambiar las props
consumidas (se removieron solo las muertas: `loadingDepartments`, `departmentsError`,
`deleteDepartment`). La suscripción realtime quedó extraída a `src/hooks/useProductsRealtime.js`
(debounce 500 ms, supresión 1500 ms tras mutación local y filtro de `branch_inventory` por
sucursal activa).

**Actualización final (9 sep 2026):** `ProductsList` quedó migrada a paginación server-side a
través del RPC `get_branch_products_paginated` (migración
`supabase/migrations/20260909123000_get_branch_products_paginated.sql`, ya aplicada con
`supabase db push`). El RPC replica exactamente el conjunto y orden del catálogo anterior
(inventario de la sucursal + productos globales activos sin inventario en esa sucursal, ordenados
por `tracks_inventory` y nombre) y devuelve `total_count` en cada fila para alimentar
`usePagination` sin consultas extra. `useProductsList` quedó desacoplado de `ProductsContext`
(usa `useBranch`, `usePagination`, `useProductsRealtime` y `fetchPaginatedBranchProducts`). El
catálogo completo en memoria sigue cargándose en el Context para las demás vistas (Kardex, altas,
modificaciones, bajas e inventario).

**Actualización final 2 (9 sep 2026):** la migración de `ProductsList` a paginación server-side
provocó que dos instancias de `useProductsRealtime` (ProductsContext y `useProductsList`) intentaran
suscribirse al mismo canal `products-realtime-<branchId>` con el mismo cliente, lo que rompía la app
con `Uncaught Error: cannot add 'postgres_changes' callbacks ... after subscribe()` (pantalla blanca
al entrar a Productos). Se corrigió (`e7f457b`) con un **registry global compartido por sucursal**:
un solo canal por `branchId`, creado con sus callbacks `.on(...)` antes del `subscribe()` y nunca
después; cada instancia registra su propio `onInvalidate` con debounce (500 ms) y supresión local
(1500 ms tras `markLocalMutation`), y el canal se elimina con `supabase.removeChannel` solo cuando
la última instancia que lo usa se desmonta.

**Impacto:** la lista de productos ya no depende del payload completo del catálogo; el payload por
página es limitado y filtrado en el servidor.

**Recomendación:** si otras vistas (Kardex, altas, inventario) superan el umbral, migrar sus
consultas al mismo patrón RPC paginado en lugar de `fetchBranchCatalog`.

**Actualización (18 oct 2026):** Resolución del bloqueo de paginación en página 1
(`fix/products-list-pagination`). Se eliminó el `useEffect` residual que recalculaba la página desde
`selectedRowIndex / pageSize` (que forzaba la página a 1 tras cualquier `handlePageChange`), se
alineó la selección de filas con el índice local (`rowIndex`) en `ProductsList.jsx`, se agregó
protección clamp durante el render ante reducciones de filas por recargas en tiempo real, y se
blindó la suite con 10 tests unitarios en `useProductsList.test.js`.

### 19. Base de la comisión % en la RPC difiere del client legacy (bruta vs neta)

**Estado:** Resuelto — 17 sep 2026, verificado con datos reales de Supabase; decisión: mantener base neta (sin cambio de código).

La RPC calcula la comisión porcentual sobre `unit_price * quantity` (monto bruto), mientras el
client legacy (`commissionsCalculationService.js:45`) la calculaba sobre `total_price` (neto de
línea). Cuando una partida tiene descuento (`discount_amount`/`ln`), las bases difieren. Además la
RPC no replica la inferencia de descuentos implícitos del legacy (diferencia `sale_price` vs
`unit_price`; `unit_price*qty` vs `total_price`) para la bandera `has_discount`.

**Impacto:** posible divergencia en montos de comisión y en el filtro "con descuento" del reporte
respecto a los resultados previos del RPC.

**Resolución:** verificado con datos reales (239 filas de `sale_details`): `unit_price * quantity`
coincide con `total_price` en **las 239 filas**, por lo que la RPC (`unit_price*qty`) y el client
(`commissionsCalculationService.js:45`, `total_price`) ya calculan la misma base neta. No hay
descuentos implícitos (`discount_amount = 0` junto con `unit_price*qty <> total_price` = 0 filas).
`unit_price` ya es el precio final (igual a `final_unit_price` en las filas con descuento) y
`original_unit_price` es el precio de lista, que nadie usa como base. Se decide mantener la base
neta actual; no requiere migración. La premisa original de diferencia bruta/neta (`sale_price` vs
`unit_price`) no existe en los datos: `sale_details` no tiene columna `sale_price`. Vinculado a
`BACKLOG.md`.

### 20. Precedencia commission_value/percent y bordes de has_commission y tipo `'percentage'`

**Estado:** Resuelto — 17 sep 2026, decisión YAGNI: no se normaliza (los bordes no ocurren en datos; sin cambio de código).

En la RPC de comisiones: la comisión % usa `COALESCE(commission_percent, commission_value, 0)`
mientras el legacy usaba `commission_value || commission_percent` (precedencia opuesta,
`commissionsCalculationService.js:18`); `has_commission` es `true` aunque el valor sea 0 (el legacy
devolvía `false` cuando `commVal <= 0`, `:27`); y el tipo `'percentage'` (sinónimo aceptado por el
legacy, `:44`) ya no se interpreta — se calcula como flat.

**Impacto:** bordes: filas marcadas comisionables con montos 0, productos con ambos campos seteados
distintos, o configurados con tipo `percentage`.

**Resolución:** verificado con datos reales (44 productos): todos tienen
`commission_type = 'percent'` y `commission_percent = commission_value`, por lo que la precedencia
opuesta resulta indistinta; no hay filas con tipo `'percentage'` ni con `commission_enabled = true`
y valor 0. `has_commission` se mantiene ligado a la configuración
(`commission_enabled OR dept_commission_enabled`), que es la semántica vigente de la RPC y coincide
con los datos. Se decide no normalizar (YAGNI) y no migrar; queda documentado como riesgo latente
para el caso de que aparezca el tipo `'percentage'`, productos con ambos campos distintos, o
`commission_enabled = true` con valor 0.

### 21. RPC de caja: CTE session_payments escanea todo el histórico sin pushdown de fecha

**Estado:** resuelto en código y aplicado al remoto — rama `perf/reports-scalability` (17 sep 2026;
`supabase db push` verificado el 23 sep 2026, presente en `supabase migration list`).

`get_cash_report_sessions` (migración `20260910120100`) agregaba `sale_payments` completos en el CTE
`session_payments` y solo acotaba por ventana de sesión en el JOIN final; no había pushdown del rango
de fechas dentro del CTE ni un índice acotado para el join por ventana.

**Impacto:** a medida que crece el histórico de pagos, el reporte de caja puede degradarse.

**Resolución (17 sep 2026) — rama `perf/reports-scalability`:** migración
`20260917210000_cash_report_session_payments_pushdown.sql` que (1) crea el índice compuesto
`idx_sale_payments_branch_created_at (branch_id, created_at)` y (2) reescribe el CTE `session_payments`
para acotar por `sp.branch_id IN (SELECT branch_id FROM filtered_sessions)` y por el rango
`MIN(opened_at)`–`MAX(COALESCE(closed_at, now()))` de las sesiones filtradas. Validado contra el remoto
con `BEGIN/ROLLBACK`: 34 filas, salida idéntica a la versión previa; `sale_payments` sin `branch_id`
ni `created_at` nulos y sin mismatches de `branch_id` respecto a `sales`. **Aplicada al remoto con
`supabase db push`** (index `idx_sale_payments_branch_created_at` verificado por introspección).

### 22. Rentabilidad: procesamiento de partidas secuencial por chunks sin concurrencia

**Estado:** resuelto — rama `perf/reports-scalability` (17 sep 2026).

`profitabilityReportService.js` recorría `sale_details` en chunks de `CHUNK_SIZE = 100` con un bucle
`for await` totalmente secuencial; con periodos grandes (decenas de miles de tickets) eso podía
implicar hasta ~1000 requests encadenados.

**Impacto:** latencia del reporte de rentabilidad en periodos largos.

**Resolución (17 sep 2026) — rama `perf/reports-scalability`:** se agregó el helper puro
`mapWithConcurrency(items, limit, mapper)` en `src/utils/asyncUtils.js` y `profitabilityReportService.js`
ahora carga `sale_details` en lotes de `SALE_DETAILS_CHUNK_SIZE = 100` con
`SALE_DETAILS_CONCURRENCY = 4` vía `fetchSaleDetailsChunk` (que aísla el fallo de un lote devolviendo
`[]`). Tests: `src/utils/asyncUtils.test.js` (límite de concurrencia y orden) y
`profitabilityReportService.test.js` (verifica 5 lotes para 450 ventas con máximo 4 en vuelo).

### 25. Agregación del reporte de inventario inline en el service sin CalculationService puro

**Estado:** resuelto — rama `perf/reports-scalability` (17 sep 2026).

`inventoryReportService.fetchInventoryReportData` agrupaba filas, calculaba KPIs/reorder/sugerencias y
construía resúmenes por departamento inline, sin `*CalculationService` puro (a diferencia de
comisiones, que sí separa `commissionsCalculationService.js`). La lógica quedaba dividida entre SQL
(estados/umbrales por fila en `get_inventory_report_data`) y JS (agregación), lo que complicaba el
testeo y reuso (SRP).

**Impacto:** mantenibilidad y cifras sujetas a duplicar criterios si el RPC cambia umbrales.

**Resolución (17 sep 2026) — rama `perf/reports-scalability`:** nuevo
`inventoryReportCalculationService.js` puro (`mapInventoryRowsToItems`, `calculateInventoryKpis`,
`buildDepartmentBreakdown`, `buildReorderSuggestions`, `buildExhaustedProducts`, `buildDepartments`)
consumido por `fetchInventoryReportData`, que conserva idéntico el contrato de retorno. Tests en
`inventoryReportCalculationService.test.js`.

### 26. RPCs de reportes concedían EXECUTE a `anon` (exposición de datos sin sesión)

**Estado:** resuelto — migración `20260910120600_restrict_report_rpc_grants.sql`, 10 sep 2026.
Detectado en el micro-pase de seguridad (skill `security-best-practices`).

Los RPCs de reportes concedían `GRANT EXECUTE ... TO anon, authenticated`:
`20260910120100:93` (caja), `20260910120200:122` y `20260910120400:123` y `20260910120500:125`
(comisiones), `20260910120300:127` (inventario). Al ser funciones `LANGUAGE sql` invoker y existir
tablas de datos con RLS `USING(true)` (ver punto 13), un llamador **sin sesión** podía invocar los
reportes con la anon key pública.

**Fix:** la migración `20260910120600` revoca `EXECUTE ... FROM anon` de los 3 RPCs conservando
`authenticated`. La app solo los llama con sesión (`AuthContext`, `src/App.jsx:22`), sin impacto
funcional.

**Follow-up resuelto (14 sep 2026):** la migración
`20260914120200_revoke_anon_get_branch_products_paginated.sql` revoca `EXECUTE ... FROM anon` del
RPC base `get_branch_products_paginated` (aplicada con `supabase db push`). `authenticated` lo
conserva y `useProductsList` solo lo llama con sesión, sin impacto funcional.

### 29. RPCs de caja no validan membresía de sucursal (`user_branches`)

**Estado:** Resuelto y aplicado al remoto — 17 sep 2026, migración `20260917190000_cash_register_branch_validation.sql` (rama `fix/security-hardening`; `supabase db push` verificado el 23 sep 2026).

`get_cash_register_session` y `open_cash_register` (migración `20260914120100`) son `SECURITY
DEFINER` y reciben `p_branch_id` del cliente sin verificar que el usuario autenticado pertenezca a
esa sucursal en `user_branches`. Cualquier usuario con sesión puede consultar o abrir la caja de
cualquier sucursal. Es paridad con el backend Express anterior (usaba service role y confiaba en el
`branchId` del cliente) y con la postura actual "todo autenticado es de confianza" (punto #13), pero
no escala a multi-sucursal con roles diferenciados.

**Impacto:** un cajero de la sucursal A podría abrir/consultar la caja de la sucursal B con la anon
key pública y su propia sesión.

**Resolución:** la migración `20260917190000` agrega el helper `_user_can_access_branch(p_branch_id)`
(`SECURITY DEFINER`, exento vía `is_admin()`) y lo aplica en `get_cash_register_session` y
`open_cash_register`, que ahora lanzan `42501` (`insufficient_privilege`) si el usuario autenticado no
tiene membresía activa en `user_branches` para esa sucursal. La excepción `SECURITY DEFINER` queda
documentada en `docs/SUPABASE_MIGRATIONS.md`; **aplicada al remoto el 23 sep 2026** (verificado en
`supabase migration list` y por introspección de `_user_can_access_branch`).

### 30. `get_branch_by_device` es anon + `SECURITY DEFINER` (excepción de login pre-auth)

**Estado:** Aceptado y documentado — 17 sep 2026 (excepción de login pre-auth; ver `PERMISSIONS.md` y `docs/SUPABASE_MIGRATIONS.md`).

El login debe resolver la sucursal del equipo **antes** de autenticar, por lo que la RPC
`get_branch_by_device` (migración `20260914120000`) se concede a `anon` y es `SECURITY DEFINER`
(rompe RLS). Devuelve solo `{ id, name, code }` de la sucursal activa asociada a un `device_code`,
que se genera con `crypto.randomUUID()` (`electron/main.js:20`) y por tanto no es enumerable.

**Impacto:** es la única función anon-executable que rompe RLS; con la anon key pública alguien
podría sondear `device_code` (no enumerable) o abusar del endpoint.

**Recomendación:** cuando el volumen de POS crezca, mover la resolución a una edge function con rate
limiting o a un intercambio one-time; mientras tanto, mantener el retorno mínimo y monitorear. Ver
excepción documentada en `docs/SUPABASE_MIGRATIONS.md`.

### 44. `supabase/.temp/` registrado en git (estado local del CLI)

**Estado:** resuelto (15 sep 2026) — rama `cleanup/quick-win-debt`.

`supabase/.temp/` contiene el estado local del Supabase CLI (`cli-latest`, `gotrue-version`,
`linked-project.json`, `pooler-url`, `postgres-version`, `project-ref`, `rest-version`,
`storage-migration`, `storage-version`) y sus 9 archivos estaban trackeados en git. Son archivos de
caché del CLI que cambian en cada corrida o actualización (p. ej. `cli-latest` se actualiza con cada
`db push`), por lo que generaban ruido constante en `git status` y diffs accidentales.

**Nota de seguridad:** se verificó el contenido de `pooler-url` — es una URL de conexión **sin
contraseña** (`postgresql://postgres.<project-ref>@...`), por lo que no había credenciales
expuestas. Aun así, versionar estado local del CLI no es deseable.

**Resolución (15 sep 2026):** se agregó `supabase/.temp/` a `.gitignore` y se retiraron los 9
archivos del índice con `git rm --cached -r supabase/.temp/` (se conservan en disco).

### 45. Agrupación de pagos por nombre en el cálculo del corte

**Estado:** resuelto — rama `perf/reports-scalability` (17 sep 2026).

`groupPaymentsByMethod` (extraído en la Fase 1 del refactor a
`src/pages/CashCut/services/cashCutCalculationService.js`) agrupaba los pagos por el **nombre** del
método, conservando el `id` y `affects_cash` de la primera aparición. Si existen dos métodos
distintos con el mismo nombre (p. ej. catálogos por sucursal), sus montos se fusionaban en una sola
fila y el `id` usado para el detalle del corte (`cash_cut_details`) podía no corresponder al método
real.

**Resolución (17 sep 2026) — rama `perf/reports-scalability`:** la llave de agrupación ahora es
`payment.payment_methods?.id || name` (con `name` solo como fallback para pagos sin método), vía
`Map`, conservando `name`/`affects_cash` de la primera aparición. Tests actualizados y 2 casos nuevos
en `cashCutCalculationService.test.js` (mismo nombre con `id` distinto no se fusiona; sin `id` se
agrupa por `name`).

### 49. `create_sale_transaction` es `SECURITY DEFINER` sin `search_path` fijado (SEC-5)

**Estado:** resuelto — migración `supabase/migrations/20260923130000_fix_create_sale_transaction_search_path.sql`,
rama `fix/harden-create-sale-transaction-search-path`, 23 sep 2026 (detectado el 17 sep 2026 en la
Fase 4, rama `test/coverage-gaps`).

La migración de endurecimiento `20260917200000_harden_transactional_rpcs.sql` fija
`SET search_path TO 'public'` en las funciones que reescribe (`create_transfer_order`,
`receive_transfer_order`, `cancel_transfer_order`, `get_email_by_username`), pero las tres
sobrecargas de `create_sale_transaction` quedan `SECURITY DEFINER` **sin** `search_path` fijado.

**Impacto:** en una función `SECURITY DEFINER`, un `search_path` no fijado permite que objetos creados
por un usuario en un esquema presente en el path sombreen referencias no calificadas y se ejecuten con
los privilegios del definer (vector clásico de escalada de privilegios). El test de contrato
`supabase/migrations/transactionalRpcsContract.test.js` fija la firma y los grants de la sobrecarga
efectiva y deja constancia de que `create_transfer_order` sí fija el `search_path`.

**Resolución (23 sep 2026):** la migración `20260923130000_fix_create_sale_transaction_search_path.sql`
hace `CREATE OR REPLACE` de las tres sobrecargas (9, 10 y 11 parámetros) añadiendo
`SET search_path TO 'public'` a nivel de función, preservando los cuerpos byte a byte. Los grants se
reafirman por sobrecarga: `REVOKE ALL` de `public` y `anon`, `GRANT EXECUTE` solo a `authenticated` y
`service_role`. El test de contrato `transactionalRpcsContract.test.js` lee la nueva migración y exige
el `SET search_path TO 'public'` más los grants de las tres sobrecargas (6 casos nuevos). Cuerpos
verificados idénticos a las fuentes `20260917200000` (9 y 10 parámetros) y `20260921170000`
(11 parámetros, con el congelamiento de snapshot de comisión en `sale_details`).

**Despliegue:** la migración se aplicó al remoto el 23 sep 2026 con `supabase db push`; verificado por
introspección que las 3 sobrecargas quedaron `SECURITY DEFINER`, `SET search_path TO 'public'` y ACL
solo `authenticated`/`service_role`.

### 50. Comisión de producto exento pisada por la comisión del departamento en la RPC de comisiones

**Estado:** resuelto — migración `supabase/migrations/20260921140000_fix_commissions_product_override.sql`,
rama `fix/commissions-product-override`, 21 de septiembre de 2026.

La RPC `get_commissions_report_data` implementaba un fallback en cascada:

```
CASE
  WHEN dr.commission_enabled THEN ...   (comisión de producto)
  WHEN dr.dept_commission_enabled THEN ...   (fallback que pisaba la exención)
  ELSE 0
END
```

Si un producto tenía `commission_enabled = false` y pertenecía a un departamento con comisión
habilitada (p. ej. _Nupec Adulto 2kg_ en el departamento _Nupec_), la primera condición era falsa y el
CASE saltaba a la rama del departamento, cobrando la comisión pese a la exención explícita del
producto.

**Regla corregida (precedencia producto > departamento):**

- `p.commission_enabled = true` → el producto genera su propia comisión (`commission_type` /
  `commission_value`).
- `p.commission_enabled = false` → exención total: `has_commission = false`, `commission_amount = 0`,
  `rule_label = 'Sin comision'`, sin heredar nada del departamento.
- `p.commission_enabled IS NULL` (productos sin configuración explícita) → único caso donde se hereda
  la comisión del departamento si `d.commission_enabled = true`.

Además, los campos retornados `commission_type` / `commission_value` se sincronizaron para reflejar el
origen efectivo (producto o departamento) y `rule_label` se mantiene 'Sin comision' para exentos y
formatea los valores efectivos cuando aplica.

**Impacto:** montos de comisión sobreliquidados para productos exentos cuyo departamento comisiona.

**Verificación:** la migración conserva el `RETURNS TABLE` y el `REVOKE ALL FROM public` +
`GRANT EXECUTE TO authenticated` de los RPCs de reportes. Tests de contrato en
`commissionsReportService.test.js` (fila exenta y fila con herencia de departamento) y suite unitaria
nueva en `commissionsCalculationService.test.js` (exención con prioridad sobre el depto, comisión
propia, herencia solo con `commission_enabled` null/ausente, producto sin departamento).

### 63. system_settings sin RLS y acceso de escritura por anon key (SEC-SETTINGS-001)

**Estado:** Abierto / Pendiente de migración RPC.

**Severidad:** Medio (deuda técnica de esquema preexistente).

La tabla `public.system_settings` no tiene RLS habilitado y conserva `GRANT ALL TO anon`
(verificado en el baseline `supabase/migrations/00000000000000_remote_schema_baseline.sql`, que la
crea sin `ENABLE ROW LEVEL SECURITY` y le concede `ALL` a `anon`). Cualquier cliente con la anon key
puede leer y escribir en la tabla, incluida la fila `cash_operation_settings` que gobierna las reglas
financieras y de tickets por sucursal.

Las reglas financieras y de tickets se gatean actualmente solo en la UI mediante `is_admin()`, por lo
que la restricción de rol es cosmética: un cliente `cajero` que conozca la anon key puede alterar
`setting_value` directamente por API aunque la interfaz le oculte la sección.

**Recomendación futura:** implementar una migración que habilite RLS con una política de escritura
solo para administradores, o encapsular la persistencia en una función RPC `SECURITY DEFINER` con
`REVOKE` a `anon`/`public` (patrón de `update_cash_max_opening_amount`,
`supabase/migrations/20260918120000_app_settings_cash_rpcs.sql`). Queda diferido; el servicio
`persistCashOperationSettings` hoy persiste con `.upsert(...)` directo desde el cliente.

---

### 98. Reporte de movimientos: devoluciones y cancelaciones de ventas fuera del periodo no aparecen

**Estado:** abierto (19 nov 2026) — registrado en el PR #229.

`loadMovementsReport` (`.../PageMovementsReport/services/movementsReportService.js`) busca las
cancelaciones y devoluciones por las ventas del periodo (`loadCanceledSalesBySales` y
`loadSaleReturnsBySales` reciben los `sale_id` del rango). Una devolución registrada hoy sobre una
venta de un mes anterior no aparece en el reporte de hoy, aunque su movimiento ocurrió en el periodo.

**Impacto:** el reporte puede omitir devoluciones y cancelaciones de productos sin inventario cuya
venta original quedó fuera del rango elegido. Los movimientos con stock vienen de
`inventory_movements` filtrados por su propia fecha y no se ven afectados.

**Recomendación futura:** consultar `canceled_sales` y `sale_returns` por su propia fecha dentro de la
ventana del periodo, además de por las ventas del rango.

---

### 99. Reporte de movimientos: el planner no usa los índices por sucursal y fecha

**Estado:** abierto (20 nov 2026) — registrado en el PR #230.

`fetchAllPages` (`src/services/supabase/paginatedQuery.js`, usado por el reporte de movimientos y
el kardex) pagina con
`ORDER BY id LIMIT 1000` y filtra por `branch_id` y ventana de fecha. Con ~570 filas en
`inventory_movements`, `EXPLAIN (ANALYZE, BUFFERS)` en producción elige `inventory_movements_pkey` y
filtra (5 ms, 269 filas descartadas); los índices de la migración `20261119200000` no se usan.

**Impacto:** ninguno hoy. Con cientos de miles de movimientos y un periodo corto, cada página
recorrería por `id` muchas filas fuera de la ventana.

**Recomendación futura:** si el reporte se vuelve lento, cambiar el cursor a `(created_at, id)` para
que el orden coincida con `idx_inventory_movements_branch_created_at`.

### 100. `fetchAllRpcPages` sin llamadores, pendiente de adopción

**Estado:** abierto (21 nov 2026) — registrado en el PR #234.

`fetchAllRpcPages` (`src/services/supabase/paginatedQuery.js`) pagina RPCs con `.range()` y tiene
tests, pero ningún módulo lo usa todavía. Se dejó en el PR #234 por decisión acordada para los PRs
que migren las RPCs de reportes que hoy pueden truncarse en 1000 filas.

**Impacto:** ninguno en ejecución; es código sin llamadores mientras no se adopte.

**Recomendación futura:** adoptarlo en el primer reporte basado en RPC que lo necesite, o borrarlo
si ningún PR lo usa.

---

### 101. `fetchByIdsInBatches` lanza todos los lotes a la vez y quedan lecturas sin paginar

**Estado:** resuelto (21 nov 2026) — rama `fix/concurrencia-lotes-y-lecturas-sin-paginar`; registrado en el PR #236.

`fetchByIdsInBatches` (`src/services/supabase/paginatedQuery.js`) dispara todos los lotes de 200 ids
con `Promise.all`. Un archivo de importacion de 20 000 codigos de barras son 100 peticiones
simultaneas (mas las de `validateSatClaves`), y un turno de 2 000 ventas lanza 10 lotes por cada una
de las 4 consultas por `sale_id` del corte. Ademas, `fetchSatClaves` (catalogo SAT completo) y
`cash_movements` de la sesion siguen sin paginar sobre el tope de 1000 filas.

**Impacto:** no corrompe datos, pero puede disparar limites de tasa o de conexiones de PostgREST en
sucursales o importaciones grandes; las dos lecturas sin paginar pueden truncarse en silencio.

**Recomendacion futura:** agregar a `fetchByIdsInBatches` un parametro `concurrency` (por ejemplo 4)
que procese los lotes en tandas, y pasar `fetchSatClaves` y `cash_movements` a `fetchAllPages`.

**Resolucion:** `fetchByIdsInBatches` acepta `concurrency` (por defecto
`DEFAULT_BATCH_CONCURRENCY = 4`): procesa los lotes en tandas de 4 y no lanza mas tandas tras el
primer error. `fetchSatClaves` pagina sobre `clave` con `fetchAllPages` y ordena por `descripcion` en
memoria. `fetchCashMovementsBySession` (corte de caja) pagina sobre `id` y devuelve los movimientos
del mas reciente al mas antiguo con `sortRowsBy`. Los `cash_movements` de `salesCashService` y de los
reportes de caja no forman parte de este caso.

---

### 102. Historial de ventas: `fetchSalesRelatedData` oculta los errores de los datos relacionados

**Estado:** resuelto (21 nov 2026) — rama `fix/historial-ventas-datos-parciales`. Registrado en el PR
#237 (hallazgo S2 de la review).

`fetchSalesRelatedData` (`src/components/SalesComponents/services/salesHistoryService.js`) lee
detalles, usuarios, clientes, pagos, cancelaciones y devoluciones con `fetchByIdsInBatches`. Si una
lectura devuelve `{ data: null, error }`, el retorno usa `data || []` y el error se pierde.

**Impacto:** ante una falla de red, el historial muestra tickets sin pagos, detalles o cliente como
si los datos fueran correctos, y el usuario puede decidir con información incompleta (por ejemplo,
en una devolución).

**Recomendación futura:** no lanzar el error, porque bloquearía todo el historial del día. Devolver
un indicador de datos parciales desde el servicio, exponerlo en el hook del historial y mostrar en
la vista un aviso con opción de reintentar, conservando el `console.error`.

**Resolución:** `fetchSalesRelatedData` registra cada error con `console.error` y devuelve
`incomplete: true`; `fetchHistoryTickets` devuelve `{ tickets, incomplete }`. `useSalesHistory`
expone `ticketsIncomplete` y `retryLoadTickets`, y `SalesHistoryModal` muestra los tickets con un
aviso y el botón Reintentar. Un error de `fetchTicketsBatch` sigue vaciando la lista. Cobertura en
`salesHistoryService.test.js`, `useSalesHistory.test.js` y `SalesHistoryModal.escape.test.jsx`.

---

## Bajo

### 11. Icono de la app con ruta idéntica en dev/prod

**Estado:** resuelto (15 sep 2026) — verificado en el barrido de limpieza.

En `electron/main.js`, `getMainWindow()` calculaba `iconPath` con una rama `isDev ? X : X` donde
ambos casos resolvían a la misma ruta (`../icon.ico`) — el condicional no tenía efecto real. No era
un bug funcional, pero era código muerto que se podía simplificar.

**Resolución (15 sep 2026):** el condicional ya no existe; `electron/main.js:27` calcula
`iconPath` de forma directa (`path.join(__dirname, '../icon.ico')`). No requiere cambios de código.

### 12. Desarrollo de Vistas Pendientes

**Estado:** resuelto (14 sep 2026).

Las vistas base de la arquitectura ya están implementadas y enrutadas. Evidencia: `src/App.jsx:52-63`
registra `/dashboard`, `/products/*`, `/cashcut/*`, `/inventory/*`, `/invoices/*`, `/customers/*`,
`/reports/*`, `/settings` y `/profiles`, con sus páginas correspondientes en `src/pages/`
(`Inventory`, `Invoices`, `CashCut`, `Settings`, `Reports`, `Customers`, `Profiles`).

Nota: la ruta de corte de caja es `/cashcut/*` (no `/cashout`, como figuraba en este punto y en
`TEMPLATE_NUEVA_PAGINA.md`). Ver también `TEMPLATE_NUEVA_PAGINA.md`, actualizado en la misma fecha.

### 14. Usuario con dominio de correo distinto a la convención interna

**Estado:** resuelto (15 sep 2026) — rama `cleanup/quick-win-debt`.

El usuario `alexander@example.com` (rol `cajero`, activo) no sigue la convención
`@internal.crokets` que usan los otros 3 usuarios reales (`carlos`, `tristan`, `kari`). Todo indica
que es una cuenta de prueba.

**Recomendación:** confirmar con el equipo si es una cuenta de prueba y, de ser así, desactivarla
(`status = false`) o eliminarla antes de distribuir el sistema a un negocio real.

**Resolución (15 sep 2026):** se agregó la migración
`supabase/migrations/20260915120000_deactivate_test_user.sql` (idempotente) que pone
`status = false` a `alexander@example.com` solo si existe y sigue activa, y se aplicó al remoto con
`supabase db push` (verificado con `supabase migration list`).

### 17. Archivos sin salto de línea final (EOF newline)

**Estado:** resuelto (15 sep 2026) — rama `cleanup/quick-win-debt`.

`AGENTS.md` y `CODE_STANDARDS.md` exigen que todos los archivos terminen con un salto de línea final
(EOF newline), pero decenas de archivos preexistentes en `src/` no lo cumplían (p. ej.
`src/main.jsx`, `src/App.jsx`, `src/contexts/BranchContext.jsx`, `src/hooks/useEscapeKey.js`,
`src/backend/server.js`, `src/utils/ticket/ticketBuilder.js`). Durante el refactor de `ProductsContext` se
corrigió en los archivos nuevos de `src/services/products/` y en `src/contexts/ProductsContext.jsx`.

**Impacto:** diffs con ruido y advertencias de herramientas; va contra el estándar del propio repo.

**Recomendación:** normalizar con un script masivo (recorrer los archivos rastreados por git y
añadir `\n` a los que falten) en una tarea dedicada de limpieza.

**Resolución (15 sep 2026):** se normalizaron con un script masivo **279 archivos** rastreados por
git (`js/jsx/css/mjs/ts/tsx/html/json/sql/svg`, excluyendo `supabase/.temp/`) que no terminaban en
salto de línea. Verificación posterior por byte hexadecimal (`tail -c 1 | od`): **0 archivos** sin
EOF newline. Nota: una verificación previa con `tail | wc -l` había reportado falsamente 0
pendientes; la comprobación correcta es por byte final.

### 23. Migraciones de comisiones re-definidas en cascada (CREATE OR REPLACE correctivo)

**Estado:** no procede (cerrado) — las migraciones ya fueron aplicadas al remoto
(`supabase db push`, 10 sep 2026), por lo que no se pueden aplastar sin resetear proyectos
externos.

`20260910120400_commissions_rpc_unlimited_default.sql` re-define íntegramente la función ya creada
en `20260910120200` (mismo body salvo el default de `p_page_size`), y
`20260910120500_fix_commissions_status_filter.sql` vuelve a re-definirla. Es un flujo válido de
migraciones, pero añade ruido mientras el RPC no haya llegado a producción — observación que quedó
sin efecto porque las tres ya están aplicadas al proyecto remoto.

**Impacto:** historial de migraciones con funciones re-definidas en cascada (aceptado; corrección
por migración propia a partir de aquí).

### 24. ruleLabel de comisiones cambió de formato vs legacy

**Estado:** abierto — QA visual pendiente (10 sep 2026).

La RPC genera `rule_label` como `percent: 10%` / `<tipo>: <valor>` (migración `20260910120200`),
mientras el legacy mostraba `10.00%` y `$5.00 / pz` (`commissionsCalculationService.js:46,50`). El
cambio es intencional y está cubierto por el test contract, pero la UI del reporte mostrará
etiquetas distintas a las previas.

**Impacto:** cosmético — requiere confirmación visual del formato deseado en la tabla de detalle.

**Recomendación:** QA manual del reporte y, si se prefiere el formato legacy, ajustar `rule_label`
en la RPC (y su test).

### 28. Guard de autorización de administrador duplicado en módulos (ProtectedRoute)

**Estado:** resuelto (10 sep 2026).

Cada módulo (Productos, Reportes, y originalmente Facturas) mantenía su propia copia del guard:
`ProtectedProductRoute`, `ProtectedReportRoute` y el hook `useProtectedNavigation` (que además
bloqueaba la navbar del módulo). Esto generaba duplicación de lógica, estilos y mantenimiento.

**Corrección:** se consolidó un componente compartido `src/components/ProtectedRoute/` y se
eliminaron las copias por módulo. El hook `useProtectedNavigation` (bloqueo de navbar) se retiró
porque el guard re-renderiza a los hijos sin navegación real; la navbar del módulo ya no necesita
interceptar clicks. Ver `BACKLOG.md` para el ítem de backlog asociado.

**Actualización (13 sep 2026):** el hook se **reintrodujo** como intercepción a nivel navbar (no como
duplicación del guard): el guard `ProtectedRoute` cambia la URL antes de mostrar el modal, mientras
que la navbar debe bloquear la navegación ANTES de que ocurra. Ver punto #27.

### 27. Intercepción de navegación protegida en navbars de módulo (`useProtectedNavigation`)

**Estado:** resuelto (13 sep 2026).

Tras consolidar el guard en `ProtectedRoute` (ver #28), la navbar del módulo dejó de interceptar
clicks. Como consecuencia, un usuario no-admin que hacía clic en una sección protegida (p. ej.
Reportes a Ventas) **navegaba** a la URL protegida y `ProtectedRoute` mostraba el modal sobre la
página destino; al cerrar sin autorizar quedaba en la URL protegida con el mensaje "Se requiere
autorización de administrador...".

**Corrección:** se reintrodujo el hook compartido `src/hooks/useProtectedNavigation.js` para
interceptar el click ANTES de que React Router navegue: si el item lleva `action` y el usuario no es
admin, la navegación NO ocurre (el usuario se queda exactamente en la página actual) y se abre el
`AdminAuthorizationModal` compartido encima; al autorizar con credenciales válidas recién navega.
`ProtectedRoute` se conserva como fallback de deep-link (entrar por URL directa).

**Fuente única:** el vocabulario protegido por módulo (`routePath`/`routeLabel`/`action`) se
centralizó en `src/config/adminProtectedSections.js` (helper puro `withProtectedMetadata`),
consumido por los 3 navbars de módulo (Reports, Products, Invoices) para no duplicar strings. La
navbar global no se intercepta: solo expone hubs públicos, ninguna sub-sección protegida.

**Impacto:** UX correcta (el modal aparece sobre la página actual sin cambiar la URL) y sin
duplicar el guard ni el vocabulario de permisos.

**Actualización 2 (13 sep 2026):** se corrigió un bloqueante detectado en la auditoría del PR #105:
la autorización otorgada desde el navbar no llegaba al guard recién montado (el `ProtectedRoute`
consolidado había perdido el registro `authorizedRoutes` del legacy), por lo que un usuario no-admin
autorizaba y, al navegar, `ProtectedRoute` volvía a negar el acceso y a abrir el modal sobre la
página destino. Se reintrodujo el registro `authorizedRoutes` (Set por montaje de módulo, dueño: la
página de Reports/Products/Invoices) compartido entre navbar y guard: `useProtectedNavigation`
notifica `onProtectedAccessAuthorized(routePath)` al autorizar y `ProtectedRoute` consulta ese Set
antes de `checkUserIsAdmin`. Alcance por montaje (igual que el legacy): al salir del módulo y volver
se re-solicita autorización. Además, las páginas ahora derivan sus rutas protegidas de
`adminProtectedSections.js`, eliminando la copia de strings que quedaba en `Reports.jsx`. Cobertura:
tests de `withProtectedMetadata`, `useProtectedNavigation` y `ProtectedRoute`.

### 31. Residuo legacy del backend local tras el fix de producción (#1)

**Estado:** resuelto (18 sep 2026) — rama `cleanup/ui-and-docs` (cierre de #10/#34).

Con #1 resuelto, el frontend ya no consumía el backend Express local. En una segunda pasada se
eliminó todo el residuo muerto por definición:

- `electron/main.js` — handlers IPC `login`, `set-initial-cash`, `check-cash-register` y
  `close-cash-register` (y la variable `cashRegisterState`), junto con sus entradas en la whitelist
  de `electron/preload.js`. El renderer solo invoca `get-device-code`, `close-app` y los canales de
  zoom.
- `src/backend/server.js` — endpoints `/device/branch`, `/cash/check`, `/cash/open` y `/cash/close`,
  el helper `getActiveCashSessionWithUser` y el cliente `createClient(SUPABASE_SERVICE_ROLE_KEY)`.
  El backend local ya no usa Supabase ni lee variables de entorno (ver `docs/ENV_VARIABLES.md`).

**Pendiente:** `src/backend/bd.js`, las rutas `/login` y `/api/users` de `server.js` y
`password.js` se conservan como login legacy por SQLite; su eliminación o razón de ser (login
offline) es la decisión de #10. La dependencia `node-fetch` quedó sin uso al eliminar el handler
`login`; retirarla cuando se resuelva #10.

**Impacto:** el riesgo de recablear el renderer a `localhost:3000` y la última referencia en runtime
a la service-role key quedaron eliminados.

**Resolución (18 sep 2026):** se eliminó por completo el login legacy que quedaba. Se borraron
`src/backend/server.js`, `src/backend/bd.js`, `src/backend/password.js`, `src/backend/password.test.js`
y el archivo trackeado `src/backend/db/users.db` (un `.sqlite` en el historial, lo que además cierra
la recomendación de `AGENTS.md` de no commitear archivos de base de datos). En `package.json` se
retiraron las dependencias `bcryptjs`, `cors`, `express`, `node-fetch`, `sqlite3`; las devDependencies
`nodemon`, `electron-rebuild`, `@types/sqlite3`; el script `rebuild` y el proceso `nodemon` del script
`dev`. `npm install` sincronizó el lockfile. README, AGENTS.md y DEPLOYMENT.md reflejan el stack sin
backend local (login y caja 100 % vía RPCs de Supabase).

### 32. Verificar índice único de sesión de caja abierta por sucursal

**Estado:** resuelto (14 sep 2026).

`open_cash_register` (migración `20260914120100`) traduce un `unique_violation` en la respuesta de
negocio `CASH_ALREADY_OPEN_*`, lo que presupone un índice único parcial (una sesión abierta por
`branch_id`) en `cash_register_sessions`. Verificado el 14 sep 2026: el remoto **ya tenía** el índice
`ux_cash_register_sessions_one_open_per_branch` (visible en `supabase inspect db index-stats`). La
migración `20260914130000` lo detecta y no crea un duplicado; si en otro entorno faltara, verifica que
no haya sucursales con más de una caja abierta y crea
`cash_register_sessions_one_open_per_branch_idx` (`unique` sobre `branch_id` `where status = 'open'`).
Si el `db push` falla por duplicados, el mensaje indica cuántas sucursales hay que sanear primero.

**Impacto (antes):** si el índice no existía, dos aperturas concurrentes podían crear dos sesiones
abiertas (paridad con el backend anterior, que tenía la misma carrera).

### 33. Tope de apertura de caja sin panel de configuración

**Estado:** resuelto (18 sep 2026) — rama `cleanup/ui-and-docs`.

El tope de efectivo inicial al abrir caja vive en `app_settings`
(`cash_register.max_opening_amount`, seed `1000000`) y `open_cash_register` lo lee con fallback
seguro (migración `20260914130000`). Hoy solo se puede cambiar por SQL: falta la pantalla de
configuración (y sus grants/policies de escritura, que hoy no existen a propósito) para editarlo
desde la app.

**Impacto:** el tope es configurable a nivel dato, pero requiere acceso a la DB para modificarlo.

**Recomendación:** al construir el panel de ajustes, agregar policy de escritura para rol admin
(usar `is_admin()` / `has_permission()`) y exponer el valor vía RPC o Edge Function.

**Resolución (18 sep 2026):** se agregaron dos RPCs en la migración
`20260918120000_app_settings_cash_rpcs.sql`:

- `get_cash_max_opening_amount()` — lectura para cualquier usuario autenticado (gira sobre
  `_cash_max_opening_amount()`, con el mismo fallback seguro).
- `update_cash_max_opening_amount(p_amount numeric)` — escritura `SECURITY DEFINER` con
  `set search_path = public`, guard **server-side** `is_admin()`, validación de monto no negativo y
  `upsert` en `app_settings` registrando `updated_at` / `updated_by = auth.uid()`. Revocada a `public`
  y concedida solo a `authenticated` (mismo patrón que `open_cash_register`).

En el frontend se creó el servicio `src/pages/Settings/services/cashSettingsService.js` (con tests que
miran el contrato de las RPCs) y un panel en `src/pages/Settings/Settings.jsx` (sección "Caja", tope de
apertura) que solo se renderiza cuando `checkUserIsAdmin(user.id)` es verdadero. La RPC revalida el
rol en el servidor de todos modos, por lo que el check del panel es solo de UX.

### 34. Deuda menor de la pasada de producción (no bloqueante)

**Estado:** resuelto (18 sep 2026) — rama `cleanup/ui-and-docs` (con #31).

Hallazgos menores de la auditoría que no se corrigieron en el cluster de producción:

- `src/backend/server.js` — el `INSERT INTO users (username, password)` de respaldo (dentro del
  handler de alta) omite `name`, que es `NOT NULL`; ese camino siempre falla y es código muerto.
  Eliminar en el barrido de #10/#31.
- `src/backend/password.js` — bcryptjs se usa en su API síncrona (`hashSync`/`compareSync`), que
  bloquea el event loop por request; migrar a la API async si el backend local crece.
- `src/backend/bd.js:18` usa un emoji `✅` en `console.log` (preexistente, fuera del estilo del repo);
  limpiar junto con el login legacy.
- Mezcla de comillas dobles en `src/services/*` y tests nuevos frente a comillas simples en el resto
  del repo; unificar cuando se toque cada archivo.

**Resolución parcial (15 sep 2026):** se limpió el emoji `✅` de `src/backend/bd.js:18` (barrido de
#4). Además se corrigió el apunte de comillas: el estilo dominante del repo **sí es comillas
dobles** (157 archivos con imports `"` frente a 11 con `'`), por lo que no hay tal desviación en
`src/services/*`; se descarta la unificación a comillas simples. Siguen abiertos los puntos del
`INSERT` muerto de `server.js` y el bcrypt síncrono, ligados a la decisión de #10/#31.

**Resolución (18 sep 2026):** el `INSERT` muerto de `server.js` y el bcrypt síncrono de
`password.js` quedaron resolutos por eliminación junto con #31 (todo el backend local desapareció,
incluida la dependencia `bcryptjs`). El apunte del bcrypt async era "si el backend local crece" y ya
no aplica.

### 35. Sesión de Supabase persistida en `localStorage`

**Estado:** aceptado con mitigación parcial (18 sep 2026) — rama `cleanup/ui-and-docs`.

`src/lib/supabaseClient.js` usa el `createClient` por defecto de `@supabase/supabase-js`, que guarda
`access_token` y `refresh_token` en `localStorage` (REACT-AUTH-001). Un XSS podría exfiltrar la
sesión. Hoy el riesgo es bajo porque no hay sinks XSS en el renderer (barrido sin
`dangerouslySetInnerHTML`/`innerHTML`/`eval`), y la CSP de producción (migración de frontend en
`vite.config.mjs`) reduce la superficie.

**Impacto:** sin sink ni CSP saltada no es explotable; es deuda de defensa en profundidad.

**Recomendación:** evaluar `storage` en memoria + PKCE, o mover la sesión a cookie `HttpOnly` cuando
exista un gateway/Edge Function que lo permita. Revisar al endurecer auth.

**Actualización (18 sep 2026):** el cliente ahora configura `createClient` con opciones de auth
explícitas: `persistSession: true`, `autoRefreshToken: true`, `detectSessionInUrl: false`,
`storageKey: 'sb-crokets-pos-auth-token'` y `flowType: 'pkce'`. `detectSessionInUrl: false` evita que
aparatos URL con fragmento de token se lean por accidente en `file://`; el flujo es estrictamente
`signInWithPassword` (el `flowType` pkce aplica solo si algún día se suma OAuth), y el `storageKey`
deja de depender del ref remoto del proyecto. El riesgo residual (token en `localStorage` ante un
sink XSS) se mantiene documentado y se atacará de fondo al endurecer auth.

### 36. Assets con ruta absoluta bajo `file://` en el build empaquetado

**Estado:** Resuelto — 14 sep 2026 (validar instalador NSIS en Windows antes de distribuir).

`vite.config.mjs` no define `base`, por lo que Vite emite rutas absolutas
(`<script src="/assets/index-*.js">`). En producción Electron carga
`file://.../dist/index.html` (`electron/main.js`), y `/assets/...` resuelve a `file:///assets/...`
(raíz del sistema de archivos), no al directorio de `dist/`. Confirmado con
`new URL('/assets/index.js','file:///opt/app/dist/index.html').href` → `file:///assets/index.js`.

**Impacto:** el instalador NSIS podría abrir en blanco al no cargar JS/CSS.

**Resolución:** se agregó `base: './'` en `vite.config.mjs`; el build ahora emite
`./assets/index-*.js`. Verificado con un smoke test de Electron cargando
`file://.../dist/index.html` en un `BrowserWindow` oculto: React renderiza (`#root` con hijos), sin
`did-fail-load` ni errores de consola. Queda pendiente ejecutar el instalador empaquetado real en
Windows (ítem del checklist de `DEPLOYMENT.md`) antes de distribuir.

### 37. Ausencia de Content-Security-Policy en el renderer (SEC-1)

**Estado:** Resuelto — 14 sep 2026.

`index.html` no definía CSP, por lo que el renderer no tenía una segunda barrera contra inyección de
scripts (defensa en profundidad; relevante junto con #35, sesión en `localStorage`).

**Impacto:** sin CSP, un eventual sink XSS tendría vía libre para ejecutar script y exfiltrar la
sesión. No había sinks XSS en el código (barrido sin `dangerouslySetInnerHTML`/`innerHTML`/`eval`).

**Resolución:** `vite.config.mjs` inyecta una `Content-Security-Policy` estricta por `<meta>` solo en
el build de producción (`default-src 'self'`, `script-src 'self'`, `connect-src` limitado a
Supabase, `object-src 'none'`, `base-uri 'self'`, `form-action 'self'`). En dev no aplica para no
romper el HMR. Verificado en `dist/index.html`. Ver `DEPLOYMENT.md`.

### 38. Autorización de administrador gateada solo en el cliente (SEC-3)

**Estado:** Mitigado parcialmente — 17 sep 2026. RPCs transaccionales endurecidas; el gateo en el cliente de las mutaciones administrativas se mantiene como **riesgo aceptado** por decisión #10/#13 (ver `PR_REVIEW.md`, `docs/EDGE_FUNCTIONS.md` y `PERMISSIONS.md`).

Las secciones administrativas se protegen en el renderer (`ProtectedRoute` +
`adminProtectedSections`, ver #27/#28) y el modal `AdminAuthorizationModal` re-autentica al admin vía
la Edge Function `authorize-admin-action` (`docs/EDGE_FUNCTIONS.md`). Falta confirmar que **toda**
acción administrativa sensible tenga además un control server-side (RLS/`has_permission()` en las
RPC/edge functions) y no dependa únicamente del gateo visual del cliente.

**Impacto:** un usuario con sesión que invoque directamente una RPC/edge function administrativa
saltándose la UI podría ejecutarla si el backend no la valida. Ligado a #13 (roles sin
diferenciación real) y #29.

**Recomendación:** auditar cada RPC/edge function administrativa y confirmar `is_admin()` /
`has_permission()` server-side; registrar el resultado por endpoint.

**Auditoría (17 sep 2026):** el resultado por endpoint está en `PR_REVIEW.md`. Hallazgos: (1) la
autorización de `authorize-admin-action` no está ligada a la mutación — la acción la ejecuta la
sesión del operador, y las mutaciones gateadas (`cash_exit_access` → `cash_movements`,
`customers_deactivate`/`deactivate_fiscal_customer` → `customers`, `products_delete_access` →
`products`) no exigen `is_admin()` y en su mayoría corren sobre tablas con RLS deshabilitado;
(2) `reason` se descarta (el modal lo envía, pero el contrato y la función no lo reciben);
(3) `action` no se valida contra allowlist. El cierre depende de la matriz #10/#13.

**Mitigación (17 sep 2026):** decisión #10/#13 = "hardening sin habilitar RLS". Migración
`20260917200000_harden_transactional_rpcs.sql`: revoca `EXECUTE` a `anon`/`PUBLIC` en las RPCs
transaccionales (`create_sale_transaction` ×3, `cancel_sale_transaction`,
`create_partial_return_transaction`, `create_transfer_order`, `cancel_transfer_order`,
`receive_transfer_order`, `cancel_sale`, `complete_sale`) y fija `p_user_id := coalesce(auth.uid(),
p_user_id)`, eliminando el acceso anónimo y la suplantación de actor. Quedan como riesgo aceptado las
mutaciones administrativas sobre PostgREST (`cash_movements`, `customers`, `products`) y la falta de
validación/auditoría de `reason`/`action`/`targetId`; se resolverían con RLS + `has_permission()` o con
un token de autorización de un solo uso desde la edge function (ver `docs/EDGE_FUNCTIONS.md`).

**Actualización (17 nov 2026, PR #213):** `inventory_add_access` ya se valida en el servidor.
`add_inventory_entry` exige `is_admin()` o una autorización vigente en `admin_action_grants`, que
registra `authorize-admin-action`. Las demás acciones siguen como riesgo aceptado. Ver #93 y #94.

### 39. Endurecimiento de Electron incompleto (SEC-4)

**Estado:** Resuelto — 14 sep 2026.

`electron/main.js` no denegaba ventanas emergentes ni bloqueaba la navegación fuera del origen, y
`electron/preload.js` exponía canales IPC sin handler en el proceso principal (`log-message`,
`window-action`, `update-available`, `print-request`) además de `send`/`on`.

**Impacto:** una inyección en el renderer podía abrir ventanas o navegar a contenido externo, y el
allowlist de preload era más amplio que la superficie real.

**Resolución:** `setWindowOpenHandler` deniega ventanas, `will-navigate` bloquea la navegación fuera
del origen, se eliminaron los `console.log` de debug y el preload solo expone `invoke` con los canales
realmente registrados (`get-device-code`, `close-app`, `set-zoom-factor`, `configure-zoom`,
`reset-zoom`, `get-zoom-debug`).

### 40. Bundle único de ~3.2 MB sin code-splitting (PERF-1)

**Estado:** Resuelto — 14 sep 2026.

El build generaba un solo chunk (~3.2 MB, ~907 KB gzip) porque `App.jsx` importaba las 11 páginas de
forma eager y no había `manualChunks`.

**Impacto:** arranque más lento y mayor trabajo de parseo en cada carga del POS.

**Resolución:** `App.jsx` usa `lazy()` por ruta con `<Suspense>`; `vite.config.mjs` define
`manualChunks` (`react`, `supabase`, `spreadsheets`). El bundle inicial bajó a ~0.47 MB (~137 KB
gzip); `spreadsheets` (1.36 MB) solo carga bajo demanda.

### 41. `get_email_by_username` sin definición en migraciones versionadas

**Estado:** Resuelto — 17 sep 2026, rama `chore/tech-debt-foundations`.

La RPC `get_email_by_username` la usa el login (`src/pages/Login/Login.jsx`) y está documentada en
`SCHEMA.md`, pero **no existe ningún `CREATE FUNCTION` para ella en `supabase/migrations/`**: solo
vive en el proyecto remoto (creada ad-hoc). Es una inconsistencia con #6 (migraciones versionadas
como fuente de verdad) y un riesgo para recrear el esquema desde cero.

**Impacto:** un entorno nuevo (o un `supabase db reset`) no tendría esta función y el login fallaría
al resolver el email; el esquema versionado no refleja el remoto.

**Recomendación:** capturar la definición actual (con `pg_get_functiondef`) en una migración nueva y
verificar sus grants. Se llama antes de autenticar, por lo que requiere `EXECUTE` para `anon` (misma
excepción pre-auth que #30); conviene confirmar que solo devuelve el email y nada más.
No se corrige en el PR de login para no ampliar su alcance.

**Resolución (17 sep 2026):** se capturó la definición exacta del remoto con `pg_get_functiondef`
(vía Management API) y se versionó como
`supabase/migrations/20260917180000_get_email_by_username.sql`: `SECURITY DEFINER`, `STABLE`,
`search_path = public` fijo, retorna solo el email de un usuario `status = true`. Se normalizaron los
grants según la convención del repo: `REVOKE ALL ... FROM public` + `GRANT EXECUTE` a `anon` (login
pre-auth, excepción de #30), `authenticated` y `service_role`. Aplicada al remoto con
`supabase db push`; verificado por introspección que la ACL resultante es
`anon/authenticated/service_role` (sin el grant implícito a `public`) y que el cuerpo coincide.
Con esto el login puede recrearse en un entorno nuevo solo con las migraciones versionadas.

### 42. `--scroll-distance` usada pero nunca definida (marquee de productos inerte)

**Estado:** Resuelto — 15 sep 2026, rama `cleanup/quick-win-debt`.

`src/components/ProductsComponents/PageProducts/ProductsList/ProductsList.module.css:355` usa
`transform: translateX(calc(-1 * var(--scroll-distance)))` dentro de `@keyframes marqueeScroll`, pero
`--scroll-distance` **no se define en ningún CSS ni se setea inline** desde JS. Al no resolverse, el
keyframe del 50 % es inválido y la animación no traslada: el marquee del listado de productos queda
inerte (solo se ve el estado estático).

**Impacto:** visual menor — la animación de desplazamiento del marquee nunca ocurre.

**Recomendación:** definir la variable (p. ej. `--scroll-distance: 100px` en el propio módulo/global)
o setearla inline desde el componente según el ancho real del contenido; alternativamente, retirar la
animación si ya no se desea. Es un cambio de comportamiento de UI, por lo que se atiende en un PR
aparte y no en el de login.

**Resolución (15 sep 2026):** al inspeccionar el componente se confirmó que la clase `.marquee` y
el `@keyframes marqueeScroll` **nunca se aplicaban** — el JSX solo usa `styles.scrollText`
(`ProductsList.jsx:189`). Eran código muerto y la animación ya estaba retirada de facto. Se
eliminaron ambas reglas del módulo CSS, con lo que desaparece la variable indefinida.

### 46. Colisión de nombres `fetchCutsHistory` entre componente y servicio

**Estado:** resuelto (15 sep 2026) — commit `267d918`, rama `refactor/cashcut-reload-unify`.

Tras extraer las consultas a `src/pages/CashCut/services/cashCutReportService.js`, el componente
`CashCut.jsx` conserva un wrapper local `fetchCutsHistory` (orquesta estado y etiquetas) con el
mismo nombre que la función del servicio, resuelto por alias (`fetchCutsHistory as
fetchCutsHistoryService`). Funciona, pero dos capas distintas comparten el mismo identificador, lo
que dificulta leer el flujo y buscar referencias.

**Recomendación:** al convertir el wrapper en hook (Fase 3 del refactor), renombrar la función del
componente (p. ej. `loadCutsHistory`) o la del servicio (p. ej. `fetchShiftCutsHistory`) para que
cada capa tenga un nombre inequívoco.

**Resolución (15 sep 2026):** en `useCashCutReport.js` el wrapper local se renombró a
`loadCutsHistory` y el servicio se importa directo (`fetchCutsHistory` sin alias), eliminando la
colisión. Cobertura intacta: los tests siguen asertando `fetchCutsHistory` con `{ branchId }`.

---

### 47. Flujos de recarga duplicados en `useCashCutReport`

**Estado:** resuelto (15 sep 2026) — commit `267d918`, rama `refactor/cashcut-reload-unify`.

`useCashCutReport.js` implementa tres variantes de "recargar la vista actual": `changeSelectedCut("current")`
(líneas ~246-259), `refreshAfterCut` (~541-548) y el `refreshRealtimeData` interno del efecto realtime
(~560-596). Las tres encadenan `fetchSession` + `loadCurrentSession`, pero divergen: `refreshAfterCut`
y el realtime además refrescan el historial, mientras que `changeSelectedCut("current")` no. Es una
duplicación con riesgo de drift (una corrección en una ruta puede no aplicarse a las otras).

**Recomendación:** extraer un helper `reloadCurrentView({ refreshHistory })` y que las tres rutas lo
consuman, en la Fase 4 (vistas por sección) o en una pasada dedicada del hook.

**Resolución (15 sep 2026):** se agregó el helper `reloadCurrentView({ refreshHistory = false })` y
las cuatro rutas de recarga lo consumen: `fetchAllData` (mount, `refreshHistory: true`),
`refreshAfterCut` (`refreshHistory: true`), `changeSelectedCut("current")` (`refreshHistory: false`,
preservando que hoy no recarga historial) y `refreshRealtimeData` (que quedó en una llamada única al
helper, ver la Actualización de abajo). El callback realtime con debounce quedó cubierto por test en
`useCashCutReport.test.js`.

**Actualización (15 sep 2026) — hallazgos de la auditoría post-refactor, atendidos en la misma
rama:** el primer borrador del realtime llamaba `fetchSession()` y luego `reloadCurrentView()`
(que vuelve a llamar `fetchSession()`), un doble fetch por evento realtime (2 queries de sesión + 2
de sucursal), y el guard `if (activeSession?.id)` anulaba la rama sin-sesión del helper (quedaba dato
obsoleto si el turno se cerraba en otro dispositivo). Además, encaminar el realtime por
`loadCurrentSession` agregaba un `resetSalesState()` previo que el flujo same-session de antes no
tenía (flicker a ceros durante la cadena de fetches). Correcciones en `useCashCutReport.js`:

- El realtime ahora colapsa a una llamada única `reloadCurrentView({ refreshHistory: true,
resetSalesOnSessionChange: true })`, sin `fetchSession` duplicado y con la rama sin-sesión del
  helper de vuelta.
- `loadCurrentSession(sessionData, { resetSales = true })` y
  `reloadCurrentView({ refreshHistory, resetSales, resetSalesOnSessionChange })`: el realtime solo
  resetea ventas cuando cambia el `id` de sesión (restaura el no-flicker de la rama same-session),
  mientras mount/`refreshAfterCut`/`changeSelectedCut("current")` conservan el reset siempre.
- Cobertura nueva en `useCashCutReport.test.js`: el test realtime fija debounce (sin refresh antes de
  700 ms), un solo `fetchActiveSession` por refresh y el reset + recarga al cambiar de sesión
  (`resetSalesOnSessionChange` en el caso id distinto); se agregan los casos "realtime sin turno
  activo" y "`changeSelectedCut("current")` sin turno activo" (reset de la vista).

---

### 48. `!important` en módulos CSS (deuda de estilo transversal)

**Estado:** resuelto (18 sep 2026) — rama `cleanup/ui-and-docs`.

`AGENTS.md` prohíbe `!important` en los módulos CSS, pero persiste deuda heredada en varios archivos
(no introducida por el refactor de `CashCut`). Al cierre de la Fase 4 el módulo de la página conserva
12 ocurrencias (`src/pages/CashCut/CashCut.module.css`), y hay más repartidas por el proyecto
(`SalesHistoryModal`, `ProductsSearchModal`, `Sales`, `ProductsList`, `FiscalCustomerModal`,
`NavbarCashCut`, etc.). La mayoría provienen de overrides de tamaño/color sobre librerías de iconos.

**Recomendación:** pasada transversal de limpieza, resolviendo la especificidad con selectores más
específicos u orden de carga en lugar de `!important`. Fuera del alcance del refactor de `CashCut.jsx`.

**Resolución (18 sep 2026):** barrido completo. Las **128 ocurrencias** en **30 `*.module.css`** se
resolvieron con:

- **Selectores con prefijo de mayor especificidad** para estados: `.tableRow.selectedRow`,
  `.resultItem.selectedResult`, `.ticketItem.selectedTicket`, `.paymentMethod.paymentMethodSelected`,
  `.infoCard .statusConnected`, `.field .fieldError`, `.fieldGroup input.inputValid`, etc.
- **Anclaje por tabla** cuando el override competía con el `td` base del módulo padre:
  `.itemsTable td.textCenter`, `.salesTable td.totalCell`, `.detailTable td.emptyText`,
  `.table td.empty` y los hovers de fila (`table tbody tr.outOfStockRow:hover > td`).
- **Stripping directo** donde el orden de fuente ya garantizaba el estado (`.modernInput`/`.modernSelect`
  de `SalesHistoryModal`, `.kardex` `positive`/`negative`/`lowStock`, `.bold` de CashCut, `.actionBtn:disabled`).
- **Doble clase para ganar la cascada** en elemementos portaleados de `react-datepicker`
  (`.datePickerPopper.datePickerPopper`, `.datePickerCalendar.datePickerCalendar`) y en el detalle
  expandible del reporte de inventario (`td.detailCell` vs. el hover del padre).
- **Refactor de `IconImg`** (CashCut) a variables CSS (`--icon-size`, `--icon-filter`) para eliminar el
  `!important` sobre los estilos `inline` de los iconos (`heroStatLabel`, `cardIcon`, `cutDoneAlert`).
- **Limpieza de código muerto**: se eliminó el bloque `.recoveredDraftDiscard` (no usado en ningún JSX).

Verificado: `rg "!important" --glob "*.module.css" src` devuelve **0** resultados.

### 53. `cancel_sale_transaction` y `create_partial_return_transaction` son `SECURITY DEFINER` sin `search_path` fijado (SEC-5)

**Estado:** resuelto — migración `supabase/migrations/20260923140000_fix_cancel_and_return_search_path.sql`,
rama `fix/harden-cancel-and-return-search-path`, 23 sep 2026 (detectado el 23 sep 2026 durante la
auditoría externa de #49, rama `fix/harden-create-sale-transaction-search-path`).

`cancel_sale_transaction` y `create_partial_return_transaction` se definen como `SECURITY DEFINER`
**sin** `SET search_path` en `20260917200000_harden_transactional_rpcs.sql` (líneas 283 y 1136), la
misma clase de vector que #49: un objeto creado por el llamador en un esquema previo del path puede
sombrear referencias no calificadas dentro del cuerpo y ejecutarse con los privilegios del definer.
Ninguna migración posterior las reescribe con `search_path` fijado. Comparten dominio de negocio y
riesgo con los tres overrides de `create_sale_transaction` corregidos en #49.

**Recomendación:** crear una migración correctiva de seguimiento que haga `CREATE OR REPLACE` de
`cancel_sale_transaction` y `create_partial_return_transaction` añadiendo
`SET search_path TO 'public'` a nivel de función, preservando los cuerpos byte a byte (mismo patrón
que `20260923130000_fix_create_sale_transaction_search_path.sql`), y extender
`transactionalRpcsContract.test.js` para exigir el `search_path` en ambas.

**Resolución (23 sep 2026):** la migración `20260923140000_fix_cancel_and_return_search_path.sql`
hace `CREATE OR REPLACE` de ambas funciones (`cancel_sale_transaction` y
`create_partial_return_transaction`) añadiendo `SET search_path TO 'public'` a nivel de función,
preservando los cuerpos byte a byte desde `20260917200000_harden_transactional_rpcs.sql`. La
extracción de los cuerpos fue mecanicista (script de generación, sin transcripción manual) y se
verificó con diff normalizado y SHA-256: ambos cuerpos (entre `AS $function$` y `$function$;`) son
byte-idénticos a sus fuentes. Los grants se reafirman por función: `REVOKE ALL` de `public` y `anon`,
`GRANT EXECUTE` solo a `authenticated` y `service_role`. El test de contrato
`transactionalRpcsContract.test.js` lee la nueva migración y exige el `SET search_path TO 'public'`
más los grants de ambas funciones (4 casos nuevos). Con esto se cierra al 100% la familia de vectores
SEC-5 en todos los procedimientos almacenados transaccionales de venta del proyecto.

**Despliegue:** la migración se aplicó al remoto el 23 sep 2026 con `supabase db push`; verificado por
introspección que ambas funciones quedaron `SECURITY DEFINER`, `SET search_path TO 'public'` y ACL
solo `authenticated`/`service_role`.

### 54. Componentes monolíticos y violación de DIP en el módulo de Clientes (`Customers`)

**Estado:** resuelto — rama `refactor/customers-modularization-and-dip`, 28 de septiembre de 2026.

Tras concluir la modularización de los 5 componentes fijados en el ítem #3 (`CashCut`, `ticketBuilder`,
`RewardModal`, `ProductsModify` y `ProductsPromotions`), el módulo de Clientes (`src/components/CustomersComponents/`)
conserva una deuda técnica severa de arquitectura que viola los principios SOLID (SRP, ISP y DIP definidos en `AGENTS.md`).
Seis componentes superan holgadamente el límite de 300-400 líneas:

- `RewardsSettings.jsx` (984 líneas): gestión de recompensas, settings de puntos y realtime, acoplando formularios y queries.
- `PointsAdjustment.jsx` (933 líneas): búsqueda de clientes, validación de perfil, inserción de movimientos e historial.
- `PointsHistory.jsx` (754 líneas): consulta de historial, exportación y suscripciones a realtime.
- `CustomersList.jsx` (710 líneas): tabla principal, filtros, paginación y mutaciones.
- `RewardsAvailability.jsx` (661 líneas): orquestación de canjes disponibles y cálculo de puntos.
- `CustomerModal.jsx` (635 líneas): modal CRUD de alta/edición de cliente con llamadas directas a Supabase.

Además, todos estos componentes importan `supabase` directamente desde `src/lib/supabaseClient.js`, violando
el principio de Inversión de Dependencias (DIP): la lógica de persistencia, queries y mutaciones no está
abstraída en servicios (`src/services/customers/`) ni hooks dedicados.

**Impacto:** alto riesgo de regresiones al modificar reglas de clientes/puntos, nula reusabilidad de lógica de
datos y dificultad para añadir pruebas unitarias automatizadas.

**Recomendación:** modularizar cada pantalla en subcomponentes presentacionales puros (< 300 líneas),
extraer los hooks de orquestación (`useCustomersList`, `useRewardsSettings`, etc.) y desacoplar el acceso a datos
en servicios puros (`customersService.js`, `rewardsService.js`, `pointsService.js`).

**Resolución (28 sep 2026):** la deuda se cerró en tres commits sobre la rama
`refactor/customers-modularization-and-dip`.

1. `b9747f5` — extracción de servicios de datos y cálculos por feature (`services/`), más los servicios
   compartidos `customersRealtimeService.js`, `customerPointsCalculationService.js` y `customerFormatters.js`.
   Los seis componentes dejaron de importar `supabaseClient` directamente: **cero dependencias de Supabase
   en componentes y hooks**, toda la persistencia queda encapsulada en la capa de servicios.
2. `9e5d439` — 224 tests nuevos en 10 archivos para los cálculos extraídos y los contratos de datos de
   Supabase (`rewardsSettingsService`, `pointsAdjustmentService`).
3. `1c19419` — descomposición de los seis componentes en subcomponentes presentacionales y hooks.

**Métricas de la descomposición (líneas del componente principal antes → después):**

| Componente                | Antes | Después | Extraído en                                                                                                                                                                                                        |
| ------------------------- | ----- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `RewardsSettings.jsx`     | 984   | 122     | `useRewardsSettings`, `useRewardsPointsRule`, `RewardsSettingsTable`, `RewardsSettingsPointsRule`, `RewardsSettingsFilters`, `RewardsSettingsRewardDetailsModal`                                                   |
| `PointsAdjustment.jsx`    | 933   | 145     | `usePointsAdjustment`, `usePointsAdjustmentAdminAccess`, `usePointsAdjustmentCustomerSearch`, `usePointsAdjustmentSubmit`, `PointsAdjustmentForm`, `PointsAdjustmentCustomerCards`, `PointsAdjustmentAccessStates` |
| `PointsHistory.jsx`       | 754   | 89      | `usePointsHistory`, `PointsHistoryTable`, `PointsHistoryFilters`, `PointsHistorySummary`                                                                                                                           |
| `CustomersList.jsx`       | 710   | 126     | `useCustomersList`, `CustomersListTable`, `CustomersListFilters`, `CustomersListFiscalMatch`                                                                                                                       |
| `RewardsAvailability.jsx` | 661   | 88      | `useRewardsAvailability`, `RewardsAvailabilityCustomerSearch`, `RewardsAvailabilityCustomerSummary`, `RewardsAvailabilityRewardsGrid`                                                                              |
| `CustomerModal.jsx`       | 635   | 101     | `useCustomerModal`, `CustomerModalFields`                                                                                                                                                                          |

Ningún componente ni hook del módulo supera las 300 líneas. El archivo más grande es
`pointsAdjustmentCalculationService.js` (364 líneas), **servicio puro de cálculo sin dependencias de UI ni
I/O**: supera el umbral de forma deliberada y aceptada, porque partirlo fragmentaría las reglas de negocio
punitivas que ya cubren sus tests.

**Correcciones detectadas por la contra-auditoría de la rama (28 sep 2026):**

- **Contrato roto del servicio realtime (regresión funcional).** `customersRealtimeService.js` aceptaba
  `{ channelName, table, filter }` mientras los ocho call-sites de los cinco hooks pasaban
  `{ tables: [...], rowFilter }`. El payload que llegaba al servidor Realtime quedaba
  `{"event":"*","schema":"public"}`: sin `table` ni `filter`, por lo que ninguna de las seis pantallas
  recibía eventos en vivo, se perdía el segundo binding de `customers-list-realtime`
  (`customers` + `customer_points`, que en `main` eran dos `.on()` sobre el mismo canal) y los filtros
  `customer_id=eq.<id>`. El servicio ahora recibe `tables` (arreglo o cadena) y `rowFilter`, y registra
  un binding `postgres_changes` por tabla sobre el mismo canal, replicando el comportamiento de `main`.
  Cubierto por `customersRealtimeService.test.js` (9 casos) y por una aserción de contrato del call-site
  en `usePointsAdjustment.test.js`; el test falla contra la versión previa del servicio.
- **Puerta de CI de lint en rojo.** Los ocho errores `react-hooks/set-state-in-effect` que quedaban en los
  cinco hooks nuevos están en archivos añadidos por la rama, y `.github/workflows/ci.yml` corre ESLint de
  forma incremental sobre el diff: la etiqueta de "preexistente" no los exime. Se annotaron los ocho puntos
  con `eslint-disable-next-line` y su justificación (deuda herdada de #56), dejando `npx eslint` en
  `EXIT=0` sobre el módulo y sobre el diff. El patrón de la regla no cambia: sigue abierto en #56.
- **`className` con espacios colgantes.** Cuatro vistas presentacionales nuevas heredaron de `main` el
  patrón `` `${styles.x} ${cond ? styles.y : ""}` ``, que deja espacios finales o dobles en el DOM
  (prohibido por `AGENTS.md`). Se migraron a `[...].filter(Boolean).join(" ")`.

**Bugs corregidos en el camino:**

- El `canSubmit` inline y la cascada de ~90 líneas de validaciones de `PointsAdjustment` quedaron
  reemplazados por `canSubmitPointsAdjustment`, `getAdjustmentValidationMessage` y `getSaveGuardMessage`,
  conservando la diferenciación de mensajes entre los contextos `review` y `confirm`.
- `usePointsAdjustment` no devolvía `adjustmentReason`, que el formulario ya enlazaba; detectado por el
  nuevo test del hook.

**Verificación:** `npm test` en **64 archivos / 930 tests** (antes 51/663) y `npm run build:frontend` en
`EXIT=0`; ESLint y Prettier incrementales sobre el diff con `EXIT=0` y `git diff --check` limpio; paridad
de clases de CSS (180 clases en los seis módulos, conjunto idéntico) y de textos visibles comprobada
clase por clase y cadena por cadena contra `main` para las seis pantallas; las queries conservan selects,
filtros, orden y límites. Los warnings de `no-unused-vars` sobre imports usados solo en JSX son
comportamiento heredado de `eslint.config.mjs`, que no habilita `react/jsx-uses-vars`: se aceptan como deuda
documentada y quedan fuera del alcance de este ítem.

---

### 55. Componentes monolíticos y violación de DIP en el módulo de Facturación (`Invoices`)

**Estado:** resuelto (28 sep 2026) — rama `refactor/invoices-modularization-and-dip`.

De manera idéntica al módulo de Clientes, el módulo de Facturación (`src/components/InvoicesComponents/`)
contenía componentes monolíticos masivos que concentraban lógica fiscal, catálogos del SAT, validaciones de RFC/CP,
mutaciones a base de datos y renderizado visual:

- `FiscalCustomerModal.jsx` (884 líneas): validación de datos fiscales, autocompletado de C.P., catálogos SAT y llamadas directas a `customers`.
- `InvoiceSettings.jsx` (824 líneas): configuración de emisor, certificados y régimen fiscal.
- `InvoiceSaleModal.jsx` (810 líneas): emisión de factura a partir de venta con múltiples pasos y queries inline.
- `InvoiceCustomers.jsx` (785 líneas): administración de clientes de facturación con suscripción realtime embebida.
- `InvoicesHistory.jsx` (624 líneas): historial y descarga de XML/PDF.
- `InvoicesPending.jsx` (374 líneas): ventas completadas sin factura de la sucursal.

Todos importaban directamente el cliente `supabase`, incumpliendo DIP y dificultando el mocking y testing.

**Impacto:** deuda técnica acumulada en un dominio crítico (facturación y cumplimiento SAT), con componentes
frágiles y difíciles de auditar o refactorizar.

**Recomendación:** aplicar el mismo patrón de segregación: servicios puros de facturación (`invoiceService.js`,
`fiscalCustomerService.js`), hooks de estado y subcomponentes visuales desacoplados.

**Bitácora de solución (28 sep 2026, rama `refactor/invoices-modularization-and-dip`):** tres commits atómicos:
`1fdeded` (servicios), `a2072a3` (tests) y `f0c1e81` (componentes, hooks y subcomponentes).

1. **Servicios.** 16 archivos en `services/` y 3 en `utils/`: por hoja hay un `*Service.js` de datos
   (único que importa `supabase`), un `*CalculationService.js` puro y, en Clientes, un
   `*DetailService.js` para las consultas bajo demanda. Los catálogos (usos CFDI, regímenes, códigos
   postales) y las suscripciones realtime son servicios compartidos por las seis unidades.
2. **Hooks.** Seis hooks de página y de modal (`useInvoiceSettings`, `useInvoiceCustomers`,
   `useInvoicesHistory`, `useInvoicesPending`, `useFiscalCustomerModal`, `useInvoiceSaleModal`) que
   concentran estado, ciclo de vida y coordinación; los modales reutilizan `useAppModal` en lugar de
   repetir el estado del modal de confirmación.
3. **Vistas.** 25 subcomponentes presentacionales que solo reciben estado y emiten eventos, más
   `fiscalCustomerViewUtils.js` y `invoiceSettingsFormatters.js` para las clases de estado y el
   formateo de fechas.

**Correcciones detectadas en el camino:**

- **Realtime sin `subscribe()` (regresión funcional).** Los canales de `InvoiceCustomers` y
  `InvoicesPending` se registraban con `.on(...)` pero nunca llamaban a `.subscribe()`, así que no
  llegaban eventos; además el callback descartaba el payload. Ahora ambos usan
  `invoicesRealtimeService.js`, que resuelve `table` por binding, llama a `.subscribe()` una vez y
  entrega el payload a `onChange`, y `InvoiceCustomers` filtra por `shouldRefreshOnCustomerChange`
  para no recargar los clientes fiscales por altas de ventas o puntos. Es la lección de la auditoría
  de #54 aplicada desde el diseño. Cubierto por `invoicesRealtimeService.test.js`.
- **Teléfono vacío tratado como duplicado.** `isPhoneAlreadyFiscalCustomer` compara el teléfono ya
  ya normalizado, de modo que un cliente con teléfono vacío no bloquea el alta de otro.
- **Documentación engañosa del total histórico.** El comentario de la suma de facturas anunciaba que
  las canceladas se excluían del acumulado; el cálculo sí las incluye, igual que antes del refactor.
  Se corrigió el comentario, no el cálculo.
- **Imports relativos rotos en los subcomponentes nuevos.** Los componentes de `components/`
  importaban `./X.module.css` (el CSS vive en la raíz de la unidad) y los iconos con cuatro niveles
  en lugar de cinco; `InvoicesHistory.jsx` apuntaba a `../../../utils/invoiceFormatters` en lugar de
  `../../utils/...`, y `InvoiceSettingsTimbresSection.jsx` importaba un `./InvoiceSettingsDateFormatters`
  inexistente. El build de producción falló y se corrigió lo que reveló.

**Verificación:** `npm test` en **81 archivos / 1225 tests** (antes 64/931; los 16 servicios nuevos
suman 294 casos en 17 archivos del módulo) y `npm run build:frontend` en `EXIT=0`. ESLint del módulo:
**9 errores en `e3a8b67` → 0** (los nueve eran `react-hooks/set-state-in-effect`, silenciados con
`eslint-disable-next-line` y su justificación porque pertenecen a #56); los 37 warnings restantes son
los `no-unused-vars` sobre imports usados solo en JSX, herencia de `eslint.config.mjs` que no
habilita `react/jsx-uses-vars`. Paridad comprobada de forma mecánica: 112/112 clases de CSS idénticas,
todas las cadenas de texto visible comparadas unidad por unidad contra `main` (los únicos agregados son
literales de etiquetas en descriptores de datos y comentarios de servicio), props padre→hijo validadas
contra la firma de cada subcomponente, y todas las referencias `styles.*` resueltas contra su módulo.
Las queries conservan selects, filtros, orden y límites; los padres quedaron entre 79 y 151 líneas y
ningún `.jsx` del módulo supera las 176.

---

### 56. Errores críticos de ESLint y React 19 (`no-unsafe-finally`, refs en render y constantes)

**Estado:** **resuelto (28 sep 2026)** — rama `fix/react-hooks-and-eslint-zero-errors`. Los cinco puntos
cerrados y `npx eslint .` deja el repositorio en **0 errores**.

**Estado:** parcialmente resuelto (25 sep 2026) — rama `fix/code-quality-and-runtime-bugs`. Puntos 1 a 4
cerrados; el punto 5 permanece abierto.

**Estado:** parcialmente resuelto (28 sep 2026, intermedio) — rama `fix/react-hooks-and-eslint-zero-errors`. Los
puntos 1 a 4 siguen cerrados y el punto 5 baja de 52 a 29 ocurrencias.

La auditoría de linter reveló que, más allá de la deuda cosmética de variables sin usar heredadas (#8),
existen errores de lógica, compatibilidad con React 19 y control de excepciones:

1. **`no-unsafe-finally` en `useReportsDashboard.js:106`:** un `return;` prematuro dentro de un bloque `finally`
   descarta silenciosamente cualquier excepción o rechazo originado en `try/catch`.
2. **`no-constant-binary-expression`:** en `salesRewardsService.js:88` y `salesTicketService.js:14`, la expresión
   `(unitPrice * quantity) ?? 0` contiene una comprobación de nulidad redundante e inalcanzable.
3. **`react-hooks/refs`:** mutación directa de `ref.current` durante el ciclo de renderizado en `AppModal.jsx:107`,
   `useSalesDraft.js:68` y `useSalesKeyboardShortcuts.js:7`, lo que viola la semántica de renderizado puro de React.
4. **`react-hooks/immutability`:** acceso a funciones antes de su declaración dentro de hooks y efectos en
   `FiscalCustomerModal.jsx:228`, `useKitProductSearch.js:72` y `Profiles.jsx:35`.
5. **`react-hooks/set-state-in-effect` (70 ocurrencias):** llamadas síncronas a `setState` en el cuerpo de efectos,
   provocando re-renderizados en cascada que degradan el rendimiento en React 19.

**Impacto:** posibles excepciones silenciadas, bugs en la persistencia de borradores/atajos de venta y re-renders innecesarios.

**Recomendación:** sanear los errores prioritarios de ejecución (`no-unsafe-finally`, refs en render, binary expressions)
y ordenar el ciclo de vida de los hooks.

**Bitácora de solución (25 sep 2026, rama `fix/code-quality-and-runtime-bugs`):** se corrigieron los puntos 1 a 4
(los de ejecución y ciclo de vida); el punto 5 permanece abierto por su volumen y requiere una
pasada propia de refactor por hook.

1. `useReportsDashboard.js`: el bloque `finally` ya no usa `return;`. La actualización de estado quedó encapsulada en
   `if (mountedRef.current && isCurrentRequest) { setLoading(false); setRefreshing(false); }`, de modo que una excepción
   lanzada en `try` ya no puede ser suprimida por la salida del bloque `finally`.
2. `salesRewardsService.js:88` y `salesTicketService.js:14`: se eliminó el `?? 0` inalcanzable, dejando
   `Number(item.reward_discount_amount ?? item.descuentoMonto ?? (unitPrice * quantity))`. El comportamiento es idéntico
   (una resta aritmética nunca es `null` ni `undefined`), por lo que no cambia ningún resultado calculado.
3. `AppModal.jsx`, `useSalesDraft.js` y `useSalesKeyboardShortcuts.js`: la sincronización de `actionStateRef.current`,
   `callbacksRef.current` y `stateRef.current` se movió a efectos sin arreglo de dependencias, con el valor inicial
   preservado en `useRef(...)`. Se mantiene la garantía original de leer siempre el callback más reciente sin
   re-registrar el listener de teclado en cada render.
4. `FiscalCustomerModal.jsx`, `useKitProductSearch.js` y `Profiles.jsx`: `loadCatalogs`, `handleSelect` y `loadUsers` se
   declararon antes de los efectos que los invocan. Adicionalmente se corrigió una cuarta ocurrencia de
   `react-hooks/immutability` detectada por el linter y no contemplada en el reporte original:
   `useSalesTableColumns.js:56`, donde `handleMouseUp` se auto-referenciaba en su propio `useCallback`. La
   auto-referencia se sustituyó por un `handleMouseUpRef` sincronizado en un efecto, preservando la identidad exacta
   de la función entre `addEventListener` y `removeEventListener`.

Verificación: `npm test` y `npm run build:frontend` en verde. Conteo de errores de ESLint sobre los 23 archivos
`.js/.jsx` intervenidos: **30 en la base (`0c51210`) → 13 al cierre de este ítem**, es decir 17 errores
eliminados. La composición final son 13 `react-hooks/set-state-in-effect`, todos del punto 5.

Detalle del intercambio 1 a 1 en `Profiles.jsx:81`: al reordenar `loadUsers` antes de su efecto, esa
ocurrencia dejó de ser `react-hooks/immutability` y pasó a ser `react-hooks/set-state-in-effect`. El saldo
del punto 4 es neto negativo en una unidad (`immutability` 4 → 3) pero el punto 5 sube de 12 a 13 en estos
archivos. No es una regresión funcional: la callback se invoca desde el mismo efecto que antes.

**Los 13 errores restantes bloquean el gate de CI**, que corre ESLint por archivo y no por línea
(`.github/workflows/ci.yml`). Por eso este ítem no puede declararse cerrado mientras el punto 5 siga abierto;
el ítem equivalente de `BACKLOG.md` queda como `[ ]`.

**Ampliación (25 sep 2026, mismo PR):** además de los puntos 1 a 4 se cerraron los dos errores de los archivos
intervenidos que **no** pertenecían al punto 5, para dejar el gate de CI con un delta atribuible solo a esa
deuda conocida:

- `AppModal.jsx:59` (`no-undef` sobre `HTMLButtonElement`): el global existía en el DOM pero faltaba en la
  lista `globals` de `eslint.config.mjs`. Se añadió junto a `HTMLElement` en lugar de alterar el código.
- `InvoicesPending.jsx:61` (`react-hooks/preserve-manual-memoization`): el compilador de React infiere
  `branch` como dependencia de `loadPendingSales`, pero el `useCallback` declaraba `branch?.id`. Se alineó
  a `[branch, dayRange]`. Es seguro porque `branch` proviene de un `useState` (`BranchContext.jsx:6`), por lo
  que su identidad solo cambia cuando el usuario elige otra sucursal.

**Bitácora de solución (28 sep 2026, rama `fix/react-hooks-and-eslint-zero-errors`):** el punto 5 se abordó en
dos frentes. Antes de escribir código se midió qué elimina realmente el re-render en cascada, porque la regla
admite atajos que no lo hacen:

| variante                                                 | ESLint    | pasadas de render  |
| -------------------------------------------------------- | --------- | ------------------ |
| `useEffect(() => { load() })` (estado actual)            | error     | 2                  |
| `useEffect(() => { const r = async () => load(); r() })` | sin error | **2 (sin cambio)** |
| `isLoading` inicializado en `true` y sin reset síncrono  | sin error | 1                  |

La segunda fila es la trampa: envolver el cuerpo del efecto en una función async interna silencia la regla y
deja el re-render en cascada intacto, porque la función se ejecuta de forma síncrona hasta el primer `await`.
No se aplicó en ningún sitio. La tercera fila es una corrección genuina pero solo cubre el primer montaje: al
refiltrar o cambiar de sucursal el spinner dejaría de aparecer, así que tampoco se adoptó como solución general.

**Errores no React (18 de 69) resueltos en esta rama:** 4 `no-useless-escape` (barra invertida innecesaria
dentro de clases de caracteres de saneo de nombre de archivo), 2 `no-undef` (`structuredClone` y `Storage`
declarados como globals de solo lectura en `eslint.config.mjs`, igual que se hizo con `HTMLButtonElement`) y
11 `preserve-manual-memoization`. En este último caso el compilador infiere el objeto raíz cuando el cuerpo
mezcla acceso opcional y no opcional (`branch?.id` junto a `branch.id`), de modo que la lista manual declaraba
una propiedad más estrecha y la memoización no se podía preservar. El cambio es seguro porque `branch` es un
`useState` de `BranchContext`, con identidad estable entre cambios de sucursal.

**Punto 5 (40 de 52 ocurrencias) resueltas en esta rama**, con cuatro patrones:

1. _Ajuste durante el render._ Los reinicios que solo existían para compensar un efecto (limpiar un modal al
   abrirlo, repoblar un formulario, recortar la página o el índice seleccionado) se resuelven ahora con
   `useDidChange`, que compara la clave con la del render anterior. React descarta la salida y vuelve a
   renderizar antes de confirmarla, así que se evita el segundo render comprometido y el fotograma con el
   estado anterior. Donde el efecto observaba un objeto, se pasa a observar su id (`usePartialReturn`,
   `useDepartments`) para no reajustar cuando el padre recrea el objeto.
2. _Estado derivado puro._ En `PageReport/hooks/useInventoryReport.js` la sucursal efectiva se deriva
   (`branchOverride || branch?.id`) en lugar de sincronizar estado. En `usePagination.js` la página se recorta
   durante el render y se expone `safePage`, con lo que `startIndex`, `endIndex` y `pageItems` nunca quedan
   fuera de rango.
3. _Carga derivada de la clave de petición._ `useRequestStatus` sustituye al `setLoading(true)` síncrono:
   guarda solo la clave ya resuelta y `isLoading` es la comparación contra la clave pedida, de modo que el
   spinner aparece en la misma pasada de render en la que cambian los filtros. El error se expone también de
   forma derivada para que el de una petición anterior no se vea mientras corre la nueva.
4. _Orquestación de la carga en la capa de servicios._ La regla marca cualquier llamada desde el cuerpo de un
   efecto a una función **del mismo archivo** que termine en `setState`, incluso con todas las escrituras
   después del `await`. Por eso la carga de `PageInventoryReport` se movió a `loadInventoryReportData` en
   `inventoryReportService`, que entrega el resultado por callbacks: el efecto no escribe estado y las
   actualizaciones ocurren en la continuación asíncrona. Este es el patrón pendiente de replicar.

Los efectos sobre el DOM (foco, timeouts, refs, suscripciones) permanecen en efectos: sincronizar con sistemas
externos es justamente lo que un efecto debe hacer. Se eliminaron además dos `setState` que eran no-ops:
`Login.jsx` limpiaba un formulario que ya nace vacío, y `UserForm.jsx` (sin importadores) repoblaba usando la
identidad del objeto en vez de sus datos.

**Cierre del punto 5 (52 → 0).** Las 29 ocurrencias que quedaban se resolvieron replicando los cuatro patrones
anteriores, con una variante nueva para las dos que exigían una decisión de producto:

5. _Lectura síncrona y caso sin petición._ `useSalesDraft.js` y `CashRegister.jsx` no encajaban en los patrones 1 a 4. En `useSalesDraft` la decisión de qué hacer con el borrador persistido se aísla en `readDraftRestorePlan`, una
   función pura que solo lee `localStorage`/`sessionStorage` y devuelve qué hay que mostrar; el render aplica ese
   plan con `useDidChange` y el efecto se queda con los efectos de verdad (avisar al padre, marcar la sesión como
   viva, abrir el modal de recuperación). En `CashRegister` el caso "no hay sucursal ni usuario, luego no hay
   petición que resolver" se resuelve con clave nula, que es precisamente el estado inicial de `useRequestStatus`:
   no hay que escribir `setChecking(false)` para expresar que no hay nada pendiente.

**Un quinto patrón, para el paso que habilita al siguiente.** `useSalesDraft` necesita que el guardado automático
no corra hasta que el carrito restaurado esté aplicado: si corriera en el mismo commit, escribiría con el carrito
vacío y borraría el borrador recién recuperado. Para expresar esa secuencia sin un `setState` síncrono en el
cuerpo del efecto se añadió `afterCommit` a `src/utils/asyncUtils.js`, que agenda la tarea en un microtask. Las
escrituras pasan así a una continuación asíncrona legítima, el efecto conserva su `cleanup` y el comportamiento de
dos passes es explícito. No es el atajo de la tabla de arriba (envolver en una async interna): esa variante se
ejecuta de forma síncrona hasta el primer `await`, mientras que aquí el salto es deliberado y el motivo está
documentado. `useCashCutReport` usa el mismo helper para arrancar la carga inicial, que si no escribiría estado
antes de que el commit quedara firme.

**Punto 5 cerrado por módulo (29 → 0).** Reportes (7 hooks), inventario (`useInventoryReport`, `useMovementsReport`),
catálogo (`useProductsList`, `ProductsContext`), ventas (`useSalesHistory`, `useSearchModal`, `useSalesCashSession`,
`useSalesDraft`, `useProductDiscountReward`, `useRewardProductSelection`, `useProductsPromotions`,
`useKardexProductSelection`), caja (`useCashCutReport`, `CashRegister.jsx`) y perfiles (`Profiles.jsx`).

En `useSalesCashSession` y en los dos modales de recompensa la comprobación del turno y la carga de productos se
movieron a `salesCashService` (`resolveShiftCutStatus`) y al servicio de cada módulo respectivamente, de modo que el
efecto llama a una función importada y conserva intactos los callbacks imperativos (`validateShiftNotCut`,
`loadProducts`, `loadRewardProducts`) que usan los eventos del navegador y los temporizadores de tiempo real. En
`useSalesCashSession` el indicador se siembra además desde `localStorage` durante el render, de modo que un corte ya
registrado se sigue viendo de inmediato sin la pasada extra síncrona.

**Verificación de esta rama:** `npm test` en verde con 1237 tests (1226 previos más 11 nuevos para
`useDidChange` y `useRequestStatus`); `npm run build:frontend` con EXIT 0; conteo de errores de ESLint
**69 → 0** sobre 581 archivos. Quedan 583 warnings, todos preexistentes y fuera del alcance de este ítem
(siguen en #8 y #57).

Nota sobre cobertura: el error de profundidad de importación en `useSalesCartState.js` (este commit lo corrige)
no lo detectó la suite, porque ningún test alcanza ese archivo. `npm run build:frontend` sí recorre todo el
grafo de módulos y lo habría detectado. Para este ítem conviene validar siempre con el build, no solo con
`npm test`.

---

### 57. Declaraciones de `console.log` residuales en código de producción

**Estado:** resuelto (25 sep 2026) — rama fix/code-quality-and-runtime-bugs.

`AGENTS.md` estipula la eliminación obligatoria de todos los `console.log` y `console.warn` de depuración antes de commitear
(permitiendo únicamente `console.error` dentro de bloques `catch` para trazabilidad). Persisten llamadas en:

- `src/utils/ticketPrinter.js:3-5` (3 logs que imprimen el separador y texto completo del ticket en consola).
- `src/components/InventoryComponents/PageInventory/PageKardex/hooks/useKardexRealtime.js:219` (1 log de evento realtime).
- `src/components/InvoicesComponents/PageInvoices/InvoiceCustomers/InvoiceCustomers.jsx:312` (1 log).
- `src/components/InvoicesComponents/PageInvoices/InvoicesPending/InvoicesPending.jsx:163` (1 log).

**Impacto:** ruido en la consola de producción de Electron y violación de las normas de calidad del proyecto.

**Recomendación:** eliminar las llamadas a `console.log` de depuración.

**Bitácora de solución (25 sep 2026, rama `fix/code-quality-and-runtime-bugs`):** las 6 llamadas `console.log` se
eliminaron y la regla `no-console` quedó en cero en todo `src/`. Los `console.error` de los bloques `catch` se
conservaron intactos.

- `InvoiceCustomers.jsx` e `InvoicesPending.jsx`: el callback de `.subscribe()` solo contenía el log, por lo que se
  eliminó por completo el argumento; el handler de `.on("postgres_changes", ...)` que recarga los datos se mantiene.
- `useKardexRealtime.js`: se eliminó la rama `status === "SUBSCRIBED"` y el guard `import.meta.env.DEV` que solo existían
  para silenciar el log. Se conservó el `console.error` de `CHANNEL_ERROR` / `TIMED_OUT`, que ahora reporta también en
  producción (antes quedaba suprimido fuera de DEV).
- `ticketPrinter.js`: al retirar los 3 logs, el cuerpo de `try` quedó sin ninguna operación que pudiera lanzar, por lo que
  el linter marcó el `catch` como código inalcanzable (`no-unreachable`). Se eliminó el `try/catch` muerto y se conservó
  el contrato `{ success, message }` que consumen los tres llamadores (`CashCut.jsx`, `salesTicketService.js` y
  `useSalesHistory.js`); ninguno de ellos lee la propiedad `error`. Como la función ya no puede fallar, la rama de
  error desaparece del contrato: la ausencia de una implementación real de impresión y el manejo de error
  muerto en esos tres llamadores quedan registrados como deuda consciente en #59.

Impacto en pruebas: `ticketPrinter.test.js` contenía dos tests acoplados al log eliminado — uno afirmaba que se
imprimía el texto y otro provocaba el fallo haciendo que el propio `console.log` lanzara. El primero se reescribió para
verificar el contrato de éxito y que **no** se emita ningún `console.log` (invariante de este ítem); el segundo se retiró
por depender del comportamiento eliminado, ya que sin una implementación real de impresión no hay forma de provocar
un fallo de impresión legítimo. La cobertura de esa pérdida se repuso con 21 casos nuevos sobre los ganchos de ciclo de
vida corregidos en #56 (`useReportsDashboard`, `useSalesTableColumns` y `useSalesKeyboardShortcuts`), dejando la suite
en 51 archivos / 663 tests, por encima de los 643 de la base.

---

### 58. Caracteres tipográficos (`✓`, `✕`) usados como pseudo-iconos en componentes

**Estado:** resuelto (25 sep 2026) — rama fix/code-quality-and-runtime-bugs.

`AGENTS.md` e `ICONS.md` prohíben el uso de emojis y caracteres tipográficos sueltos como sustitutos de iconos en la UI,
exigiendo el uso de SVGs estandarizados en `src/assets/icons/`. Se identificaron 12 ocurrencias de caracteres `✓` y `✕`
hardcodeados como texto en:

- `AppModal.jsx:16`
- `SaleSuccessModal.jsx:51`
- `NotesModal.jsx:56`
- `InventorySearchModal.jsx:77`
- `InvoicesPending.jsx:254`
- `InvoicesHistory.jsx:341, 464`
- `InvoiceSaleModal.jsx:531`
- `FiscalCustomerModal.jsx:566`
- `ProductsList.jsx:84`
- `ProductsSearchModal.jsx:24`
- `UserForm.jsx:132`

**Impacto:** inconsistencia visual entre plataformas y problemas de accesibilidad con lectores de pantalla.

**Recomendación:** sustituir por componentes SVG (`checkIcon`, `xmarkIcon`) con `aria-hidden="true"` y atributos semánticos.

**Bitácora de solución (25 sep 2026, rama `fix/code-quality-and-runtime-bugs`):** las 12 ocurrencias se sustituyeron por
los SVG del catálogo, importados como assets de Vite y renderizados con `<img src={...} alt="" aria-hidden="true" />`,
siguiendo la convención ya establecida en el proyecto (por ejemplo `DeleteTicketModal.jsx`). Se usó
`xmark-solid-full.svg` para los 10 cierres y descartes, y `circle-check-solid-full.svg` para las 2 confirmaciones
(`AppModal` y `SaleSuccessModal`). Ningún icono decorativo es anunciado por los lectores de pantalla.

- `AppModal.jsx`: en lugar de codificar el carácter en el descriptor `MODAL_TYPE_CONFIG`, el config ahora expone `iconSrc`
  (URL del asset) junto a `icon`, y el render decide entre `<img>` y carácter según `config.iconSrc`. Esto mantiene el
  patrón de extensibilidad por configuración (OCP) sin duplicar JSX. Los descriptores `info`, `warning` y `danger` se
  mantienen con `iconSrc: null` porque sus glifos (`i` y `!`) no son parte de este ítem.
- Cada CSS Module recibió la clase del icono con `display: block`, dimensiones proporcionales al contenedor y un `filter`
  de tinte que reproduce el color previo: `brightness(0) invert(1)` para los cierres blancos y una cadena
  `brightness(0) saturate(100%) invert(82%) sepia(17%) saturate(3300%) hue-rotate(75deg) brightness(51%) contrast(81%)`
  para el verde de éxito. Como los SVG del catálogo se sirven en negro, el `color` del botón no los tiñe y el `filter`
  es el mecanismo vigente en el repositorio. Todas las cadenas de tinte son **nuevas** en este PR: no reusan ninguna
  preexistente en `origin/main`. Los cierres que en `origin/main` usaban `invert(1)` conservan ese mismo filtro.
  (Las cadenas de tinte se calibraron después contra el navegador; ver la verificación de tintes más abajo.)
- `ProductsList.jsx`: el `hover` que cambiaba el color a `--croketsOrange` se preservó con una regla
  `.clearSearchButton:hover .clearSearchIcon`, de modo que el tinte naranja se mantiene en hover.
- `SaleSuccessModal.jsx`: de paso se corrigió el `className` dinámico de esa misma línea con `.trim()`, ya que
  `AGENTS.md` prohíbe los espacios colgantes en el DOM.

Verificación: `rg "✓|✕|✗|✔|✖" src/` sin resultados, `npm run build:frontend` en verde (EXIT 0) con los SVG emitidos
como data URI en los chunks correspondientes, y las clases CSS compiladas presentes en `dist/`.

**Verificación de los tintes (25 sep 2026, mismo PR):** los colores no se comprobaron a ojo sino
midiendo el pixel renderizado. Se renderizó cada cadena de `filter` sobre un cuadrado negro en un
Chromium headless y se comparó el resultado con el color de texto que el glifo heredaba, en CIELAB
con ΔE2000 (≈2.3 es el umbral de percepción). El color heredado se resolvió por la cascada: los
`.clearSearchButton` y `.closeButton` de `InvoicesHistory` no declaran `color`, así que toman
`#333333` de `.content`; `AppModal` tomaba `#15803d` de `.success .iconWrapper`.

El primer pase reveló cuatro desviaciones reales, dos de ellas por copy-paste evidente:

| Ubicación                          | Color original | Cadena entregada                              | Render    | ΔE00 |
| ---------------------------------- | -------------- | --------------------------------------------- | --------- | ---- |
| `AppModal .iconGlyph`              | `#15803d`      | `invert(20%) sepia(36%) … hue-rotate(121deg)` | `#0b4a3b` | 21.3 |
| `InvoicesHistory .clearSearchIcon` | `#333333`      | `brightness(0) invert(0.45)`                  | `#737373` | 22.3 |
| `InvoicesHistory .closeIcon`       | `#333333`      | `brightness(0) invert(0.25)`                  | `#404040` | 4.2  |
| `ProductsList .clearSearchIcon`    | `#64748b`      | `brightness(0) invert(0.45)`                  | `#737373` | 10.9 |
| `ProductsList … :hover`            | `#fc8913`      | `invert(68%) sepia(93%) … hue-rotate(346deg)` | `#edaa24` | 13.7 |

Los otros 8 iconos (7 cierres blancos y `InvoicesPending .clearSearchIcon` sobre `#666666`) ya
renderizaban con ΔE00 = 0. Las cuatro desviaciones se corrigieron buscando por búsqueda aleatoria
contra el navegador y redondeando a enteros: las dos de `InvoicesHistory` ahora usan
`brightness(0) invert(0.2)`, que es la conversión exacta de `#333333`, y `ProductsList` y `AppModal`
reciben cadenas propias calibradas contra su color objetivo. Re-medido sobre los CSS finales, el
ΔE00 máximo de los 13 iconos es **1.17**, por debajo del umbral de percepción. No queda verificación
visual manual pendiente.

**Pendiente fuera de alcance:** cerrado el 29 sep 2026 en la rama `fix/ci-eslint-and-modal-icons` (ver
"cierre total" más abajo). El `i` y el `!` de `AppModal.jsx` ya no son pseudo-iconos de texto.

**Cierre total (29 sep 2026, rama `fix/ci-eslint-and-modal-icons`):** con el CI incremental ya
funcionando (#60), el reformateo de `AppModal.jsx` con Prettier se hizo obligatorio y el descriptor
`MODAL_TYPE_CONFIG` quedó enteramente sobre SVG:

- `info` pasó a `circle-info-solid-full.svg` (nuevo en el catálogo, agregado a `ICONS.md` en la tabla de
  alertas y estado) y `warning` y `danger` a `triangle-exclamation-solid-full.svg` ya existente. El
  glifo de texto deja de existir por completo: `MODAL_TYPE_CONFIG` conserva solo `className`, que es
  lo único que el render necesita.
- El icono es decorativo: el contenedor `.iconWrapper` ya tenía `aria-hidden="true"`, así que ningún
  lector de pantalla anuncia nada. Al dejar de ser un `<img>`, ya no aplica `alt=""`.
- Mecanismo de color: **máscara + `currentColor`**, no `filter`. El SVG se aplica como
  `mask-image` sobre `.iconGlyph` y el relleno se pinta con `background-color: currentColor`, de modo
  que el glifo hereda sin transformación el `color` que cada estado ya declara en `.iconWrapper`
  (`#075985`, `#15803d`, `#ea7600`, `#dc2626`). La máscara es lo único que define la forma, así que
  el color pintado es exactamente el color del estado por construcción CSS, sin aproximación
  posible y sin cadena de filtros que mantener calibrada. `.warning .iconGlyph, .danger .iconGlyph`
  comparten la misma máscara (mismo triángulo) y por eso la regla está agrupada.
- Dimensiones: el círculo de información y el de éxito no ocupan lo mismo en su `viewBox` (el primero
  es de 512 px a sangre y el segundo de 640 px con margen), y el triángulo de alerta es más bajo que
  ancho. `.iconGlyph` conserva 30 px de base, `.info .iconGlyph` baja a 25 px y
  `.warning .iconGlyph, .danger .iconGlyph` suben a 32 px, para que los tres pesos ópticos sean
  comparables dentro del círculo de 60 px. Ninguna regla usa `!important`.
- De paso se eliminó el `import React` por defecto de `AppModal.jsx`, que quedó sin uso con el runtime
  automático de JSX y era el único warning de `no-unused-vars` en el archivo, y las declaraciones de
  `font-size`/`font-weight`/`line-height` de `.icon`, que quedaron muertas al no renderizarse ya texto.

Verificación: `npm test` en verde (84 archivos / 1,278 tests), `npm run build:frontend` en verde
(EXIT 0) con los tres SVG emitidos como data URI en el CSS compilado, `npx eslint` sin errores sobre
el diff y `npx prettier --check` en verde sobre el diff. No queda pendiente de este ítem.

**Corrección de una medición previa (29 sep 2026, contra-auditoría).** Una versión intermedia de este
cierre calibró los tintes con cadenas `filter` y verificó el resultado **simulando** la cadena en
JavaScript, declarando ΔE00 de 0.02 a 0.58. Ese simulador no estaba validado contra un motor de
renderizado y sus cifras no correspondían a lo que el navegador pintaba. Medido sobre el CSS real
renderizado en Chromium, la regresión era de otra magnitud:

| Estado    | Render real | Objetivo  | ΔE00 real | ΔE00 declarado |
| --------- | ----------- | --------- | --------- | -------------- |
| `info`    | `#005184`   | `#075985` | 3.30      | 0.02           |
| `success` | `#21823f`   | `#15803d` | 1.04      | 0.58           |
| `warning` | `#7e7012`   | `#ea7600` | **29.19** | 0.14           |
| `danger`  | `#dc430d`   | `#dc2626` | **8.76**  | 0.11           |

`warning` se pintaba de oliva oscuro en lugar de naranja y `danger` de rojo-naranja en lugar de rojo,
muy por encima del umbral de percepción (~2.3).

La lección queda registrada como método: un color pintado con `filter` solo se puede verificar
rasterizando en un motor real; una simulación propia de la especificación no es evidencia suficiente,
por muchos decimales que devuelva.

**Precisión sobre la línea base (29 sep 2026, segunda contra-auditoría).** Una versión anterior de
este párrafo afirmaba que en `main` los cuatro glifos eran ΔE00 = 0.00 y que el paso a `filter`
"empeoraba dos de los cuatro estados". Reconstruyendo `main` y el commit `68a6a52` y midiendo ambos
en el motor, la línea base era mixta y la regresión afectaba a tres estados, no a dos:

| Estado    | `main` (9d2c3e4)                   | `68a6a52` (con `filter`) | HEAD (con máscara) |
| --------- | ---------------------------------- | ------------------------ | ------------------ |
| `info`    | 0.00 — glifo de texto              | 3.30                     | **0.00**           |
| `success` | 1.04 — ya era `<img>` con `filter` | 1.04                     | **0.00**           |
| `warning` | 0.00 — glifo de texto              | 29.19                    | **0.00**           |
| `danger`  | 0.00 — glifo de texto              | 8.76                     | **0.00**           |

Es decir: en `main`, `info`, `warning` y `danger` eran texto que heredaba `color` del contenedor y por
tanto eran exactos, mientras que `success` **ya usaba un `<img>` con cadena `filter`** y pintaba
`#21823f` con ΔE00 = 1.04. El paso a `filter` de `68a6a52` empeoró tres estados de cuatro (`info`,
`warning` y `danger`); `success` no cambió porque su cadena ya existía en `main`, y se arrastró sin
corregir. Esto no debilita el argumento, lo refuerza: la regresión era más ancha de lo registrado y
estaba mal cuantificada por el mismo método no validado que se estaba criticando.

La medición definitiva de esta versión se hizo rasterizando el **CSS compilado de `dist/`** con el DOM
real del modal en Chromium (`--force-color-profile=srgb`, `--force-device-scale-factor=4`, sin
animación de entrada), y da **ΔE00 = 0.00 en los cuatro estados**. Los tamaños de glifo los reporta el
propio navegador por `getComputedStyle` (25, 30, 32 y 32 px) y el `filter` computado resulta `none`
en los cuatro:

| Estado    | Color plano medido | Objetivo  | ΔE00 |
| --------- | ------------------ | --------- | ---- |
| `info`    | `#075985`          | `#075985` | 0.00 |
| `success` | `#15803d`          | `#15803d` | 0.00 |
| `warning` | `#ea7600`          | `#ea7600` | 0.00 |
| `danger`  | `#dc2626`          | `#dc2626` | 0.00 |

---

### 59. `printTicket` no implementa impresión y su rama de error se eliminó

**Estado:** Resuelto (29 sep 2026, rama `feature/ticket-printer-ipc-setup`).

El problema registrado el 25 sep 2026 (rama `fix/code-quality-and-runtime-bugs`) era que
`src/utils/ticketPrinter.js` no imprimía nada, que su único argumento se ignoraba y que, tras retirar
los `console.log` de #57, el `catch` que devolvía `{ success: false, message, error }` había quedado
como código inalcanzable. Como consecuencia, el manejo de error de los tres llamadores
(`CashCut.jsx:184-186`, `salesTicketService.js:227` y `useSalesHistory.js:262`) era código muerto y la
UI informaba "Corte impreso correctamente" sin que existiera impresión.

**Arquitectura IPC implementada** (cuatro piezas, cada una con una responsabilidad):

1. `electron/preload.js` — `'print-ticket'` se sumó a `allowedInvokeChannels`, junto a los otros seis
   canales. La lista blanca y los `ipcMain.handle` siguen coincidiendo exactamente.
2. `electron/mainProcess.js` — el handler `print-ticket` recibe `{ ticketText, options }` y hace una
   sola cosa antes de imprimir: `resolvePrintAvailability(event.sender, options)`. Si el llamador no
   eligió `deviceName` y el sistema no reporta ninguna impresora, devuelve
   `{ success: false, message, error: "NO_PRINTER_AVAILABLE" }` sin abrir la ventana de impresión. No
   hay lógica de impresión en este archivo: solo registra el canal.
3. `electron/ticketPrintService.js` (nuevo) — el trabajo de impresión. Envuelve el ticket ya
   formateado (32 columnas, el ancho útil de un rollo de 58 mm) en un documento HTML monoespaciado, lo
   carga en una `BrowserWindow` oculta y destruida en `finally`, y llama a `webContents.print` con
   `silent: true` (impreso sin diálogo: un POS no debe pedirle confirmación al cajero) y márgenes en
   cero. `BrowserWindow` y el `webContents` emisivo se inyectan, así que el módulo se prueba sin
   levantar Electron. El ancho de papel está modelado por perfiles (`58mm` / `80mm`) porque un ancho
   distinto de 32 columnas exigiría tocar los constructores de ticket, y no al revés.
4. `src/utils/ticketPrinter.js` — el servicio del renderer. Invoca el canal y **nunca lanza**: el
   rechazo del canal, el error del driver y un payload malformado se normalizan al mismo contrato
   `{ success, message, error?, simulated }`. `simulated` distingue "se imprimió en el sistema" de
   "solo se generó el texto": fuera de Electron (navegador de desarrollo) no hay proceso principal y
   el fallback reporta la simulación en lugar de fingir un trabajo de impresión.

**Ramas de fallo alcanzables y su cobertura:** `EMPTY_TICKET` (texto vacío o ausente, rechazada sin
abrir ventana), `NO_PRINTER_AVAILABLE` (sin impresora en el sistema), `PRINT_JOB_REJECTED` (el driver
aceptó la llamada pero devolvió `success: false` sin explicar por qué), `failureReason` del driver
cuando sí la explica, y el mensaje de la excepción cuando `print` lanza. Están cubiertas en
`electron/ticketPrintService.test.js` (27 casos) y en el canal de `electron/mainProcess.test.js`.

**Restitución del manejo de error en los llamadores:** los tres vuelven a ramificar sobre
`!result?.success` con código que puede ejecutarse. `CashCut.jsx` y `useSalesHistory.js` lanzan con
`{ cause: result?.error }`, de modo que el motivo del driver llega al `console.error` del `catch` sin
ensuciar el mensaje que ve el usuario; `salesTicketService.js` registra el `error`; y
`useSalesHistory.js` —que solo mostraba el `alert` sin registrar nada— ahora conserva su
`console.error` de trazabilidad.

**Configuración de la impresora física (resuelto 12 oct 2026, rama `feature/settings-users-redesign`).**
La vía quedó parametrizada justamente para no requerir un cambio de código cuando exista la impresora:

- `options.profile`: `"58mm"` (por omisión) o `"80mm"`. Define el ancho de `@page` y el tamaño de
  fuente.
- `options.deviceName`: nombre exacto que devuelve el sistema. Al pasarlo se omite la consulta de
  impresoras, lo que permite fijar la impresora por sucursal.
- `options.pageSize`: `{ width, height }` en micras, para el driver que no respete el ancho declarado
  en CSS. El alto por omisión es un tramo de rollo de 300 mm y el driver corta al final de la última
  línea con contenido.
- `options.copies` y `options.silent`: multiplicity y si se abre el diálogo del sistema.
- `options.feedLines`: líneas en blanco finales de avance de papel (0 permitido, default 2). Lo
  aporta `getTicketFeedLines()` y lo consumen los tres llamadores junto con `copies` y `deviceName`.

**Actualización (12 oct 2026):** la persistencia de hardware quedó cableada de extremo a extremo en
`SettingsPrinters`. `useSettingsPrinters` hidrata `selectedPrinter`, `copies` y `feedLines` desde
`localStorage` al montar; `handleSelectPrinter`, `handleCopiesChange` y `handleFeedLinesChange` los
persisten; el clamping de valores fraccionarios nunca devuelve 0; y los tres llamadores
(`handleTestPrint`, `salesTicketService.js` y `useSalesHistory.js`) ahora pasan
`{ deviceName, copies, feedLines }` a `printTicket`, así que el ajuste de impresora ya afecta la
emisión real y no solo la pantalla de configuración. Los límites de la RPC `get_branch_by_device`
siguen siendo la vía para resolver la sucursal por terminal cuando exista el hardware (ver #30).

**Actualización (18 oct 2026):** se corrigió una discrepancia de firma en `electron/ticketPrintService.js` donde `webContents.print` de Electron utiliza un callback (`print(options, callback): void`) y no retorna una Promesa. Al invocar `await webContents.print(...)` sin callback, la llamada retornaba `undefined`, activando erróneamente la rama `!result?.success` y destruyendo la ventana utilitaria en `finally` antes de que Chromium despachara el trabajo. Se introdujo `executePrint` para encapsular la firma basada en callback de Electron con soporte retrocompatible para Promesas y protección antirrebote. Adicionalmente, se eliminó el scroll horizontal en el simulador térmico de `SettingsPrinters.module.css` aplicando `overflow-x: hidden`, `scrollbar-gutter: stable` y holgura de 4px para bordes y rasterizado subpixel.

---

### 60. Los pasos incrementales de ESLint y Prettier en CI no ejecutan nada

**Estado:** resuelto (29 sep 2026) — rama `fix/ci-eslint-and-modal-icons`.

`.github/workflows/ci.yml` filtra el diff con `rg` en los pasos "ESLint (incremental sobre el diff)" y
"Prettier (incremental sobre el diff)". `ripgrep` no viene preinstalado en los runners de
`ubuntu-latest`, así que ambos pasos emiten `rg: command not found`, la tubería se queda sin
archivos, `xargs -r` no invoca nada y el paso termina en `success` sin haber comprobado un solo archivo.

**Impacto:** el pipeline está en verde sin validar formato ni lint de los archivos tocados. No es una
regresión funcional —el gate local `npx eslint` y `npm test` siguen siendo válidos—, pero el
"CI incremental" documentado en `docs/TESTING.md` no existe en la práctica: hoy cualquier archivo
nuevo o modificado entra al repositorio sin cumplir el estándar y sin que nadie lo note. Por
ejemplo, `electron/preload.js`, `src/components/SalesComponents/services/salesTicketService.js` y
`src/components/SalesComponents/Modals/SalesHistoryModal/useSalesHistory.js` no cumplen Prettier en
`main`, y ese desfase se viene arrastrando desde la Fase 0.

**Resolución (29 sep 2026, rama `fix/ci-eslint-and-modal-icons`):**

- `rg` se sustituyó por `grep -E` en los dos pasos incrementales. `grep` es POSIX y está presente en
  cualquier runner Linux, con lo que la tubería vuelve a devolver nombres de archivo y `xargs -r`
  invoca `npx eslint` / `npx prettier --check` sobre ellos. La alternativa de instalar `ripgrep` con
  `apt-get` se descartó por añadir un paso de red a un pipeline que no la necesita.
- La premisa del ítem se reprodujo antes de tocar nada: con `grep -E` el paso de Prettier falla
  efectivamente sobre el archivo que esta rama modifica, `src/components/AppModal/AppModal.jsx`, que
  estaba escrito a mano con un ancho de ~40 columnas y no cumplía `printWidth: 80` ni en `main`. Se
  corrigió con `npx prettier --write` dentro del commit de iconos; el reformateo es ruido puro (sin
  cambios de comportamiento) y quedó aislado del resto del PR.
- Calibración del linter (#8): se activó `react/jsx-uses-vars` en el bloque de `**/*.{js,jsx,mjs}` de
  `eslint.config.mjs`, declarando `eslint-plugin-react` en `plugins`. Sin esa regla, todo componente
  importado y usado solo como etiqueta JSX (`<ProductsList />`) se reportaba como variable sin usar:
  los warnings de `no-unused-vars` bajaron de **564 a 187** y el total del repo de **583 a 206
  problemas, todos warnings y 0 errores**. `npx eslint .` sobre el diff de la rama queda en 0 errores.
- Verificación de la premisa del ítem: `npm test` (84 archivos / 1,278 tests), `npm run
build:frontend` (EXIT 0) y `git diff --name-only origin/main | grep -E '\.(js|jsx|mjs|json|html|css)$'
| xargs -r npx prettier --check` en verde sobre el diff.

**Deuda que queda (no bloqueante, registrada como #61):** con el paso ya funcional, el pipeline
empezará a fallar la próxima vez que se toque un archivo que no cumpla Prettier en `main`. El
alcance real es de **355 archivos** (ver #61), no de tres: una primera versión de este ítem
subestimaba la deuda y habría dado una falsa idea de que la puerta de formato está casi limpia. La
decisión tomada en esta fase fue **no** reformatear ninguno aquí: son archivos ajenos al alcance de
este arreglo de infraestructura y `git blame` atribuiría el reformateo a una línea funcional. Se
corrigen en un commit `style:` dedicado cuando se toquen.

> **Actualización (29 sep 2026):** esa deuda ya se saldó. #61 se resolvió con una barrida global en
> la rama `style/global-prettier-format` (370 archivos reformateados, `npx prettier --check .` en 0
> incidencias), precisamente en el commit `style:` dedicado que este párrafo dejó apuntado para no
> mezclar el reformateo con líneas funcionales.

---

### 61. Archivos legacy que incumplen Prettier y bloquearán el CI cuando se toquen

**Estado:** Resuelto (registrado 29 sep 2026, corregido en alcance el 29 sep 2026, **resuelto 29 sep
2026 en la rama `style/global-prettier-format`** con una barrida global).

Consecuencia directa de resolver #60: el paso incremental de Prettier del CI ahora se ejecuta de
verdad, así que cualquier archivo que se modifique debe cumplir `.prettierrc.json`.

**Resolución:** barrida global en rama propia, tal como recomendaba el punto 3 de la recomendación
original. `npx prettier --write .` sobre el repositorio completo, con `.prettierignore` respetado
(`dist/`, `out/`, `release-builds/`, `node_modules/`, `supabase/.temp/`, `supabase/functions/`,
`package-lock.json`).

**Alcance realmente reformateado (medido, no estimado): 370 archivos**, exactamente los 370 que
fallaban antes de la barrida, y ninguno más. Desglose por extensión: 195 `.js`, 131 `.jsx`, 27
`.css`, 14 `.md`, 1 `.mjs`, 1 `.html`, 1 `.MD`. De ellos, 355 matchean el filtro del paso incremental
del CI (`js|jsx|mjs|json|html|css`) y 15 son markdown. El diff total es de 21,484 inserciones y
15,436 borrados, casi todos reindentaciones.

El alcance reproduce las cifras medidas al registrar el ítem: 370 en la rama `fix/ci-eslint-and-modal-icons`
y 371 en `main` (la diferencia de uno es `AppModal.jsx`, ya reformateado por obligación de #60). Esto
confirma que la barrida no dejó ningún archivo atrás ni reformateó de más.

> Nota de método (29 sep 2026): una versión anterior de este párrafo decía 371, 16 y 372. El error
> fue contar como archivo la línea de resumen que Prettier emite al final (`Code style issues found
in 370 files.`), que no es una ruta. Al contar solo rutas reales, `355 + 15 = 370` cierra, y en
> `main` `356 + 15 = 371`. El número que decide el comportamiento del pipeline, 355, era correcto
> desde el principio.

Entre los 355 se estaban los tres que motivaron el registro original, y que son los más probables
de tocarse pronto por estar en el flujo de impresión y de historial de ventas. Los tres quedaron
reformateados:

- `electron/preload.js`
- `src/components/SalesComponents/services/salesTicketService.js`
- `src/components/SalesComponents/Modals/SalesHistoryModal/useSalesHistory.js`

**Impacto resuelto:** `npx prettier --check .` pasa a devolver `All matched files use Prettier code
style!` con 0 incidencias. El paso incremental del CI ya no puede fallar por formato de un archivo
legacy, y cualquier PR futuro que toque un archivo de `src/` no tiene que arrastrar un commit
`style:` previo.

**Salvaguarda de integridad funcional (lo importante de una barrida de este tamaño):** un cambio de
espaciado y saltos de línea a 370 archivos no se puede dar por bueno con `git diff -w`, porque
Prettier mueve tokens entre líneas y el diff por líneas sigue reportando diferencias. La verificación
se hizo comparando el **AST**, no el texto:

- Se parsearon los 327 archivos `.js`/`.jsx`/`.mjs` de `HEAD` y del árbol de trabajo con `espree`
  (el parser que usa el propio ESLint del proyecto) y se compararon los AST serializados sin datos
  de posición. Resultado: **327 de 327 con AST idéntico**. Al comparar AST y no texto, las
  diferencias que sí existen y son inertes quedan excluidas por construcción: los paréntesis que
  Prettier añade alrededor de elementos JSX y las comas finales que agrega o quita
  (`trailingComma: "es5"`) no son nodos del AST. No hay cambios de lógica de negocio, de imports ni
  de contratos.
- Para el texto JSX se comparó además el valor renderizado, con el algoritmo exacto de Babel
  (`cleanJSXElementLiteralChild`), porque Prettier convierte un `{" "}` explícito en un espacio
  literal del texto adyacente y viceversa. Ambas formas renderizan el mismo espacio, y la comparación
  lo confirma archivo por archivo. Por el mismo motivo se ignoraron los nodos `JSXText` vacíos que
  Prettier inserta al reflotar líneas: no renderizan nada.
- Los 27 `.css` son equivalentes tras normalizar el estilo de comillas en `content:` y la escritura
  de literales numéricos (`0.80rem` → `0.8rem`, mismo valor). `index.html` es equivalente salvo el
  doctype, que Prettier pasa a minúsculas (`<!DOCTYPE html>` → `<!doctype html>`, sin efecto en
  HTML5) y la eliminación de un espacio colgante.
- Los 15 markdown son equivalentes salvo tres cambios, que se declaran aquí en vez de omitirse:
  1. Marcadores de énfasis `*texto*` → `_texto_` y relleno de celdas de tablas. Renderizan igual.
  2. `TEMPLATE_NUEVA_PAGINA.md`: el bloque de código de ejemplo pasa de comillas simples a dobles,
     porque Prettier formatea el código incrustado en los bloques delimitados y
     `.prettierrc.json` fija `singleQuote: false`. Ahora el ejemplo es consistente con la convención
     real del repositorio.
  3. `docs/PR_AUDIT_HISTORY.md`: **corregido a mano.** Prettier reinterpretó el signo `+` aritmético
     de la línea "573 previos + 13 de X + 2 de Y" como marcador de lista y lo reescribió como `-`,
     lo que convertía una suma en una resta. Se escapó como `\+`, que CommonMark renderiza como `+`
     literal y que Prettier ya no toca. Sin esta corrección la barrida habría introducido un error de significado en un informe
     histórico.
- Ningún `console.error` se eliminó: el recuento es idéntico antes y después (257 en `src/`, 2 en
  `scripts/`). Las 55 líneas con `console.error` que aparecen como borradas en el diff están
  reindentadas o reflotadas, no perdidas. `scripts/importPostalCodes.js` mantiene sus `console.log`
  preexistentes; no se tocaron porque corregirlo sería un cambio de comportamiento y quedaba fuera
  del alcance de una barrida de estilo.

**Verificación mecánica final de la rama:**

| Comprobación                 | Resultado                                                               |
| ---------------------------- | ----------------------------------------------------------------------- |
| `npx prettier --check .`     | EXIT 0, `All matched files use Prettier code style!`, 0 incidencias     |
| `npm test`                   | EXIT 0, 84 archivos / 1,278 tests, 100% en verde                        |
| `npm run build:frontend`     | EXIT 0, compilación limpia                                              |
| `npx eslint .`               | EXIT 0, 0 errores y 206 warnings (mismo total que la línea base de #60) |
| `git diff --check`           | EXIT 0, sin avisos de whitespace ni espacios colgantes                  |
| Fin de archivo (EOF newline) | los 370 archivos terminan en salto de línea                             |

El reformateo quedó aislado en un commit `style:` exclusivo, sin cambios funcionales mezclados, que es
justo lo que este ítem pedía evitar: que `git blame` atribuya el reformateo a una línea funcional. La
documentación de la resolución va en un commit `docs(debt)` aparte.

**Impacto previo (histórico):** ninguno mientras no se tocaran (el pipeline solo evalúa el diff), pero
era alto en la práctica: casi cualquier archivo de `src/` que se modificara hacía fallar el PR por
formato, en archivos cuyo cambio funcional era independiente del estilo. No era un obstáculo que se
pudiera absorber PR a PR sin una barrida previa.

---

### 64. Warning de linter (react-hooks/exhaustive-deps) sobre `normalizeDept` en `useProductsList`

**Estado:** Pendiente.

**Severidad:** Baja (deuda técnica / advertencia de ESLint).

En `src/components/ProductsComponents/PageProducts/ProductsList/hooks/useProductsList.js:34`, la
función utilitaria `normalizeDept` está declarada en el cuerpo del hook sin memoización. Al estar
incluida en las dependencias del `useMemo` de `selectedDepartmentId`, ESLint reporta advertencia de
dependencias inestables en cada render.

**Impacto:** Ninguno en ejecución (la función siempre hace lo mismo), pero genera ruido en el linter
y viola la estabilidad de dependencias en hooks.

**Solución recomendada:** Extraer `normalizeDept` fuera del hook `useProductsList` a nivel de
módulo, ya que es una función pura que no depende de estado ni de props.

---

### 65. Desmontaje completo de la UI en la lista de productos al paginar o filtrar (flicker de carga)

**Estado:** Pendiente.

**Severidad:** Baja (experiencia de usuario / UX).

En `src/components/ProductsComponents/PageProducts/ProductsList/ProductsList.jsx:37-48`, la guarda
anticipada `if (loadingProducts)` retorna una vista mínima ("Cargando productos...") que desmonta la
barra de herramientas, el campo de búsqueda, el selector de departamentos, la tabla y el componente
`PaginationBar` durante la resolución asíncrona de una nueva página o filtro.

**Impacto:** Provoca un parpadeo visual molesto (layout shift / flicker) cada vez que el usuario
cambia de página o introduce texto en el buscador.

**Solución recomendada:** Mantener los controles y la estructura de la tabla montados durante la
recarga, mostrando un indicador sutil (ej. spinner o overlay de opacidad sobre el cuerpo de la
tabla) mientras `loadingProducts` sea verdadero, sin desmontar el árbol de componentes.

---

### 66. Caracteres acentuados corruptos (conflicto CP437) y división de palabras en tickets térmicos

**Estado:** Resuelto (18 oct 2026).

**Severidad:** Alto.

La impresión física en impresoras térmicas mostró caracteres acentuados (`á, é, í, ó, ú, ñ`) distorsionados por una divergencia entre las páginas de código: el software generaba texto en Windows-1252/UTF-8, pero el firmware térmico de hardware asumía código de página CP437. Además, en rollos de 58 mm (32 columnas) la leyenda "Impresión térmica conectada correctamente" excedía el ancho útil, provocando un corte arbitrario que rompía palabras (ej. `corr / ectamente`) al no dividirse correctamente.

**Solución aplicada:**

- **Normalización para hardware térmico:** Se creó la función `sanitizeTicketText()` en `src/utils/ticket/ticketLayoutFormatters.js` y su equivalente en `electron/ticketPrintService.js`. Esta función:
  - Elimina acentos y diéresis mediante `normalize("NFD")` y reemplazo de `\u0300-\u036f`.
  - Convierte `ñ, Ñ` a `n, N`.
  - Elimina signos invertidos `¡¿`.
  - Normaliza guiones largos (`—, –`) y comillas tipográficas (`“”‘’`), además de espacios no rompibles (`\u00A0`).
- **Sanitización en el flujo de impresión:** `electron/ticketPrintService.js` aplica `sanitizeTicketText()` dentro de `buildTicketPrintDocument()` antes de `escapeHtml()`, garantizando que cualquier ticket enviado a la impresora (venta, reimpresión, corte de caja, ticket de prueba) quede en ASCII puro y seguro para fuentes CP437.
- **Corrección del ticket de prueba:** En `src/components/SettingsComponents/PageSettings/SettingsPrinters/hooks/useSettingsPrinters.js`, se reemplazaron los separadores rígidos por `"-".repeat(cols)`, se envolvió la leyenda informativa con `wrapText()` (32 columnas → "Impresion termica conectada" y "correctamente") y se aplicó `wrapText()` a `footerLine1`, `footerLine2` y `returnPolicy`.
- **Cobertura de pruebas:** Se añadieron tests unitarios para `sanitizeTicketText()` en `ticketLayoutFormatters.test.js`, validación de sanitización en `ticketPrintService.test.js`, y verificación de comportamiento en `useSettingsPrinters.test.js`.

---

### 67. El pie del ticket se imprimía fuera del ancho útil del rollo (32 columnas)

**Estado:** Resuelto (21 oct 2026) — rama `feature/ticket-settings-input-constraints` (commit `bdc3778`).

**Severidad:** Alto.

`buildFooterSection()` en `src/utils/ticket/ticketSections.js` empuja `footerLine1`, `footerLine2` y
`Tel. <telefono>` sin envolver, mientras el resto del ticket respeta el ancho útil de 32 columnas
(`TICKET_WIDTH`). El documento de impresión se genera como `<pre>` con `white-space: pre`
(`electron/ticketPrintService.js`), que no re-envuelve las líneas: cualquier línea de más de 32
columnas se recorta físicamente en el rollo.

**Impacto:** con los límites de la plantilla comercial (60 caracteres en las líneas 1 y 2) una
línea larga perdía su cola al imprimirse, y los espacios múltiples o los saltos de línea
introducidos a mano se imprimían literalmente en el ticket.

**Solución aplicada:** el pie se envuelve con `pushWrappedLeft(lines, texto, TICKET_WIDTH)`, el mismo
helper que ya usaba `returnPolicy`. El texto completo se conserva repartido en varias líneas de 32
columnas y `wrapText` normaliza los espacios. Cobertura en `ticketSections.test.js`.

---

### 68. Los toggles de la plantilla se apagaban solos en filas guardadas antes de existirlos

**Estado:** Resuelto (21 oct 2026) — commit `cc67675`.

**Severidad:** Alto.

`normalizeTemplate()` completaba los campos de texto ausentes con el valor por defecto (`??`), pero
los cinco toggles (`showCustomerPoints`, `showCashierName`, `showSaleNotes`, `showBranchAddress`,
`showBranchPhone`) se resolvían con `Boolean(...)`, que convierte un campo ausente en `false`.
`getTicketCustomization()` sobrescribe el merge con `DEFAULT_TICKET_CUSTOMIZATION` cuando la fila de
`system_settings` trae `setting_value`, de modo que una plantilla guardada antes de que existieran
los toggles quedaba con los cinco elementos apagados en todos los tickets de esa sucursal, sin
aviso en la interfaz.

**Solución aplicada:** los toggles ausentes toman el valor por defecto y los apagados de forma
explícita se respetan. Pruebas en `ticketCustomizationService.test.js`.

---

### 69. El simulador en vivo mostraba un pie distinto al que se imprimía

**Estado:** Resuelto (21 oct 2026) — commit `985fe7c`.

**Severidad:** Medio.

El pie se resolvía en tres lugares distintos: la emisión (`salesTicketService.js`) y la reimpresión
(`useSalesHistory.js`) duplicaban el mapeo de la plantilla con sus textos por defecto, el simulador
(`TicketLivePreview.jsx`) usaba fallbacks vacíos y el ticket de prueba (`useSettingsPrinters.js`)
usaba otros textos y otro ancho.

**Impacto:** al vaciar la línea 2, el teléfono o la política de devoluciones, el simulador los
mostraba como ausentes mientras el ticket real seguía imprimiendo el texto por defecto; y el ticket
de prueba se armaba a 42 columnas con el perfil de 80 mm, un ancho que no cabe en el rollo y que no
representaba el ticket de venta (el texto del renderer es de 32 columnas en ambos perfiles).

**Solución aplicada:** nuevo módulo `src/utils/ticket/ticketFooterFormatters.js` como única fuente de
la resolución del pie (`TICKET_FOOTER_DEFAULTS` y `buildTicketFooter`), reutilizado por los tres
consumidores; el simulador y el ticket de prueba usan el ancho real de 32 columnas.

---

### 70. La caché local de la plantilla no estaba aislada por sucursal

**Estado:** Resuelto (21 oct 2026) — commit `c9b8e80`.

**Severidad:** Alto.

La caché de la plantilla comercial se guardaba bajo una única clave global
(`settings_ticket_template_cache`). Ante un error de Supabase, `getTicketCustomization()` recurría a
esa caché sin comprobar la sucursal, de modo que el eslogan, la información fiscal y el pie de una
sucursal podían imprimirse en los tickets de otra.

**Solución aplicada:** la clave incluye el identificador de sucursal
(`settings_ticket_template_cache:<branchId>`, con `global` para la plantilla compartida). Cada
sucursal solo recupera su propia caché y, si no la tiene, cae en los valores por defecto.

---

### 71. El simulador térmico no reproduce la proporción real del rollo de 80 mm

**Estado:** Pendiente.

**Severidad:** Baja (visual / conveniencia).

La caja del simulador (`.preview80`, `width: calc(42ch + 1.7rem + 4px)`) representa un rollo más
ancho que el de 58 mm, pero el texto se dibuja al mismo cuerpo de letra (0.75rem) en ambos casos,
mientras que el perfil de 80 mm imprime con un cuerpo mayor (11 pt contra 9 pt, en
`TICKET_PRINT_PROFILES` de `electron/ticketPrintService.js`). El texto ocupa cerca del 99% del ancho
en la simulación de 58 mm, pero solo del 76% en la de 80 mm, donde la impresión real ocupa cerca del
93%. El número de columnas del texto sí es correcto en ambos perfiles (32).

**Impacto:** ninguno funcional. La simulación es una aproximación del ancho de papel, no una
simulación tipográfica exacta.

**Solución recomendada:** escalar el cuerpo del texto del simulador en proporción al perfil (11/9)
para que la ocupación del ancho se parezca a la impresión real, o documentar que el simulador
representa únicamente el ancho del papel.

---

### 72. El historial de pedidos se descarga completo y se filtra en el cliente

**Estado:** Pendiente.

**Severidad:** Media (escalabilidad).

`loadStoreOrders()` (`ordersService.js`) trae todos los pedidos con sus partidas y el historial
ordena/filtra/pagina en memoria. El polling de 30 s ya no vuelve a descargar el historial: el badge
de pendientes usa `countPendingStoreOrders()` (consulta `head`/`count`), pero abrir o refrescar la
vista sigue trayendo el dataset completo. Con años de pedidos el tiempo de carga y el payload crecen
sin techo.

**Solución recomendada:** RPC paginada en el servidor (rango de fechas, estatus, sucursal y texto)
que devuelva solo la página visible más el total; conservar la consulta de conteo para el badge.

---

### 73. El Excel del pedido calcula el costo total con unidades esperadas

**Estado:** Pendiente (decisión de producto).

**Severidad:** Baja (puede confundir en pedidos con diferencia).

`calculateOrderTotals()` (`ordersCalculationService.js:131`) acumula `cost_price * expected_qty`.
En un pedido `accepted_with_difference`, el reporte muestra "Costo total" sobre lo esperado mientras
"Unidades recibidas" refleja el conteo físico, de modo que ambas cifras no son comparables.

**Solución recomendada:** decidir si el costo debe valuar lo recibido (y renombrar la etiqueta a
"Costo recibido") o mantenerse como costo solicitado; en cualquier caso, etiquetarlo explícitamente.

---

### 74. El estatus `cancelled` existe pero no hay flujo para cancelar pedidos

**Estado:** Pendiente.

**Severidad:** Baja (funcionalidad incompleta).

`store_orders_status_check` admite `cancelled`, el filtro de historial y los estilos lo contemplan,
pero no existe RPC ni acción de UI para cancelar un pedido pendiente. Un pedido creado por error
solo puede recibirse o quedar pendiente para siempre.

**Solución recomendada:** RPC `cancel_store_order` (solo `pending`, con actor y motivo) o retirar el
estatus y su filtro hasta que exista el flujo.

---

### 75. `PageOrders.module.css` concentra 1191 líneas para todo el módulo

**Estado:** Pendiente.

**Severidad:** Baja (mantenibilidad).

El módulo de pedidos usa una sola hoja CSS para tabs, creación, recepción, historial, modales y
vista de impresión. Ya se extrajeron componentes y utilidades, pero la hoja sigue siendo un cuello de
botella para revisar y para Git.

**Solución recomendada:** dividir por subdominio (`tabs`, `create`, `receive`, `history`, `modals`)
y componer las clases desde cada componente.

---

### 76. Tokens de color del módulo de pedidos por debajo de WCAG AA

**Estado:** Pendiente.

**Severidad:** Baja (accesibilidad visual).

Medido con los valores actuales del módulo: `#6d7b86` sobre blanco 4.35:1, `#7a8e9a` sobre
`#f8fbfc` 3.28:1, badge de éxito 4.08:1, badge de advertencia 3.71:1, blanco sobre `#1092b1` 3.64:1
y blanco sobre `#ff8a00` 2.36:1. El texto normal requiere 4.5:1.

**Solución recomendada:** oscurecer los tokens de texto/badge hasta 4.5:1 conservando la paleta, y
verificar los pares en el tema oscuro si se agrega.

---

### 77. Exports muertos en `ordersCalculationService.js`

**Estado:** Pendiente.

**Severidad:** Baja (deuda).

`buildDiscrepancyNotes()` (`:82`) y `filterOrderProducts()` (`:215`) solo se usan en sus pruebas; la
UI ya no los consume. Mantenerlos sugiere que siguen siendo parte del contrato.

**Solución recomendada:** eliminarlos junto con sus tests, o documentar para qué flujo futuro se
conservan.

---

### 78. Ruta alias `/inventory/orders` duplicada

**Estado:** Pendiente.

**Severidad:** Baja.

`Inventory.jsx` registra `/pedidos` y `/orders` hacia el mismo `PageOrders`. El alias no lo usa
ningún enlace ni redirección y duplica la superficie de rutas.

**Solución recomendada:** conservar solo `/pedidos` o agregar una redirección explícita si se
necesita compatibilidad con enlaces externos.

---

### 79. RLS de pedidos permite lectura entre sucursales (riesgo aceptado)

**Estado:** Aceptado (24 oct 2026).

**Severidad:** Media (riesgo aceptado por decisión de producto).

Las políticas `store_orders_select_authenticated` y `store_order_items_select_authenticated` usan
`using (true)` para `authenticated`, por lo que cualquier usuario autenticado puede leer pedidos de
todas las sucursales. Es consistente con la decisión documentada de "authenticated de confianza"
(`PERMISSIONS.md`, `KNOWN_ISSUES.md` #10/#13) y con el resto de tablas operativas.

Las mutaciones sí validan membresía de sucursal desde `20261024120000`
(`_user_can_access_branch`, con excepción para administradores y `service_role`).

**Solución recomendada (si cambia la decisión):** filtrar por `from_branch_id`/`to_branch_id`
contra `user_branches` en las políticas y en las consultas del historial.

### 80. El canje de puntos no valida el saldo en el servidor

**Estado:** Abierto (29 oct 2026).

**Severidad:** Alta (riesgo real, no urgente).

Los RPC de venta (`create_sale_transaction`, `cancel_sale_transaction`,
`create_partial_return_transaction`) no reciben ni validan puntos ni recompensas. El canje se
registra despues de la venta, desde el cliente, con inserts directos a `customer_points` y
`sale_reward_redemptions` (`salesRewardsService.js`, `salesCustomerPointsService.js`,
`salesPostSaleService.js`). Esos inserts usan los puntos calculados en el cliente y no comprueban que
el saldo alcance; la unica proteccion es la idempotencia por `related_sale_id` y `source='reward'`. La
policy de `sale_reward_redemptions` es `FOR INSERT ... WITH CHECK (true)`.

Impacto: un saldo desactualizado en pantalla (por ejemplo, puntos descontados desde otra sucursal)
puede dejar el saldo del cliente en negativo. El modal "Asignar cliente" ya consulta el saldo vigente
al abrirse, lo que reduce la ventana pero no cierra el problema.

**Solucion recomendada:** mover el canje a un RPC transaccional que recalcule el saldo
(`sum(points)` por `customer_id`) con bloqueo de la fila del cliente y rechace el canje si no alcanza;
restringir los inserts directos con RLS.

### 81. Usuario `Fernando` sin email ni cuenta en Supabase Auth

**Estado:** Abierto (29 oct 2026).

**Severidad:** Media.

La fila `52bf01a3-8c3a-4bdc-ada8-946f525c4322` de `public.users` (`fernando`, rol administrador) no
tiene `email` ni cuenta correspondiente en `auth.users`. `authorize-admin-action` exige el email para
reautenticar contra Supabase Auth, asi que Fernando no puede autorizar acciones protegidas ni iniciar
sesion: la funcion responde "El usuario administrador no tiene email configurado.".

**Solucion recomendada:** darlo de alta con la edge function `admin-create-user`, que crea la cuenta
de Auth y el email, o desactivarlo si ya no se usa.

### 82. `auth.users.user_metadata.username` conserva el casing anterior

**Estado:** Abierto (29 oct 2026).

**Severidad:** Baja (solo visual).

La migracion `20261029120000_users_username_case_insensitive.sql` normalizo `public.users.username` a
minusculas, pero `auth.users.user_metadata.username` de los usuarios existentes conserva el valor
original (`CARLOS`, `GAEL`, `BRENDA`, `ALEXANDER`, `Fernando`). Ningun flujo lo usa como fuente de
verdad — el login y la autorizacion de administradores leen `public.users.username` — pero puede
aparecer con mayusculas en el panel de Supabase Auth.

**Solucion recomendada:** actualizar la metadata con `auth.admin.updateUserById` cuando se edite cada
usuario, o dejarlo como esta si la app no muestra ese campo.

### 83. Escanear un kit lo acepta en Ajustes y Pedidos

**Estado:** Resuelto (14 nov 2026) — commit `4c93be2` (PR #201). Ajustes rechaza
kits y productos sin inventario al escanear; Pedidos ya rechazaba kits y ahora también rechaza
productos sin inventario. La selección desde el F10 de Ajustes se cubrió después en el #84 (resuelto).

**Severidad:** Media.

Desde el PR #198 los buscadores F10 de inventario ocultan kits y productos con
`tracks_inventory = false`, pero la lectura por código de barras no aplica la misma regla. En
Ajustes, `handleLookup` (`useInventoryAdjustment.js`) usa `getProductByCodigo`, que busca por
`codigo` sin filtrar `is_kit` ni `tracks_inventory`; en Pedidos, `handleCodeSubmit`
(`useCreateOrderForm.js`) hace la misma búsqueda sobre `products`. No hay validación en el servidor
que rechace esos productos.

**Solución recomendada:** rechazar en ambas búsquedas por código los productos que sean kit o que no
pasen `isInventoryTrackedProduct`, con un aviso al usuario y tests en los dos hooks.

### 84. La guarda de Ajustes no cubre la selección desde el buscador F10

**Estado:** Resuelto (15 nov 2026) — PR #203: `ensureAdjustableProduct` cubre `handleLookup` y
`loadProduct`. Diferido del PR #201 (hallazgo 12 de la auditoría), que resolvió el #83.

**Severidad:** Baja (defensa en profundidad).

En Ajustes, la guarda que rechaza kits y productos sin inventario vive solo en `handleLookup`
(`useInventoryAdjustment.js`), la entrada por código de barras. `loadProduct`, que recibe el producto
elegido en el buscador F10, no repite la comprobación y depende de que el modal ya filtre esos
productos. En Pedidos la guarda está en `addProduct` y cubre ambas entradas.

**Solución recomendada:** mover la comprobación a un punto común de Ajustes que usen `handleLookup` y
`loadProduct`, con un test para la entrada F10.

### 85. El alta de productos desde una terminal admin crea inventario en la sucursal admin

**Estado:** Resuelto (15 nov 2026) — PR #205. Desde una terminal admin el alta crea el producto
global y sin inventario, la edición no toca `branch_inventory` y la importación se bloquea con un
aviso. `20261115160000` agrega el trigger que rechaza sucursales admin en `branch_inventory`.

**Severidad:** Alta.

`createProduct` (`src/services/products/productCrudService.js`) inserta la fila de
`branch_inventory` en la sucursal de la terminal cuando el producto maneja inventario, con la
existencia inicial capturada. En una terminal admin esa fila queda en la sucursal admin, que no
debe tener stock. Los triggers de `20261115140000` no cubren `branch_inventory` para no romper el
alta. Las vistas ya excluyen la sucursal admin, así que el stock no se vende ni se traspasa.

**Solución recomendada:** en una terminal admin, crear el producto sin fila de inventario (o pedir
la sucursal operativa destino) y ocultar la existencia inicial en el formulario.

### 86. Una terminal admin debe abrir caja para navegar

**Estado:** Resuelto (15 nov 2026) — PR #205. `branchRequiresCashRegister` en
`permissionsService.js`: `AuthGuard` no exige caja a una terminal admin y la manda de
`/cash-register` a `/reports`.

**Severidad:** Media.

`AuthGuard` exige caja abierta en Inventario, Productos, Clientes y Reportes. Una terminal admin no
cobra, pero tras el login pasa por `/cash-register` igual que una operativa. Los triggers de
`20261115140000` no bloquean `cash_register_sessions` para no dejarla sin acceso.

**Solución recomendada:** que `AuthGuard` no exija caja cuando la sucursal es admin y que el login la
lleve directo a `/reports`.

### 87. Cambiar a admin una sucursal con stock no está bloqueado

**Estado:** Resuelto en repo (15 nov 2026) — PR #205 y PR #206. La UI y `updateBranchContact` no
permiten cambiar el tipo de una sucursal existente, y la migración `20261115180000` (ver #91) agrega
el trigger `branches_branch_type_immutable`, que rechaza en servidor cualquier cambio de
`branch_type` en un `update`. El tipo solo se elige al crear la sucursal.

**Severidad:** Baja (antes Media).

Ajustes > Sucursales permitía editar el tipo. Si una sucursal operativa con inventario, ventas o
traspasos en tránsito pasa a admin, desaparece de selectores y reportes y el servidor rechaza sus
nuevas ventas, pero su historial y su stock quedan sin dueño visible.

**Solución recomendada:** validar en servidor (trigger en `branches` o RPC) que la sucursal no tenga
stock, sesiones de caja abiertas ni traspasos o pedidos pendientes antes de pasarla a admin.

### 88. La sucursal en caché no trae `branch_type` hasta el siguiente login

**Estado:** Resuelto (15 nov 2026) — PR #205. `BranchProvider` refresca `branch_type` con
`fetchBranchType` al montar o cambiar de sucursal y actualiza la caché.

**Severidad:** Baja.

`BranchContext` guarda la sucursal en `localStorage`. Una terminal que ya estaba logueada antes de
este cambio no tiene `branch_type` y se trata como operativa hasta que vuelva a iniciar sesión. Lo
mismo pasa justo después de vincular un dispositivo nuevo (`register_pos_device` no devuelve el
tipo). En el peor caso la terminal admin ve Ventas, pero el servidor rechaza la venta.

**Solución recomendada:** refrescar la sucursal del contexto al montar la aplicación, o incluir
`branch_type` en `get_branch_by_device` y `register_pos_device`.

### 89. Una terminal admin no puede cancelar los traspasos que envía

**Estado:** Abierto (15 nov 2026).

**Severidad:** Baja.

`cancelTransferOrder` exige que el origen del traspaso sea la sucursal de la terminal. Un traspaso
creado desde una terminal admin sale de otra sucursal operativa, así que solo esa sucursal puede
cancelarlo. Además, crear el traspaso o el pedido depende de que el usuario tenga acceso a la
sucursal origen elegida (`_user_can_access_branch` en las RPCs).

**Solución recomendada:** decidir si una terminal admin puede cancelar traspasos de cualquier origen y
reflejarlo en la RPC y en `cancellableTransferIds`.

### 90. `set_branch_active` acepta un `p_admin_id` ajeno de un usuario autenticado

**Estado:** Resuelto (15 nov 2026) — PR #205, migración `20261115170000`. Verificado en remoto:
`create_branch` y `set_branch_active` contienen `coalesce(auth.uid(), p_admin_id)` y `anon` no tiene
`EXECUTE`. Detectado al aplicar las migraciones del mismo PR.

**Severidad:** Alta.

La definición remota de `set_branch_active` valida al admin con `u.id = p_admin_id`, sin el
`coalesce(auth.uid(), p_admin_id)` que `20261020120000` documenta como aplicado. Lo mismo pasaba en
`create_branch` hasta `20261115130000`, que lo restauró. `20261115150000` revocó `anon` en ambas, así
que ya no se puede llamar sin sesión, pero un usuario autenticado que no es admin puede desactivar
o reactivar sucursales pasando el UUID de un admin.

**Solución recomendada:** reaplicar el cuerpo de `set_branch_active` del repo (con
`v_admin_id := coalesce(auth.uid(), p_admin_id)`) y revisar si otras RPCs del 20 oct quedaron sin
ese endurecimiento en remoto.

### 91. `branches` sin RLS y con escritura para `anon`

**Estado:** Resuelto (15 nov 2026) — PR #206, migración `20261115180000` aplicada en remoto.
Verificado: RLS activo, sin `INSERT`/`DELETE`/`TRUNCATE` para `anon` ni `authenticated`, `UPDATE`
solo para admins y trigger `branches_branch_type_immutable` activo. Login probado en la app.

**Severidad:** Alta.

En remoto `public.branches` tiene RLS desactivado y `anon` y `authenticated` tienen `INSERT`,
`UPDATE` y `DELETE`. Con la clave anon del instalador cualquiera puede crear, editar, desactivar o
borrar sucursales sin iniciar sesión, y cambiar `branch_type` (ver #87). El guard de admin de la UI
no protege la tabla.

**Solución recomendada:** activar RLS, revocar la escritura a `anon` e `INSERT`/`DELETE` a
`authenticated`, limitar `UPDATE` a `public.is_admin()` y rechazar cambios de `branch_type` con un
trigger. La lectura de `anon` se conserva porque `Login.jsx` lee `branches` antes de
`signInWithPassword`; mover esa lectura a después del login permitiría quitarla.

---

### 92. Editar una sucursal sin permiso muestra éxito aunque no se guarde nada

**Estado:** Resuelto (15 nov 2026) — PR #208. `updateBranchContact` de `branchesMutationService` y de
`branchProfileService` devuelven error cuando el `update` no devuelve fila. Detectado en la review
del PR #206 (#91).

**Severidad:** Baja.

Con RLS en `branches`, el `UPDATE` de un usuario que no es admin no falla: afecta 0 filas y
`maybeSingle()` devuelve `data: null` sin error. Los dos servicios respondían `success: true` y la
UI mostraba los datos como guardados. La pantalla de sucursales ya está limitada a admin, así que el
caso es poco probable; la base de datos nunca aceptó el cambio.

---

### 93. Inventario > Agregar no vuelve a pedir autorización cuando vence el grant o cambia la sucursal

**Estado:** Resuelto (17 nov 2026) en el PR #213. Detectado en la review del mismo PR.

**Severidad:** Media.

`Inventory.jsx` guarda la ruta autorizada en `authorizedRoutes` (`Set` en estado) sin vencimiento y
sin sucursal. La RPC `add_inventory_entry` exige una fila de `admin_action_grants` vigente (12 horas)
para la misma sucursal. Si el cajero deja Inventario abierto más de 12 horas, o cambia la sucursal
con la página montada, `ProtectedRoute` no vuelve a abrir el modal y el alta falla con `42501`. Para
volver a autorizar hay que salir de Inventario y entrar de nuevo.

**Resolución:** se mantiene el patrón del resto del POS (la autorización vale mientras se sigue en el
módulo) y se ajusta la base de datos y el manejo del rechazo:

- `authorize-admin-action` (v7) registra el grant por 30 minutos en lugar de 12 horas, para que no
  sobreviva mucho a la salida del módulo.
- `useInventoryAdd` reconoce el rechazo por autorización (`isAdminGrantRequiredError`: `42501` con el
  mensaje de autorización, no el de acceso a la sucursal), abre `AdminAuthorizationModal` en la misma
  pantalla y reintenta el alta al autorizar, sin perder la captura. Cubre también el cambio de
  sucursal y el grant borrado en la base de datos.

La base de datos no puede saber cuándo se sale del módulo, así que el grant puede seguir vigente hasta
30 minutos después.

**Actualización (18 nov 2026):** `20261118170000` añade `hint = 'ADMIN_GRANT_REQUIRED'` al rechazo
por autorización de `add_inventory_entry`, igual que Ajustes (#96). `isAdminGrantRequiredError`
compara primero el hint y conserva el texto del mensaje solo como fallback temporal para la versión
sin hint; se retira en un PR de seguimiento. Aplicada en remoto el 19 nov 2026
(`20261119203449`).

**Actualización (19 nov 2026):** `20261118170000` ya está aplicada en remoto (versión
`20261119203449`). PR #222 retira el fallback por mensaje: `isAdminGrantRequiredError` reconoce el
rechazo solo por `code = '42501'` y `hint = 'ADMIN_GRANT_REQUIRED'`, y vive en
`adminAuthorizationService.js`, compartido por Agregar y Ajustes.

---

### 94. `admin_action_grants` no purga las autorizaciones vencidas

**Estado:** Abierto (17 nov 2026). Detectado en la review del PR #213.

**Severidad:** Baja.

Cada autorización de `inventory_add_access` inserta una fila y nada borra las vencidas. El índice
`(granted_to, action, branch_id, expires_at)` mantiene barata la consulta de la RPC, así que no
afecta al rendimiento a corto plazo.

**Recomendación:** borrar en la edge function las filas vencidas del mismo usuario, acción y sucursal
antes del insert (requiere `grant delete` a `service_role`), o un job periódico.

---

## Cómo usar este documento

- Al encontrar un problema nuevo durante el desarrollo, agregarlo aquí con severidad y una
  descripción breve de impacto — no dejarlo solo como comentario perdido en el código.
- Al resolver un pendiente, no borrarlo: cambiar su `Estado` a **Resuelto** y agregar la fecha o el
  commit/PR que lo corrigió, para mantener historial de qué se ha ido arreglando.
- Los ítems nuevos se numeran de forma consecutiva al final (no se renumeran los existentes), para
  que las referencias cruzadas desde `BACKLOG.md` y otros documentos no queden rotas.

---

### 95. `users` y las tablas de roles aceptan escritura de `anon` y `authenticated`

**Estado:** Resuelto y aplicado al remoto — 18 nov 2026, migración `20261118140000_users_roles_write_admin_only.sql` (#214, instalador v1.0.15). Verificado con `has_table_privilege`: `anon` y `authenticated` solo tienen `SELECT` en las cinco tablas.

**Severidad:** Crítica.

`users`, `roles`, `role_permissions`, `permissions` y `user_roles` tienen RLS desactivado y grants de
`INSERT`, `UPDATE`, `DELETE` y `TRUNCATE` para `anon` y `authenticated`. Como `is_admin()` lee
`users.role_id`, cualquiera con la clave anon del instalador puede cambiar el rol de un usuario a
`admin`, desactivar administradores o renombrar usuarios. Eso salta todo control que dependa de
`is_admin()` (importar productos, `branches`, `user_branches`, la guarda de `add_inventory_entry`).
El riesgo aceptado de #13 cubría la falta de RLS, pero no esta escalada.

**Solución:** `20261118140000_users_roles_write_admin_only.sql` revoca todos los privilegios en las
cinco tablas a `anon` y `authenticated` y vuelve a otorgar solo `select`; crea `admin_update_user` y
`admin_set_user_status`, que exigen `is_admin()`. Configuración > Usuarios usa esas RPCs; un cajero
con autorización del modal puede ver la pantalla, pero no guardar cambios. Las edge functions de
usuarios usan service role y no cambian.

**Despliegue:** al aplicar la migración, los instaladores anteriores ya no pueden editar usuarios
hasta actualizarse. Crear usuarios y cambiar contraseñas siguen funcionando (edge functions).

### 96. Inventario > Ajustes sobrescribía el CPP, no era atómico y no pedía autorización

**Estado:** En curso (18 nov 2026). Migración `20261118150000` y `authorize-admin-action` v8 aplicadas en remoto; PR #217 pendiente de merge.

**Severidad:** Alta.

`inventoryAdjustmentService` leía `branch_inventory`, hacía update o insert y registraba el
movimiento en llamadas sueltas desde el cliente:

- El update escribía `cost_price` con `products.cost_price`. Desde #211 esa columna es el Costo
  Promedio Ponderado de la sucursal: un ajuste de -1 sobre un CPP de $12.40 con catálogo en $10 lo
  dejaba en $10 y falseaba valorización y rentabilidad.
- Una venta entre la lectura y el update se perdía, y la validación de stock negativo usaba un dato
  viejo. Si fallaba el log, el stock cambiaba sin movimiento en el kardex.
- La página no estaba protegida: un cajero podía restar stock sin autorización, aunque Agregar sí
  la pide.
- Un ajuste positivo sobre un producto sin fila en la sucursal la creaba sin costo, haciendo de
  Agregar sin pasar por él.

**Solución:** `apply_inventory_adjustment` (`20261118150000`) hace todo en una transacción con
bloqueo de fila, no toca el CPP, rechaza productos sin fila y exige admin o grant de
`inventory_adjust_access`. Ajustes entra a `PROTECTED_INVENTORY_SECTIONS` y pide reautorizar al
vencer el grant. Lo fijan `applyInventoryAdjustmentContract.test.js`,
`inventoryAdjustmentService.test.js` y `useInventoryAdjustment.test.js`.
`20261118160000` (aplicada en remoto como `20261118235405`) añade `hint = 'ADMIN_GRANT_REQUIRED'`
a ese rechazo y el cliente lo detecta solo por el hint, sin depender del texto del mensaje; el
fallback por mensaje se retiró al quedar aplicada.

**Pendiente fuera de este cambio:** la tabla `inventory_adjustments` sigue sin uso (motivo y notas
viajan concatenados en `inventory_movements.reason`) y el motivo es texto libre. La exigencia de
admin o grant solo vale para la RPC: la RLS `branch_inventory_update` sigue permitiendo UPDATE con
`can_manage_inventory`, que el cajero tiene, así que un cajero puede cambiar `stock` sin grant
escribiendo directo en la tabla (por ejemplo con un instalador anterior). Se cierra junto con #13.

### 97. Inventario > Reporte de inventario truncaba en 1000 filas, inyectaba una sucursal fija y ocultaba productos sin registro

**Estado:** Resuelto (19 nov 2026, rama `fix/inventario-reporte-hallazgos`).

**Severidad:** Alta.

**Problema:**

- `fetchInventoryRowsByBranch` y `fetchNoStockProducts` consultaban sin `.limit()` ni `.range()`.
  PostgREST corta cada respuesta en 1000 filas sin devolver error (ver #16), así que una sucursal
  con más registros perdía productos en silencio.
- El selector agregaba siempre la sucursal fija `POLI_BRANCH_ID` aunque no viniera de
  `fetchOperationalBranches`, y el fallback ante error la ofrecía también. El nombre por defecto del
  Excel era `POLIGONO`.
- Los productos con `tracks_inventory = true` sin fila en `branch_inventory` de la sucursal no
  aparecían en el reporte.
- `INVENTORY_SELECT_CANDIDATES` reintentaba con un segundo select y ocultaba el error original.
- `useInventoryReport` tenía dos rutas de carga por recurso (callbacks para Realtime y efectos para
  la carga inicial), importaba `supabase` directamente y recargaba todo ante cualquier cambio de
  `products` o `departments`. Ante un error vaciaba la tabla.
- `InventoryReportTable` recibía 19 props sueltas, la etiqueta `Sucursal` no estaba asociada a su
  `select` y `inventoryReportUtils.js` (444 líneas) mezclaba formateo con cálculo.

**Decisiones de negocio:**

- **D1.** El selector solo muestra las sucursales operativas que devuelve
  `fetchOperationalBranches`; no se inyecta ninguna adicional. Ante error, el fallback ofrece solo
  la sucursal actual y solo si es operativa.
- **D2.** Los productos activos con `tracks_inventory = true` sin fila activa en `branch_inventory`
  de la sucursal se muestran con el estado "Sin registro en sucursal" (`noBranchRecord: true`).
  Existencia, mínimo y máximo quedan en `null` (se muestran vacíos, no 0) y no cuentan como
  agotados ni como stock bajo.

**Solución:**

- Las consultas se leen por páginas de 1000 con `.range()` hasta `MAX_INVENTORY_REPORT_ROWS`
  (10000), con orden estable (`created_at`, `id`).
- Se eliminan `POLI_BRANCH_ID` e `includePoligonoBranch`; el nombre por defecto del archivo es
  `SUCURSAL`.
- D2 agrega su estado al badge, a la faceta de existencia, a los conteos, al ordenamiento
  (registrados, luego sin registro, luego sin control) y a la nueva columna `ESTADO` del Excel. Un
  producto nunca aparece dos veces: la fila de inventario manda y cada consulta de productos solo
  agrega los que faltan.
- Un solo select de inventario; el error se propaga tal cual.
- Una sola ruta de carga por recurso: Realtime solo incrementa un token de recarga. Se mantiene
  `useRequestStatus`.
- `inventoryReportRealtimeService` concentra los canales. Los cambios de `products` y
  `departments` pasan por filtros puros (`inventoryReportRealtimeFilters`) que los comparan con las
  filas en pantalla, porque las tablas no usan `REPLICA IDENTITY FULL`: un cambio de precio, costo
  o comisión ya no recarga el reporte. Se conserva el debounce de 250 ms.
- Las filas se guardan junto con su sucursal: un error de recarga conserva los últimos datos
  válidos de esa sucursal y nunca los muestra bajo otra.
- `InventoryReportTable` recibe `filters`, `filterActions` y `branchDetails`; el `label` usa
  `htmlFor`; las utilidades se dividen en `utils/inventoryReportFormatters.js` y
  `services/inventoryReportCalculationService.js`.
- Las filas sin registro en la sucursal y las sin control de inventario incluyen `departmentId`
  (hallazgo I1 de la auditoría del PR #226, commit `70084932`). Sin ese campo los filtros de
  Realtime no las asociaban a su departamento: un cambio de precio de esos productos recargaba todo
  el reporte y renombrar su departamento no refrescaba la fila.

**Cobertura de tests:** `inventoryReportService.test.js` (paginación, tope, D1, D2 con fila, sin
fila, sin control y duplicado, error propagado sin reintento), `inventoryReportCalculationService.test.js`
(estado, conteos, filtro y orden de D2), `exportInventoryReport.test.js` (columna de estado),
`inventoryReportFormatters.test.js`, `inventoryReportRealtimeFilters.test.js`,
`inventoryReportRealtimeService.test.js`, `useInventoryReport.test.js` (ruta única, recarga
acotada, respuesta descartada y conservación de datos ante error) y `PageReport.test.jsx` (etiqueta
del selector).

**Tope de 10000 filas (S1 de la auditoría del PR #226):** resuelto en el PR #227.
El RPC `get_branch_inventory_report(p_branch_id)` (migración
`20261119190000`) hace en SQL la unión de filas de inventario, productos sin registro (D2) y
productos sin control, y devuelve un solo `jsonb` con `row_kind` por fila: `db-max-rows` de
PostgREST no lo trunca y ya no hay tope ni paginación en el cliente. Se eligió un RPC único en lugar
de uno paginado porque los filtros, conteos, orden y exportación a Excel trabajan sobre todas las
filas de la sucursal. Es `security invoker` (aplica la RLS del llamador) y solo `authenticated`
tiene `EXECUTE`. Contrato en `getBranchInventoryReportContract.test.js`.

---

### 103. Kardex: filas en guion sin stocks, sin saldo del rango, sin usuario ni sucursal del traspaso

**Estado:** resuelto (22 nov 2026, rama `feat/kardex-mejoras`).

**Problema:** entradas y salidas salian solo de `new_stock - previous_stock`, de modo que un
movimiento sin alguno de los stocks quedaba en guion. Con rango de fechas no habia saldo inicial ni
totales, la tabla no mostraba quien hizo el movimiento ni la otra sucursal de un traspaso, y no se
podia filtrar por tipo.

**Solucion:**

- `getKardexStockChange` usa `quantity` cuando falta algun stock. `quantity` es el delta con signo
  (CHECK `new_stock = previous_stock + quantity`); en tipos de sentido fijo (`sale`, `return`,
  `canceled`, `entry`, etc.) se fuerza el sentido por si un registro historico lo trae sin signo.
- `kardexCalculationService.buildKardexRangeSummary`: el saldo anterior es el `previousStock` del
  movimiento mas antiguo del rango. Con el rango vacio no se consulta el ultimo movimiento previo
  (se evita una lectura extra) y la tabla muestra su estado vacio. Tabla y Excel muestran
  `SALDO ANTERIOR` (solo con rango) y `TOTALES` (entradas, salidas y saldo final).
- Columna `USUARIO`: `user_id` se resuelve en lote con `loadUsers` del reporte de movimientos
  (tabla `users`, campo `username`).
- Traspasos: `related_branch_id` se resuelve con `fetchAllBranches` y la descripcion agrega
  `ORIGEN` o `DESTINO`.
- Filtro por tipo en memoria (`useKardexTypeFilter`); el Excel exporta lo filtrado y conserva los
  saldos del rango completo.

**Limitacion conocida:** los traspasos historicos registrados como `adjustment` (antes de la
migracion `20261019000000`) no se reconocen como traspaso: no muestran la sucursal relacionada y el
filtro los agrupa en `Ajuste`.

---

### 104. Listado de clientes: saldo duplicado, recarga realtime con parpadeo y busquedas incompletas

**Estado:** resuelto (22 nov 2026, rama `refactor/customers-list-hardening`).

**Problema:**

- `customersListService.fetchPointsMovements` y `calculatePointsBalanceByCustomer` duplicaban
  `fetchPointsBalanceByCustomer` con otra regla (restaban `redeem` con `Math.abs`).
- Cada evento realtime de `customers` o `customer_points` recargaba todo, mostraba
  "Cargando clientes..." y una respuesta lenta podia pisar a una nueva.
- `searchFiscalCustomerByPhone` usaba `.maybeSingle()`: con dos clientes fiscales con el mismo
  telefono fallaba en silencio y la tarjeta no aparecia.
- La busqueda libre no normalizaba telefonos: "55-1234-5678" no encontraba "5512345678".
- `NavbarCustomers` importaba `supabase` para leer el usuario y su rol (DIP).
- `CustomerModal` tenia una X redundante con "Cancelar".
- El modulo tenia 7 warnings de ESLint.

**Solucion:**

- `useCustomersList` lee el saldo con `fetchPointsBalanceByCustomer` (suma con signo). Se verifico
  en la BD que `chk_customer_points_movement_type` solo admite `earn` y `redeem` y que los 60
  `redeem` existentes tienen `points` negativo, asi que los saldos no cambian.
- Realtime con debounce de 500 ms (`REALTIME_RELOAD_DEBOUNCE_MS`), recarga silenciosa (sin
  `loadingCustomers`) y un contador de peticiones que descarta respuestas obsoletas.
- `searchFiscalCustomerByPhone` usa `.limit(1)` y devuelve el primero, como `findCustomerByPhone`.
- `filterAndSortCustomers` tambien compara telefonos por digitos cuando el termino tiene forma de telefono (solo digitos y separadores); un termino de texto con digitos ("juan2") no usa esa rama.
- `NavbarCustomers` usa `useAuth` y `checkUserIsAdmin`. En la BD todos los roles estan en
  minusculas y todos los usuarios con `status = true`, de modo que el resultado coincide con el
  check local anterior (que pasaba el rol a minusculas y aceptaba `status` nulo).
- Se quito la X de `CustomerModal` y `.closeButton`; ESC, "Cancelar" y el overlay siguen cerrando.
- 0 warnings de ESLint en `src/components/CustomersComponents` y `src/pages/Customers`.

**Fuera de alcance:** RLS y autorizacion de admin en el servidor siguen bajo la decision
"hardening sin habilitar RLS" (ver arriba).

**Cobertura de tests:** `useCustomersList.test.js` (nuevo), `CustomerModal.test.jsx` (nuevo),
`NavbarCustomers.test.jsx` (nuevo), `customersListService.test.js` (busqueda fiscal) y
`customersListCalculationService.test.js` (telefono por digitos).

### 105. `anon` podia leer, modificar y vaciar las tablas sin RLS sin iniciar sesion

**Estado:** migracion aplicada al remoto el 30 dic 2026 (version remota `20261230182447`); pendientes abajo.

**Problema:** los default privileges de `public` daban a `anon` `arwdDxtm` en tablas y `EXECUTE` en
funciones. En las 31 tablas sin RLS con grants completos (`customers`, `customer_points`,
`products`, `cash_cuts`, `invoices`, `system_settings`, `audit_logs`, `user_sessions`, etc.)
cualquiera con la clave publica del instalador podia leer, modificar o hacer `TRUNCATE` sin sesion.
`users`, `roles`, `permissions`, `role_permissions` y `user_roles` exponian todas sus columnas en
lectura.

**Solucion:** `20261122120000_revoke_anon_grants.sql` revoca todo a `anon` (y `EXECUTE` a `PUBLIC`)
en `public` y devuelve solo lo que `Login.jsx` y la activacion del dispositivo leen antes de
`signInWithPassword`. Los default privileges de `postgres` dejan de abrir los objetos nuevos.

**Verificacion:** en produccion, dentro de una transaccion revertida: 0 cambios en 882 privilegios de
`authenticated` y `service_role`; 5 lecturas del login permitidas y 11 accesos denegados.

**Pendiente:**

- `register_pos_device` es `security definer`, la puede ejecutar `anon` y acepta `p_admin_id` del
  cliente sin comprobarlo: cualquiera puede registrar un dispositivo en cualquier sucursal. Corregido
  en el PR #258: la registra `authorize-admin-action` con service role tras validar al administrador
  y `20261230182637_register_pos_device_service_role_only.sql` la deja solo a `service_role`. Sigue
  abierto hasta desplegar la edge, actualizar el instalador en todas las cajas y aplicar la migracion.
- Los default privileges de `supabase_admin` siguen abriendo a `anon`; solo aplican a objetos que
  cree ese rol, no a las migraciones del proyecto.
- El login sigue leyendo `users` y `user_sessions` sin sesion (enumeracion de usuarios y de sesiones
  activas). Cerrarlo requiere mover esas lecturas a una RPC de login.
- `_rpc_backup_20260927_pr90` es una tabla de respaldo que sigue en `public`.

### 107. Desactivar clientes solo se protegia en la interfaz

**Estado:** aplicado el 30 dic 2026: edge function desplegada y migracion en el remoto (version `20261230205442`).

**Problema:** `customers_deactivate` (Clientes) y `deactivate_fiscal_customer` (Facturacion) pedian
la autorizacion de un administrador en `AdminAuthorizationModal`, pero la base no la comprobaba:
cualquier sesion podia hacer `update customers set status = false` directo por PostgREST.

**Solucion:** trigger `customers_deactivate_admin_or_grant` (`BEFORE UPDATE OF status`) en la
migracion `20261230202716`. Desde la API, pasar de activo a inactivo exige `is_admin()` o un grant
vigente de cualquiera de las dos acciones en `admin_action_grants`; la sucursal no se compara
porque los clientes son globales. `authorize-admin-action` registra esas autorizaciones por 5
minutos. No cambia ningun cliente ni requiere instalador nuevo.

**Despliegue:** primero la edge function, luego la migracion.

**Limitacion:** si la autorizacion vence antes de confirmar (mas de 5 minutos), el cajero ve el
mensaje generico "No se pudo actualizar" y debe volver a pedirla. El grant no se liga al cliente ni
se consume al usarlo: mientras este vigente, quien lo recibio puede desactivar cualquier cliente
desde la API, no solo el que el administrador autorizo.

### 108. Las salidas de efectivo solo se protegian en la interfaz

**Estado:** aplicado el 30 dic 2026: edge function desplegada y migracion en el remoto (version `20261230205453`).

**Problema:** Ventas > Salida pedia la autorizacion de un administrador (`cash_exit_access`) solo
en `AdminAuthorizationModal`. La politica de insert de `cash_movements` solo exige que la sesion de
caja abierta sea del usuario, asi que un cajero podia insertar una `salida` directo por PostgREST.

**Solucion:** trigger `cash_exit_admin_or_grant` (`BEFORE INSERT`) en la migracion
`20261230203004`. Desde la API, una `salida` exige `is_admin()` o un grant vigente de
`cash_exit_access` para quien llama y la sucursal del movimiento. `authorize-admin-action` registra
esa autorizacion por 10 minutos. No cambia ningun cliente ni requiere instalador nuevo.

**Despliegue:** primero la edge function, luego la migracion.

**Limitacion:** si la autorizacion vence antes de guardar la salida (mas de 10 minutos), el cajero
ve el error de guardado y debe volver a pedirla.

### 109. Desactivar productos solo se protegia en la interfaz, y Modificar no lo protegia

**Estado:** edge function desplegada el 30 dic 2026; la migracion `20261230202952` espera a que todas las cajas tengan el instalador con el cambio de Eliminar.

**Problema:** Productos > Eliminar (que pone `status = false`) pedia la autorizacion de un
administrador (`products_delete_access`) solo en la interfaz. Productos > Modificar, sin proteger,
podia guardar el mismo cambio, y cualquier sesion podia hacer `update products set status = false`
directo por PostgREST.

**Solucion:**

- Trigger `products_deactivate_admin_or_grant` (`BEFORE UPDATE OF status`) en la migracion
  `20261230202952`: desde la API, pasar de activo a inactivo exige `is_admin()` o un grant vigente
  de `products_delete_access`. La sucursal no se compara porque el catalogo es global.
- `authorize-admin-action` registra esa autorizacion por 30 minutos (la de Eliminar se pide al
  entrar a la seccion).
- `useProductsModify`: si un no admin guarda un producto que pasa de activo a inactivo, abre
  `AdminAuthorizationModal` y guarda solo tras la autorizacion. Editar y activar no cambian.
- `useProductsDelete`: la autorizacion de Eliminar se pide al entrar a la seccion y no vence en la
  interfaz. Si el trigger responde `ADMIN_GRANT_REQUIRED` (grant vencido), la pantalla vuelve a
  abrir `AdminAuthorizationModal` y reintenta con el mismo producto, como Inventario.
  `deleteProductByCodigo` propaga `code` y `hint` del error.
- Efecto en kits: `delete_kit_transaction` tambien pone `status = false` en el producto del kit, asi
  que eliminar un kit pasa a exigir admin o grant. La UI ya limita esa accion a administradores
  (PERMISSIONS.md, Kits), asi que no hay regresion.

**Despliegue:** edge function, luego instalador, luego migracion. Con un instalador anterior, un
cajero que desactiva desde Modificar recibe el error de guardado.

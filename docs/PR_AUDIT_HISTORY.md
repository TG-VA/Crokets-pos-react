# PR_AUDIT_HISTORY.md — Bitácora Histórica de Auditorías de PRs

Registro cronológico de informes de auditoría de Pull Requests aprobados en Crokets POS,
verificados conforme a la guía de [PR_REVIEW.md](file:///Users/tristanvenegas/Documents/Crokets-pos-react/PR_REVIEW.md).

---

## Informe de Auditoría — RAMA `perf/report-optimization` (10 de septiembre de 2026)

**Alcance:** migración de los reportes de Comisiones, Inventario, Caja y Rentabilidad de fetching
cliente→RPC con agregación server-side + eliminación del truncamiento de `MAX_SALES`.
Commits revisados: `1ef4acc`, `612b68a`, `96a622d`, `30328a1`, `8123f72` (estado de canceladas),
`7f8782f` (docs #18-25) y migraciones `20260910120500`/`20260910120600` (correcciones). Base:
`b0c1d621`.

### Veredicto por sección

**§0 Bloqueantes de revisión previa — RESUELTO (con evidencia):**

- Comisiones: se revirtió el doble-fetch completo y se movió todo a un único RPC
  (`get_commissions_report_data`, `commissionsReportService.js:63-73` → `supabase.rpc(...).limit(100000)`).
- Caja: movimientos con `.limit(100000)` (`cashReportService.js`); inventario: export habilitado con
  dataset completo.
- `MAX_SALES = 600` eliminado; la única cota es `.limit(100000)` por query/RPC y `CHUNK_SIZE = 100`
  por chunk de `sale_details` en rentabilidad.

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- SRP: RPCs de datos de reporting (SQL) + servicios delgados que solo mapean y encadenan
  `.limit(100000)` + hooks de estado sin lógica de persistencia (DIP respetado: los componentes no
  importan `supabase`). Evidencia: `commissionsReportService.js`, `cashReportService.js`,
  `inventoryReportService.js`, `profitabilityReportService.js` y rama 6 (Escala) — la RPC elimina
  el N+1 de `sales`+`sale_details` en chunks (`20260910120200.sql`).
- OCP/ISP/KISS: sin bloques JSX duplicados; las agregaciones se mueven al servidor en un solo place.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO con 1 hallazgo resuelto y 2 riesgos verificados con datos reales (sin cambio de código):**

- Hallazgo resuelto (F1): filtro de ventas canceladas `!= 'canceled'` no matcheaba el enum canónico
  `'cancelled'`/`'cancelada'` → pagaba comisión por tickets cancelados. Corregido en
  `20260910120500_fix_commissions_status_filter.sql` (`NOT IN ('cancelled','cancelada')`). Ver
  `KNOWN_ISSUES.md` #18.
- Riesgos verificados con datos reales (17 sep 2026, rama `fix/security-hardening`): la RPC y el
  client ya coinciden en la base neta (`unit_price*qty = total_price` en las 239 filas de
  `sale_details`) y los bordes de precedencia `value/percent`, `has_commission` y tipo `percentage`
  no ocurren en los 44 productos (YAGNI, sin migración) — ver `KNOWN_ISSUES.md` #19 y #20.
- `ticket_number`: el RPC devuelve `upper(substring(id::text,1,8))`, idéntico a
  `id.substring(0,8).toUpperCase()` del app — consistente.
- Caso límite de la fuente de verdad (multi-sucursal en inventario): los costos se agregan por
  sucursal y el RPC devuelve la fila de cada sucursal; el consolidado lo deriva el service — sin
  dependencia de orden de filas para el valor unitario de una sucursal concreta.

**§3 Estado y Contexto Global — SIN CAMBIO:** los reportes no mutan contextos compartidos; la
paginación visual sigue sobre `usePagination` (client-side).

**§4 Estilos y UI — SIN CAMBIO de JSX/CSS en el diff.** Nota: `rule_label` cambió de formato vs
legacy (`percent: 10%` vs `10.00%`) — QA visual pendiente, ver `KNOWN_ISSUES.md` #24.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):**

- Emojis: búsqueda de rango Unicode sobre el diff sin resultados.
- `console.log`/`console.warn`: sin resultados en archivos nuevos/modificados; `console.error` en
  `catch` preservados sin emojis.

**§6 Documentación — CUMPLIDO:** este informe (incl. micro-pase de seguridad) + `KNOWN_ISSUES.md`
(#18-26), `BACKLOG.md` y `SCHEMA.md` (valores de `sales.status`) actualizados.

**§7 Calidad/testing — CUMPLIDO:** suite `npx vitest run` pasa 119/119 (118 previos + contrato de
filtro de estados); `npx vite build` OK (warning de chunk preexistente).

### Micro-pase de seguridad (skill security-best-practices, 10 sep 2026)

Escaneo del alcance del PR contra las referencias React/JS de la skill (audit order: secrets,
network layer, sinks, authz). Alcance: migraciones SQL (RPCs) + services JS + tests. Sin cambios de
JSX/UI en el diff (sin superficie DOM/redirect/postMessage nueva).

- **SEC-GRANT-001 — Medio → CORREGIDO.** Los RPCs de reportes concedían `EXECUTE` a `anon`
  (`20260910120100:93`, `20260910120200:122`, `20260910120300:127`, `20260910120400:123`,
  `20260910120500:125`). Con funciones invoker y RLS `USING(true)` en varias tablas de datos
  (`KNOWN_ISSUES.md` #13), un llamador sin sesión podía invocar reportes de caja/comisiones/
  inventario con la anon key pública. Fix: `20260910120600_restrict_report_rpc_grants.sql` revoca
  `EXECUTE ... FROM anon` (se conserva `authenticated`; la app solo llama con sesión vía
  `AuthContext`, `src/App.jsx:22`). Follow-up: el patrón base `20260909123000` comparte el mismo
  grant `anon` — ver `KNOWN_ISSUES.md` #26.
- **SEC-RPC-002 — PASS (SQL injection):** parámetros tipados `p_*` (`uuid`, `timestamptz`, `integer`),
  `LIMIT/OFFSET` numéricos calculados con `COALESCE`, sin concatenación de strings — no hay SQL
  dinámico.
- **SEC-NET-003 — PASS:** los services usan el `supabaseClient` fijo (`src/lib/supabaseClient.js:3-6`,
  URL + anon key vía `VITE_*`); sin destinos controlados por el usuario ni requests con credenciales
  hacia orígenes externos.
- **SEC-SECRETS-004 — PASS:** grep del diff sin secretos/credenciales (única coincidencia:
  `client_sale_token`, columna de idempotencia).
- **SEC-DEFINER-005 — PASS:** todos los RPCs son `LANGUAGE sql` invoker (sin `SECURITY DEFINER`), por
  lo que las políticas RLS siguen aplicando al llamador.

---

## Informe de Auditoría — RAMA `refactor/ticket-builder` (16 de septiembre de 2026)

**Alcance:** descomposición de `src/utils/ticketBuilder.js` (1501 líneas) en `src/utils/ticket/`
(8 módulos puros + orquestador) con salida byte-idéntica y golden tests. Commits revisados:
`e47468b` (golden), `d81feb3`, `a6dd10d`, `519d30c` (extracciones), `fefdcc5` (ramas de
cancelación/puntos), `a69f142` (docs previas), `6322c9b` (DRY `getReturnPointsFromReturn`),
`91c7087` (rename `ticketLayoutFormatters`) y el commit de esta sección de auditoría. Base:
`origin/main`.

### Veredicto por sección

**§0 Bloqueantes de revisión previa — N/A:** esta rama no responde a bloqueantes previos.

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- SRP/DIP: `src/utils/ticket/*.js` no importa `supabase` ni `sqlite3` (DIP); 8 módulos puros +
  orquestador (`src/utils/ticket/ticketBuilder.js:1-127`). Fuera del paquete solo se consume el
  export nombrado `buildTicketText`.
- OCP/ISP/KISS: los builders reciben únicamente lo que consumen; sin barrel/index ni config futura.
- Límite de líneas: `ticketSections.js` (640) y `ticketRewardService.js` (430) superan el umbral de
  300-400 de esta guía, pero son módulos puros sin UI/DB/estado (no "god components") y
  `CODE_STANDARDS.md` (KISS) desaconseja fragmentarlos; se dejan documentados. Origen: 1501 líneas
  → máximo actual 640.
- Pruebas en desarrollo: la impresión física del ticket **no** se probó manualmente; la
  equivalencia se garantiza con golden tests byte-idénticos. **QA manual pendiente.**

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:**

- Equivalencia verificada contra `origin/main`: 53/54 helpers token-idénticos y
  `getPartialReturnPointsFromReturns` refactorizado a delegar en `getReturnPointsFromReturn`
  (cadena de alias idéntica, ver re-auditoría al final); secuencia de
  `lines.push` de `buildTicketText` 104 = 104 idéntica (cubre ramas no asertadas); setup del
  orquestador y orden de composición idénticos; `buildTicketText` difiere solo por la descomposición
  esperada. Golden creado en el commit 1 (antes de extraer) → autoritativo.

**§3 Estado y Contexto Global — SIN CAMBIO:** no se mutan contextos compartidos.

**§4 Estilos y UI — SIN CAMBIO:** el diff no toca JSX ni CSS.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):**

- Emojis: rango Unicode sobre líneas agregadas del diff sin resultados; `git log` sin emojis.
- `console.log`/`console.warn`: sin resultados en líneas agregadas; `src/utils/ticket/` sin bloques
  `catch` (no requiere `console.error`).
- EOF newline: 25/25 archivos del diff y todos los `src/utils/ticket/*` terminan en `0a`.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` (#3 y #9 con conteos y desglose corregidos),
`docs/TESTING.md` (31 archivos / ~359 casos), `BACKLOG.md:17` y esta sección actualizados.

**§7 Calidad/testing — CUMPLIDO:** `npm test` pasa 359/359 (109 del paquete ticket en 9 suites);
`npm run build:frontend` OK. Ramas de cancelación con puntos, canje cancelado y devoluciones
parciales sin `created_at`/`items` cubiertas en `fefdcc5`.

### Hallazgos de la revisión

- MAJOR — resuelto: cobertura de ramas de cancelación/puntos (`fefdcc5`).
- MINOR — resueltos: self-referencias y conteos de `KNOWN_ISSUES.md`; naming
  `ticketLayout.js` → `ticketLayoutFormatters.js` (`91c7087`); duplicación DRY → `getReturnPointsFromReturn`
  (`6322c9b`).
- SUGERENCIA: `ticketSections.js` (640 líneas) podría dividirse en `sections/` si crece (hoy
  choca con KISS/YAGNI).
- QA manual pendiente del revisor: imprimir un ticket real con `npm run dev`.

### Re-auditoría (16 de septiembre de 2026)

Paso de la rama completo (commits `e47468b` → el presente) contra `origin/main` y contra los
estándares del repo, con el objetivo de quedar sin hallazgos. Hallazgos y estado:

1. **CORREGIDO — "54/54 helpers token-idénticos" (línea §2).** Tras `6322c9b` (DRY) son 53/54;
   `getPartialReturnPointsFromReturns` ahora delega en `getReturnPointsFromReturn`. Se verificó que
   la cadena de alias de puntos es idéntica a la del original y que la región de devoluciones
   parciales de `buildPartialReturnsSection` es idéntica salvo el wrapper `return lines`.
2. **CORREGIDO — "24/24 archivos del diff" (§5).** El diff actual vs `origin/main` son 25 archivos
   (este propio informe entró al diff); se ajustó a 25/25 con EOF verificado en todos.
3. **CORREGIDO — "ticketSections.js (654)" (§1 y SUGERENCIA).** Tras el DRY el archivo quedó en 640
   líneas; se actualizaron las tres menciones.
4. **CORREGIDO — `KNOWN_ISSUES.md` #3 (filas ~1720).** El total real de fuente en `src/utils/ticket/`
   es 1711; se ajustó a `~1710`.
5. **INFORMATIVO (sin cambio de código) — default de `getReturnPointsFromReturn(ret = {})`.** Con un
   elemento `undefined` en el arreglo de devoluciones devolvería 0 donde el original lanzaba
   TypeError; con `null` ambos lanzan. No es alcanzable en producción (los datos provienen de
   JSON/Supabase, donde `undefined` no existe), así que es un endurecimiento intencional y no una
   regresión.

Verificación final de la re-auditoría: 109 tests en el paquete ticket (9 suites), `npm test`
359/359, `npm run build:frontend` OK, sin emojis ni `console.log`/`console.warn` en líneas
agregadas del diff, sin referencias a `ticketLayout` ni a `src/utils/ticketBuilder.js`, grafo de
imports acíclico.

## Informe de Auditoría — RAMA `chore/tech-debt-foundations` (17 de septiembre de 2026)

Fase 0 de deuda técnica: guardarraíles (ESLint/Prettier/CI), baseline de migraciones de Supabase y
re-baseline documental. **No modifica código de producción**: `src/` no aparece en el diff. El
cambio son archivos de configuración, CI, migraciones SQL y documentación.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — N/A (sin cambios de runtime).** El diff no toca componentes,
hooks ni servicios. El build pasa (`npm run build:frontend` OK, 4.33 s) con el code-splitting
existente intacto (`spreadsheets` 1.36 MB bajo demanda). La configuración de ESLint respeta los
estándares del repo (`no-console` solo permite `console.error`).

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO (migraciones idempotentes).**
`migrations/20260917180000_get_email_by_username.sql` reproduce el cuerpo exacto del remoto
capturado con `pg_get_functiondef` (`SECURITY DEFINER`, `STABLE`, `search_path=public` fijo, retorna
solo el email de usuarios `status = true`) y normaliza grants (`REVOKE ALL FROM public` + `anon`,
`authenticated`, `service_role`). Tras `db push` se verificó por introspección que la ACL es
`anon/authenticated/service_role` (sin el grant implícito a `public`).
`00000000000000_remote_schema_baseline.sql` es **schema-only**: 0 `INSERT`/`COPY`; 50 tablas, 30
funciones, 31 policies. Se marcó como aplicada con `migration repair` (no re-ejecuta DDL) y
`supabase migration list` muestra las **15 versiones alineadas** local/remoto.

**§3 Estado y Contexto Global — N/A:** no se tocan contextos compartidos.

**§4 Estilos y UI — N/A:** el diff no toca JSX ni CSS. La única regla CSS es la configuración de
Prettier (`tabWidth 2`, comillas dobles, `trailingComma es5`, LF), alineada con el estilo dominante
del repo.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):**

- Emojis en líneas agregadas del diff: sin resultados (las dos apariciones de `✅` en
  `KNOWN_ISSUES.md` son texto preexistente de #34, no líneas nuevas).
- `console.log`/`console.warn`: sin resultados en los archivos nuevos.
- EOF newline: 0 archivos del diff sin salto final (verificado por byte con `od`).
- Sin `!important`, emojis ni estilos inline introducidos.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` (#6, #8 y #41 con estado y fecha),
`BACKLOG.md` (checkboxes de lint y migraciones), `docs/SUPABASE_MIGRATIONS.md` (baseline, tabla de
migraciones, `legacy/`, `scripts/` y flujo de `migration repair`), `SCHEMA.md` (script versionado y
baseline) y `docs/TESTING.md` (sección de lint/format). El SQL legacy se movió de la raíz a
`supabase/legacy/` con `git mv` (historial preservado).

**§7 Calidad/testing — CUMPLIDO:** `npm test` 359/359 (31 archivos); `npm run build:frontend` OK;
ESLint y Prettier incrementales sobre el diff contra `origin/main` (`3491a90`) con `EXIT=0` en
ambos. Se corrigió el formato de `eslint.config.mjs` y `.prettierrc.json` antes de cerrar (Prettier
los marcaba).

### Notas y límites conscientes

- **Lint incremental:** el repo arrastra 684 problemas legacy (140 errores, 544 warnings) que no se
  corrigen en esta fase; el CI solo bloquea por el diff para no congelar el proyecto. Queda como
  deuda a saldar conforme se tocan archivos (documentado en #8).
- **Baseline marcado con `migration repair`:** es una operación de historial, no de schema; no se
  ejecutó DDL sobre el remoto (se verificó que `db push --dry-run` solo listaba la migración nueva).
- **`SCHEMA.md`** no se regeneró con las últimas migraciones (`app_settings`, RPCs de caja/login);
  se documentó como pendiente con el script versionado listo para regenerarlo.
- **`rg` en el CI:** el workflow usa ripgrep (preinstalado en los runners `ubuntu-latest` de GitHub)
  con `xargs -r`; el exit 0/1 se maneja con `|| true` para el caso sin archivos.
- **Pendiente de Fase 0:** confirmar que el workflow CI se dispara correctamente en el primer push
  del PR (no se puede validar localmente el runner de GitHub).

---

## Informe de Auditoría — RAMA `perf/reports-scalability` (17 de septiembre de 2026)

**Alcance:** escalabilidad de reportes y SRP: #21 (pushdown del CTE `session_payments` + índice),
#22 (concurrencia acotada en rentabilidad), #25 (extraer `inventoryReportCalculationService.js`) y
#45 (llave de agrupación de pagos por `id`). No hay cambios de UI ni de contratos de datos; la
salida de los reportes se mantiene idéntica.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- #22: nuevo helper `mapWithConcurrency` en `src/utils/asyncUtils.js` (DIP: el service no cambia su
  dependencia de Supabase, solo el patrón de carga); `profitabilityReportService.js` pasa de un
  `for await` secuencial a lotes de 100 con concurrencia 4, aislando el fallo por lote (`[]`).
- #25: `inventoryReportCalculationService.js` puro (sin I/O) con las agregaciones y
  `inventoryReportService.fetchInventoryReportData` reducido a RPC + delegación, conservando el
  contrato `{ items, kpis, byDepartment, reorderSuggestions, exhaustedProducts, departments }`.
- #45: `groupPaymentsByMethod` agrupa por `id` (`name` solo como fallback) con `Map`.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:** #21 reescribe únicamente el acotamiento del
CTE; validado contra el remoto con `BEGIN/ROLLBACK` (34 filas, salida idéntica a la versión previa).
#45 no altera totales (`total` sigue sumando `amount`); los tests cubren el caso de mismo nombre con
`id` distinto.

**§3 Estado y Contexto Global — SIN CAMBIO:** los calculation services son puros y no mutan arreglos
de entrada (los mapas/filtros crean nuevas estructuras).

**§4 Estilos y UI — SIN CAMBIO:** el diff no toca JSX ni CSS.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):** sin emojis; sin `console.log`
nuevos; `console.error` conservado en los `catch` de los services; comillas dobles y EOF newline.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #21/#22/#25/#45 con estado y resolución,
`BACKLOG.md` actualizado y este informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` 377/377 (34 archivos; +18 sobre los 359 previos),
`npm run build:frontend` OK, ESLint y Prettier incrementales sobre el diff contra `origin/main` con
`EXIT=0`. Nuevos tests: `inventoryReportCalculationService.test.js`, `asyncUtils.test.js` y
`profitabilityReportService.test.js` (concurrencia: 5 lotes / máximo 4 en vuelo para 450 ventas).

### Notas y límites conscientes

- **#21 sin aplicar:** la migración `20260917210000_cash_report_session_payments_pushdown.sql` está
  creada y validada, pero no aplicada al remoto; requiere `supabase db push` (se solicita
  confirmación al usuario). El `CTE` nuevo ya está en el archivo de migración.
- **Prettier sobre archivos legacy:** 6 archivos tocados ya incumplían el formato en `main`; se
  formatearon completos porque el CI incremental verifica el archivo íntegro (churn de formato
  acotado a esos archivos).

---

## Informe de Auditoría — RAMA `refactor/reward-modal` (17 de septiembre de 2026)

**Alcance:** descomposición del god component
`src/components/CustomersComponents/Modals/RewardModal/RewardModal.jsx` (#3). Alcance estricto: no se
tocan `ProductsModify.jsx` ni `ProductsPromotions.jsx`. Paso previo: aplicación al remoto de la
migración pendiente de Fase 2 (`supabase db push` de `20260917210000`).

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO (playbook `ticketBuilder`):**

- `rewardModalCalculationService.js` (puro): constantes, normalización de campos, validación,
  construcción de formulario/payload, diff de productos y helpers de UI (estado de campo, filtro).
- `rewardModalService.js` (DIP): catálogo de productos, productos vinculados, búsqueda de duplicados,
  persistencia de `rewards` y sincronización de `reward_products`.
- `useRewardModal.js`: estado, efectos de inicialización, derivados y handlers.
- Vistas presentacionales `RewardDiscountFields.jsx` y `RewardProductSelector.jsx`.
- `RewardModal.jsx`: orquestador de **280 líneas** (< 350); ya no importa `supabase`.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:** se portó la lógica sin cambios
(validaciones, mensajes de error, defaults, orden de operaciones y textos de los avisos). La suite
caracterizó y detectó un bug latente (ver Hallazgos).

**§3 Estado y Contexto Global — SIN CAMBIO:** el modal no muta contextos compartidos; expone los
mismos props (`isOpen`, `onClose`, `onSaved`, `rewardToEdit`) a `RewardsSettings.jsx`.

**§4 Estilos y UI — SIN CAMBIO:** mismo módulo CSS, misma estructura de nodos y clases; no se agregan
`!important`.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):** sin emojis; sin
`console.log`/`console.warn`; `console.error` conservado en los `catch`; comillas dobles y EOF newline.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #3 (tabla y bitácora), `BACKLOG.md` y este
informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` 430/430 (36 archivos; +53 sobre los 377 previos),
`npm run build:frontend` OK, ESLint y Prettier incrementales sobre el diff contra `origin/main` con
`EXIT=0` (solo warnings preexistentes de `no-unused-vars` por la config `jsx-runtime`).

### Hallazgos de la revisión

- **Bug latente corregido (validación de productos):** el `validateValues` original resolvía el
  argumento `selectedIds` por default a partir del estado `selectedProductIds`. Al extraerlo como
  función pura a `rewardModalCalculationService.js`, ese default se perdió; el test de caracterización
  de `handleSubmit` lo detectó (un `free_product` con producto seleccionado no se guardaba). Se
  corrigió pasando `selectedProductIds` explícito en `handleSubmit`, `currentErrors`, `handleChange`,
  `handleBlur` y `handleRewardTypeChange`, conservando el comportamiento original.

### Notas y límites conscientes

- **#21 aplicado durante el setup:** la migración de Fase 2 se aplicó al remoto con
  `supabase db push` (verificado: índice `idx_sale_payments_branch_created_at`, historial
  `20260917210000` y RPC con el filtro `filtered_sessions`).
- **Tests de UI:** el proyecto no testea JSX (ver `docs/TESTING.md`); la caracterización se centró en
  el servicio puro y el hook.

---

## Informe de Auditoría — RAMA `test/coverage-gaps` (17 de septiembre de 2026)

**Alcance:** Fase 4 — testing faltante (#9). Cobertura de los RPC de ventas, la lógica de impresión y
corte de caja y el proceso principal de Electron, siguiendo el checklist de este documento.
Restricción: sin cambios de lógica de producción salvo el desacople necesario para testear
`electron/main.js`; Vitest + jsdom.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- RPC de ventas: `salesTransactionService.test.js` (contrato mock de `create_sale_transaction`) y
  `supabase/migrations/transactionalRpcsContract.test.js` (firma, retorno y grants de
  `create_sale_transaction` y `create_transfer_order`, más cross-check cliente↔BD de nombres de
  parámetros). `create_transfer_order` no tiene caller JS (la vista de traspasos es el stub de #12),
  por lo que su contrato se ancla al SQL.
- Corte/impresión: `cashCutBuilder.test.js` y `ticketPrinter.test.js`.
- Electron: se extrajo `electron/mainProcess.js` (inyección de dependencias, sin `require('electron')`)
  y `main.js` quedó como wiring. `mainProcess.test.js` cubre los seis canales IPC, el zoom y el ciclo
  de vida.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:** los tests fijan comportamiento observable
(no implementación). El contrato SQL verifica parámetros, retorno y `REVOKE` de `anon`/`public`. No
hay cambios en la lógica de producción; la extracción de `mainProcess.js` preserva el comportamiento
(ventana, hardening de navegación, zoom y eventos de app).

**§3 Estado y Contexto Global — SIN CAMBIO:** `main.js` mantiene el estado en un objeto
`windowState`, un `Map` y un `WeakSet` inyectados; no cambia el contrato con el renderer ni el
preload.

**§4 Estilos y UI — SIN CAMBIO:** no se tocó UI ni CSS.

**§5 Convenciones Estrictas y Logs — CUMPLIDO:** sin emojis; sin `console.log`/`console.warn` nuevos
(los tests espían `console` para silenciar o forzar fallos); `console.error` conservado; comillas
dobles y EOF newline; Prettier/ESLint sobre el diff con `EXIT=0`.

**§6 Documentación — CUMPLIDO:** `docs/TESTING.md` (tabla y huecos), `KNOWN_ISSUES.md` #9 y nuevo
#49, `BACKLOG.md` y este informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` **524/524** (41 archivos; +94 sobre los 430 previos) y
`npm run build:frontend` `EXIT=0`.

### Hallazgos de la revisión

- **[MEDIO][#49] `create_sale_transaction` sin `search_path` fijado:** sus tres sobrecargas son
  `SECURITY DEFINER` sin `SET search_path`, a diferencia de `create_transfer_order`,
  `receive_transfer_order`, `cancel_transfer_order` y `get_email_by_username`, que la migración de
  endurecimiento sí fija. Documentado como #49 y evidenciado por el test de contrato; requiere una
  migración correctiva (fuera del alcance de testing).
- **[BAJO] `create_transfer_order` sin caller:** el RPC existe en la migración pero la vista de
  traspasos es un stub (#12). El test fija su interfaz SQL; cuando exista el service JS conviene un
  test de contrato mock (como `create_sale_transaction`) con cross-check cliente↔BD.
- **[BAJO] `ticketPrinter.js` usa `console.log`:** la función "imprime" por consola (placeholder). No
  se modificó (fuera de alcance) y el test espía `console`; si se conecta a una impresora real, el
  contrato `{ success, message, error }` ya queda fijado.

### Notas y límites conscientes

- **Backend Express/SQLite fuera de alcance:** `electron/main.js` **no** inicializa Express ni SQLite
  (viven en `src/backend/server.js` y `bd.js`, que hacen `app.listen()`/abren SQLite al importar). Se
  documenta como el siguiente desacople en `docs/TESTING.md` y `BACKLOG.md`.
- **Cadena de `require` en Electron:** `vi.mock('electron')` no intercepta los `require` CJS; por eso
  se optó por la extracción con inyección de dependencias en lugar de mockear el módulo `electron`.
- **Contrato SQL por parsing de migración:** `transactionalRpcsContract.test.js` lee el archivo de
  migración con `fs`; fija la firma efectiva, pero no ejecuta la función en Postgres.
- **Prettier/ESLint incrementales:** se formatearon `electron/main.js` (reescrito) y los archivos
  nuevos; sin churn en el resto.

## Informe de Auditoría — RAMA `cleanup/ui-and-docs` (borrador, 18 sep 2026)

**Alcance:** cosmética y cierre: #48 (barrido de `!important` en módulos CSS, 128 ocurrencias en 30
archivos), #33 (panel del tope de apertura de caja + RPCs admin), #7 (README), #31/#34 (eliminación
completa del backend local SQLite) y #35 (opciones explícitas de persistencia de sesión en
`supabaseClient`). Implica 30 `*.module.css`, `primitives.jsx` (CashCut), `cashSettingsService.js` +
tests, `Settings.jsx`/`Settings.module.css`, la migración
`20260918120000_app_settings_cash_rpcs.sql`, `src/lib/supabaseClient.js`, `package.json`/
`package-lock.json` (sin Express/SQLite/Nodemon/bcryptjs/cors/node-fetch/electron-rebuild) y la
documentación (`KNOWN_ISSUES.md`, `BACKLOG.md`, `AGENTS.md`, `DEPLOYMENT.md`, `README.MD`). Estado:
**trabajo sin commitear aún**; este informe es borrador a revisar en la PR.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- #33 con SRP/DIP: `cashSettingsService.js` aísla las RPCs (`getCashMaxOpeningAmount` /
  `updateCashMaxOpeningAmount`) y `Settings.jsx` no importa `supabase`; el panel se gatea con
  `checkUserIsAdmin(user.id)` solo como UX porque la RPC revalida `is_admin()` en el servidor.
- #48: el refactor de `IconImg` (CashCut) a variables CSS (`--icon-size`, `--icon-filter`) elimina
  overrides inline de iconos dentro del propio componente (DIP visual).
- #31/#34: sin backend local, `electron/main.js` y `preload.js` no requieren cambios (los handlers IPC
  legacy ya no existían); el diff no toca runtime de Electron/Vite.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:**

- #33 se sigue el patrón de `open_cash_register`: `SECURITY DEFINER` con `set search_path = public`,
  guard `is_admin()`, validación de monto no negativo (`raise exception` msj consistente) y
  `to_jsonb(v_amount::text)` replicando el formato de seed de `app_settings`. Prueba del contrato:
  `cashSettingsService.test.js` (7 casos) verifica lectura, escritura y propagación de error/mensaje.
- #48/#7/#31/#34/#35: sin cambio de datos; #35 solo fija opciones de auth explícitas en
  `createClient` (ver §3).

**§3 Estado y Contexto Global — CON EFECTO CONTROLADO:** `#35` cambia `storageKey` de
`'sb-<ref>-auth-token'` (default) a `'sb-crokets-pos-auth-token'`; las sesiones existentes en
`localStorage` dejan de ser válidas → **un re-login esperado tras el deploy**. `detectSessionInUrl:
false` y `flowType: 'pkce'` son inocuos con `signInWithPassword` (único flujo usado). No se mutan otros
contextos compartidos.

**§4 Estilos y UI — CUMPLIDO (con nota Prettier):**

- Especificidad sin `!important`: selectores anclados por prefijo de tabla/estado
  (`.tableRow.selectedRow`, `.itemsTable td.textCenter`, `.infoCard .statusConnected`,
  `.field .fieldError`, `table tbody tr.outOfStockRow:hover > td`) o doble clase solo cuando compite
  un hover del padre portaleado (`td.detailCell.detailCell`, `.datePickerPopper.datePickerPopper`).
- `rg "!important" --glob "*.module.css" src` → **0** resultados (0 archivos).
- El `.recoveredDraftDiscard` de Sales se eliminó (selector muerto) y el hover de fila reescribe
  colores por pares clase-componente en lugar de `transition` forzado.
- **Nota:** Prettier reformateó hunks ajenos en 6 CSS/JSX que ya incumplían el formato en `main`
  (p. ej. `transition:` multilínea en Sales.module.css, `EmptyState` en primitives.jsx); se aceptó
  como higiene acotada a archivos ya tocados.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):** sin emojis en líneas
agregadas; sin `console.log`/`console.warn` nuevos (`cashSettingsService.js` usa `console.error` solo
en `catch`); comillas dobles y EOF newline en archivos JS/CSS tocados.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #7/#31/#33/#34/#35/#48 con estado **Resuelto** y
fecha; `BACKLOG.md` con checkboxes actualizados (+ítem de endurecimiento #35 abierto);
`AGENTS.md`/`DEPLOYMENT.md`/`README.MD` sin referencias a Express/SQLite/Nodemon/`npm run rebuild`
(línea "sin linter" de AGENTS.md queda como inexactitud preexistente de #8 en esta rama). Pendiente
operativo: aplicar la migración `20260918120000` al remoto con `supabase db push`.

**§7 Calidad/testing — CUMPLIDO:** `npm test` 430/430 (36 archivos; +7 de `cashSettingsService.test.js`
sobre los 430 del paso previo); `npm run build:frontend` OK; ESLint incremental sobre el diff sin
errores nuevos (solo warnings preexistentes de `no-unused-vars`). Nota de conteo: la proyección
anterior de "35 archivos tras borrar `password.test.js`" era incorrecta — `password.test.js` nunca lo
recogía Vitest, y el conteo subió de 35 a 36 archivos solo por la suite nueva de #33.

### Hallazgos y límites conscientes

- **Migración remota pendiente:** las RPCs #33 se validan contra el archivo de migración, pero aún no
  se aplicaron (`supabase db push`) — el panel mostrará error hasta aplicarlas.
- **Re-login de sesiones existentes por `storageKey` (#35)** — efecto controlado, documentado en
  `KNOWN_ISSUES.md` #35; el token sigue en `localStorage` (riesgo residual aceptado).
- **`AGENTS.md` línea de linter** queda obsoleta respecto a #8 en main; se deja fuera de alcance de
  este borrador (ver `KNOWN_ISSUES.md` #8).
- **QA visual pendiente:** tamaños de icono de CashCut con las nuevas variables `--icon-size` y los
  estados de fila reescritos (reporte de inventario) deben verificarse en la UI con `npm run dev`.

## Informe de Auditoría — RAMA `refactor/products-modify` (borrador, 21 sep 2026)

**Alcance:** descomposición del god component
`src/components/ProductsComponents/PageProducts/ProductsModify/ProductsModify.jsx` (#3), última fila
declarada como refactor posterior. Alcance estricto: solo el formulario Modificar producto; no se tocan
`ProductsSearchModal`, `AppModal`, `useProductModifyDOM.js` ni `ProductsModify.module.css`. Estado:
**trabajo sin commitear aún**; este informe es borrador a revisar en la PR.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO (playbook `RewardModal`):**

- `services/productModifyCalculationService.js` (puro, sin I/O): `calculateGanancia`, `roundMoney`/
  `roundPercent`, `getDiscountPriceFromPercent`/`getDiscountPercentFromPrice`, `validateProductModifyForm`
  y los payloads `buildProductPayload`/`buildDiscountPayload`.
- `services/productModifyDataService.js` (DIP): `loadProductDiscountData` (normaliza `{ success,
discount, error }` y aísla el flujo `getProductDiscountByProductId`) y `saveProductModifications`
  (orquesta producto → descuento con resultado `{ success, error, partial }`); recibe los callbacks del
  contexto, no importa `supabase`.
- Seis vistas presentacionales en `components/`: `ProductModifyLookup`, `ProductModifyGeneralSection`,
  `ProductModifyPricingSection`, `ProductModifyInventorySection`, `ProductModifyDiscountSection` y
  `ProductModifyFooter`; comparten el CSS module del módulo y reciben `getFieldClassName`/`renderError`
  como props (patrón `RewardDiscountFields`).
- `ProductsModify.jsx` bajó de **640 a 177 líneas** y quedó como orquestador (header + lookup + grid de
  columnas + modales). Los hooks delegan: `useProductModifyForm` → validación/cálculos/payloads del
  servicio puro; `useProductsModify` → persistencia y mensajes del data service.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO (48 tests de caracterización):**

- `productModifyCalculationService.test.js` (39 casos): ganancia (incl. costo 0, negativos y no
  numéricos), redondeos, descuento ida/vuelta, validación campo a campo (obligatorios, rangos, dup codigo
  con `selectedProduct.id`, comisión y descuento condicionales) y payloads (coerciones, defaults,
  descuento deshabilitado que conserva el porcentaje configurado).
- `productModifyDataService.test.js` (9 casos): normalización de descuento (habilitado/deshabilitado),
  propagación de error del callback, guard de `productId` y captura de excepciones en ambos servicios
  (`console.error` espiado).
- Detalle: el formulario original sobrescribía "precio venta debe ser mayor a 0" con "no puede ser menor
  al costo" cuando `precio = 0` (orden de checks). El refactor fija la precedencia de `precio <= 0`; el
  resto de mensajes/contratos se conservan idénticos (verificado por tests).

**§3 Estado y Contexto Global — SIN CAMBIO:** el contrato expuesto por `useProductsModify` es el mismo
(los componentes consumen las mismas props); no se muta contexto global ni se agrega estado nuevo fuera
del módulo.

**§4 Estilos y UI — SIN CAMBIO:** no se agregó CSS; las seis vistas reutilizan clases existentes de
`ProductsModify.module.css` (`.formRow`, `.input`, `.inputError`, `.sectionCard`, `.helperBox`,
`.infoBox`, `.bodyFooter`, etc.).

**§5 Convenciones Estrictas y Logs — CUMPLIDO:** sin emojis; sin `console.log`/`console.warn` nuevos;
`console.error` conservado en los `catch` de ambos services; comillas dobles y EOF newline.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #3 (tabla + estado + bitácora), `BACKLOG.md`
(checkbox) y este informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` **573/573** (43 archivos) con los 48 casos nuevos;
`npm run build:frontend` OK; ESLint incremental sin errores nuevos (persisten los warnings
preexistentes de `no-unused-vars` por JSX que ya emitía el archivo original en `main`).

### Notas y límites conscientes

- **Prettier sobre el módulo:** los 10 archivos tocados ya incumplían `prettier --check` en `main`
  (todo el módulo `ProductsModify`); se formatearon íntegros porque el CI incremental verifica el archivo
  completo (churn acotado a los archivos del refactor; `useProductModifyDOM.js` y el CSS module quedan
  fuera del diff).
- **Fix de precedencia §2:** pequeño cambio de mensaje observable solo cuando `precio = 0`; se documenta
  aquí para decisión del revisor (alternativa: preservar el mensaje original "menor al costo").
- **QA visual pendiente:** el grid de dos columnas, el estado `readOnly` de ganancia y los toggles de
  comisión/descuento deben verificarse en la UI con `npm run dev` antes de cerrar la PR.

## Informe de Auditoría final — 21 sep 2026 (revisión externa)

**Metodología:** `code-review-quality` + `react-vite-best-practices` (la skill `modern-web-guidance`
solicitada no existe en el inventario; se usó la más cercana para la semántica de inputs/formularios).
Verificación mecánica previa a la interpretación; evidencia textual por ítem.

### Estado de refs (hallazgo estructural)

`main` y `HEAD` apuntan al mismo commit `d645701`; `git diff main...HEAD` vacío y
`git merge-base main HEAD` = `HEAD`. Todo el refactor vivía sin commitear en el working tree
(6 modificados + 10 nuevos). **Resuelto en esta sesión:** commits creados en la rama y push.

### §1 Funcionalidad y Arquitectura — CUMPLIDO

- SRP: `services/productModifyCalculationService.js` puro (sin I/O); `services/productModifyDataService.js`
  DIP (recibe callbacks del contexto; único match de "supabase" es un JSDoc en `productModifyDataService.js:4`);
  6 vistas presentacionales ≤ 180 líneas; `ProductsModify.jsx` orquestador = **177 líneas** vs 640 en `main`.
- Extracción JSX token-idéntica (mismos `name`, clases, `type`, `step`, handlers y orden de focos).
- Foco por teclado conservado: `useProductModifyDOM.js` (fuera del diff) controla `getFocusableBodyElements`
  excluyendo `tabIndex -1`/`readOnly`/`disabled`; Ganancia conserva `tabIndex={-1}` en `ProductModifyPricingSection.jsx:69`.
- ISP/OCP/KISS validados; límite de líneas OK (todos ≤ 271).
- **Pendiente:** QA visual `npm run dev` (a cargo del autor).

### §2 Corrección de Datos y Lógica de Negocio — CUMPLIDO (1 cambio documentado y aprobado)

- Traza del caso límite `costo=50, precio=0`: en `main` el `if` de `precio <= 0` era sobrescrito por el
  bloque `precio < costo` (mensaje final "no puede ser menor al costo"); el refactor lo fija con cadena
  `else if` en `productModifyCalculationService.js:105-112` → mensaje "El precio venta global debe ser mayor a 0."
- Misma validez (form inválido en ambos casos), cambia solo el texto. Test `productModifyCalculationService.test.js:228-236`
  fija el nuevo mensaje. **Decisión del revisor (21 sep 2026): MANTENER** el nuevo mensaje.
- Preservación verificada: `calculateGanancia`, payloads y normalización de descuento idénticos;
  `saveProductModifications` con mismos tipos de alerta; `loadProductDiscountData` más defensivo
  (elimina posible unhandled rejection que `main` podía propagar desde `onSelect` → `loadProduct`).
- Caso que rompe la regla ejecutado: `costo=0/precio=0` → 0; `costo=0/precio=100` → 100; negativos → 0 (idénticos).

### §3 Estado y Contexto Global — SIN CAMBIO

Sin estados globales nuevos; el contrato de `useProductsModify` (props) es el mismo; `useProductModifyDOM.js`
intacto; persistencia vía callbacks preexistentes de `useProducts`.

### §4 Estilos y UI — SIN CAMBIO (verificación mecánica)

`rg "!important"` = 0; `rg "style=\{\{"` = 0; sin CSS nuevo (reuso de `ProductsModify.module.css`); el
CSS module no está en el diff; `getFieldClassName` idéntico al anterior `inputClassName` (sin espacios colgantes).

### §5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica)

- Cero emojis (barrido Unicode de los 15 archivos del módulo; `→` en `KNOWN_ISSUES.md`/`PR_REVIEW.md` es
  separador tipográfico preexistente, no emoji).
- Cero `console.log/warn/debug/info`; `console.error` conservados en `useProductsModify.js:44,90` y
  `productModifyDataService.js:54,106` (catch/fallo).
- EOF newline verificada (`od`) en los 16 archivos; comillas dobles.
- Prettier: los 3 originales fallaban `--check` en `main` (verificado) → churn de formato justificado.

### §6 Documentación — CUMPLIDO (impresión corregida en esta sesión)

- `KNOWN_ISSUES.md` #3, `BACKLOG.md` checkbox y borrador de auditoría presentes.
- Impresión "173 líneas" corregida a **177** (`KNOWN_ISSUES.md:95,194` y `PR_REVIEW.md:577`), acorde a `wc -l`.

### §7 Calidad/testing — CUMPLIDO

- `npm test` **573/573** (43 archivos) con los 48 casos nuevos (39+9); `npm run build:frontend` EXIT 0.
- ESLint módulo: **0 errores**; 9 warnings `no-unused-vars` por JSX **preexistentes** (config sin
  `react/jsx-uses-vars`; la versión de `main` emite la misma categoría — verificado linteando el original).
- Cobertura: validación campo a campo, ganancia (costo 0/negativo/no-numérico), descuento ida/vuelta,
  guard de `productId`, excepciones con `console.error` espiado.
- Descripción de test engañosa corregida en esta sesión: "devuelve 0 con costo cero y precio positivo"
  → "devuelve 100 (margen completo) con costo cero y precio positivo" (`productModifyCalculationService.test.js:46`).

### Hallazgos y estado

| #   | Nivel       | Hallazgo                                                                                            | Estado                                   |
| --- | ----------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------- |
| F1  | Proceso     | Rama sin commits (`main` = `HEAD` = d645701); CI no podía correr sobre el diff.                     | RESUELTO — commits y push en esta sesión |
| F2  | Minor       | Conteo documentado 173 ≠ 177 reales.                                                                | RESUELTO — corregido                     |
| F3  | Minor       | Descripción de test contradecía la aserción.                                                        | RESUELTO — corregido                     |
| F4  | Sugerencia  | Cambio de mensaje de precedencia `precio=0`.                                                        | APROBADO — se mantiene el nuevo mensaje  |
| F5  | Manual      | QA visual `npm run dev` (grid, `readOnly` ganancia, toggles, F10/Enter).                            | PENDIENTE — a cargo del autor            |
| F6  | Observación | Labels sin `htmlFor`/`id` (patrón a11y preexistente en todo el módulo, no introducido por el diff). | Backlog futuro, no bloqueante            |

### Veredicto

El código del refactor es aprobable: servicios puros/DIP correctos, extracción fiel, DIP/ISP/SRP
verificados, tests (573/573) y build OK, sin emojis/logs depurados/`!important`. Único pendiente antes de
cerrar la PR: **QA visual manual (F5)**. Con el resultado de ese QA sin hallazgos, la rama queda
aprobada conforme a los estándares de `PR_REVIEW.md`.

## Informe de Auditoría — RAMA `fix/commissions-product-override` (borrador, 21 sep 2026)

**Alcance:** corrección de la precedencia de comisión de producto sobre departamento en la RPC
`get_commissions_report_data` (migración `20260921140000`) y su paridad en el servicio de cálculo
cliente (`commissionsCalculationService.js`). La regla de negocio objetivo: la decisión individual del
producto (exento con `commission_enabled = false`, o comisión propia con `= true`) **siempre** gana
sobre la comisión general del departamento; el departamento solo se hereda para productos sin
configuración explícita (`commission_enabled IS NULL`). Estado: **trabajo sin commitear aún**; este
informe es borrador a revisar en la PR.

### Veredicto por sección

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:**

- RPC (`computed` CTE): el `CASE` de `commission_amount` pasa a
  `WHEN dr.commission_enabled` → comisión de producto; `WHEN dr.commission_enabled IS NULL AND
COALESCE(dr.dept_commission_enabled, false)` → herencia de departamento; `ELSE 0`. Un producto con
  `commission_enabled = false` ya no cae en la rama del departamento.
- `has_commission` (`WHEN commission_enabled THEN true / WHEN IS NULL THEN COALESCE(dept,false) /
ELSE false`) ya no es `commission_enabled OR dept_commission_enabled`, que devolvía `NULL` (no
  `false`) cuando el producto era `NULL` y el depto no comisionaba.
- Sincronización de salida: `eff_commission_type` / `eff_commission_value` calculados por origen
  efectivo (producto: usa `commission_percent` para `percent`, coherente con el monto; departamento:
  `dept_commission_type`/`dept_commission_value`), y `rule_label` formatea esos valores efectivos con
  'Sin comision' para exentos. El `RETURNS TABLE` y el orden de columnas se conservan.
- Cliente (`commissionsCalculationService.js`): early-return con exención si
  `product.commission_enabled === false`; comisión propia solo si `=== true`; herencia del
  departamento únicamente en el `else if (department.commission_enabled)` (caso `undefined`/`null`);
  caso restante dispara el guard `!isEnabled || commVal <= 0` → 'Sin comisión'.
- Caso que rompía la regla ejecutado: _Nupec Adulto 2kg_ (`commission_enabled = false`) en depto
  _Nupec_ (`commission_enabled = true`) → antes caía en la rama del depto; ahora `has_commission =
false`, monto 0, `rule_label = 'Sin comision'`. Cubierto por test en
  `commissionsCalculationService.test.js` (exención con depto comisionando) y por el contrato de la
  RPC en `commissionsReportService.test.js` (fila exenta / fila heredada).

**§1 Funcionalidad y Arquitectura — CUMPLIDO:** el cálculo sigue siendo puro (sin I/O); la regla vive
en SQL y en el service de cálculo, no en la vista (SRP). Sin cambios de contrato del RPC hacia el
cliente (mismas columnas).

**§3 Estado y Contexto Global — SIN CAMBIO:** no se tocan contextos ni hooks.

**§4 Estilos y UI — SIN CAMBIO:** el diff no toca JSX ni CSS.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):** sin emojis en líneas
agregadas; sin `console.log`/`console.warn` nuevos; `console.error` conservados en los `catch` de los
services (sin cambios); comillas dobles y EOF newline (verificado con `od`).

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` nuevo #50 (precedencia y exención de producto
sobre departamento) y este informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` pasa la suite completa (ver resultado en el paso de
verificación); `npm run build:frontend` OK. Suite nueva `commissionsCalculationService.test.js`:
exención sobre depto comisionando, comisión propia, herencia con `commission_enabled` null/ausente,
producto sin departamento, tipo `percentage`, flat por pieza, valor ≤ 0, agregaciones y KPIs
(montos solo de filas comisionables). Contrato RPC complementado en `commissionsReportService.test.js`
(fila exenta y fila heredada).

### Notas y límites conscientes

- **Esquema `products.commission_enabled` con `DEFAULT false`:** al existir el default, los productos
  nuevos quedan exentos por defecto (no heredan el depto) salvo configuración explícita; es la regla
  objetivo del PR, pero implica que en datos legacy los productos con `commission_enabled = false`
  dejarán de comisionar si su depto sí lo hacía — efecto esperado y central del cambio.
- **Migración remota pendiente:** `20260921140000` debe aplicarse con `supabase db push`; hasta
  entonces el remoto conserva la precedencia antigua.
- **QA manual:** verificar en Reportes > Comisiones que _Nupec Adulto 2kg_ figure como "Sin comisión"
  y no sume incentivo, y que el resto de productos del depto _Nupec_ siga comisionando.

## Informe de Auditoría final — RAMA `fix/commissions-product-override` (21 sep 2026, revisión externa)

**Metodología:** `code-review-quality` + `supabase-postgres-best-practices`. Verificación mecánica
previa a la interpretación (`git diff`, `npm test`, `npm run build:frontend`, barridos de texto y
comparación estructural de migraciones); evidencia textual por ítem.

### Estado de refs (hallazgo de proceso)

`main` = `HEAD` = `4164732`; `git diff main...HEAD` queda vacío y `git merge-base main HEAD` = `HEAD`.
**Todo el trabajo sigue sin commitear en el working tree** (5 modificados + 2 archivos nuevos:
`BACKLOG.md`, `KNOWN_ISSUES.md`, `PR_REVIEW.md`, `commissionsCalculationService.js`,
`commissionsReportService.test.js`, `commissionsCalculationService.test.js` y la migración
`20260921140000`). El CI incremental no podrá evaluar el diff hasta commitear y pushear.

### §0 Bloqueantes de revisión previa — N/A

La rama no responde a bloqueantes previos.

### §1 Funcionalidad y Arquitectura — CUMPLIDO

- SRP/DIP intactos: la regla de precedencia vive en la RPC y en el service de cálculo puro (sin I/O);
  la vista y los hooks no calculan comisión por ítem (`useCommissionsReport.js:14-17` solo importa los
  agregadores; ningún componente importa `supabase`).
- La comparación estructural (`diff` normalizado, base `20260910120500` vs `20260921140000`) demuestra
  cirugía acotada: la firma, `RETURNS TABLE` (columna a columna), `filtered_sales`, `detail_rows`,
  `has_discount`, `ticket_number`, `LIMIT/OFFSET` y el bloque de grants quedan idénticos; cambian solo
  el `CASE` de `commission_amount`, `has_commission`, las dos columnas efectivas nuevas
  (`eff_commission_type`/`eff_commission_value`), su proyección y `rule_label`.
- **Obs (no nuevo):** `calculateItemCommission` es código muerto — no tiene consumidor en `src/` ni en
  `main` (grep: solo definición y tests). El render path es 100% RPC → mapping (`commissionsReportService.js:87-113`)
  → agregaciones. El PR lo mantiene sincronizado con tests de caracterización (higiene válida), pero
  no tiene efecto de runtime.

### §2 Corrección de Datos y Lógica de Negocio — CUMPLIDO (con cargas de evidencia)

Se ejecutaron los tres casos exigidos con números concretos (partida qty=2, unit_price=80, total_price=160,
depto _Nupec_ value=5 percent, producto _Nupec Adulto 2kg_):

1. `p.commission_enabled = true` → usa el producto. SQL: primer `WHEN dr.commission_enabled`
   (`20260921140000:92-96`); has_commission `true` (`:105`); eff_type `COALESCE(commission_type,'percent')`
   (`:110`); eff_value coherente con el monto (`:115-119`). Cliente: `product.commission_enabled === true`
   (`commissionsCalculationService.js:32-37`).
2. `p.commission_enabled = false` → exención total. SQL: cae al `ELSE 0` (`:102`), has_commission `false`
   (`:108`), eff_type/value `NULL` (`:112,123`), rule_label `'Sin comision'` (`:143`). Cliente: early-return
   (`:18-26`). Antes caía en `WHEN dr.dept_commission_enabled` (base `:89`) y pagaba depto — bug #50.
3. `p.commission_enabled IS NULL` → solo entonces hereda el depto si `d.commission_enabled = true`.
   SQL: segunda rama exige `IS NULL AND COALESCE(dept_commission_enabled,false)` (`:97,111,120`); monto 8
   (160*0.05). Cliente: `else if (department.commission_enabled)` (`:38-43`).

- `has_commission` ya nunca devuelve `NULL` (antes `commission_enabled OR dept_commission_enabled` con
  producto NULL producía `NULL`); el CASE explícito (`:104-108`) resuelve el tercer estado.
- Cuba adicional ejecutada (caso que rompe la regla): producto exento + depto _Nupec_ comisionando
  → 0 en monto y 0 en agregaciones (los agregadores y KPIs filtran `hasCommission`); producto sin
  departamento y sin comisión → correctamente no comisionable (`commissionsCalculationService.test.js:131-143`).
- **Paridad "exacta" del cliente acotada a la precedencia semántica:** en los bordes numéricos
  documentados la RPC y el legacy no son idénticos — base `unit_price*qty` vs `total_price` (#19),
  precedencia `commission_percent` vs `commission_value` y `has_commission` con valor 0 y tipo
  `'percentage'` (#20), formato de `rule_label` `percent: 10%` vs `10.00%` (#24). Ninguno es introducido
  por este PR (verificado: las sentencias relevantes y el default `commission_percent = commission_value`
  ya existían en `main`), y son irrelevantes en runtime por ser código muerto. La RPC es autoritativa.
- Grants: `REVOKE ALL FROM public` + `GRANT EXECUTE TO authenticated` (`20260921140000:152-153`); no se
  re-otorga `anon` → la ACL efectiva queda `authenticated`-only, consistente con `20260910120600` y con
  `docs/SUPABASE_MIGRATIONS.md` (RPC invoker, sin `SECURITY DEFINER`, RLS al llamador).

### §3 Estado y Contexto Global — SIN CAMBIO

No se tocan hooks de estado, contextos ni filtros (`useCommissionsReport.js` intacto).

### §4 Estilos y UI — SIN CAMBIO (verificación mecánica)

El diff no toca JSX ni CSS; barrido `!important` y `style={{` sin resultados en líneas agregadas.

### §5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica)

- Cero emojis en líneas agregadas (ripgrep de rangos Unicode sobre el diff consolidado): sin resultados.
- `console.log/warn/info/debug`: sin resultados (único match es prosa de este documento).
- `console.error` conservados en los `catch` de los services (sin cambios en el diff).
- EOF newline por byte (`tail -c 1`): `0a` en los 7 archivos tocados; comillas dobles.

### §6 Documentación — CUMPLIDO

`KNOWN_ISSUES.md` nuevo #50 completo (impacto, regla, verificación); `BACKLOG.md` con checkbox nuevo;
borrador de auditoría presente; este informe final.

### §7 Calidad/testing — CUMPLIDO con 1 pendiente de verificación

- `npm test`: **44 archivos / 588 tests** OK (573 previos + 13 de `commissionsCalculationService.test.js`
  \+ 2 de `commissionsReportService.test.js`).
- `npm run build:frontend`: EXIT 0, 7.71 s (warning de chunk > 500 kB preexistente).
- Cobertura unitaria del service: exención sobre depto comisionando, comisión propia, herencia
  null/ausente, producto sin depto, `'percentage'`, flat por pieza, valor ≤ 0, agregaciones y KPIs
  solo de filas comisionables. Contrato RPC: fila exenta y fila heredada en
  `commissionsReportService.test.js:189-251`.
- **Pendiente de verificar (mecánico, no diferible):** la migración `20260921140000` no tiene ninguna
  prueba ejecutada sobre su SQL. `commissionsReportService.test.js` mockea `supabase.rpc` (no lee el
  archivo de migración), y no se ejecutó la función contra Postgres (sin Docker local para
  `supabase start`; no tocar el remoto). El RPC debe validarse con `supabase db push` + consulta real
  (fila _Nupec Adulto 2kg_ exenta monto 0; heredada del depto monto correcto) y verificación de la ACL
  (`\df+` / `information_schema`) tras el push — patrón usado con #18 al momento de aplicar migraciones.

### Hallazgos y estado

| #   | Nivel   | Hallazgo                                                                                                                                                                                                                                              | Estado                                                      |
| --- | ------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| F1  | Proceso | Rama sin commits sobre `main` (`main` = `HEAD`); CI no puede evaluar el diff.                                                                                                                                                                         | PENDIENTE — commit + push antes de abrir la PR              |
| F2  | Major   | La migración (corazón del fix) no tiene cobertura ejecutada; validada solo textualmente.                                                                                                                                                              | PENDIENTE — `supabase db push` + verificación runtime + ACL |
| F3  | Minor   | "Paridad exacta" del cliente aplica a precedencia; bordes #19/#20/#24 difieren (preexistentes) y `calculateItemCommission` es código muerto.                                                                                                          | Aceptado, documentado                                       |
| F4  | Minor   | QA del borrador impreciso: `CommissionsAuditTable.jsx:14-16` y `useCashierCommissionDetail.js:23` filtran `hasCommission`, por lo que _Nupec Adulto 2kg_ NO figurará en tablas; la exención solo se verá en el export Excel (detailedRows completos). | Ajustar la verificación de QA                               |
| F5  | Manual  | QA visual `npm run dev` (formato `ruleLabel` #24, exención visible en detalle/export).                                                                                                                                                                | PENDIENTE — a cargo del autor                               |

### Veredicto

La **lógica del cambio es correcta y verificable mecánicamente**: los tres casos exigidos se trazan con
evidencia en SQL y cliente, el cambio es quirúrgico, grants seguros, `npm test` 588/588, build OK y
convenciones cumplidas. La rama **no está lista para push/PR todavía**: falta (F1) commitear el trabajo
(5 modificados + 2 nuevos) y (F2) aplicar y validar la migración contra el remoto. Con F1 y F2
resueltos y F4/F5 ajustados, la rama queda aprobada conforme a `PR_REVIEW.md`.

## Informe de Auditoría — RAMA `fix/department-commission-full-propagation` (borrador, 21 sep 2026)

**Alcance:** corrección de la propagación masiva de comisión de departamento en `departmentService.js`
(#51). La regla de negocio objetivo: al actualizar un departamento y confirmar la propagación, **todos**
los productos con `department_id = id` adoptan los nuevos valores de comisión
(`commission_enabled`, `commission_type`, `commission_value`, `commission_percent`); las decisiones
individuales de producto mandan solo hasta la siguiente propagación del departamento. Estado: **trabajo
sin commitear aún**; este informe es borrador a revisar en la PR.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO (cambio quirúrgico):**

- Se eliminó el `select` previo del departamento (`oldDept`) que quedaba como dead code y el bloque
  `if (oldDept)` que añadía tres `.eq` de comisión a la query de `products`. La actualización masiva
  quedó como una sola cadena limpia (`departmentService.js:97-106`):
  `supabase.from("products").update({...}).eq("department_id", id)` — un único `.eq`, sin filtros por
  valores anteriores.
- Sin cambios de contrato: `updateDepartment` sigue devolviendo `{ success, data, error, partial }` y
  `console.error` del `catch` se conserva (`:118`).

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO (caso que rompía la regla ejecutado):**

- Antes: producto con comisión individual distinta a la previa del departamento (ej. exento con
  `commission_enabled=false`, o con `commission_value` propio) no matcheaba los tres `.eq` del filtro
  y **no** se actualizaba en la propagación — quedaba con valores obsoletos. Después: la propagación
  toca todos los productos del departamento; la decisión individual sigue mandando hasta la próxima
  propagación (que la re-impone), tal y como exige la regla.
- Evidencia de no-regresión en el payload: `commission_percent` se mantiene derivado
  (`comType === "percent" && comEnabled ? comVal : 0.0`, `:103-104`) con los mismos defaults de antes
  (`comEnabled=false`, `comType="percent"`, `comVal=0`), por lo que el comportamiento para el caso
  general de propagación es idéntico al previo cuando no existían overrides.
- `propagateToProducts=false` no toca la tabla `products` (el bloque vive dentro de la condición).

**§3 Estado y Contexto Global — SIN CAMBIO:** el service no muta contextos; no se tocan hooks ni
componentes.

**§4 Estilos y UI — SIN CAMBIO:** el diff no toca JSX ni CSS.

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):** sin emojis (barrido de rangos
Unicode sobre los dos archivos: sin resultados; las únicas coincidencias no-ASCII son acentos
españoles); sin `console.log`/`console.warn` nuevos; `console.error` del `catch` conservado; comillas
dobles; EOF newline verificada por byte (`0a` en ambos archivos); ESLint y Prettier `EXIT=0` sobre los
archivos tocados.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` nuevo #51 regla + resolución + cobertura,
`BACKLOG.md` con checkbox nuevo y este informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` **45 archivos / 599 cases** OK (588 previos + 11 de
`departmentService.test.js`); `npm run build:frontend` OK (warning de chunk > 500 kB preexistente).
Suite nueva: propagación a todos los productos (verifica que el único `.eq` sobre `products` es
`["department_id","d1"]` y que no se llama `select`/`maybeSingle` en `departments`), `propagate=false`
sin tocar `products`, defaults con campos ausentes, `commission_percent` en 0 para `amount`, error de
departamento sin tocar productos, error de actualización masiva y excepción inesperada (`console.error`
espiado).

### Notas y límites conscientes

- **Filtro `oldDept` eliminado por completo:** al quitar la condición, el `select` previo quedaba dead
  code; se retiró también (un `select` menos por operación).
- **QA manual pendiente:** verificar en la UI (Productos > Departamentos) que al modificar la comisión
  de un departamento y confirmar la propagación se actualicen productos con comisión propia/exenta y
  que el reporte de comisiones refleje los nuevos valores con `npm run dev`.
- **Pendiente de proceso:** commit + push de la rama para que el CI incremental pueda evaluar el diff
  (mismo hallazgo F1 de ramas previas).

## Informe de Auditoría final — RAMA `fix/department-commission-full-propagation` (21 sep 2026, revisión externa)

**Metodología:** `code-review-quality` + `react-vite-best-practices`. Verificación mecánica previa a la
interpretación (`git diff`, `npm test`, `npm run build:frontend`, barridos de texto y bytes); evidencia
textual por ítem.

### Estado de refs (hallazgo de proceso)

`main` = `HEAD` = `487bb18`; `git diff main...HEAD` queda vacío y `git merge-base main HEAD` = `HEAD`.
**Todo el trabajo vivía sin commitear** en el working tree (4 modificados + 1 archivo nuevo: `BACKLOG.md`,
`KNOWN_ISSUES.md`, `PR_REVIEW.md`, `src/services/products/departmentService.js` y
`src/services/products/departmentService.test.js`). Resuelto en esta sesión: commit + push.

### §0 Bloqueantes de revisión previa — N/A

La rama no responde a bloqueantes previos.

### §1 Funcionalidad y Arquitectura — CUMPLIDO (cambio quirúrgico)

- El diff elimina el `select` previo del depto (`oldDept`) y todo el bloque `if (oldDept)` con los tres
  `.eq` de comisión. La propagación quedó como una sola cadena con un único `.eq`:
  `departmentService.js:97-106` → `supabase.from("products").update({...}).eq("department_id", id)`.
  Verificado mecánicamente: `rg` muestra solo `.eq("id", id)` (dept) y `.eq("department_id", id)`
  (products); sin `select` ni `maybeSingle` sobre `departments`.
- Contrato intacto: `{ success, data, error, partial }`; consumidores (`ProductsContext.jsx:142-144`,
  `useDepartments.js:155,222`) solo leen `result.success`/`result.error`. Un `select` de `departments`
  menos por operación.

### §2 Corrección de Datos y Lógica de Negocio — CUMPLIDO (caso que rompía la regla ejecutado)

- Antes: producto con comisión individual ≠ comisión previa del depto (exenta `commission_enabled=false`,
  otro tipo/valor) no matcheaba los tres `.eq` y quedaba con valores obsoletos. Después: la propagación
  toca **todos** los productos de `department_id = id`; la decisión individual manda hasta la próxima
  propagación (regla #51).
- No-regresión en payload: `commission_percent` (`comType === "percent" && comEnabled ? comVal : 0.0`,
  `:103-104`) y los defaults están en contexto del diff (idénticos a `HEAD`).
- `propagateToProducts=false` no toca `products` (bloque dentro de la condición, `:89-109`); la UI
  (`useDepartments.js:199-210`) solo ofrece el diálogo de sobrescritura si cambió la comisión.

### §3 Estado y Contexto Global — SIN CAMBIO

No se mutan contextos ni hooks.

### §4 Estilos y UI — SIN CAMBIO

El diff no toca JSX ni CSS.

### §5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica)

- Emojis: `rg` de rangos Unicode sobre líneas agregadas → sin resultados (EXIT 1); los únicos no-ASCII
  son acentos españoles.
- `console.log`/`console.warn`: ninguno. `console.error` conservados en los `catch`
  (`departmentService.js:33,118`).
- EOF newline por byte (`od`): `0a` en ambos archivos y en los 3 docs.
- Comillas dobles; ESLint EXIT 0 y Prettier --check EXIT 0 en los dos archivos tocados.

### §6 Documentación — CUMPLIDO

`KNOWN_ISSUES.md` #51 (regla + resolución + cobertura), `BACKLOG.md` checkbox (`:26`), borrador y este
informe final en `PR_REVIEW.md`.

### §7 Calidad/testing — CUMPLIDO

- `npm test`: **45 archivos / 599 tests passed**. Suite nueva `departmentService.test.js` con 11 casos,
  incluida la aserción central `expect(productsQ.eq.mock.calls).toEqual([["department_id","d1"]])`
  (único `.eq` sobre `products`) y `select`/`maybeSingle` de `departments` no llamados.
- `npm run build:frontend`: EXIT 0 (warning de chunk > 500 kB preexistente).

### Hallazgos y estado

| #   | Nivel          | Hallazgo                                                                                                    | Estado                                                                                                                                |
| --- | -------------- | ----------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| F1  | Alto (proceso) | Rama sin commits sobre `main`; CI incremental no evalúa el diff.                                            | RESUELTO — commit + push en esta sesión                                                                                               |
| F2  | Manual         | QA visual `npm run dev` (propagación con productos de comisión individual/exenta + reporte de comisiones).  | PENDIENTE — a cargo del autor                                                                                                         |
| O1  | Bajo           | Interacción #50/#51: la propagación re-impone los valores del depto sobre exenciones individuales.          | **APROBADO — es la regla de negocio objetivo**: la decisión individual manda solo hasta la próxima propagación (decisión 21 sep 2026) |
| O2  | Bajo           | `partial` nunca se setea `true` en `updateDepartment` (depto actualizado + falla masiva → `success:false`). | Documentado como deuda preexistente, fuera del alcance                                                                                |

### Veredicto

La **lógica del cambio es correcta y verificable mecánicamente**: propagación total con un único
`.eq("department_id", id)`, sin queries redundantes a `departments`, contrato intacto, `npm test` 599/599,
build OK, sin emojis/logs de depuración/`!important`, EOF newline y lint/format limpios. Con F1 resuelto
(commit + push) y F2 (QA visual) sin hallazgos, la rama queda **aprobada** conforme a `PR_REVIEW.md`.

## Informe de Auditoría — RAMA `fix/harden-create-sale-transaction-search-path` (23 sep 2026, revisión externa)

**Alcance:** cierre de `KNOWN_ISSUES.md` #49 (SEC-5): las tres sobrecargas de `create_sale_transaction`
(`SECURITY DEFINER`) carecían de `search_path` fijado, dejando un vector de escalada de privilegios
por sombreado de objetos en esquemas del path.

**Metodología:** generación mecanicista de la migración (extracción de los cuerpos desde las fuentes,
sin transcripción manual) + verificación autónoma con diff normalizado de los cuerpos resultantes;
`supabase-postgres-best-practices`; verificación mecánica previa a la interpretación (`npm test`,
`npm run build:frontend`, ESLint, Prettier, barridos de bytes y emojis).

### Estado de refs

`main` = `HEAD` = `feef116`. Trabajo **sin commitear** en el working tree (3 modificados + 1 archivo
nuevo): `KNOWN_ISSUES.md`, `BACKLOG.md`, `supabase/migrations/transactionalRpcsContract.test.js` y la
migración `supabase/migrations/20260923130000_fix_create_sale_transaction_search_path.sql`.

### §1 Funcionalidad y Arquitectura — CUMPLIDO

- Migración nueva `20260923130000_fix_create_sale_transaction_search_path.sql`: `CREATE OR REPLACE` de
  las tres sobrecargas con `SET search_path TO 'public'` a nivel de función (9 y 10 parámetros tomados
  de `20260917200000`; 11 parámetros tomados de `20260921170000`, la variante vigente con
  congelamiento de snapshot de comisión en `sale_details`).
- **Preservación exacta de cuerpos (evidencia durativa):** se escribió un script de extracción basado
  en las firmas y se verificó con un diff normalizado que, al retirar la cláusula `SET` insertada, cada
  cuerpo de la migración nueva es **byte idéntico** a su fuente (9-param, 10-param, 11-param: todos
  `OK` — misma longitud y sin diferencias carácter a carácter). Sin reemplazos manuales de lógica.
- Firme e idempotente: `CREATE OR REPLACE FUNCTION` + `REVOKE`/`GRANT`, aplicable sobre `main`.

### §2 Corrección de Datos y Lógica de Negocio — CUMPLIDO

- La única adición es la cláusula `SET`; `p_user_id := coalesce(auth.uid(), p_user_id)`, la idempotencia
  por `client_sale_token`, el descuento de stock con kits, la inserción de pagos con validación de
  totales y el congelamiento de comisión en `sale_details` quedan intactos.
- Grants reafirmados por sobrecarga: `REVOKE ALL` de `public` y `anon`; `GRANT EXECUTE` solo a
  `authenticated` y `service_role`. Consistente con `20260921170000` (authenticated-only) y con el
  requisito de `service_role` para flujos server-side/documentados en la ACL del RPC transaccional.

### §3 Estado y Contexto Global — SIN CAMBIO

No se tocan hooks, contextos ni el frontend.

### §4 Estilos y UI — SIN CAMBIO

El diff no toca JSX ni CSS.

### §5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica)

- Cero emojis en líneas agregadas (barrido de rangos Unicode sobre `git diff HEAD --`): sin resultados.
- Sin `console.log`/`console.warn` (no aplica: cambios solo en migración SQL y tests).
- EOF newline por byte (`tail -c 1`): `0a` en la migración nueva y en el test de contrato.
- ESLint EXIT 0 sobre ambos tests; Prettier `--check` OK en `transactionalRpcsContract.test.js`
  (el `.sql` no tiene parser de Prettier, consistente con el resto de migraciones).

### §6 Documentación — CUMPLIDO

- `KNOWN_ISSUES.md` #49: estado **resuelto**, con migración, rama, verificaciones y trazabilidad
  (cuerpos byte idénticos vs fuentes).
- `BACKLOG.md`: checkbox `[x]` del ítem de Prioridad Media #49 (`:52`).
- Este informe en `PR_REVIEW.md`.

### §7 Calidad/testing — CUMPLIDO

- `npm test`: **46 archivos / 616 tests passed** (610 previos + 6 nuevos del contrato). Contrastados
  contra el baseline 599/599 de la rama previa (610 tras #50, +6 de este cambio).
- `npm run build:frontend`: EXIT 0 en ~4 s (warning de chunk > 500 kB preexistente).
- Test de contrato `transactionalRpcsContract.test.js` extendido: lee la migración nueva y exige, para
  las tres sobrecargas, el `SET search_path TO 'public'` en el header y los grants REVOKE
  public/anon + GRANT EXECUTE authenticated/service_role (2 grupos `it.each` × 3 sobrecargas).
- `freezeCommissionsSnapshotContract.test.js` sin cambios y verde: lee `20260921170000` (intacta), por
  lo que las aserciones de congelamiento de comisión y grants se conservan.

### Hallazgos y estado

| #   | Nivel       | Hallazgo                                                                                                                                                                                                                                                              | Estado                                                                                                   |
| --- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| F1  | Proceso     | Rama sin commits sobre `main` (`main` = `HEAD`); CI incremental no evalúa el diff.                                                                                                                                                                                    | RESUELTO — commit + push en esta sesión                                                                  |
| F2  | Deployment  | Migración aún no aplicada al remoto (requiere `supabase db push` + verificación de ACL con `\df+`).                                                                                                                                                                   | PENDIENTE — se coordinará en la pasada de despliegue general de migraciones                              |
| F3  | Manual      | QA visual del flujo de venta (idempotencia por `client_sale_token`, congelamiento de comisión) tras el push.                                                                                                                                                          | PENDIENTE — a cargo del autor                                                                            |
| O1  | Observación | `cancel_sale_transaction` y `create_partial_return_transaction` son `SECURITY DEFINER` sin `search_path` fijado (`20260917200000:283,1136`), misma clase de vector SEC-5 que #49; ninguna migración posterior lo corrige.                                             | Registrado como `KNOWN_ISSUES.md` **#53 (Medio / SEC-5, abierto)** — migración correctiva de seguimiento |
| O2  | Observación | Grant a `service_role` es una adición vs. la ACL vigente del 11-param (`20260921170000` solo `authenticated`); no existe cliente service-role para esta RPC en `src/`/`electron/` (solo anon key). Inerte pero correcto bajo el requisito de menor privilegio del PR. | Aceptado, documentado                                                                                    |

### Veredicto

La **ciberseguridad del fix es correcta y verificable mecánicamente**: `search_path` fijado en las
tres sobrecargas con cuerpos byte idénticos a las fuentes (evidencia autónoma), grants mínimos
reafirmados, `npm test` 616/616, build OK y convenciones cumplidas. Con F1 (commit + push) y F2
(push de la migración al remoto) resueltos, la rama queda **aprobada** conforme a `PR_REVIEW.md`.

### Re-auditoría independiente de ciberseguridad (23 sep 2026, auditor externo)

Verificación mecánica de `20260923130000_fix_create_sale_transaction_search_path.sql` (script
`audit_identity.js`: extracción de cuerpos entre `AS $function$` y `$function$;` y comparación
SHA-256 contra las fuentes), independiente del proceso de generación del autor:

- **Byte-identity:** cuerpos 9-param (4.802 B, sha `e2833f8e…b12a`) y 10-param (6.885 B, sha
  `2c2b9540…64e1`) idénticos a `20260917200000`; 11-param (19.994 B, sha `ebb21603…08c4c`) idéntico
  a `20260921170000` (variante vigente con congelamiento de comisión en `sale_details`); cabeceras
  con la cláusula `SET` retirada byte-iguales a las fuentes. Artefactos `nine.sql`/`ten.sql`/
  `eleven.sql` y `gen_migration.js` contenidos íntegros en la migración → **generación mecanicista,
  sin transcripción manual; sin alteración accidental de ventas/comisiones**.
- **Cláusula de seguridad:** las tres sobrecargas tienen `SET search_path TO 'public'` inmediatamente
  después de `SECURITY DEFINER` (regex `/SECURITY DEFINER\s+SET search_path TO 'public'\s+AS \$function\$/`
  → `true` ×3).
- **Lógica de negocio intacta (11-param):** `p_user_id := coalesce(auth.uid(), p_user_id)`, snapshot
  de comisión (`commission_enabled`/`commission_type`/`commission_value`/`commission_amount` con
  herencia `dept_commission_enabled`), idempotencia por `client_sale_token` con `unique_violation`,
  kits y `discount_total`/`notes`.
- **ACL (menor privilegio):** 12 líneas: `REVOKE ALL … FROM public` + `anon` y
  `GRANT EXECUTE … TO authenticated` + `service_role` por sobrecarga; `GRANT … TO anon/public` = **0**.
- **Pruebas:** `npm test` → **46 archivos / 616 tests PASSED**; contratos SQL (2 suites) → 21/21;
  `npm run build:frontend` EXIT 0; ESLint y Prettier EXIT 0. Emojis en líneas agregadas: **0**. EOF
  newline (`0a`) por byte en los 5 archivos tocados.

**Hallazgo nuevo → `KNOWN_ISSUES.md` #53:** `cancel_sale_transaction` y
`create_partial_return_transaction` siguen como `SECURITY DEFINER` sin `search_path` fijado
(`20260917200000:283,1136`), misma clase de vector SEC-5 que #49; registro abierto con migración
correctiva de seguimiento propuesta. **No bloquea este PR** (fuera del alcance declarado de #49).

## Informe de Auditoría — RAMA `fix/harden-cancel-and-return-search-path` (23 sep 2026, revisión externa)

**Alcance:** cierre de `KNOWN_ISSUES.md` #53 (SEC-5): `cancel_sale_transaction` y
`create_partial_return_transaction` (`SECURITY DEFINER`) carecían de `search_path` fijado, misma
clase de vector de escalada de privilegios por sombreado de objetos que #49. Con esta corrección se
cierra al 100% la familia SEC-5 en todos los RPCs transaccionales de venta del proyecto.

**Metodología:** generación mecanicista de la migración (extracción de los cuerpos desde las fuentes,
sin transcripción manual) + verificación autónoma con diff normalizado y SHA-256 de los cuerpos
resultantes; `supabase-postgres-best-practices`; verificación mecánica previa a la interpretación
(`npm test`, `npm run build:frontend`, ESLint, barridos de bytes y emojis).

### Estado de refs

`main` = `HEAD` = `7ec3961` limpio; rama nueva `fix/harden-cancel-and-return-search-path`. Trabajo sin
commitear en el working tree (3 modificados + 1 archivo nuevo): `KNOWN_ISSUES.md`, `BACKLOG.md`,
`supabase/migrations/transactionalRpcsContract.test.js` y la migración
`supabase/migrations/20260923140000_fix_cancel_and_return_search_path.sql`.

### §1 Funcionalidad y Arquitectura — CUMPLIDO

- Migración nueva `20260923140000_fix_cancel_and_return_search_path.sql`: `CREATE OR REPLACE` de las
  dos funciones con `SET search_path TO 'public'` a nivel de función (ambos cuerpos tomados de
  `20260917200000_harden_transactional_rpcs.sql`, líneas 280 y 1133).
- **Preservación exacta de cuerpos (evidencia durativa):** script de generación que extrae cada
  definición desde `CREATE OR REPLACE FUNCTION` hasta su `$function$;`, inserta solo la cláusula
  `SET` y reensambla la migración. Verificación autónoma con diff normalizado (retirando la línea
  `SET` insertada) y SHA-256 de los cuerpos entre `AS $function$` y `$function$;`:
  - `cancel_sale_transaction`: cuerpo **8.155 B** - sha `76febb3a46a8793f9e31cd47b4c34c744e53403efdeadde627b0eb60ff3b29da` - idéntico fuente y nueva.
  - `create_partial_return_transaction`: cuerpo **9.230 B** - sha `502b37869c9ceb4a2b85d8b779e94a031acc5ebc3d55840db92a30b30772fc32` - idéntico
    fuente y nueva.
  - Cabeceras con la cláusula `SET` retirada byte-iguales a las fuentes. Sin reemplazos manuales de
    lógica de inventario, kits, estados ni cálculo de reembolsos.
- Firme e idempotente: `CREATE OR REPLACE FUNCTION` + `REVOKE`/`GRANT`, aplicable sobre `main`.

### §2 Corrección de Datos y Lógica de Negocio — CUMPLIDO

- La única adición es la cláusula `SET`; la lógica interna queda intacta: en `cancel_sale_transaction`
  la derivación de `p_user_id := coalesce(auth.uid(), p_user_id)`, reversión de puntos de
  recompensa/ganados, reincorporación de stock (incl. componentes de kit por `sale_kit_items`) y la
  inserción del reembolso en `sale_returns`; en `create_partial_return_transaction` la validación de
  la venta, el cálculo de `v_total_refund`, la restitución de inventario (producto/kit) con
  `inventory_movements` tipo `'return'` y el `update` de `sale_returns.total_refund`.
- Grants reafirmados por función (8 sentencias): `REVOKE ALL` de `public` y `anon`; `GRANT EXECUTE`
  solo a `authenticated` y `service_role`. Consistente con `20260923130000` y con la ACL del resto de
  RPCs transaccionales (menor privilegio; sin `GRANT` a `anon`/`public`). El archivo fuente
  (`20260917200000`) no traía REVOKE/GRANT para ninguna de las dos, por lo que esta migración normaliza
  la ACL por primera vez.

### §3 Estado y Contexto Global — SIN CAMBIO

No se tocan hooks, contextos ni el frontend.

### §4 Estilos y UI — SIN CAMBIO

El diff no toca JSX ni CSS.

### §5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica)

- Cero emojis en líneas agregadas (barrido de rangos Unicode sobre `git diff HEAD --`): sin resultados;
  los únicos no-ASCII son acentos españoles.
- Sin `console.log`/`console.warn` (no aplica: cambios solo en migración SQL, tests y docs).
- EOF newline por byte (`tail -c 1` / `od`): `0a` en la migración nueva y en el test de contrato.
- ESLint EXIT 0 sobre `transactionalRpcsContract.test.js`; el `.sql` no tiene parser de Prettier
  (consistente con el resto de migraciones).

### §6 Documentación — CUMPLIDO

- `KNOWN_ISSUES.md` #53: estado **resuelto**, con migración, rama, resolución y trazabilidad (cuerpos
  byte-idénticos vs fuentes y cierre total de la familia SEC-5).
- `BACKLOG.md`: checkbox `[x]` del ítem de Prioridad Media #53.
- Este informe en `docs/PR_AUDIT_HISTORY.md`.

### §7 Calidad/testing — CUMPLIDO

- `npm test`: **46 archivos / 620 tests passed** (616 del baseline previo + 4 nuevos del contrato).
  Contrastados contra el baseline 616/616 de la rama #49.
- `npm run build:frontend`: EXIT 0 en ~4 s (warning de chunk > 500 kB preexistente).
- Test de contrato `transactionalRpcsContract.test.js` extendido: lee la migración nueva
  (`20260923140000`) y exige, para `cancel_sale_transaction` y
  `create_partial_return_transaction`, el `SET search_path TO 'public'` en el header y los grants
  REVOKE public/anon + GRANT EXECUTE authenticated/service_role (2 grupos `it.each` × 2 funciones).
- `freezeCommissionsSnapshotContract.test.js` y las aserciones previas del contrato sin cambios y
  verdes.

### Hallazgos y estado

| #   | Nivel      | Hallazgo                                                                                                                                   | Estado                                                                                                 |
| --- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------ |
| F1  | Proceso    | Rama sin commits sobre `main`; trabajo sin commitear en el working tree.                                                                   | RESUELTO — commit de esta sesión aplicado y pushed a `origin/fix/harden-cancel-and-return-search-path` |
| F2  | Deployment | Migración aún no aplicada al remoto (requiere `supabase db push` + verificación de ACL con `\df+`).                                        | PENDIENTE — se coordinará en la pasada de despliegue general de migraciones                            |
| F3  | Manual     | QA visual del flujo de cancelación y devolución parcial tras el push.                                                                      | PENDIENTE — a cargo del autor                                                                          |
| F4  | Proceso    | Longitudes/hashes iniciales del informe no reproducibles con extracción estándar del cuerpo; falta hash completo en la evidencia durativa. | RESUELTO — hashes SHA-256 definitivos consignados en §1                                                |

### Veredicto

La **ciberseguridad del fix es correcta y verificable mecánicamente**: `search_path` fijado en ambas
funciones con cuerpos byte-idénticos a las fuentes (evidencia autónoma por SHA-256), grants mínimos
reafirmados, `npm test` 620/620, build OK y convenciones cumplidas. Con F1 (commit + push) y F2
(push de la migración al remoto) resueltos, la rama queda **aprobada** conforme a `PR_REVIEW.md`. Con
esto la familia de vectores SEC-5 queda cerrada al 100% en los procedimientos transaccionales de venta.

---

## Informe de Auditoría — RAMA `feature/atomic-product-kits-rpc` (23 de septiembre de 2026)

**Alcance:** migración de las operaciones compuestas de Kits de Productos de transacciones
compensatorias en el frontend a RPCs atómicas en Supabase (cierre del lado Kits de
`KNOWN_ISSUES.md` #5). Archivos: migración nueva
`supabase/migrations/20260923150000_create_product_kits_rpcs.sql`, test de contrato nuevo
`supabase/migrations/productKitsRpcsContract.test.js`, y refactor de
`src/components/ProductsComponents/PageProducts/ProductsPromotions/services/productKitsService.js`
(+ su test). Rama creada sobre `main` (`567911e`); sin commits aún.

### Veredicto por sección

**§0 Bloqueantes de revisión previa — RESUELTO (con evidencia):**

- Objetivo de cierre marcado explícito en el diff: `KNOWN_ISSUES.md` #5 — parte Kits resuelta
  (migración `20260923150000`), parte Importación Masiva queda documentada como pendiente
  (no se toca `productsImportService.js` en esta rama).
- Se conservó el contrato público del servicio: `createNewKitTransaction(kitData, selectedProducts)`,
  `updateKitTransaction(editingKit, kitData, selectedProducts)` y
  `softDeleteKitTransaction(kitId, kitProductId)` — mismos nombres, argumentos y retorno `true`
  (consumidores en `useProductsPromotions.js` sin cambios).

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- ACID nativo: `create_kit_transaction` inserta `public.products` +
  `public.product_kits` + `product_kit_items` en una sola transacción
  (`20260923150000_create_product_kits_rpcs.sql:5-90`); cualquier `raise exception` (validaciones de
  barcode/nombre/precio/max_kits/items en `:29-43`) o violación de constraint revierte todo, igual
  que en el patrón `create_sale_transaction`/`create_transfer_order`.
- `update_kit_transaction` reemplaza items por delete+reinsert dentro de la misma transacción
  (`:118-158`); `delete_kit_transaction` soft-deletea producto (`status=false`) y kit
  (`is_active=false`) atómicamente (`:181-203`).
- DIP respetado: el servicio sigue siendo la única puerta de persistencia para la vista de
  Promociones; no se importa `supabase` en componentes.
- Los métodos de solo lectura (`fetchKits`, `fetchKitItems`, `checkKitDuplicates`,
  `toggleKitStatus`, `fetchActiveNonKitProducts`) quedan byte-idénticos (sin diff en el bloque).

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:**

- Los defaults SQL replican exactamente los valores que enviaba el frontend al insertar
  (`sale_type 'unidad'`, `unit 'pieza'`, `cost_price 0`, `tax 16`, `commission_enabled false`,
  `commission_percent 0`, `is_kit true`, `tracks_inventory false`, `is_global true`).
- Normalización tolerante: `name`/`description`, `sale_price`/`price` y
  `component_product_id`/`product_id`/`id` ambos aceptados, pero el cliente solo envía las claves
  canónicas (verificado por contrato: `productKitsRpcsContract.test.js`).
- Caso único esperado de error: la UNIQUE `products_barcode_key` sigue aplicando en `products`;
  sin ambigüedad de datos.

**§3 Estado y Contexto Global — SIN CAMBIO:** `productKitsService` no muta contextos compartidos; el
consumo vía `useProductsPromotions.js` es idéntico.

**§4 Estilos y UI — SIN CAMBIO de JSX/CSS en el diff.**

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):**

- Eliminados los tres `console.error("ALERTA CRÍTICA...")` del frontend junto con los rollbacks; no
  quedan `console.log`/`console.warn` nuevos.
- Sin emojis (revisión de rango Unicode sobre el diff, sin resultados).
- EOF newline presente en los 4 archivos nuevos/modificados (bits verificados: `0x0a` final).

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #5 (parte Kits resuelta + referencia a la
migración y al contrato), `BACKLOG.md` (ítem #5 reetiquetado a solo Importación), y este informe;
la tabla de migraciones de `docs/SUPABASE_MIGRATIONS.md` se actualiza con la fila
`20260923150000`.

**§7 Calidad/testing — CUMPLIDO:** suite completa `npm test` 636/636 (47 archivos; previo 620/620 en
la rama anterior), `npm run build:frontend` OK (warning de chunk preexistente), `npx eslint` sin
hallazgos sobre el servicio, su test y el contrato.

### Micro-pase de seguridad (skill security-best-practices, 23 sep 2026)

Alcance: migración SQL nueva (una función por operación) + service refactor (network layer). Sin
nueva superficie DOM/redirect/postMessage.

- **SEC-GRANT-003 — PASS.** Los grants heredan el patrón endurecido del repo: cada RPC declara
  `SECURITY DEFINER` con `SET search_path TO 'public'` (`:9,91,178`), REVOKE `EXECUTE` de
  `public`/`anon` (`:207-208,212-213,217-218`) y GRANT solo a `authenticated`/
  `service_role` (`:209-210,214-215,219-220`). El llamador autenticado pasa por `authenticated`; la
  anon key no puede invocarlas.
- **SEC-SQLI-003 — PASS (SQL injection):** parámetros tipados `jsonb`/`uuid` deserializados con
  operadores `->>` y casting explícito; no hay concatenación de strings en los `insert`/`update`.
- **SEC-AUTHZ-003 — PASS (broadly):** como en el resto de las RPCs transaccionales del repo
  (`create_sale_transaction`), las nuevas funciones no validan rol granular — riesgo aceptado y
  documentado en `KNOWN_ISSUES.md` #13 (hardening sin habilitar RLS). No se introduce regresión vs
  el baseline.

### Hallazgos y estado

| #   | Nivel           | Hallazgo                                                                                                                                                                                       | Estado                                                                      |
| --- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| F1  | Proceso         | Rama sin commits sobre `main`; trabajo sin commitear en el working tree.                                                                                                                       | PENDIENTE — sigue el flujo de commit + push del autor                       |
| F2  | Deployment      | Migración no aplicada al remoto (requiere `supabase db push` y verificación de ACL con `\df+` de las 3 funciones).                                                                             | PENDIENTE — se coordinará en la pasada de despliegue general de migraciones |
| F3  | Manual          | QA visual del flujo crear/editar/desactivar kit en Promociones tras el push.                                                                                                                   | PENDIENTE — a cargo del autor                                               |
| F4  | Riesgo aceptado | `update_kit_transaction` borra e reinserta `product_kit_items` en la misma transacción: si un componente deja de existir (FK), la transacción revierte completa — comportamiento ACID deseado. | ACEPTADO                                                                    |

### Veredicto

La refactorización cumple el objetivo del cierre de #5 (Kits): ACID nativo reemplaza a las
transacciones compensatorias, con contrato SQL cliente↔BD verificado por test, grants mínimos y
`search_path` fijado en las 3 RPCs. Suite 636/636, build OK, convenciones y documentación al día.
Con F1 (commit + push) y F2 (push de la migración al remoto) resueltos, la rama queda **aprobada**
conforme a `PR_REVIEW.md`. La parte restante del ítem #5 (Importación Masiva) queda abierta en
`KNOWN_ISSUES.md` y `BACKLOG.md`.

## Informe de Auditoría — RAMA `feature/atomic-products-import-rpc` (borrador, 23 de septiembre de 2026)

**Alcance:** cierre del lado Importación Masiva de `KNOWN_ISSUES.md` #5: migración de las
operaciones compuestas de la importación de productos de transacciones compensatorias en el
frontend a una RPC atómica en Supabase. Archivos: migración nueva
`supabase/migrations/20260923160000_create_products_import_rpc.sql`, test de contrato nuevo
`supabase/migrations/productsImportRpcContract.test.js`, y refactor de
`src/components/ProductsComponents/PageProducts/ProductsImport/services/productsImportService.js`
(+ su test). Rama creada sobre `main` (`1eb5657`); sin commits aún.

### Veredicto por sección

**§0 Bloqueantes de revisión previa — RESUELTO (con evidencia):**

- Objetivo de cierre marcado explícito en el diff: `KNOWN_ISSUES.md` #5 — parte Importación resuelta
  con la migración `20260923160000`; con esto el ítem #5 queda **resuelto en su totalidad**
  (Kits `20260923150000` + Importación `20260923160000`).
- Se conservó el contrato público del servicio: `processImportTransaction(validRows, branchId,
allBranches, departmentMap)` — mismos nombres, argumentos y shape de retorno
  (`{ createdProductsCount, createdInventoriesCount }`); el consumidor `useProductsImport.js:212`
  no cambia.

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- ACID nativo: `import_products_transaction` inserta `public.products` y
  `public.branch_inventory` en una sola transacción
  (`20260923160000_create_products_import_rpc.sql:14-118`); cualquier `raise exception`
  (barcode/nombre obligatorios en `:58-66`) o violación de constraint revierte todo.
- Reproducción exacta de la lógica previa del frontend: por fila inserta producto; si
  `tracks_inventory`, inventario de la sucursal actual (`p_branch_id`) con datos reales
  (stock/min/max/has_been_stocked) y — para productos `is_global` — una fila inicial por sucursal de
  `p_all_branches` (stock 0, `is_active true`, snapshot de cost/sale price); para no-globales solo
  `p_branch_id` (`:70-106`).
- DIP respetado: el servicio sigue siendo la única puerta de persistencia para la vista de
  Importación; no se importa `supabase` en componentes.
- Los métodos de solo lectura/validación (`fetchValidationData`, `fetchBranchesAndDepartments`,
  `createMissingDepartments`) quedan byte-idénticos (sin diff en el bloque).

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:**

- El mapeo de `department_id` del cliente conserva exactamente la semántica anterior
  (`item.department_name ? departmentMap[item.department_name.toLowerCase()] || null : null`) y se
  delega a la BD como `(v_product ->> 'department_id')::uuid`.
- Los defaults SQL replican los valores que se infieren en la lectura de cada fila (`sale_type
'unidad'`, `unit 'pieza'`, `tax 16`, `status true`, `is_global true`, `is_kit false`,
  `commission_type 'percent'`), sin cambiar lo que el frontend ya enviaba explícitamente.
- Caso único esperado de error: la UNIQUE `products_barcode_key` (o cadenas/checks de
  `products`/`branch_inventory`) sigue aplicando dentro de la transacción — sin ambigüedad de datos.

**§3 Estado y Contexto Global — SIN CAMBIO:** `productsImportService` no muta contextos compartidos;
el consumo vía `useProductsImport.js` es idéntico.

**§4 Estilos y UI — SIN CAMBIO de JSX/CSS en el diff.**

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):**

- Eliminado el `console.error("ALERTA CRÍTICA...")` del frontend junto con el bloque de rollback
  manual; no quedan `console.log`/`console.warn` nuevos.
- Sin emojis (revisión de rango Unicode sobre el diff, sin resultados).
- EOF newline presente en los 4 archivos nuevos/modificados (bits verificados: `0x0a` final).

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #5 (estado resuelto en su totalidad, con
resolución de Importación), `BACKLOG.md` (ítem #5 marcado `[x]`), `docs/SUPABASE_MIGRATIONS.md`
(fila `20260923160000`) y este informe.

**§7 Calidad/testing — CUMPLIDO:** suite completa `npm test` 643/643 (previo 636/636), con +2 tests
netos en `productsImportService.test.js` (los 6 casos de `processImportTransaction` reescritos para
la RPC — payload, mapeo de `department_id`, `p_all_branches` para globales, propagación de errores
sin rollback manual — reemplazan los 4 previos de insert/rollback) y +5 en
`supabase/migrations/productsImportRpcContract.test.js` (firma, tipos, search_path, grants y
cross-check cliente↔BD). `npm run build:frontend` OK (warning de chunk preexistente), `npx eslint`
sin hallazgos sobre el servicio, su test y el contrato.

### Micro-pase de seguridad (skill security-best-practices, 23 sep 2026)

Alcance: migración SQL nueva (una función) + service refactor (network layer). Sin nueva superficie
DOM/redirect/postMessage.

- **SEC-GRANT-003 — PASS.** La RPC declara `SECURITY DEFINER` con `SET search_path TO 'public'`
  (`:20-22`), REVOKE `EXECUTE` de `public`/`anon` (`:133-134`) y GRANT solo a
  `authenticated`/`service_role` (`:135-136`). El llamador autenticado pasa por `authenticated`; la
  anon key no puede invocarla.
- **SEC-SQLI-003 — PASS (SQL injection):** parámetros tipados `jsonb`/`uuid` deserializados con
  operadores `->>` y casting explícito; no hay concatenación de strings en los `insert`.
- **SEC-AUTHZ-003 — PASS (broadly):** como en el resto de las RPCs transaccionales del repo, la
  función no valida rol granular — riesgo aceptado y documentado en `KNOWN_ISSUES.md` #13 (hardening
  sin habilitar RLS). No se introduce regresión vs el baseline.

### Hallazgos y estado

| #   | Nivel           | Hallazgo                                                                                                                                                                     | Estado                                                                      |
| --- | --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| F1  | Proceso         | Rama sin commits sobre `main`; trabajo sin commitear en el working tree.                                                                                                     | PENDIENTE — sigue el flujo de commit + push del autor                       |
| F2  | Deployment      | Migración no aplicada al remoto (requiere `supabase db push` y verificación con `\df+ import_products_transaction`).                                                         | PENDIENTE — se coordinará en la pasada de despliegue general de migraciones |
| F3  | Manual          | QA visual del flujo de importación masiva (CSV con productos tracks/globales) tras el push.                                                                                  | PENDIENTE — a cargo del autor                                               |
| F4  | Riesgo aceptado | El contrato SQL replica la lógica previa del frontend (incluido el lookup de `department_id` por `department_name.toLowerCase()` sin strippear acentos, quirk preexistente). | ACEPTADO — se conservó byte-idéntico a propósito                            |

### Veredicto

La refactorización cierra por completo el ítem `KNOWN_ISSUES.md` #5: la importación masiva pasa a
ACID nativo vía `import_products_transaction`, con contrato SQL cliente↔BD verificado por test,
grants mínimos, `search_path` fijado y eliminación total de los rollbacks compensatorios del
frontend. Suite 643/643, build OK, convenciones y documentación al día. Con F1 (commit + push) y F2
(push de la migración al remoto) resueltos, la rama queda **aprobada** conforme a `PR_REVIEW.md`.

## Informe de Auditoría — RAMA `chore/deploy-supabase-migrations-and-sync-schema` (23 de septiembre de 2026)

**Alcance:** despliegue al remoto (`zshftroziapkelhlmghf`) del paquete de 4 migraciones acumuladas
pendientes + regeneración de `SCHEMA.md` y cierre documental de los estados pendientes. Migraciones:
`20260923130000_fix_create_sale_transaction_search_path.sql` (#49),
`20260923140000_fix_cancel_and_return_search_path.sql` (#53),
`20260923150000_create_product_kits_rpcs.sql` (#5 Kits) y
`20260923160000_create_products_import_rpc.sql` (#5 Importación). Rama creada sobre `main`
(`8694dbc`, limpio).

### Veredicto por sección

**§0 Bloqueantes de revisión previa — RESUELTO (con evidencia):**

- Las 4 migraciones responden a hallazgos registrados con severidad en `KNOWN_ISSUES.md` (#49, #53
  SEC-5; #5 kits/importación) y a los F2 de Deployment abiertos en los informes previos de Kits e
  Importación. Se confirma el objetivo de cierre en el diff: todos quedan cerrados en esta pasada.
- La preferencia de los informes previos era coordinar el `supabase db push` en "la pasada general de
  despliegue" — ejecutada aquí el 23 sep 2026.

**§1 Funcionalidad y Arquitectura — CUMPLIDO:**

- `supabase migration list` pre-despliegue: 21 versiones aplicadas en el remoto (incluyendo el baseline) y 4 migraciones locales pendientes, sin divergencias en las versiones previas. `db push --dry-run`
  confirmó que la pass solo listaba esas 4 (no se ejecutó DDL fuera del paquete; los archivos de
  contrato `.test.js` en `supabase/migrations/` se saltan por patrón de nombre de la CLI — esperado).
- `supabase db push --yes` aplicó las 4; `migration list` post-push: 25 versiones alineadas
  Local = Remote (baseline `00000000000000` aplicado en ambos lados, sin `migration repair` extra).
- `SCHEMA.md` regenerado desde el remoto con `supabase/scripts/schema_introspection.sql`
  (solo lectura, 7 consultas vía Management API `database/query`): 50 tablas, 37 funciones,
  114 índices, 9 triggers, 13 tablas con RLS activo, 31 políticas. Se incorporan las tablas
  `sale_kit_items`, `sale_return_items`, `sale_returns`, `system_settings` y `user_sessions`, el
  snapshot de comisión en `sale_details` (`commission_enabled/type/value/amount`) y el inventario RPC
  completo.

**§2 Corrección de Datos y Lógica de Negocio — CUMPLIDO:**

- Verificación de las 9 funciones transaccionales en el remoto (introspección): todas quedaron
  `SECURITY DEFINER`, `SET search_path TO 'public'` y ACL solo `postgres` (owner) +
  `authenticated` + `service_role`, sin `anon` ni `PUBLIC`: `create_sale_transaction` (3
  sobrecargas), `cancel_sale_transaction`, `create_partial_return_transaction`,
  `create_kit_transaction`, `update_kit_transaction`, `delete_kit_transaction` e
  `import_products_transaction`. Se confirmó el comentado "congelamiento de snapshot" real en
  `sale_details` (migración `20260921170000`): la columna se llama `commission_amount`
  — no existe `commission_frozen` (instrucción/fuente descartada, se documenta el estado real).
- `migration list` no reporta divergencias: el remoto quedó idéntico al histórico local versionado.

**§3 Estado y Contexto Global — SIN CAMBIO:** el despliegue no altera contexto en runtime;
regenera únicamente documentos de inventario (`SCHEMA.md`, `KNOWN_ISSUES.md`,
`docs/SUPABASE_MIGRATIONS.md`, este historial).

**§4 Estilos y UI — SIN CAMBIO de JSX/CSS en el diff** (solo markdown/README).

**§5 Convenciones Estrictas y Logs — CUMPLIDO (verificación mecánica):**

- Sin secretos en el diff: no se expusieron `SUPABASE_SERVICE_ROLE_KEY`, valores `.env`, tokens
  (el access token del CLI se usó solo desde el keychain/`/tmp` con `chmod 600`, fuera del repo,
  y se elimina al cierre). Los nombres de variables y el flujo quedan referenciados en
  `docs/ENV_VARIABLES.md`, nunca los valores.
- Sin emojis en archivos tocados (revisión de rango Unicode).
- EOF newline (`0x0a`) presente en los archivos modificados.

**§6 Documentación — CUMPLIDO:** `SCHEMA.md` regenerado; `KNOWN_ISSUES.md` con estados cerrados
(#5 kits + importación, #21, #29, #49, #53 con nota de despliegue y verificación); filas completas
de las 5 migraciones que faltaban en `docs/SUPABASE_MIGRATIONS.md` + registro de despliegue del
23 sep 2026; entrada de esta auditoría en `docs/PR_AUDIT_HISTORY.md`; `PR_REVIEW.md` intacto (guía
§0–§7).

**§7 Calidad/testing — CUMPLIDO:** `npm test` 643/643 y `npm run build:frontend` OK (warning de
chunk preexistente). Sin código productivo en el diff, solo verificaciones mecánicas y doc.

### Micro-pase de seguridad (skill security-best-practices, 23 sep 2026)

Alcance: despliegue de 4 migraciones SQL y regeneración de documentación. Sin nueva superficie
DOM/redirect/postMessage.

- **SEC-GRANT-004 — PASS (verificación remota).** Las 4 migraciones declaraban REVOKE de
  `public`/`anon` + GRANT solo `authenticated`/`service_role`; la introspección del remoto post-push
  confirma el estado efectivo de las 9 funciones transaccionales (sin `anon`/`PUBLIC` en ACL).
- **SEC-DEFINER-006 — PASS (verificación remota).** Las 9 funciones quedaron `SECURITY DEFINER` con
  `SET search_path TO 'public'` a nivel de función — cierra por introspección la familia de vectores
  SEC-5 (#49/#53) en el entorno real, no solo en los archivos de migración.
- **SEC-SQLI-004 — PASS:** sin SQL dinámico nuevo; las RPCs desplegadas usan parámetros tipados
  (`jsonb`/`uuid`/`numeric`) y casting explícito.
- **SEC-SECRETS-005 — PASS:** grep del diff sin secretos/credenciales; el despliegue se realizó con
  el token de la CLI desde el keychain (nunca en el repo).

### Hallazgos y estado

| #   | Nivel         | Hallazgo                                                                                                           | Estado                                                                       |
| --- | ------------- | ------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| F1  | Deployment    | Migraciones acumuladas sin aplicar al remoto (#49, #53, #5 kits, #5 importación).                                  | RESUELTO — `supabase db push` 23 sep 2026; `migration list` alineado (25/25) |
| F2  | Documentación | `SCHEMA.md` desactualizado (24 ago 2026) sin tablas de kits/devoluciones/config ni RPCs nuevas.                    | RESUELTO — regenerado desde el remoto                                        |
| F3  | Documentación | Estados "pendiente de aplicar al remoto" stale en `KNOWN_ISSUES.md` (#5, #21, #29).                                | RESUELTO — actualizados a aplicados/verificados                              |
| F4  | Deployment    | Sin `psql`/`pg_dump` local y sin Docker daemon: `supabase db dump --linked` no disponible.                         | ACEPTADO — workaround con Management API `database/query` (solo lectura)     |
| F5  | Manual        | QA visual de kits en Promociones y de importación CSV tras el push (heredado de los informes de Kits/Importación). | PENDIENTE — a cargo del autor                                                |

### Veredicto

La pasada de despliegue del 23 sep 2026 cierra sin divergencias el remoto vs el histórico versionado
(`supabase migration list` 25/25 alineados), verifica por introspección el endurecimiento completo
de las 9 funciones transaccionales (SECURITY DEFINER + `search_path` fijado + ACL sin
anon/PUBLIC) y deja `SCHEMA.md`, `KNOWN_ISSUES.md` y `docs/SUPABASE_MIGRATIONS.md` al día.
Suite 643/643, build OK, convenciones y documentación al día. Con F1–F4 resueltos (F5 manual
pendiente, no bloqueante), la rama queda **aprobada** conforme a `PR_REVIEW.md`.

---

## Informe de Auditoría — RAMA `refactor/products-promotions-modularization` (borrador, 23 sep 2026)

**Alcance:** descomposición del último god component pendiente de la tabla del ítem #3,
`src/components/ProductsComponents/PageProducts/ProductsPromotions/ProductsPromotions.jsx` (346
líneas). Alcance estricto: solo las vistas presentacionales; no se tocan `useProductsPromotions.js`,
`useKitProductSearch.js`, `productKitsService.js` ni `ProductsPromotions.module.css`. Estado:
**trabajo sin commitear aún**; este informe es borrador a revisar en la PR.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO (playbook `ProductsModify`/`RewardModal`):**

- Cinco vistas presentacionales en `components/` que comparten `ProductsPromotions.module.css` y
  reciben únicamente los props que consumen (ISP): `KitFormSection` (formColumn: barcode con
  `barcodeInputRef`, descripción, precio, `max_kits_per_sale`, `summaryBox` de ahorro y botón
  `F10 - Buscar producto`), `KitSelectedProductsSection` (listColumn: lista de productos del kit,
  selección activa y cambio de cantidad), `KitActionsSection` (actionsSection: guardar/actualizar,
  limpiar y remover seleccionado), `KitRegisteredListSection` (card de kits registrados con badges
  activo/inactivo y acciones editar/desactivar/eliminar) y `KitProductSearchModal` (extraído del JSX
  inline original, líneas 271-343, sin cambios: consume `useKitProductSearch`).
- `ProductsPromotions.jsx` bajó de **346 a 113 líneas** (<120) y quedó como orquestador declarativo:
  consume `useProductsPromotions()` y ensambla header + card principal (form + selected + actions) +
  card secundaria (registrados) + `KitProductSearchModal` + `AppModal`. No importa `supabase` (DIP) y
  sin lógica de negocio en el JSX (SRP). Límite de líneas §1: todos los archivos del módulo < 400.

**§2 Corrección de Datos y Lógica de Negocio — SIN CAMBIO:** el contrato del hook es idéntico; todas
las fórmulas (`selectedProductsTotal`, `kitDiscount`, `kitDiscountPercent`, totales por fila) viven
en `useProductsPromotions.js`/JSX de las vistas sin alterar. Ningún cálculo se tocó.

**§3 Estado y Contexto Global — SIN CAMBIO:** las mismas props del hook se reparten entre las vistas;
no se muta contexto global ni se agrega estado nuevo. La posición de `AppModal` y
`KitProductSearchModal` como hijos directos de `styles.container` (hermanos de `styles.innerContainer`) se conserva idéntica al original.

**§4 Estilos y UI — SIN CAMBIO:** no se agregó CSS; las cinco vistas reutilizan exclusivamente clases
existentes de `ProductsPromotions.module.css`. Clases dinámicas sin espacios colgantes
(`...filter(Boolean).join(" ")`), mismas que en `main`.

**§5 Convenciones Estrictas y Logs — CUMPLIDO:** sin emojis (barrido de rango Unicode en los 6
archivos); sin `console.log`/`console.warn` nuevos; los `console.error` se conservan en los hooks
(no tocados); comillas dobles, EOF newline y `prettier --check` verde en los 6 archivos tocados.

**§6 Documentación — CUMPLIDO:** `KNOWN_ISSUES.md` #3 marcado 100% resuelto (tabla + estado +
bitácora), `BACKLOG.md` actualizado y este informe anexado; `PR_REVIEW.md` intacto como guía §0-§7.

**§7 Calidad/testing — CUMPLIDO:** `npm test` **643/643** y `npm run build:frontend` EXIT 0;
`npx eslint` sobre los 6 archivos nuevos/tocados sin errores (0); sin cambios funcionales, por lo
que no se requieren tests nuevos (las vistas son presentacionales, coherente con el stance del
proyecto de no testear UI).

### Notas y límites conscientes

- **Prettier:** el módulo `ProductsPromotions.jsx` incumplía `prettier --check` en `main` (igual que
  el resto del módulo); los 6 archivos tocados se dejaron formateados íntegros porque el CI
  incremental verifica el archivo completo (churn acotado a los archivos del refactor).
- **QA visual pendiente:** grid de dos columnas, summary de ahorro, selector de fila, badges de
  estado y flujo F10 deben verificarse en la UI con `npm run dev` antes de cerrar la PR.

---

## Doble Auditoría — RAMA `fix/code-quality-and-runtime-bugs` (25 de septiembre de 2026)

**Alcance:** remediación de los ítems técnicos #56, #57 y #58 de `KNOWN_ISSUES.md`. Base:
`0c51210`. La rama quedó sujeta a **dos auditorías independientes**: la primera sobre los cuatro
commits de remediación, y una segunda, posterior, sobre el diff de remediación. Ambas están
registradas aquí.

### Serie 1 — Auditoría inicial (4 commits)

| Commit    | Alcance                                                                           | Diff                  |
| --------- | --------------------------------------------------------------------------------- | --------------------- |
| `8892134` | #56 — errores de lint en runtime, `no-unsafe-finally`, mutación de refs en render | 10 archivos, +69/−56  |
| `0dc79f3` | #57 — retiro de `console.log`/`console.warn` de depuración                        | 5 archivos, +11/−61   |
| `4b1b508` | #58 — pseudo-iconos tipográficos `✓`/`✕` reemplazados por SVG del catálogo        | 22 archivos, +193/−13 |
| `8b0d491` | #56/#57/#58 marcados como resueltos en `KNOWN_ISSUES.md` y `BACKLOG.md`           | 2 archivos, +75/−6    |

Total del primer pase: 36 archivos, +348/−136.

### Serie 2 — Auditoría de la remediación y resolución de bloqueantes

La segunda auditoría halló que la remediación estaba incompleta en cinco puntos y que tres
afirmaciones de la documentación no se sostenían contra el código. Todo se resolvió con evidencia
ejecutable, no por inspección visual.

**B1 — Violación de Prettier introducida (RESUELTO).** `AppModal.module.css` incumplía
`prettier --check`, por lo que el gate incremental de CI quedaba en rojo. Corregido con
`prettier --write`; el archivo dejó de aparecer entre los archivos con problemas de estilo.

**B2 — Errores de ESLint ajenos al punto 5 (RESUELTO).** Quedaban dos errores de la serie inicial
que no eran instancias de `react-hooks/set-state-in-effect`:

- `no-undef` sobre `HTMLButtonElement` en anotaciones de tipo: se añadió
  `languageOptions.globals` con `HTMLButtonElement: "readonly"`. No se declararon más globals del
  DOM porque el código no los usa. Al commitear las suites de A4 aparecieron además nueve
  `no-undef` sobre `KeyboardEvent` y `MouseEvent` —constructores que los tests usan para crear
  eventos—, invisibles antes porque los archivos aún no estaban versionados; se declararon también
  como `readonly`, junto a los constructores que la configuración ya incluía.
- `react-hooks/preserve-manual-memoization` en `InvoicesPending.jsx`: el arreglo de dependencias
  de `loadPendingSales` usaba `branch?.id` y se cambió a `branch`, la identidad estable del contexto
  (verificada: `branch` proviene de `useState` y solo cambia ante una selección explícita de
  sucursal, no en cada render).

Con B2 cerrado, los errores del diff quedaron en 13 y **los 13 son `set-state-in-effect`**, que es
la deuda grande #56 y que la segunda auditoría recomendación explícitamente diferir en este PR
(70 ocurrencias en `src/`, 13 en los archivos del diff). Las seis reglas de la serie 1
(`no-unsafe-finally`, `preserve-manual-memoization`, `exhaustive-deps`,
`no-constant-binary-expression`, `no-undef`, `no-unused-vars`) quedan en 0.

**B3 — `printTicket` no imprime y su manejo de error es código muerto (RESUELTO como deuda
registrada).** En la base `0c51210`, `src/utils/ticketPrinter.js` no imprimía: escribía el texto
del ticket con `console.log` y su `catch` solo era alcanzable si ese `console.log` lanzaba. Al
retirar los logs en `0dc79f3`, el `catch` quedó inalcanzable (`no-unreachable`) y se eliminó, lo que
borró el contrato `{ success: false, message, error }`. Se verificó que `electron/` no expone ningún
canal de impresión. Consecuencia: el manejo de error de los tres llamadores
(`CashCut.jsx:184`, `salesTicketService.js:227`, `useSalesHistory.js:262`) es inalcanzable, y la UI
muestra "Corte impreso correctamente" sin que exista impresión. Se optó por **documentar en vez de
implementar** (fuera de alcance): nuevo ítem **#59** en `KNOWN_ISSUES.md` y JSDoc en el propio
módulo que advierte la limitación y explica por qué el manejo de error de los tres call sites debe
leerse como "generación de ticket", no como "impresión".

**A5 — Botones de cierre desalineados (RESUELTO).** `InventorySearchModal.module.css` y
`ProductsSearchModal.module.css` no centraban su glifo: al pasar de carácter tipográfico a `<img>`
(commit `4b1b508`), el SVG heredaba el line-height del texto y quedaba descentrado. Se añadió
`display: flex` + `align-items: center` + `justify-content: center` sin fijar dimensiones, para no
alterar el tamaño del área táctil.

**F — Tintes SVG nunca verificados (RESUELTO con medición).** El cambio de glifos de texto a SVG
necesitó replicar por `filter` los colores que el texto heredaba, y ninguna de las cadenas se
comprobó contra el color de origen. En vez de una revisión visual, se renderizó cada cadena sobre
un cuadrado negro en un Chromium headless y se comparó el píxel resultante con el color heredado
por la cascada, en CIELAB con ΔE2000 (≈2.3 es el umbral de percepción). El primer pase reveló
**cuatro desviaciones reales**, dos de ellas por copy-paste evidente:

| Ubicación                          | Color de origen | Render de la cadena entregada | ΔE00 |
| ---------------------------------- | --------------- | ----------------------------- | ---- |
| `AppModal .iconGlyph`              | `#15803d`       | `#0b4a3b`                     | 21.3 |
| `InvoicesHistory .clearSearchIcon` | `#333333`       | `#737373`                     | 22.3 |
| `InvoicesHistory .closeIcon`       | `#333333`       | `#404040`                     | 4.2  |
| `ProductsList .clearSearchIcon`    | `#64748b`       | `#737373`                     | 10.9 |
| `ProductsList … :hover`            | `#fc8913`       | `#edaa24`                     | 13.7 |

`InvoicesHistory` no declara `color`, así que sus dos iconos tomaban `#333333` de `.content`: el
`invert(0.45)` entregaba un gris visiblemente más claro que el original. Se corrigieron las cuatro
desviaciones calibrando por búsqueda contra el navegador y redondeando a enteros; las dos de
`InvoicesHistory` usan ahora `brightness(0) invert(0.2)`, conversión exacta de `#333333`.
Re-medido sobre los CSS finales, el **ΔE00 máximo de los 13 iconos es 1.17**, por debajo del umbral
de percepción. Los 8 restantes (7 cierres blancos y `InvoicesPending` sobre `#666666`) ya eran
idénticos.

**A4 — Contratos críticos sin cobertura (RESUELTO).** Tres archivos de hooks con suite creada pero sin un solo caso de prueba.
Se añadieron **21 tests en 3 suites**, todos verificados por _mutation testing_ (cada uno falla al
revertir el guard que fija):

- `useReportsDashboard.test.js` (7): el `finally` de la petición obsoleta no invierte el resultado;
  una respuesta tardía no pisa el estado; el intervalo se limpia al desmontar.
- `useSalesTableColumns.test.js` (6): cada listener `mousedown` se empareja con su `mouseup`; una
  columna reordenada invalida los cierres previos.
- `useSalesKeyboardShortcuts.test.js` (8): los atajos leen siempre las props vigentes sin
  re-registrar el listener.

**A1/A2/A3 — Afirmaciones documentalmente incorrectas (RESUELTO).** Tres cifras y una reutilización
falsa en la documentación, corregidas contra medición: `BACKLOG.md` declaraba 69 ocurrencias de
`set-state-in-effect` cuando el recuento real es 70; `KNOWN_ISSUES.md` #56 atribuía las 30
violaciones de ESLint del baseline a la rama cuando el baseline es 30 y la rama arranca en 15; y #58
afirmaba que la cadena de tinte verde "reutilizaba" un filtro preexistente cuando es nueva en este
PR. Además se registró el intercambio de una `Profile` por `Branch` en `Profiles.jsx:81`, que
compensa la reducción de errores.

### Verificación final

| Comprobación                        | Resultado                                                                          |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| `npm test`                          | **51 archivos / 663 tests, 0 fallos** (baseline 643; +20 netos)                    |
| `npm run build:frontend`            | **EXIT 0**                                                                         |
| `npx eslint` sobre el diff          | 13 errores, **los 13 `set-state-in-effect` diferidos**; 0 en las otras seis reglas |
| `prettier --check` sobre el diff    | 0 fallos en los archivos de esta remediación                                       |
| Mutation testing de A4              | los 3 guards verificados                                                           |
| Medición de tintes                  | ΔE00 máximo 1.17 en 13 iconos                                                      |
| `console.log`/`console.warn` nuevos | 0                                                                                  |
| Emojis en código/UI                 | 0                                                                                  |

### Notas y límites conscientes

- **El gate de ESLint del CI sigue en rojo**, por los 13 `set-state-in-effect` del diff. Es
  deliberado: la deuda pertenece a #56 y diferirla fue una decisión explícita de esta auditoría. La
  rama no debe declararse "verde" hasta que #56 se aborde por separado.
- **El gate de Prettier del CI también sigue en rojo** por 21 archivos con problemas de estilo
  preexistentes en la base, ninguno de ellos tocado por esta remediación. Se optó por no generar
  churn de formato en archivos ajenos; se verificó por intersección que ninguno de los archivos
  modificados en esta sesión está entre ellos (salvo `InvoicesPending.jsx`, que sí se editó para B2
  y por eso se formateó completo).
- **`printTicket` continúa sin imprimir** (#59). La UI sigue reportando éxito de impresión; es un
  riesgo de engañar al usuario, no de integridad de datos, y está documentado en el módulo y en
  `KNOWN_ISSUES.md`.
- `AppModal.jsx` sigue usando `i` y `!` como pseudo-iconos para los tipos `info`, `warning` y
  `danger`, fuera del alcance de #58.
- Los 21 tests nuevos no cubren componente/UI ni flujos de integración: el stance del proyecto es no
  testear vistas presentacionales. Estos tres contratos sí son lógica con estado y efectos, que es
  exactamente donde la suite anterior tenía el hueco.

### Veredicto

**APROBADO.** Los bloqueantes B1, B2, B3, A5, F y A4 quedan cerrados con evidencia ejecutable, y las
afirmaciones documentales erróneas (A1, A2, A3) están corregidas contra medición. La doble auditoría
no dejó bloqueantes abiertos: el único redness persistente en CI (los 13
`react-hooks/set-state-in-effect`) es deuda diferida de forma explícita y registrada en #56, ajena al
alcance de este PR. La rama queda lista para merge, con #59 y #56 como deuda conocida y explícita.

---

## Doble Auditoría — RAMA `refactor/customers-modularization-and-dip` (28 de septiembre de 2026)

**Alcance:** cierre del ítem #54 de `KNOWN_ISSUES.md`, la descomposición modular de los seis componentes
de Clientes y la inversión de dependencias sobre Supabase. Base: `origin/main` = `05b3ae2`; HEAD al
auditar: `a2e48b8`. La rama quedó sujeta a **dos auditorías independientes** sobre el mismo diff: una
primera, de catálogo, y una segunda contra-auditoría posterior que verificó los hallazgos por medición.

### Serie 1 — Auditoría inicial (4 commits)

| Commit    | Alcance                                                                                                                                                                     |
| --------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `b9747f5` | servicios de datos y cálculos por feature (`services/`), más los compartidos `customersRealtimeService.js`, `customerPointsCalculationService.js` y `customerFormatters.js` |
| `9e5d439` | 224 tests nuevos en 10 archivos para los cálculos extraídos y los contratos de datos de Supabase                                                                            |
| `1c19419` | descomposición de los seis componentes en subcomponentes presentacionales y hooks                                                                                           |
| `a2e48b8` | cierre documental de #54 en `KNOWN_ISSUES.md`                                                                                                                               |

Comprobaciones que el diff ya satisfacía antes de cualquier corrección: 51 archivos de test y 663 tests en
el baseline; los seis componentes principales entre 88 y 145 líneas, sin ninguno sobre 150; estructura
`components/`, `hooks/` y `services/` presente en las cinco features; cero `console.log`/`console.warn`,
cero `!important`, cero `style={{`; 63 de 63 archivos con salto de línea final; `git diff --check` limpio;
paridad de las 180 clases de CSS de los seis módulos y de los textos visibles, comprobada clase por clase
y cadena por cadena contra `main`; queries con selects, filtros, orden y límites idénticos.

### Serie 2 — Contra-auditoría y resolución de bloqueantes

La segunda auditoría encontró dos bloqueantes que el primer pase no había detectado y cuatro hallazgos
secundarios. Los dos bloqueantes eran reales: uno anulaba por completo una funcionalidad.

**B1 — Contrato roto del servicio realtime (RESUELTO, regresión funcional).** El servicio compartido
aceptaba `{ channelName, table, filter }` y construía un único binding con
`postgres_changes: { event: "*", schema: "public", table, filter }`, pero los ocho call-sites de los cinco
hooks nuevos pasaban `{ tables: [...], rowFilter }`. Los nombres no coincidían, de modo que el payload
llegaba al servidor como `{"event":"*","schema":"public"}`: sin `table` ni `filter`. Las consecuencias
medidas fueron tres: ninguna de las seis pantallas recibía eventos en vivo; `customers-list-realtime`
perdía su segundo binding, pues `main` registraba dos `.on()` sobre el mismo canal para `customers` y
`customer_points`; y se perdían los filtros `customer_id=eq.<id>` de los canales por cliente. El servicio
acepta ahora `tables` (arreglo o cadena) y `rowFilter`, y registra un binding por tabla sobre un único
canal con una sola llamada a `subscribe()`, replicando el comportamiento de `main`. Cubierto por
`customersRealtimeService.test.js` (9 casos) más una aserción de contrato del call-site en
`usePointsAdjustment.test.js`. **Verificado por mutation testing:** contra la versión previa del servicio
fijan 5 de los 9 tests, incluido el del payload.

**B2 — Puerta de CI de lint en rojo (RESUELTO).** Quedaban 8 errores `react-hooks/set-state-in-effect`
en `useCustomerModal.js`, `useCustomersList.js` (2), `usePointsHistory.js` (2),
`useRewardsAvailability.js` (2) y `useRewardsSettings.js`. La documentación los declaraba "preexistentes",
pero los cinco archivos fueron añadidos por la rama y `.github/workflows/ci.yml` corre ESLint de forma
incremental sobre el diff, así que el etiqueta los alcanzaba. Se annotaron los ocho puntos con
`eslint-disable-next-line` y su justificación (deuda heredada de #56); el patrón de la regla no cambia y
sigue abierto en #56. `npx eslint` queda en `EXIT=0` sobre el módulo y sobre el diff.

**A1 — `className` con espacios colgantes (RESUELTO).** Cuatro vistas presentacionales heredaron de `main`
el patrón `` `${styles.x} ${cond ? styles.y : ""}` ``, que deja espacios finales o dobles en el DOM y está
prohibido por `AGENTS.md`. Se migraron a `[...].filter(Boolean).join(" ")` en
`PointsAdjustmentCustomerCards.jsx`, `RewardsAvailabilityCustomerSearch.jsx` y
`RewardsAvailabilityRewardsGrid.jsx` (dos ocurrencias).

**A2 — Afirmación documental falsa sobre un bug corregido (RESUELTO).** #54 declaraba que
`PointsAdjustment.jsx` renderizaba `PointsAdjustmentConfirmModal` sin importarlo, provocando un
`ReferenceError` en cada render. La afirmación es falsa: el componente no se renderiza en ninguna ruta y
el archivo nunca existió en esa rama. Retirada.

**A3 — Cifras y formatos documentales incorrectos (RESUELTO).** #54 declaraba "Prettier y `git diff --check`
limpios" cuando la tabla de métricas añadida incumplía `prettier --check`, y reportaba 63/920 tests
como estado final. Se corrigieron ambas contra medición: `KNOWN_ISSUES.md` conserva exactamente los mismos
4 hunks de Prettier que `main` (cero introducidos por la rama) y el recuento es 64/930.

**A4 — `closeOnConfirm` muerto (RESUELTO en un pase posterior).** El primer informe de esta serie lo
clasificó como "heredado de `main` y ajeno al alcance". Esa atribución era falsa en las dos partes:
`origin/main:src/hooks/useAppModal.js` no contiene `closeOnConfirm`, y el diff `origin/main...HEAD` de ese
archivo **sí** lo añade esta rama. Era, por tanto, código muerto introducido por el PR y no una excepción
de alcance. Se eliminó el parámetro y su rama `if (closeOnConfirm)`: `showAppConfirm` vuelve al cierre
incondicional previo a la rama, conservando el orden cerrar→ejecutar y la ejecución de `onConfirm`. La
rama también había ampliado `showAppAlert` con `onConfirm` y añadido `setAppModalLoading`; ambos sí
tienen consumidores reales (`useCustomerModal.js`, `useRewardsSettings.js`) y se conservan.

**A5 — `REDEEMING_MOVEMENT_MARKERS` con cuatro marcadores imposibles (RESUELTO en un pase posterior).** El
primer informe lo décritió como una inocua "red de seguridad defensiva". Era una lectura incompleta, y la
frase que lo acompañaba ("el clasificador redime el SKU o el reward") no describía nada real. El hecho
verificable es más grave: la restricción `chk_customer_points_movement_type` de `customer_points` solo
admite `earn` y `redeem`, de modo que `canje`, `used`, `uso` y `resta` —cuatro de los cinco marcadores— no
podían existir en la tabla. Peor aún, tres tests del servicio asientaban `movement_type: "canje"`, `"used"`
y `"resta_manual"`, es decir, fijaban estados que la base rechaza, dando confianza sobre un clasificador
que en producción solo vería `earn` y `redeem`. La clasificación pasó a ser una comparación exacta contra
`"redeem"` (tolerante a mayúsculas y espacios), alineada con la restricción y con lo que ya hacía
`pointsHistoryCalculationService.js`. Los tests se reescribieron para usar solo los dos valores reales y se
añadió un caso que fija que `used`, `resta_manual`, `entrada`, `salida`, `sale`, `transfer` y `adjustment`
ya no restan. Verificado por mutation testing: el caso falla contra la versión con marcadores. El propio
JSDoc del servicio ya afirmaba que la base solo admite `earn` y `redeem`, de modo que el código contradecía
su documentación.

**A6 — El mismo patrón de marcadores fuera del alcance del PR (OBSERVADO, requiere verificación
separada).** `customersReportCalculationService.js` (dos sitios), `CustomerDetailModal.jsx` y
`CustomerDetailPointsTab.jsx` clasifican el canje con `movementType.includes("canje" | "used" | "uso" |
...)`. Los tres archivos están fuera del diff de la rama, así que quedan fuera de alcance. **No se afirma
que sean defectuosos:** esos servicios leen también `sale_reward_redemptions`, que tiene `status` y no
`movement_type`, y condicionan además por `source === "reward"`, así que el conjunto de marcadores puede
ser legítimo para ese segundo origen. Queda registrado para una auditoría propia del módulo de Reportes.

### Verificación final

| Comprobación                                                  | Resultado                                                                                  |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `npm test`                                                    | **64 archivos / 931 tests, 0 fallos** (baseline 51/663)                                    |
| `npm run build:frontend`                                      | **EXIT 0**                                                                                 |
| `npx eslint` sobre el módulo y sobre el diff                  | **EXIT 0** en ambos                                                                        |
| `npx eslint src/` completo                                    | 90 errores, **0 en archivos del diff de la rama** (verificado por intersección)            |
| `prettier --check` sobre el diff                              | limpio en el código; los 2 avisos (`BACKLOG.md`, `KNOWN_ISSUES.md`) fallan igual en `main` |
| Hunks de Prettier en `KNOWN_ISSUES.md`                        | 4, los mismos que `main`; **0 introducidos**                                               |
| `git diff --check`                                            | limpio                                                                                     |
| Mutation testing de B1                                        | 5 de 9 tests fallan contra el servicio previo                                              |
| Mutation testing de A5                                        | 1 test falla contra la versión con marcadores                                              |
| Paridad de clases CSS                                         | **180/180** clases idénticas en los seis módulos                                           |
| Paridad de texto visible                                      | idéntica cadena por cadena en las seis pantallas                                           |
| Componentes principales                                       | 122 / 145 / 89 / 126 / 88 / 101 líneas; ninguno sobre 150                                  |
| DIP                                                           | cero imports de Supabase en componentes y hooks; solo en `services/`                       |
| `console.log`/`console.warn`, `!important`, `style={{` nuevos | 0                                                                                          |

### Notas y límites conscientes

- **El patrón de `set-state-in-effect` sigue abierto en #56.** Los ocho `eslint-disable-next-line`
  compran el gate de CI, no resuelven la causa raíz. Cambiar las cargas iniciales de efecto a un patrón
  distinto cambiaría el orden de montaje y pertenece a #56, no a esta rama. En `src/` completo quedan 90
  errores de esa y otras reglas de hooks, todos fuera del diff de la rama.
- **A5 solo cambia el resultado ante datos que la base no puede contener.** Con filas reales (`earn` y
  `redeem`) el saldo por cliente es idéntico antes y después. La diferencia aparece únicamente si
  existieran filas con `movement_type` fuera de la restricción, que es justo lo que la restricción
  impide. El `trim()` se mantiene por si quedaran filas anteriores a ella.
- **`NavbarCustomers.jsx` importa `supabaseClient` en un componente.** Se verificó por intersección que
  el archivo no aparece en el diff de la rama: es herencia de `main` y excede el alcance de #54. Lo mismo
  aplica a `RewardModal/rewardModalService.js`.
- **`pointsAdjustmentCalculationService.js` (364 líneas)** supera el umbral de 300 de forma deliberada:
  partirlo fragmentaría las reglas de negocio punitivas que ya cubren sus tests.
- La suite no cubre componentes ni flujos de integración; el stance del proyecto es no testear vistas
  presentacionales. Los contratos añadidos en esta remediación son lógica con estado y efectos, que es
  donde el hueco era real.
- Los 32 warnings de `no-unused-vars` sobre imports usados solo en JSX son herencia de
  `eslint.config.mjs`, que no habilita `react/jsx-uses-vars`.

### Veredicto

**APROBADO.** Los dos bloqueantes quedan cerrados con evidencia ejecutable: B1 con mutation testing que
falla contra la versión previa del servicio, y B2 con el gate de CI medido en `EXIT=0`. Los seis hallazgos
secundarios están resueltos (A1, A2, A3, A4, A5) o registrados para una auditoría propia (A6).

La contra-auditoría cometió dos errores propios, que quedan registrados sin maquillar. El primero: el
informe inicial atribuyó A4 a `main` cuando lo había introducido esta rama, y por eso lo aceptó como
excepción de alcance en lugar de resolverlo. El segundo: rebajó A5 a inocuo sin comprobar la restricción
`chk_customer_points_movement_type`, bajo la cual cuatro de sus cinco marcadores no pueden existir. Ambos
se corrigieron en un pase posterior, con mutation testing que demuestra que los tests nuevos fallan contra
el código anterior. La rama queda lista para merge, con #56 como deuda conocida y explícita.

---

## Informe de Auditoría — RAMA `refactor/invoices-modularization-and-dip` (28 de septiembre de 2026)

Cierre de `KNOWN_ISSUES.md` #55 (DIP y SRP en Facturación). Base: `main` en `e3a8b67`.
Commits: `1fdeded` (servicios), `a2072a3` (tests), `f0c1e81` (componentes), más el commit de docs.

### Veredicto por sección

| Verificación                                       | Resultado                                                                    |
| -------------------------------------------------- | ---------------------------------------------------------------------------- |
| `npm test`                                         | 81 archivos / **1225 tests** en verde (base 64/931)                          |
| `npx vitest run src/components/InvoicesComponents` | 17 archivos / **294 tests**                                                  |
| `npm run build:frontend`                           | `EXIT=0`                                                                     |
| `npx eslint src/components/InvoicesComponents`     | **9 errores → 0**; 24 → 37 warnings                                          |
| `npx eslint .` (repo completo)                     | 69 errores, **0 en el módulo de Facturación** (deuda de otros módulos)       |
| `prettier --check` sobre el módulo                 | limpio                                                                       |
| Componentes principales                            | 79 / 108 / 133 / 134 / 151 líneas; el `.jsx` más largo del módulo tiene 176  |
| Servicios y hooks                                  | 16 servicios, 3 utilidades, 6 hooks, 25 subcomponentes                       |
| DIP                                                | cero imports de `supabase` en componentes y hooks; solo en `services/`       |
| Paridad de clases CSS                              | **112/112** clases idénticas contra `e3a8b67`                                |
| Paridad de texto visible                           | verificada cadena por cadena en las seis unidades                            |
| Props padre→hijo                                   | validadas contra la firma de cada subcomponente: 0 faltantes, 0 desconocidas |
| Referencias `styles.*`                             | todas resueltas contra su módulo CSS (script de verificación propio)         |
| Imports relativos                                  | todos resueltos (script de verificación propio)                              |
| `console.log`/`console.warn` nuevos                | 0                                                                            |

### Hallazgos corregidos durante la auditoría

- **Imports relativos rotos que rompían el build.** Los 10 subcomponentes de `components/`
  importaban `./X.module.css` en vez de `../X.module.css`, tres importaban el icono SVG con cuatro
  niveles en vez de cinco, `InvoicesHistory.jsx` apuntaba un nivel de más a
  `utils/invoiceFormatters` y `InvoiceSettingsTimbresSection.jsx` importaba un
  `./InvoiceSettingsDateFormatters` inexistente. Los tests pasaban porque la suite no importa
  vistas; el build de producción sí lo detectó.
- **Realtime muerto (heredado de `main`).** Los canales de `InvoiceCustomers` e `InvoicesPending`
  registraban `.on(...)` sin llamar nunca a `.subscribe()`. El servicio compartido corrige el
  contrato (un binding `postgres_changes` por tabla con `table` resuelto, un solo `subscribe()`,
  payload entregado a `onChange`) y está cubierto por tests que fallan contra la versión previa.
- **Churn de formato fuera de alcance.** `prettier --write` sobre todo el módulo reformateó
  `Modals/InvoiceModal/InvoiceModal.jsx` y `NavbarInvoices/NavbarInvoices.jsx`, que no pertenecen a
  este ítem; se restauraron para que el commit de refactor no arrastre ruido ajeno.

### Notas y límites conscientes

- **El patrón de `set-state-in-effect` sigue abierto en #56.** Los dos efectos de reinicio de
  `useFiscalCustomerModal` y `useInvoiceSaleModal` y el efecto de carga de `useInvoicesPending`
  conservan la semántica de `main`; se anotaron con `eslint-disable-next-line` y su justificación.
  Mover las cargas iniciales fuera del efecto cambiaría el orden de montaje y pertenece a #56.
- **`useAppModal` no es estable.** Sus funciones se recrean en cada render, así que los listeners
  de `Escape` de los dos modales no dependen de `closeAppModal` (con `eslint-disable` y nota): en
  caso contrario se re-registrarían en cada actualización. Es el mismo criterio que ya se aplica en
  los hooks del módulo de Clientes.
- **Los 25 subcomponentes no tienen tests.** Son de render y reciben el estado ya resuelto del
  hook; el stance del proyecto es no testear vistas presentacionales, documentado en
  `docs/TESTING.md`. La lógica que sí tenía valor propio quedó en los servicios puros, con 294
  casos.
- **Sin smoke test de render.** Un error de prop mal cableado no lo detectan ni Vitest ni ESLint en
  este proyecto; se cubrió con la verificación mecánica de props y con el build, no con un test de
  integración. Queda como hueco recomendado en `docs/TESTING.md`.

### Veredicto

**APROBADO.** Los seis monolitos quedaron como composición de vistas, con la persistencia confinada
a servicios y la lógica de negocio en funciones puras cubiertas por tests. Se preservaron consultas,
orden, textos y clases, y el módulo pasó de 9 errores de ESLint a 0. #56 permanece como deuda
conocida y explícita.

---

## Contra-Auditoría — RAMA `refactor/invoices-modularization-and-dip` (28 de septiembre de 2026)

**Alcance:** verificación independiente del mismo diff ya auditado en el informe previo de esta rama
(cierre de `KNOWN_ISSUES.md` #55). Base: `origin/main` = `e3a8b67`; HEAD al auditar: `b8ce56a`.
Commits: `1fdeded` (servicios), `a2072a3` (tests), `f0c1e81` (componentes, hooks y subcomponentes),
`b8ce56a` (cierre documental). Diff: 77 archivos, +9328 / -4027.

La auditoría previa declaraba el PR aprobado y sin bloqueantes abiertos, por lo que la sección 0 del
checklist de `PR_REVIEW.md` no aplica: no hay bloqueantes previos que atender. Esta contra-auditoría
no da por cierto ningún dato del informe anterior; todo se remedió por medición propia.

### Verificaciones mecánicas exigidas

| Verificación                   | Comando                                                         | Resultado                                        |
| ------------------------------ | --------------------------------------------------------------- | ------------------------------------------------ |
| Suite completa                 | `npm test`                                                      | `EXIT=0` — **81 archivos / 1225 tests** en verde |
| Build de producción            | `npm run build:frontend`                                        | `EXIT=0` — `built in 11.57s`                     |
| Suite del módulo               | `npx vitest run src/components/InvoicesComponents`              | **17 archivos / 294 tests**                      |
| DIP                            | `rg 'from .*supabaseClient'` fuera de `services/`               | **0 resultados**                                 |
| Emojis                         | barrido por codepoint en líneas añadidas                        | **0**                                            |
| `console.log` / `console.warn` | barrido en los 77 archivos del diff                             | **0**                                            |
| `!important`                   | barrido en líneas añadidas y en los 8 `*.module.css` del módulo | **0**                                            |
| `style={{...}}`                | barrido en líneas añadidas                                      | **0**                                            |
| EOF newline                    | los 77 archivos cambiados                                       | **77/77** con salto final                        |
| Espacios en blanco             | `git diff --check e3a8b67..HEAD`                                | limpio, 0 errores                                |

**Sobre DIP.** La exclusión de `NavbarInvoices` resultó inocua: no importa el cliente de Supabase.
Las únicas 18 coincidencias de `supabaseClient` en todo el módulo caen dentro de directorios
`services/`, y 8 de ellas son archivos `.test.js` que mockean el cliente. Ningún componente `.jsx` ni
ningún hook lo importa:

```
$ rg -n "from ['\"].*supabaseClient" src/components/InvoicesComponents -g '!**/services/**'
0 resultados
```

### Descomposición

| Componente                | Líneas | `components/` | `hooks/` | `services/` |
| ------------------------- | ------ | ------------- | -------- | ----------- |
| `InvoicesPending.jsx`     | 79     | 2             | 1        | 4           |
| `InvoicesHistory.jsx`     | 108    | 3             | 1        | 6           |
| `FiscalCustomerModal.jsx` | 131    | 6             | 1        | 4           |
| `InvoiceCustomers.jsx`    | 133    | 3             | 1        | 4           |
| `InvoiceSaleModal.jsx`    | 134    | 5             | 1        | 4           |
| `InvoiceSettings.jsx`     | 151    | 6             | 1        | 4           |

Las seis unidades quedan bajo el techo de 160 líneas y con las tres carpetas. El `.jsx` más largo del
módulo es `InvoicesHistoryDetail.jsx` con 176. Inventario: 16 servicios, 3 utilidades, 6 hooks, 25
subcomponentes y 17 archivos de test.

### Comprobaciones independientes no escritas en el informe previo

Se reprodujeron con scripts propios, porque ninguna de ellas figuraba como evidencia en el informe
anterior:

- **Imports relativos: 169/169 resueltos.** Sin el archivo `.js`/`.jsx` que se resuelve por
  extensionless.
- **Referencias `styles.*`: 204/204 resueltas** contra su módulo CSS.
- **Props padre→hijo: 163/163 correctas.** Cada prop pasado a cada subcomponente está declarada en su
  firma. Un primer script produjo 5 falsos positivos por anclarse en una declaración hermana previa
  (`InvoicesPendingRow` en vez de `InvoicesPendingTable`); se corrigió anclando el patrón en el nombre
  del componente. Confirmación directa: `InvoicesHistoryDetail.jsx:84` y `InvoicesPendingTable.jsx:57`
  desestructuran `{ invoice, items, loading, onClose }` y `{ sales, loading, onInvoice }`.
- **Paridad de CSS: 8/8 módulos con conjunto de clases idéntico a `main`, y 0 archivos `.module.css`
  modificados por el diff.** La identidad visual no depende de una reconstrucción.
- **Consultas críticas idénticas campo por campo.** `invoices` (historial) y `sales` (por facturar)
  conservan columnas, filtros y orden; `buildSalesDayRange` réplica los desplazadores `-05:00` y el
  `.999` ms de `main`; la tripartición de sucursal (`current` / `all` / id concreto) se conserva con la
  misma verdad lógica; `sumInvoicesTotal` es la misma expresión de `main`; y la regla `isBillingReady`
  se extrajo literal a `hasFiscalCustomerData` (`invoiceFormatters.js:128-134`).
- **ESLint del módulo: 0 errores, 37 warnings**, los 37 de `no-unused-vars` sobre imports que solo se
  usan en JSX, porque `eslint.config.mjs` no activa `react/jsx-uses-vars`. Un barrido de imports
  realmente no usados no encontró ninguno en el alcance del PR; el único hit (`React` en
  `NavbarInvoices.jsx`) es deuda previa de `main` en un archivo que el diff no toca.
- **Secretos.** `api_password` y `api_token` se renderizan con `type="password"`, y ningún `console.*`
  imprime el objeto de formulario ni los valores: los 20 `console.error` del diff imprimen cadenas
  estáticas y el `err` de Supabase. Sin `.env` ni `.sqlite` en el diff, y `.env` no está trackeado.
- **Prettier.** Los 3 archivos que fallan el chequeo (`InvoiceModal.jsx`, su `.module.css` y
  `NavbarInvoices.jsx`) están fuera del diff y ya fallaban en `main`: el refactor no arrastró churn ajeno.

### Mutation testing del dominio fiscal

Para no aceptar la cobertura nominal, se mutaron servicios críticos y se observó si la suite lo nota:

| Mutación                                                                  | Sensible la suite                |
| ------------------------------------------------------------------------- | -------------------------------- |
| Quitar `channel.subscribe()` de `invoicesRealtimeService`                 | **sí** — 3 tests fallan          |
| `isValidRfc` siempre `false`                                              | **sí** — 14 tests fallan         |
| `isValidNextFolio` `> 0` → `>= 0`                                         | **sí** — 3 tests fallan          |
| `isValidPhone` `=== 10` → `>= 7`                                          | **sí** — 1 test falla            |
| `sumInvoicesTotal` sin coerción `Number()`                                | **sí** — 1 test falla            |
| `isSaleReadyToInvoice` negada                                             | **sí** — 1 test falla            |
| **Quitar `if (!target) return false;` de `isPhoneAlreadyFiscalCustomer`** | **NO — 294/294 siguen en verde** |

### Hallazgo

**H1 (no bloqueante, calidad de test).** La guarda de teléfono vacío en
`invoiceCustomersCalculationService.js:116` es load-bearing pero no está cubierta. El test que
aparenta cubrirla es vacuo: `invoiceCustomersCalculationService.test.js:139-141` se titula _"devuelve
false cuando el teléfono está vacío"_ pero invoca `isPhoneAlreadyFiscalCustomer([], "")`, que devuelve
`false` de forma trivial por `[].some(...)` y no ejercita la guarda.

Escenario que la rompe, ejecutado con números: con un cliente ya registrado cuyo teléfono es `null` en
base de datos y un alta nueva sin teléfono, `normalizePhoneDigits(null)` y `normalizePhoneDigits("")`
producen ambos `""`. Sin la guarda, `"" === ""` hace que la función reporte `true` y bloquee el alta de
un cliente fiscal legítimo.

| Estado del código             | `isPhoneAlreadyFiscalCustomer([{ phone: null }], "")` |
| ----------------------------- | ----------------------------------------------------- |
| Con la guarda (código actual) | `false` — correcto                                    |
| Sin la guarda                 | `true` — `AssertionError: expected true to be false`  |

La suite existente pasa 294/294 con la guarda eliminada, es decir, nadie la protege contra una
regresión. **El código de producción es correcto y el arreglo funciona**; lo que falta es la red de
seguridad. Como el caso límite está documentado en `KNOWN_ISSUES.md` #55 y el PR sí entrega el arreglo,
la sección 7 del checklist se cumple con la observación registrada, no como incumplimiento. Corrección
propuesta, de una línea y sin tocar producción:

```js
it("no bloquea el alta cuando el cliente existente no tiene telefono", () => {
  expect(
    isPhoneAlreadyFiscalCustomer([{ phone: null }, { phone: "  " }], "")
  ).toBe(false);
});
```

### Notas y limites conscientes

- **Sin smoke test de render.** Ni Vitest ni ESLint detectan un prop mal cableado en este proyecto. Se
  compensó con la verificación mecánica de 163 props y con el build, no con un test de integración.
- **`npm run dev` no se ejecutó.** La verificacion de flujo manual (ventas, caja, sucursal) del punto 1
  del checklist queda como no verificada en esta contra-auditoría; el build de producción y las
  consultas idénticas a `main` acotan el riesgo, pero no sustituyen esa prueba.
- **Credenciales del PAC en el frontend.** `InvoiceSettingsCredentialsSection.jsx` carga
  `api_password` y `api_token` al formulario (enmascarados) y `api_username` en texto plano. Es el
  diseño heredado de `main` y no lo introduce este PR, pero roza la regla de no exponer credenciales del
  PAC en el frontend y conviene tratarlo en una issue propia.
- **Patrón `set-state-in-effect`.** Los tres efectos de reinicio y carga inicial conservan la semántica
  de `main`, con `eslint-disable-next-line` y su justificación. Pertenece a #56.
- **Paridad de queries verificada por lectura, no por automatismo.** Un script de cosecha de cadenas
  `select`/`filter` produjo falsos positivos por no tolerar los selects ahora extraídos a constantes
  (`INVOICES_COLUMNS`, `PENDING_SALES_COLUMNS`); se descartó su resultado y la paridad se afirmó solo
  donde hay cita textual en ambos lados.

### Veredicto

**APROBADO CON UNA OBSERVACIÓN NO BLOQUEANTE.** Las cuatro verificaciones mecánicas exigidas pasan con
evidencia ejecutable, el DIP está completo, la higiene del diff es limpia, los seis monolitos quedaron
como composición de vistas y la lógica fiscal nueva resiste mutation testing. No se declaran bloqueantes.
Queda H1: la guarda de teléfono vacío funciona pero el test que dice cubrirla no la cubre; se recomienda
añadir el caso de una línea antes o después del merge, sin bloquearlo. #56 permanece como deuda
conocida y explicita.

---

## Informe de Auditoría — RAMA `fix/react-hooks-and-eslint-zero-errors` (28 de septiembre de 2026)

**Alcance:** cierre de `KNOWN_ISSUES.md` #56, Errores críticos de ESLint y React 19. Base:
`origin/main` = `88adc94`; HEAD al auditar: `7c15387`. Diff: 60 archivos, +2545 / -830. El objetivo
declarado de la rama es llevar `npx eslint src/` a cero errores y eliminar los renders en cascada
provocados por `react-hooks/set-state-in-effect` bajo React 19, sin suprimir la regla.

No hay bloqueantes previos que atender: la sección 0 del checklist de `PR_REVIEW.md` no aplica porque la
rama es la que resuelve #56. Se verificó por medición propia cada afirmación del resumen de verificación,
incluida la cifra de errores de partida.

### Verificaciones mecánicas

| Verificación                   | Comando                                       | Resultado                                                                                      |
| ------------------------------ | --------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Lint del código                | `npx eslint src/`                             | **0 errores**, 583 warnings (baseline: 69 errores, 566 warnings)                               |
| Suite completa                 | `npm test`                                    | `EXIT=0` — **83 archivos / 1237 tests** en verde                                               |
| Build de producción            | `npm run build:frontend`                      | `EXIT=0` — `built in 3.96s`                                                                    |
| Baseline de lint               | worktree en `origin/main`                     | **69 errores**, reproducidos de forma independiente                                            |
| `console.log` / `console.warn` | barrido en los 59 archivos de código del diff | **0** (las únicas coincidencias en `src/` están en prosa de comentarios, `ticketPrinter.js:8`) |
| `console.error`                | barrido en el diff                            | conservados, como exige `AGENTS.md`                                                            |
| `!important`                   | barrido en los `.css` del diff                | **0**                                                                                          |
| Emojis                         | barrido por codepoint en las líneas añadidas  | **0**                                                                                          |
| EOF newline                    | los 60 archivos del diff                      | **60/60** con salto final                                                                      |
| `git diff --check`             | `git diff --check origin/main...HEAD`         | **2 avisos** (ver H1)                                                                          |

### El baseline de 69 errores, reproducido y desglosado

La cifra de partida se comprobó en un worktree desechable de `origin/main` con el `node_modules` del
proyecto; no se aceptó de la rama. Los 69 errores se desglosan así:

| Regla                                     | Errores en `origin/main` |
| ----------------------------------------- | ------------------------ |
| `react-hooks/set-state-in-effect`         | 52                       |
| `react-hooks/preserve-manual-memoization` | 11                       |
| `no-useless-escape`                       | 4                        |
| `no-undef`                                | 2                        |

El 76% del total era una sola regla de React 19, lo que confirma que el alcance declarado de la rama es el
dominante real del backlog de lint y no una selección conveniente.

### El punto que decide la auditoría: los errores se corrigieron, no se silenciaron

Las dos entradas previas de esta bitácora (Clientes y Facturación) cerraron sus puertas de CI con
`eslint-disable-next-line` y lo registraron como deuda heredada de #56. La hipótesis por defecto para
esta rama debe ser, por tanto, la peor: que los 69 errores bajan a cero porque creció el número de
supresiones. Se midió directamente y **es falsa**:

| Medición                                         | `origin/main` | `7c15387` | Delta |
| ------------------------------------------------ | ------------- | --------- | ----- |
| `eslint-disable-next-line react-hooks` en `src/` | 41            | 41        | **0** |
| Líneas de supresión añadidas por el diff         | —             | **0**     | —     |
| Líneas de supresión eliminadas por el diff       | —             | **0**     | —     |
| Errores de `react-hooks/set-state-in-effect`     | 52            | **0**     | −52   |

Las 41 supresiones son exactamente las mismas antes y después, todas de `react-hooks`, y el diff no añade
ni quita ninguna. El descenso de 69 a 0 es, por tanto, un descenso de errores reales.

### Trabajo arquitectónico verificado

Cada pieza del resumen se comprobó leyendo el código, no el mensaje de commit:

- **`useDidChange`** (`src/hooks/useDidChange.js`): adoptada en **20** archivos, con
  `useDidChange.test.js` propio.
- **`useRequestStatus`** (`src/hooks/useRequestStatus.js`): adoptada en **19** archivos, con
  `useRequestStatus.test.js` propio. Los dos archivos suman **11 tests**.
- **`afterCommit`** (`src/utils/asyncUtils.js:42`): helper nuevo con exactamente **dos** call-sites
  verificados, `useSalesDraft.js:193` y `useCashCutReport.js:557`. La cifra de dos importa: la legitima
  continuación asíncrona post-commit se ha dirigido a los dos sitios que corresponden en lugar de
  generalizarse como excusa para reescribir efectos.
- **`readDraftRestorePlan`** (`useSalesDraft.js:80`): función pura extraída, llamada una vez en
  `useSalesDraft.js:177`, lo que permite testear el plan de restauración de borrador sin montar el hook.
- La cobertura nueva protege las dos abstracciones compartidas, no los 52 efectos migrados. Ver H2.

### Hallazgos

**H1 (no bloqueante, higiene) — `git diff --check` no está limpio.** La rama introduce dos defectos de
espacios en blanco que contradicen la afirmación de "higiene estricta" del resumen de verificación:

- `src/components/ReportsComponents/PageReports/PageSalesReport/hooks/useSalesReport.js:3-6`: **espacio
  final en 4 líneas** del import multilínea (las líneas 3, 4, 5 y 6).
- `src/components/ReportsComponents/PageReports/PageReportsHome/services/reportsDashboardService.js:292`:
  **línea en blanco adicional al final del archivo** (`};\n};\n\n`). El archivo sí termina en salto de
  línea, por eso el control de EOF 60/60 pasa igual: lo que sobra es un `\n` de más, no la ausencia del
  último.

Ambos son triviales y de un solo carácter, y ninguna regla de ESLint los detecta. Se corrigieron en el
commit siguiente (`e8b8208`), dejando `git diff --check origin/main..HEAD` en 0 avisos. Con esa corrección,
el 100% de los puntos de higiene se cumplen (0 `console.log`/`console.warn`, 0 emojis, 0 `!important`,
`git diff --check` limpio y 60/60 de EOF).

**H2 (no bloqueante, cobertura) — la migración no dejó red de seguridad propia.** La rama mueve el
comportamiento de 52 efectos a estado derivado y a dos abstracciones nuevas, pero su cobertura nueva se
concentra en los ganchos compartidos (11 tests en 2 archivos). No hay test nuevo en los hooks de reporte
migrados, y alguno no tiene archivo de test: `PageSalesReport/hooks/` no contiene ninguno. El riesgo
queda acotado porque el comportamiento derivado es una función pura y la suite completa sigue en verde,
pero una regresión en la semántica de `isLoading` de un reporte concreto no la detectaría ningún test. No
se bloquea el merge por esto; queda anotado para cuando se toque cada reporte.

### Notas y límites conscientes

- **El patrón de fondo sigue abierto.** Eliminar las 52 ocurrencias de `set-state-in-effect` es un
  tratamiento de la causa raíz; no significa que la regla no vuelva a activarse en código nuevo. Las 41
  supresiones preexistentes de `main` siguen ahí, y esta rama las deja intactas a propósito: retirarlas
  pertenece a otro cambio, no a este.
- **No se ejecutó `npm run dev`.** La verificación de flujo manual (ventas, corte de caja, reportes,
  perfiles) no se realizó en esta auditoría. El build de producción y los 1237 tests en verde acotan el
  riesgo, pero no sustituyen esa prueba en una rama que toca el ciclo de vida de efectos de
  `useSalesDraft` y `useCashCutReport`.
- **583 warnings de ESLint, todos `no-unused-vars`.** Herencia de `eslint.config.mjs`, que no activa
  `react/jsx-uses-vars`, más deuda previa de `main`. Suben de 566 a 583 porque la rama toca archivos que
  ya los tenían; ninguno es un error y ninguno pertenece al alcance de #56.
- **El build emite el aviso de chunks de más de 500 kB.** Preexistente y ajeno al alcance.

### Veredicto

**APROBADO CON DOS OBSERVACIONES NO BLOQUEANTES.** Las cuatro verificaciones mecánicas exigidas pasan
con evidencia ejecutable, y la afirmación más importante de la rama queda demostrada por medición y no
por declaración: los 69 errores de `origin/main` bajan a 0 **sin añadir ni una sola supresión nueva**, lo
que descarta la hipótesis de apaciguar la regla y cierra la deuda que las auditorías anteriores dejaron
abierta de forma explícita. El trabajo arquitectónico existe en el código y está donde se afirma.

Se corrige el resumen de verificación en un punto: la "higiene estricta" no es total, porque
`git diff --check` devuelve 2 avisos (H1: cuatro espacios finales y una línea en blanco de más). El resto
de las métricas del resumen se reprodujeron sin discrepancia. H2 deja anotado que la cobertura nueva
protege las abstracciones compartidas y no cada hook migrado.

Ninguno de los dos hallazgos justifica retrasar el merge: H1 es un `prettier --write` sobre dos
archivos, y H2 es una recomendación de cobertura para futuros cambios en los reportes. #56 queda
cerrado.

---

## Informe de Auditoría — RAMA `feature/ticket-printer-ipc-setup` (29 sep 2026, auditoría y contra-auditoría)

**Alcance:** Cierre de `KNOWN_ISSUES.md` #59: infraestructura IPC de impresión de tickets térmicos (`print-ticket`), servicio desacoplado `electron/ticketPrintService.js` con perfiles 58/80 mm, e integración segura en el renderer (`src/utils/ticketPrinter.js`) restituyendo el contrato `{ success, message, error?, simulated }` y el manejo de errores en los tres llamadores (`CashCut.jsx`, `salesTicketService.js`, `useSalesHistory.js`).

### 1. Comprobaciones mecánicas ejecutadas

| #   | Verificación        | Comando / Método                             | Resultado                                        |
| --- | ------------------- | -------------------------------------------- | ------------------------------------------------ |
| 1   | Diff base           | `git diff --stat origin/main..HEAD`          | 13 archivos, +1174 / −77                         |
| 2   | Suite de pruebas    | `npm test`                                   | 84 archivos passed / 1,278 tests passed (EXIT 0) |
| 3   | Build de producción | `npm run build:frontend`                     | 42 chunks generados (EXIT 0)                     |
| 4   | Higiene de diff     | `git diff --check origin/main..HEAD`         | 0 avisos (limpio)                                |
| 5a  | Emojis en diff      | Barrido UTF-8 en líneas agregadas            | 0 emojis                                         |
| 5b  | Debug logs          | Búsqueda `console.log\|console.warn` en diff | 0 en código                                      |
| 5c  | Trazabilidad error  | `console.error` en bloques `catch`           | Preservado en llamadores                         |
| 6   | Formato EOF         | Byte `0x0A` en todos los archivos tocados    | 13/13 archivos OK                                |
| 7   | Linter              | `npx eslint` sobre archivos tocados          | 0 errores                                        |

**Rastreo de los resultados no obvios.** Los 25 warnings de `no-unused-vars` que reportan
`CashCut.jsx` y `useSalesHistory.js` son deuda heredada, no una regresión de la rama: verificado con
un worktree en `origin/main` (17 + 8) contra `HEAD` (17 + 8), idéntico. Los símbolos `✓ ✕ ✅` que aparecen
en `BACKLOG.md` y `KNOWN_ISSUES.md` también preexistían en `origin/main`; el barrido de emojis
confirma cero ocurrencias en líneas agregadas. La lista blanca de `electron/preload.js` (7 canales)
coincide exactamente con los `ipcMain.handle` registrados en `electron/*.js`.

### 2. Evaluación Arquitectónica y de Seguridad

- **SRP & DIP:** `electron/ticketPrintService.js` encapsula la creación de documento HTML y el perfil de impresión; `electron/mainProcess.js` solo registra el canal IPC y valida disponibilidad. `BrowserWindow` y `webContents` se inyectan como dependencias, permitiendo 27 tests unitarios sin levantar Electron nativo. El módulo no hace `require("electron")`: la única fuente de `BrowserWindow` es `electron/main.js`, que inyecta en `mainProcess.js`.
- **Seguridad en ventana utilitaria:** Ventana oculta con `sandbox: true`, `javascript: false`, `contextIsolation: true`, `nodeIntegration: false`, y destrucción garantizada en bloque `finally` con guardia `!isDestroyed()`. El texto del ticket pasa por `escapeHtml` (los cinco caracteres `& < > " '`) antes de envelopedarse en el `data:` URL, de modo que el renderer no puede inyectar marcado.
- **Contrato y llamadores:** `printTicket` nunca lanza; normaliza a `{ success, message, error?, simulated }`. En navegador reporta `simulated: true`. Los tres llamadores vuelven a ramificar sobre `!result?.success` propagando `cause` para trazabilidad en logs sin alterar la experiencia de usuario.

### 3. Hallazgos

- **H1 (Documentado en #60):** `.github/workflows/ci.yml` filtra el diff con `rg`, no preinstalado en el runner Ubuntu, saliendo en verde sin evaluar lint/format. Registrado como deuda técnica en `KNOWN_ISSUES.md` #60 para atenderse en una rama dedicada sin contaminar este PR con reformatteos preexistentes. La premisa fue reproducida: `npx prettier --check` falla hoy en `electron/preload.js`, `salesTicketService.js` y `useSalesHistory.js`, que son precisamente los archivos que este ítem enumera. Los archivos nuevos de la rama sí pasan `prettier --check` limpio.
- **H2 (Observación):** QA manual con `npm run dev` pendiente de confirmación física cuando se disponga de la impresora térmica; mitigado con tests de contrato y simulación. No hay evidencia en el diff ni en `docs/TESTING.md` de la prueba manual del flujo completo, por lo que el ítem "Pruebas en desarrollo" del checklist queda **pendiente de verificar**, no cumplido.
- **H3 (Observación):** Normalización de `PRINT_FAILED` sin assert dedicado en catch sin mensaje. El `catch` genérico de `printTicket` está cubierto, pero no la normalización al código literal cuando la excepción no trae `message`.

### 4. Veredicto

**APROBADO CON RESERVAS NO BLOQUEANTES (H2, H3).** La rama resuelve la deuda técnica #59, no introduce regresiones y queda lista para mergear a `main`.

El resumen de verificación submitted con el PR declaraba "APROBADO (100% CUMPLIDO)"; se corrige a
aprobación con reservas por `PR_REVIEW.md`: un "100%" exige que cada ítem tenga su cita, y H2 deja un
ítem del checklist sin evidencia de verificación, que debe marcarse como pendiente en lugar de cumplido
por omisión. El resto de las métricas del resumen se reprodujeron sin discrepancia. Ninguna de las dos
reservas justifica retrasar el merge: H2 se cierra con la prueba manual cuando exista el hardware, y H3
es una aserción adicional sobre una rama ya cubierta. #59 queda cerrado.

## Informe de Auditoría — RAMA `fix/ci-eslint-and-modal-icons` (29 sep 2026, contra-auditoría y re-auditoría)

**Alcance:** seis commits contra `origin/main` (`9d2c3e4` → `638beb2`): #60 (pasos incrementales de
ESLint y Prettier que no ejecutaban nada), #8 y la regla `react/jsx-uses-vars`, #58 (cierre de los
pseudo-iconos de `AppModal`), y la contra-auditoría que corrigió B1, N1 y N2. La rama no toca lógica
de negocio ni el renderer de Electron.

### Veredicto por sección

**§1 Funcionalidad y Arquitectura — CUMPLIDO:** sin cambios de funcionalidad. El JSX de `AppModal` pasa
de un ternario `config.iconSrc ? <img> : config.icon` a un `<span className={styles.iconGlyph} />`
único, lo que permite borrar el contrato `icon`/`iconSrc` y los tres imports de SVG: `MODAL_TYPE_CONFIG`
queda reducido a `className`, que es lo único que el render consume. El icono es decorativo y el
`aria-hidden="true"` preexisting en `.iconWrapper` cubre al nuevo `<span>`, sin necesidad de `alt`.

**§2 Corrección de Datos y Lógica de Negocio — SIN CAMBIO.**

**§3 Estado y Contexto Global — SIN CAMBIO.**

**§4 Estilos y UI — CUMPLIDO:** `.iconGlyph` pasa de `filter` a `mask-image` +
`background-color: currentColor`, con `warning` y `danger` compartiendo la misma máscara de triángulo.
Tamaños ópticos 25/30/32/32 px conservados; sin `!important`, sin estilos inline. Se eliminan las
declaraciones `font-size`/`font-weight`/`line-height` de `.icon`, muertas desde que el glifo dejó de ser
texto.

**§5 Convenciones Estrictas y Logs — CUMPLIDO:** cero emoji en código y UI; `console.log`/`console.warn`
ausentes; `console.error` preservados; comillas dobles y EOF newline en los 9 archivos del diff.

**§6 Documentación — CUMPLIDO tras la re-auditoría:** `KNOWN_ISSUES.md` #8, #58, #60 y #61,
`docs/TESTING.md`, `BACKLOG.md`, `ICONS.md` y este informe.

**§7 Calidad/testing — CUMPLIDO:** `npm test` **1278/1278** (84 archivos) y `npm run build:frontend`
`EXIT=0`; `npx eslint .` con 0 errores (206 warnings) y pasos incrementales del CI en verde sobre el
diff completo.

### Hallazgos de la contra-auditoría

- **[ALTO][B1] `filter` no reproducible: dos de cuatro estados fuera de umbral de percepción.** La
  calibración de tintes se había verificado simulando la cadena de filtros en JavaScript, sin validar
  el simulador contra un motor de renderizado. Rasterizando el CSS real en Chromium, `warning` pintaba
  `#7e7012` (oliva) en vez de `#ea7600` y `danger` `#dc430d` en vez de `#dc2626`. Dos lecturas
  consecutivas de esta auditoría, la primera sobre la cadena de `main` y la segunda reconstruyendo
  además `68a6a52`, converged en las mismas cifras con ΔE00 calculados en CIELAB/CIEDE2000 sobre los
  colores effectivement pintados.
- **[MEDIO][N1] #61 subestimaba el alcance de la deuda de formato por un factor de dos órdenes.** El
  ítem decía "al menos tres" archivos legacy. Medido: 355 archivos matchean el filtro del CI y fallan
  `prettier --check`. La consecuencia es que no es un obstáculo absorbible PR a PR, lo que invalida la
  recomendación original de un commit `style:` por archivo.
- **[BAJO][N2] Línea base de `no-unused-vars` documentada como 563 en tres sitios.** El valor medido
  es 564. Sin efecto en la decisión, pero las tres menciones deben decir lo mismo.

### Re-auditoría (29 de septiembre de 2026)

Re-verificación independiente de B1, N1 y N2, sin reutilizar la evidencia del turno anterior: build
limpio, extracción del CSS compilado real, el navegador reportando geometría y estilos computados, y
recuento de archivos ejecutado en lugar de citado. Resultado: **los tres puntos resueltos, con cinco
cifras erróneas en el propio registro**, que se corrigieron en `638beb2` antes de anexar este informe.

1. **B1 — APROBADO.** ΔE00 = 0.00 exacto en los cuatro estados (`#075985`, `#15803d`, `#ea7600`,
   `#dc2626`), con 6958, 6341, 5091 y 5091 píxeles exactos respectivamente; `filter` computado `none`
   en los cuatro; `getComputedStyle` reporta los tamaños 25, 30, 32 y 32 px. Verificado además que
   `.iconGlyph` no declara `color` (hereda sin interferencia de ningún ancestro) y que el segundo color
   más frecuente de cada celda es el tinte del contenedor y no un tono del glifo, lo que descarta
   contaminación entre estados.
2. **N1 — nÚMERO OPERATIVO CORRECTO, tres cifras de contexto erróneas.** El 355 se reproduce exacto. Los
   371 y 372 contaban como archivo la línea de resumen de Prettier (`Code style issues found in 370
files.`), que no es una ruta: el total real es 370 en la rama y 371 en `main`, y los 15 restantes son
   `.md`/`.MD` sin ningún `.txt`. Corregido con nota de método.
3. **N2 — APROBADO.** `564 → 187` y `583 → 206` con 0 errores, medidos en un worktree de `main` y en la
   rama. Sin discrepancias.
4. **[MEDIO] El registro de #58 mal cuantificaba su propia regresión.** Afirmaba que en `main` los cuatro
   glifos eran ΔE00 = 0.00 y que el paso a `filter` empeoraba dos de cuatro. Reconstruidos `main` y
   `68a6a52`: en `main`, `info`, `warning` y `danger` eran texto que heredaba `color` y eran exactos,
   pero **`success` ya usaba un `<img>` con cadena `filter` y pintaba `#21823f` (ΔE00 = 1.04)**. La
   regresión de `68a6a52` afectaba a **tres** estados de cuatro y `success` se arrastró sin corregir.
   Además el ΔE00 de `info` era 3.30, no 3.35. La corrección refuerza el ítem: la regresión era más ancha
   de lo registrado y estaba mal cuantificada por el mismo método no validado que el ítem condena.

| Estado    | `main`                    | `68a6a52` (`filter`) | `HEAD` (máscara) |
| --------- | ------------------------- | -------------------- | ---------------- |
| `info`    | 0.00 (texto)              | 3.30                 | **0.00**         |
| `success` | 1.04 (`<img>` + `filter`) | 1.04                 | **0.00**         |
| `warning` | 0.00 (texto)              | 29.19                | **0.00**         |
| `danger`  | 0.00 (texto)              | 8.76                 | **0.00**         |

### 4. Veredicto

**APROBADO.** B1, N1 y N2 quedan cerrados y verificados de forma independiente. Las cinco erratas
documentales halladas en la re-auditoría se corrigieron antes de anexar este informe; ninguna afectaba
al runtime ni al comportamiento del CI, y el número que decide el pipeline, 355, era correcto desde el
principio. La rama queda lista para mergear a `main`.

**Lección de método que este informe deja como precedente:** un color pintado con `filter` solo puede
verificarse rasterizando en un motor real. La simulación propia de la especificación CSS produjo
cifras con dos decimales y un error de hasta 29 ΔE00, y además llevó a cuantificar mal la línea base
contra la que se comparaba. Toda cifra de color de aquí en adelante se mide sobre el CSS compilado en
el navegador, y se contrasta contra la versión previa del código en lugar de contra una expectativa.

### Notas y límites conscientes

- **#61 sigue abierto y no lo cierra esta rama.** 355 archivos que fallan `prettier --check` y que
  bloquearán el CI al tocarse. La barrida global es una decisión de alcance, no un cambio de formato, y
  queda para acordarla con el responsable; por eso se documentó en vez de ejecutarse.
- **Los 206 warnings de `no-unused-vars` restantes son deuda real**, no falsos positivos de JSX: son
  parámetros y helpers huérfanos en servicios y hooks. Fuera del alcance de esta rama.
- **El ΔE00 = 0.00 de HEAD es una propiedad estructural, no una medición afortunada.** Con
  `mask-image` la forma la define la máscara y el relleno toma `currentColor`, así que el color pintado
  es el color del estado por construcción CSS. La medición en Chromium confirma que no hay
  intermediario que reintroduzca desviación, no que hoy se haya calibrado bien.

---

## Informe de Auditoría — RAMA `style/global-prettier-format` (30 sep 2026, auditoría y contra-auditoría)

**Base:** `origin/main` (`dbbb01f`) · **HEAD:** `6ccf4f7`
**Commits en la rama:**

1. `ffe0388` — `style: format repository files with prettier (#61)` (370 archivos)
2. `6ccf4f7` — `docs(debt): mark issue 61 as resolved in KNOWN_ISSUES and update BACKLOG` (2 archivos)
   **Alcance:** 370 archivos modificados, 21,571 inserciones / 15,462 borrados. 0 archivos añadidos/eliminados/renombrados.
   **Cierre de deuda técnica:** Resuelve de raíz el cuello de botella de formato del CI (`KNOWN_ISSUES.md` #61 y `BACKLOG.md`).

### 1. Comprobaciones mecánicas reproducidas (Auditoría y Contra-auditoría independiente)

| #   | Verificación              | Comando / Método                          | Resultado reproducido                                                        | Estado |
| --- | ------------------------- | ----------------------------------------- | ---------------------------------------------------------------------------- | :----: |
| 1   | Árbol limpio              | `git status --porcelain`                  | 0 líneas (árbol limpio)                                                      |  PASS  |
| 2   | Base de integración       | `git merge-base origin/main HEAD`         | `dbbb01f` (= `origin/main`, sin divergencia)                                 |  PASS  |
| 3   | Suite de pruebas          | `npm test`                                | EXIT 0 — 84 archivos passed (84), 1,278 tests passed (1,278)                 |  PASS  |
| 4   | Compilación frontend      | `npm run build:frontend`                  | EXIT 0 — compilación limpia en ~3.80s, chunks emitidos sin anomalías         |  PASS  |
| 5   | Prettier repo completo    | `npx prettier --check .`                  | EXIT 0 — `All matched files use Prettier code style!` (0 incidencias)        |  PASS  |
| 6   | Linter repo completo      | `npx eslint .`                            | EXIT 0 — 206 problems (0 errores, 206 warnings, idéntico al baseline de #60) |  PASS  |
| 7   | Higiene de diff           | `git diff --check origin/main..HEAD`      | EXIT 0 — 0 avisos de whitespace ni espacios colgantes                        |  PASS  |
| 8   | Terminación EOF newline   | Byte `0x0A` en todos los archivos tocados | 370/370 archivos verificados                                                 |  PASS  |
| 9   | Terminación de línea LF   | CRLF scan en archivos tocados             | 0 archivos con CRLF (100% `LF`)                                              |  PASS  |
| 10  | Ausencia de emojis nuevos | Barrido UTF-8 en líneas añadidas          | 21,570 líneas escaneadas → 0 emojis introducidos                             |  PASS  |

### 2. Invarianza funcional y pruebas de AST

1. **Equivalencia byte a byte frente a Prettier base:**
   - 367 de los 370 archivos son exactamente idénticos a `prettier(base)`.
   - Las 3 únicas desviaciones justificadas son: `BACKLOG.md` y `KNOWN_ISSUES.md` (documentación nueva en `6ccf4f7`) y `docs/PR_AUDIT_HISTORY.md` (corrección deliberada de escape en `ffe0388`).
2. **Invarianza de AST en 327 archivos JS/JSX/MJS:**
   - Verificado con `espree` y `@babel/parser` normalizando posiciones y valor de texto JSX (`cleanJSXElementLiteralChild`).
   - `327/327 AST_IDENTICAL`. Comparador validado con controles negativos (`a + b -> a - b`, alteración de queries Supabase, cambios de texto JSX y espacios renderizados fallan de forma determinista).
   - Ningún cambio de lógica de negocio, llamadas a base de datos, hooks o contratos.
3. **Equivalencia CSS:**
   - 27 de 27 hojas de estilo analizadas con PostCSS resultan equivalentes. Cero `!important` introducidos o eliminados. Reglas de máscara y `currentColor` de `AppModal` intactas.
4. **Higiene de logs y errores:**
   - Conteo de `console.error` idéntico (257 en `src/`, 2 en `scripts/`).
   - Cero `console.log` o `console.warn` en `src/` o `electron/`. Los 7 preexistentes en `scripts/importPostalCodes.js` permanecen inalterados.

### 3. Correcciones de rescate y verificación documental

- **Escape `\+` en `docs/PR_AUDIT_HISTORY.md:817`:** Prettier reinterpretaba el signo `+` como marcador de lista markdown convirtiéndolo en `-` ("573 previos + 13 de X + 2 de Y" pasaba a ser resta). Se escapó como `\+` para preservar la semántica aritmética exacta.
- **Corrección de errata en `KNOWN_ISSUES.md:2127`:** Se corrigió «El alcance reproduces» por «El alcance reproduce» conforme a la recomendación de contra-auditoría.
- **Aislamiento de commits:** El reformateo masivo está confinado al commit `style:` puro (`ffe0388`) para proteger `git blame`; la documentación técnica se aisló en el commit `docs(debt):` (`6ccf4f7`).

### 4. Veredicto final

**APROBADO POR UNANIMIDAD (Auditoría Interna y Contra-auditoría Externa).**
La rama cumple rigurosamente con todos los gates de calidad y el protocolo estricto de dos fases. Cierra formalmente el issue #61 del repositorio sin ninguna regresión funcional.

---

## Informe de Auditoría — RAMA `feature/remove-redundant-close-btn-cash-modal` (5 de octubre de 2026)

**Base:** `origin/main` (`bb941c7`) · **HEAD:** `8fdf160` (rama `feature/remove-redundant-close-btn-cash-modal`)
**Commits en la rama:**

1. `1730287` — `refactor(reports): remove redundant close button and footer in cash session detail modal` (2 archivos, 39 eliminaciones, 0 inserciones)
2. `8fdf160` — `fix(reports): enhance close button a11y and clean unused React import in cash detail modal` (1 archivo, 2 inserciones, 2 eliminaciones)

**Alcance:** Remoción del botón redundante "Cerrar" y purga de su contenedor `.modalFooter` en el modal de detalle de turnos de caja (`CashSessionDetailModal.jsx` y `CashComponents.module.css`), más el refuerzo de accesibilidad del botón de cierre que queda como único control visible.
**Decisión de diseño ratificada:** `.modalContainer` conserva `border-radius: 14px` (valor original del proyecto). No se altera el radio para no mezclar un ajuste cosmético en un PR de limpieza; el criterio funcional se cumple con `overflow: hidden` del contenedor y `padding: 20px` de `.modalBody`.

### 1. Comprobaciones mecánicas y estado de calidad

| #   | Verificación                      | Comando / Método                                                                                    | Resultado                                                                              | Estado |
| --- | --------------------------------- | --------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- | :----: |
| 1   | Suite de pruebas                  | `npm test -- --run`                                                                                 | 106 archivos pasados / 1557 tests en verde (0 fallos, 14.28s)                          |  PASS  |
| 2   | Compilación frontend              | `npm run build:frontend`                                                                            | `exit 0`, `built in 3.89s` (main: 3.78s)                                               |  PASS  |
| 3   | Linter de archivos tocados        | `npx eslint .../CashSessionDetailModal.jsx`                                                         | 0 errores, 0 warnings (`exit 0`)                                                       |  PASS  |
| 4   | Ausencia de CSS huérfano          | Búsqueda `modalFooter` / `secondaryBtn` en `PageCashReport`                                         | 0 coincidencias                                                                        |  PASS  |
| 5   | Mecanismos de cierre              | Verificación de botón X, `useEscapeKey` y backdrop click                                            | 3 mecanismos intactos (`useEscapeKey` L23, backdrop L33, `stopPropagation` L36, X L54) |  PASS  |
| 6   | Higiene de diff y formato         | Prettier + ausencia de emojis + EOF newline                                                         | Conforme a `AGENTS.md`                                                                 |  PASS  |
| 7   | Accesibilidad del botón de cierre | `alt=""` en la imagen decorativa + `aria-label="Cerrar modal"` en el botón (`CODE_STANDARDS.md`:43) | Nombre accesible único, sin redundancia en lector de pantalla                          |  PASS  |
| 8   | Importaciones sin uso             | `rg "React" CashSessionDetailModal.jsx`                                                             | 0 referencias; import `React` eliminado (warning ESLint preexistente resuelto)         |  PASS  |

**Salvedad registrada (preexistente, no atribuible a la rama):** `npm run build:frontend` emite un único aviso de Vite por chunks superiores a 500 kB (`dist/assets/spreadsheets-*.js`, 1.36 MB). Se reprodujo idéntico sobre `main` (`built in 3.78s`, mismo aviso), por lo que es deuda de tamaño de bundle preexistente y ajena a este diff, que no toca importaciones ni `vite.config.mjs`.

### 2. Verificación de ausencia de regresión en la interfaz

- **Sin elementos DOM vacíos:** el modal conserva como únicos hijos de `.modalContainer` el header (`.modalHeader`) y el cuerpo (`.modalBody`); el `</div>` de cierre del body sigue inmediatamente al del contenedor, sin contadores desbalanceados.
- **Sin estilos muertos:** `.modalFooter`, `.secondaryBtn` y `.secondaryBtn:hover` se eliminaron del CSS Module y no quedaban referencias en ningún otro archivo del submódulo. Los `.modalFooter` de otros módulos CSS (`PageCommissionsReport`, `PageCustomersReport`, `PageProfitabilityReport`, `SalesComponents/Modals/DeleteItemModal`) pertenecen a sus propios CSS Modules y no fueron tocados.
- **Resolución de clases:** los 20 selectores `styles.*` que referencia el componente existen en `CashComponents.module.css`; ninguno quedó sin definir tras la purga.
- **Espaciado inferior armónico:** `.modalBody` mantiene `padding: 20px` y `.modalContainer` mantiene `overflow: hidden` con `border-radius`, de modo que el cuerpo recorta correctamente contra las esquinas redondeadas sin la franja gris ni el borde superior que imponía el footer.

### 3. Veredicto final

**APROBADO.** La interfaz queda limpia, sin elementos DOM vacíos, sin estilos muertos y con accesibilidad reforzada: el cierre del modal conserva tres mecanismos (botón X con nombre accesible explícito, tecla Escape y clic en el backdrop), el componente quedó en 134 líneas y las tres verificaciones automáticas (pruebas, compilación y linter) pasan en verde.

---

## Informe de Auditoría — RAMA `feature/settings-users-redesign` (12 de octubre de 2026)

**Base:** `origin/feature/settings-users-redesign` (`c827e40`) · **HEAD auditable:** `12e750d`
**Alcance:** pantalla de impresoras (`SettingsPrinters`) + persistencia de hardware y plantilla comercial del ticket.
**Veredicto:** CAMBIOS REQUERIDOS. Nueve hallazgos (F1–F9) resueltos en 5 commits atómicos sobre la misma rama (HEAD resultante `4c878e8`).

### 1. Verbosed resolución de hallazgos F1–F9

| Hallazgo                                                   | Severidad   | Corrección                                                                                                                                                                                                                                                                                                                                   | Commit                   |
| ---------------------------------------------------------- | ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------ |
| F1: persistencia de impresora/copias/saltos nunca cableada | Mayor       | `useSettingsPrinters` inicializa desde `getSelectedPrinter`/`getTicketCopies`/`getTicketFeedLines`, persiste vía `saveSelectedPrinter`/`saveTicketCopies`/`saveTicketFeedLines` y expone `handleSelectPrinter`; `syncSelectedPrinter` honra la impresora almacenada si sigue en la lista y persiste el default del sistema en caso contrario | `579cfaf`                |
| F3: `feedLines` inerte                                     | Mayor       | `buildTicketPrintDocument` acepta `options.feedLines` (0 válido, no numérico→2) y `printTicket` lo propaga; los tres llamadores (`handleTestPrint`, `salesTicketService`, `useSalesHistory`) envían `feedLines: getTicketFeedLines()`                                                                                                        | `579cfaf` + `a39334b`    |
| F4: clamping fraccionario entregaba 0                      | Menor       | `clampInteger` truncante con fallback: `saveTicketCopies(0.5)→1`, `saveTicketFeedLines(0.5)→2`                                                                                                                                                                                                                                               | `579cfaf`                |
| F2: slogan/rfc/toggles eran solo previsualización          | Mayor       | `buildTicketText({ customization })` inyecta slogan y RFC centrados tras `CROKETS` y gatea dirección, teléfono, cajero, puntos y notas con los toggles de plantilla; los flujos reales de venta y reimpresión los aplican; `TicketLivePreview` se simplifica delegando en el builder (`customization: template`)                             | `a39334b`                |
| F5: efecto inicial duplicaba `refreshPrinters`             | Menor       | El efecto inicial llama `refreshPrinters()` (vía microtask por la regla `set-state-in-effect`)                                                                                                                                                                                                                                               | `600a3d6`                |
| F6: exports muertos/constantes duplicadas                  | Menor       | Se eliminan `TICKET_WIDTH_OPTIONS_LIST`, `PRINT_MODE_LABELS` y `buildTestTicketText` del contrato del hook; `TicketFormatCard` reutiliza `TICKET_WIDTH_OPTIONS` de `printSettingsService`; se corrige comentario de `preload.js`                                                                                                             | `600a3d6`                |
| F7: pruebas engañosas                                      | Menor       | Clamping fraccionario, persistencia real en `localStorage`, hidratación al montar, respeto de la impresora almacenada, caché local, paths insert/update de `system_settings`, golden de `customization` y `feedLines` del servicio de impresión                                                                                              | `4c878e8`                |
| F8: docs desactualizadas                                   | Menor       | Este informe + entrada de actualización en `KNOWN_ISSUES.md`                                                                                                                                                                                                                                                                                 | commit docs de esta rama |
| F9: import cruzado Sales → SettingsPrinters/services       | Observación | `ticketCustomizationService` (+ tests) migra a `src/services/`; importeros actualizados; carpeta `services/` de `SettingsPrinters` eliminada                                                                                                                                                                                                 | `600a3d6`                |

### 2. Cambios estructurales

- **`src/services/`** (DIP y modularidad): `ticketCustomizationService.js` y su test pasan de `PageSettings/SettingsPrinters/services/` a `src/services/`. Ningún componente de UI importa `supabase` directamente.
- **Contrato de `buildTicketText`:** nuevo parámetro opcional `customization`; con `null`, `undefined` o `{}` la salida es byte a byte idéntica a la previa (verificado por los 15 golden tests + test explícito de paridad).
- **`electron/ticketPrintService`:** soporta `feedLines` (0..N, default 2) sin romper `copies`, `deviceName` ni perfiles 58/80 mm.

### 3. Comprobaciones sobre HEAD `4c878e8`

| Verificación                        | Resultado                                                         |
| ----------------------------------- | ----------------------------------------------------------------- |
| ESLint incremental (diff vs base)   | EXIT 0, 0 errores (warnings preexistentes en `useSalesHistory`)   |
| Prettier incremental (diff vs base) | todas las rutas OK                                                |
| `npm run check:agents`              | OK (0 emojis, 0 `!important`, 0 `console.log/warn`, EOF newlines) |
| `npm test`                          | suite completa en verde                                           |
| `npm run build:frontend`            | EXIT 0                                                            |

### 4. Veredicto final

**APROBADO tras resolución de F1–F9 en 5 commits atómicos.** La rama queda con hardware (impresora/copias/saltos) y plantilla comercial (slogan/RFC/toggles) persistidos y aplicados en la emisión real de tickets, sin cambios de salida para tickets no personalizados.

---

## Auditoría 2 de Cierre — RAMA `feature/settings-users-redesign` (13 de octubre de 2026)

**Base:** `origin/feature/settings-users-redesign` (`c827e40`) · **HEAD:** `f3170e7`
**Commits evaluados:** `579cfaf`, `600a3d6`, `a39334b`, `4c878e8`, `babfc20`, `f3170e7`
**Objetivo:** dar por concluido el ciclo de revisión del PR verificando el cierre definitivo de F1–F9 y la mejora UX/UI del commit final. Árbol de trabajo limpio al cierre.

### 1. Comandos mecánicos

| Verificación                        | Resultado                                                                                                  |
| ----------------------------------- | ---------------------------------------------------------------------------------------------------------- |
| ESLint incremental (diff vs base)   | EXIT 0, 0 errores (8 warnings `no-unused-vars` preexistentes en `useSalesHistory.js`, confirmados en base) |
| Prettier incremental (diff vs base) | todas las rutas OK                                                                                         |
| `npm run check:agents`              | OK (0 emojis, 0 `!important`, 0 `console.log/warn`, EOF newlines)                                          |
| `npm test`                          | 126 archivos / 1766 tests pasados                                                                          |
| `npm run build:frontend`            | EXIT 0 (advertencia de chunk >500 kB preexistente)                                                         |

### 2. Cierre definitivo de hallazgos (F1–F9)

| Hallazgo                     | Evidencia en HEAD                                                                                                                                                                                 | Estado  |
| ---------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| F1 persistencia de hardware  | `useSettingsPrinters.js:42-51` hidrata `copies`/`feedLines`/`selectedPrinter` desde `localStorage`; mutaciones persisten; `handleTestPrint` envía `{ profile, deviceName, copies, feedLines }`    | CERRADO |
| F2 plantilla real en emisión | `buildTicketText` aplica slogan/RFC y toggles con guard `customization = null`; `salesTicketService.js:299-358` y `useSalesHistory.js:587-669` pasan `customization`; golden byte a byte intactos | CERRADO |
| F3 feedLines                 | `electron/ticketPrintService.js` resuelve y anexa los saltos antes del corte (0 válido, default 2); los tres llamadores lo envían                                                                 | CERRADO |
| F4 clamping fraccionario     | `clampInteger` con fallback: `saveTicketCopies(0.5)→1`, `saveTicketFeedLines(0.5)→2`                                                                                                              | CERRADO |
| F5 DRY                       | un único efecto delega en `refreshPrinters()` (microtask por `set-state-in-effect`)                                                                                                               | CERRADO |
| F6 higiene                   | `TICKET_WIDTH_OPTIONS_LIST`/`PRINT_MODE_LABELS` eliminados; `TicketFormatCard` reutiliza `TICKET_WIDTH_OPTIONS` del servicio                                                                      | CERRADO |
| F7 tests                     | clamping fraccionario, hidratación, fallback de caché, insert/update de `system_settings`, golden de `customization` y `feedLines`                                                                | CERRADO |
| F8 docs                      | entrada de este informe + `KNOWN_ISSUES.md` #59 actualizado (12 oct 2026)                                                                                                                         | CERRADO |
| F9 arquitectura              | `ticketCustomizationService` en `src/services/` con única dependencia `../lib/supabaseClient`; sin imports cruzados                                                                               | CERRADO |

### 3. Revisión de mejoras UX/UI (commit `f3170e7`)

- **Proporciones del simulador:** `.previewBox` con `box-sizing: border-box`, `width: fit-content; max-width: 100%`, `font-size: 0.75rem`, `padding: 1.25rem 0.85rem 1.5rem`; `.preview58 { width: calc(32ch + 1.7rem); }` y `.preview80 { width: calc(42ch + 1.7rem); }` (el doble padding queda dentro del ancho, sin franjas blancas a la derecha de `====`). `.ticketPre` conserva Courier New / 0.75rem / 1.15 y declara `text-align: left` y `display: block`.
- **Banners de feedback:** estructura `.feedbackBanner` con `.feedbackSuccess`/`.feedbackError`/`.feedbackIcon` e `@keyframes fadeIn`; `TicketContentCard`, `TicketDiagnosticCard` (print y drawer) y `TicketFormatCard` usan `<div role="alert"/role="status">` con iconos de `assets/icons/` (`circle-check-solid-full`, `triangle-exclamation-solid-full`) y `aria-hidden`; auto-limpieza de 3.5 s para `printFeedback` y `drawerFeedback` en `useSettingsPrinters.js` (patrón de `templateFeedback`). Clase muerta `.statusMessage` eliminada.

### 4. Veredicto final

**APROBADO — Auditoría de Cierre. Ciclo de revisión del PR concluido.** Los cinco comandos mecánicos pasan en verde, los hallazgos F1–F9 quedan cerrados con evidencia reproducible en HEAD y la mejora UX/UI de `f3170e7` cumple sin regresiones (suite completa en verde). Única nota no bloqueante: los 8 warnings de `no-unused-vars` en `useSalesHistory.js` son deuda legacy preexistente, no introducida por esta rama.

---

## Auditoría 2 de Cierre — RAMA `feature/settings-terminal-redesign` (13 de octubre de 2026)

**Base:** `origin/main` (`b64a944`) · **HEAD:** `6c4284b`
**Alcance:** Restructuración completa del módulo Terminal y Sucursal (`/settings/terminal`), componentes modulares 2x2, modal accesible de edición de sucursal con cierre por Escape y validaciones blindadas (Title Case con soporte de siglas fiscales, 10 dígitos, email lowercase), desacople de pantalla completa y diagnóstico de conectividad y autenticación en tiempo real.
**Veredicto:** APROBADO SIN RESERVAS.

### 1. Comandos Mecánicos de Verificación

| Verificación         | Comando                                      | Resultado                                          | Estado |
| :------------------- | :------------------------------------------- | :------------------------------------------------- | :----: |
| Reglas AGENTS.md     | `npm run check:agents`                       | 0 emojis, 0 !important, 0 console.log/warn, EOF OK |  PASS  |
| Linter incremental   | `git diff ... \| xargs npx eslint`           | 0 errores, 0 warnings (EXIT 0)                     |  PASS  |
| Prettier incremental | `git diff ... \| xargs npx prettier --check` | 100% de archivos formateados (EXIT 0)              |  PASS  |
| Higiene de Git       | `git diff --check origin/main..HEAD`         | 0 espacios colgantes                               |  PASS  |
| Suite Vitest         | `npm test -- --run`                          | 132/132 suites pasadas (1,829 tests en verde, +7)  |  PASS  |
| Compilación Frontend | `npm run build:frontend`                     | Compilación exitosa con Vite en ~3.97s             |  PASS  |

### 2. Cierre Definitivo de Hallazgos Mecánicos y Lógicos (F1–F2 y H1–H7)

- **F1 (ESLint) & F2 (Prettier):** Resuelto en `terminalDiagnosticsService.js` mediante llamada segura a query, comprobación de `AbortController` y formateo conforme al estándar del repo.
- **H1 (Autenticación real):** `checkAuthSession()` consulta en vivo `supabase.auth.getSession()`; `runDiagnostics` reporta `status: "error"` y `overallOk: false` si no hay sesión activa.
- **H2 (AbortError en timeout):** `if (error) throw error;` asegura que un `AbortError` no caiga como falso éxito y se reporte como "Tiempo de espera agotado".
- **H3 (Latencia de 0 ms):** Sustitución de `|| null` por nullish coalescing `?? null` en `ConnectivityStatusCard.jsx` y `terminalDiagnosticsService.js`, evitando clasificar latencias sub-milisegundo como desconexión.
- **H4 (Fuga de timeout):** `clearTimeout(timeoutId)` trasladado a bloque `finally` para ejecutarse en rutas de éxito y excepción.
- **H5 (Race condition y render en modal):** Eliminado el antipatrón de `setState` durante el render en `BranchEditModal.jsx`; sincronización reactiva garantizada al recibir `branchProfile`.
- **H6 (Preservación de siglas y compuestos):** `toTitleCase` enriquecido con listas blancas de siglas (CDMX, CUN, QROO, MID, II, III...) y preposiciones intermedias (`de`, `del`, `la`...).
- **H7 (Deduplicación):** Se eliminó la función duplicada `hasElectronBridge`; `useSettingsTerminal.js` reutiliza `checkElectronBridge` exportado por el servicio.

### 3. Veredicto Final

**APROBADO PARA MERGE.** La rama cumple rigurosamente con los 8 gates de calidad de `PR_REVIEW.md` y `AGENTS.md`. No existen bloqueantes, errores de linter ni regresiones en la suite completa de pruebas.

---

## Doble Auditoría — RAMA `feature/ticket-settings-input-constraints` (21 de octubre de 2026)

**Base:** `origin/main` (`505338c`) · **HEAD:** `c9b8e80`
**Commits evaluados en esta fase:** `bdc3778`, `cc67675`, `985fe7c`, `c9b8e80`
**Commits ya auditados en la fase 1:** `9ee0e22`, `59e3f05`, `a70316a`
**Alcance:** segunda auditoría independiente (Software + Seguridad) sobre las restricciones de entrada de
la plantilla comercial y la impresión de tickets. Verificación de la emisión real (venta y
reimpresión), del simulador en vivo, del ticket de prueba y de la ruta de corte de caja, con
trazabilidad del dato desde la plantilla en Supabase hasta el texto impreso.
**Veredicto:** APROBADO tras resolución de F1–F5 en 4 commits atómicos.

### 1. Comandos mecánicos sobre HEAD `c9b8e80`

| Verificación                        | Resultado                                                                                                    |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------ |
| ESLint incremental (diff vs base)   | EXIT 0, 0 errores (8 warnings `no-unused-vars` preexistentes en `useSalesHistory.js`, confirmados en `main`) |
| Prettier incremental (diff vs base) | todas las rutas del diff OK                                                                                  |
| `npm run check:agents`              | OK (0 emojis, 0 `!important`, 0 `console.log/warn`, EOF newlines)                                            |
| `npm test`                          | 162 archivos / 2262 tests pasados                                                                            |
| `npm run build:frontend`            | EXIT 0 (advertencia de chunk >500 kB preexistente)                                                           |

Los 8 warnings son idénticos a los de `main` (verificado ejecutando ESLint sobre la versión de base
del mismo archivo): son imports y variables sin uso heredados, ajenos a esta rama.

### 2. Trazabilidad del dato (plantilla → texto impreso)

| Origen                                                                 | Destino                                                                              |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `system_settings` / `ticket_customization`                             | `getTicketCustomization()` → `normalizeTemplate()` → `sanitizeTicketTemplateField()` |
| `DEFAULT_TICKET_CUSTOMIZATION` (`ticketCustomizationService.js:46-58`) | valores por defecto de los 5 toggles y de los 4 textos del pie                       |
| `buildTicketFooter()` (`ticketFooterFormatters.js:23-29`)              | pie del ticket real, pie del simulador y pie del ticket de prueba                    |
| `buildFooterSection()` (`ticketSections.js:657-682`)                   | líneas impresas del pie, envueltas a `TICKET_WIDTH` (32)                             |

Rutas de emisión verificadas: venta (`salesTicketService.js:307-352`), reimpresión
(`useSalesHistory.js:595-660`), simulador (`TicketLivePreview.jsx:105-113`) y ticket de prueba
(`useSettingsPrinters.js:249-285`). El corte de caja (`buildCashCutText`) no consume la plantilla
comercial y no queda afectado por esta rama.

### 3. Hallazgos F1–F5 y evidencia

| Hallazgo                                                              | Evidencia en HEAD                                                                                                                                                                                                                                                                     | Estado  |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| F1 el pie se imprimía fuera del ancho útil del rollo                  | `ticketSections.js:666,670,674` envuelven `footerLine1`, `footerLine2` y `Tel. <telefono>` con `pushWrappedLeft(..., TICKET_WIDTH)`; el documento de impresión es `<pre>` con `white-space: pre` (`electron/ticketPrintService.js:146`), que no re-envuelve                           | CERRADO |
| F2 los toggles se apagaban solos en filas legacy                      | `ticketCustomizationService.js:114-129` resuelve los 5 toggles con `?? DEFAULT_TICKET_CUSTOMIZATION.showX` en lugar de `Boolean(...)`; un toggle ausente ya no se convierte en `false`                                                                                                | CERRADO |
| F3 el pie se resolvía en tres lugares distintos                       | `ticketFooterFormatters.js` concentra textos por defecto y regla de vacío; `salesTicketService.js:350` y `useSalesHistory.js:660` consumen `buildTicketFooter(customization)`; `TicketLivePreview.jsx:104` y `useSettingsPrinters.js:271` consumen `buildTicketFooter(template)`      | CERRADO |
| F4 el simulador y el ticket de prueba no representaban el ticket real | `TicketLivePreview.jsx:18` y `useSettingsPrinters.js:249` usan `TICKET_WIDTH` (32) en lugar de 42 columnas con perfil de 80 mm; el renderer genera 32 columnas en ambos perfiles (`electron/ticketPrintService.js`, `TICKET_PRINT_PROFILES` solo ajusta página y cuerpo 11 pt / 9 pt) | CERRADO |
| F5 la caché local de la plantilla no estaba aislada por sucursal      | `ticketCustomizationService.js:79-80` indexa la clave por sucursal (`settings_ticket_template_cache:<branchId>`, `global` para la plantilla compartida) y `readCache`/`writeCache` reciben el `branchId` en los 6 call sites (179, 185, 203, 207, 248, 267)                           | CERRADO |

**Regresión introducida por F3:** el refactor del pie es **preservador de comportamiento**. El mapeo
anterior en `salesTicketService.js` y `useSalesHistory.js` usaba exactamente los mismos textos y la
misma regla de vacío (`||`) que `buildTicketFooter`; la diferencia es que ahora la fuente es única.
La única diferencia observable está en `buildFooterSection()` cuando se invoca sin pie (teléfono por
defecto antes vacío, ahora `998 117 5387`): ninguna ruta de producción lo hace —las tres llamadas
a `buildTicketText` pasan siempre `footer`— y los 15 golden tests de `ticketBuilder.test.js` siguen
pasando byte a byte.

### 4. Auditoría de seguridad

- **Inyección de contenido:** el texto de la plantilla viaja como texto plano hasta React, que lo
  escapa; no hay `dangerouslySetInnerHTML` en el repositorio (`rg -n "dangerouslySetInnerHTML" src electron` → 0 resultados) ni `innerHTML` fuera de aserciones de test. En el proceso principal, `escapeHtml()` (`electron/ticketPrintService.js:53`) y `sanitizeTicketText()` (`:38`) se aplican antes de construir el `<pre>` (`:135-146`).
- **Superficie IPC:** `electron/preload.js:6-24` define listas blancas (`allowedInvokeChannels`, `allowedListenerChannels`) y rechaza cualquier canal fuera de la lista; `print-ticket` es el único canal de impresión.
- **Ejecución de procesos:** sin `exec`, `spawn` ni `shell` en `electron/ticketPrintService.js`; la impresión se delega al gestor de impresión de Electron.
- **Persistencia y RLS:** los componentes de UI no importan `supabase`; todo el acceso pasa por `src/services/ticketCustomizationService.js`, que usa el cliente de sesión (RLS activo). La `SUPABASE_SERVICE_ROLE_KEY` no se expone en el renderer ni se introduce con prefijo `VITE_`.
- **Almacenamiento local:** no hay lecturas directas de `localStorage` fuera del servicio; la caché de la plantilla vive aislada en `ticketCustomizationService.js` y ahora indexada por sucursal.
- **Secretos:** sin credenciales del PAC ni tokens en el diff; `docs/ENV_VARIABLES.md` no se ve afectado.
- **Superficie de entrada:** `sanitizeTicketTemplateField()` recorta cada campo al límite declarado y `sanitizeTicketPhone()` filtra el teléfono a dígitos y separadores; los toggles son booleanos y no admitsen entrada de texto.

**Resultado de la auditoría de seguridad: sin vectores explotables ni degradaciones introducidas.**

### 5. Checklist de `PR_REVIEW.md`

| Sección                         | Resultado                                                                                                                                                                                                                                                                                                                                                                                            |
| ------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| §0 bloqueantes previos          | los 5 hallazgos de esta fase se atendieron uno por uno con commit, evidencia y prueba de regresión                                                                                                                                                                                                                                                                                                   |
| §1 funcionalidad y arquitectura | SRP/OCP/ISP/DIP respetados: la resolución del pie se extrajo a `ticketFooterFormatters.js` (29 líneas) y los componentes no importan `supabase`. Ningún archivo tocado crece: `useSalesHistory.js` 752 → 746 líneas, `salesTicketService.js` 378 → 372, `ticketSections.js` 685 → 685; el único que aumenta es `ticketCustomizationService.js` (193 → 269) por el aislamiento de caché y las pruebas |
| §2 corrección de datos y lógica | la regla de vacío del pie y la de los toggles se unificaron y se fijaron con pruebas; la caché se aisló por sucursal (F5)                                                                                                                                                                                                                                                                            |
| §3 estado y contexto global     | sin efectos cruzados: los cambios se limitan a la construcción del texto del ticket y a la caché indexada por sucursal                                                                                                                                                                                                                                                                               |
| §4 estilos y UI                 | únicamente CSS Modules, sin `!important`, sin estilos inline ni iconos nuevos                                                                                                                                                                                                                                                                                                                        |
| §5 convenciones y logs          | 0 emojis, 0 `console.log`/`console.warn`, `console.error` preservados en los `catch`, EOF newlines conformes                                                                                                                                                                                                                                                                                         |
| §6 documentación                | este informe + `KNOWN_ISSUES.md` #67–#71                                                                                                                                                                                                                                                                                                                                                             |
| §7 a11y y calidad               | sin cambios de markup ni de roles; 2262 tests en verde con 12 pruebas nuevas de regresión                                                                                                                                                                                                                                                                                                            |

### 6. Observaciones no bloqueantes

1. Los 8 warnings `no-unused-vars` de `useSalesHistory.js` son deuda legacy preexistente en `main` (verificada ejecutando ESLint sobre la versión de base).
2. La caja del simulador de 80 mm (`.preview80`, 42 ch) representa el ancho del papel, no la proporción tipográfica: el texto ocupa ~76% del ancho simulado frente a ~93% de la impresión real (11 pt contra 9 pt). El número de columnas es correcto en ambos perfiles. Registrado en `KNOWN_ISSUES.md` #71.
3. Vaciar un campo del pie no lo elimina: toma el texto por defecto. Es la decisión de producto vigente, ahora uniforme en los tres consumidores y documentada en el propio módulo.

### 7. Veredicto final

**APROBADO.** Los cinco comandos mecánicos pasan en verde sobre HEAD `c9b8e80`, los hallazgos F1–F5
quedan cerrados con evidencia reproducible y prueba de regresión propia, la auditoría de seguridad no
encuentra vectores explotables y no hay cambios de salida en los tickets de producción. La rama queda
lista para merge con el simulador, el ticket de prueba y el ticket real printing exactamente el mismo
pie para la misma plantilla.

---

## Informe de Auditoría — RAMA `feat/orders-history-pagination` (24 de octubre de 2026)

**Alcance:** módulo de Pedidos de abastecimiento entre sucursales (`PageOrders`), contexto global de
pendientes, polling de 30 s, exportación a Excel, migración `20261022120000_create_store_orders.sql`
y documentación asociada. Base `main` en `caecd40`; HEAD auditado `877a125` (34 commits, 38 archivos,
6 535 inserciones antes de este informe). Esta auditoría agrega una migración nueva
(`20261024120000`) y pruebas de regresión; no se editó ninguna migración existente.

### 1. Hallazgos y acciones

| ID  | Hallazgo                                                                                                                                                                                                                                     | Evidencia y corrección                                                                                                                                                                                                                                                                                                                                                              | Estado   |
| --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| F1  | El polling de 30 s descargaba el historial completo y competía con el fetch de la página (doble fetch)                                                                                                                                       | `PendingOrdersContext.jsx:48` ahora usa `countPendingStoreOrders()` (`ordersService.js:48-62`, consulta `head`/`count`); el historial ya no se re-descarga en cada tick. Prueba: `PendingOrdersContext.test.jsx`                                                                                                                                                                    | CERRADO  |
| F2  | La UI y las RPC aceptaban cantidades fraccionarias, pero `inventory_movements.quantity`/`previous_stock`/`new_stock` son `integer`: el stock sumaba fracciones y el movimiento redondeaba, o el `check` fallaba (recibir 0.4 → `quantity=0`) | `sanitizeIntegerQuantity()` compartido (`ordersQuantityInput.js`) en creación y recepción; validación `Number.isInteger` en `ordersService.js:95-104`; `getNonIntegerReceiptItems()` (`ordersCalculationService.js:50`); constraints y RPC endurecidas en `20261024120000`. Pruebas: `ordersQuantityInput.test.js`, `ordersService.test.js`, `storeOrdersIntegrityContract.test.js` | CERRADO  |
| F3  | Las mutaciones no validaban membresía de sucursal: un autenticado podía crear un pedido desde otra sucursal o recibirlo en otra pasando su UUID                                                                                              | `20261024120000` agrega guardas con `_user_can_access_branch()` en `create_store_order` (origen) y `receive_store_order` (destino), exentas para admin y para `service_role` (`auth.uid()` nulo). Contrato cubierto en `storeOrdersIntegrityContract.test.js`                                                                                                                       | CERRADO  |
| F4  | `OrdersHistoryTable.jsx` tenía 425 líneas y duplicaba filtros, cálculo de fechas y secciones de vista previa entre detalle e impresión                                                                                                       | Extraídos `OrdersHistoryFilters.jsx`, `ordersDateRange.js`, `ordersStatusClasses.js` y `OrderPreviewSections.jsx`; la tabla queda en 248 líneas. Pruebas: `ordersDateRange.test.js`, `ordersStatusClasses.test.js`, `OrdersHistoryTable.test.jsx`                                                                                                                                   | CERRADO  |
| F5  | El historial ordena por `sent_at` pero no existía índice que lo cubriera (el único compuesto empieza por `status`)                                                                                                                           | `20261024120000` crea `store_orders_sent_at_idx (sent_at desc)`                                                                                                                                                                                                                                                                                                                     | CERRADO  |
| F6  | Si la RPC confirmaba pero el `select` posterior devolvía `null`, el flujo seguía con un pedido vacío                                                                                                                                         | `fetchOrderSnapshotOrFail()` (`ordersService.js:107-115`) convierte el caso en error explícito de recarga en creación y recepción                                                                                                                                                                                                                                                   | CERRADO  |
| F7  | Detección de errores de red duplicada en los contextos de pendientes                                                                                                                                                                         | `src/utils/isNetworkError.js` compartido por `PendingOrdersContext` y `PendingTransfersContext`; prueba propia                                                                                                                                                                                                                                                                      | CERRADO  |
| F8  | `store_orders`/`store_order_items` y sus RPC no aparecían en `SCHEMA.md` ni en `docs/SUPABASE_MIGRATIONS.md`; el commit `a833b06` afirmaba un despliegue sin cambiar archivos                                                                | Documentadas ambas tablas, las RPC y los estados de despliegue (22 oct: aplicada según el commit, no verificada; 24 oct: pendiente de aplicar)                                                                                                                                                                                                                                      | CERRADO  |
| F9  | El Excel calcula "Costo total" con unidades esperadas; en pedidos con diferencia no es comparable con "Unidades recibidas"                                                                                                                   | `ordersCalculationService.js:131`; decisión de producto diferida a `KNOWN_ISSUES.md` #73                                                                                                                                                                                                                                                                                            | DIFERIDO |
| F10 | Deuda menor: exports muertos, alias `/inventory/orders`, estatus `cancelled` sin flujo, CSS de 1 191 líneas, contraste bajo WCAG AA                                                                                                          | Registrado en `KNOWN_ISSUES.md` #74-#78 y priorizado en `BACKLOG.md`                                                                                                                                                                                                                                                                                                                | DIFERIDO |

**Riesgos aceptados (sin cambio de código):** `search_path = public` y
`coalesce(auth.uid(), p_user_id)` siguen el precedente documentado de `20260917200000` y
`20261012150000` (`PERMISSIONS.md`); la lectura RLS `using (true)` entre sucursales es consistente
con la decisión "authenticated de confianza" y queda registrada en `KNOWN_ISSUES.md` #79. El icono
de candado de `OrdersRouteTabs.jsx:94-99` conserva un `alt` descriptivo (informa el bloqueo), que es
el uso correcto de `alt` no vacío; no se modificó.

### 2. Consistencia tabla vs detalle vs Excel

- La etiqueta de diferencia se centralizó en `getOrderDifferenceLabel()` y se reutiliza en tabla,
  detalle e impresión; los estados usan el mismo mapeo (`ordersStatusClasses.js`).
- El detalle y la impresión comparten `OrderPreviewSections.jsx`, por lo que ya no pueden divergir en
  partidas, totales ni notas de discrepancia.
- El Excel mantiene una diferencia conocida y diferida: valúa el costo sobre lo esperado (F9).

### 3. Filtros de fecha (bordes cubiertos)

`ordersDateRange.test.js` fija: día completo con milisegundos (`00:00:00.000`–`23:59:59.999`), no
mutación de la fecha de referencia, semana que inicia en lunes cuando la referencia es domingo,
semana que cruza de mes, mes que cierra en el último día (incluido febrero bisiesto 2028) y preset
desconocido tratado como "hoy". El cálculo usa la hora local del equipo para coincidir con la fecha
visible en la tabla.

### 4. Migración nueva (`20261024120000_store_orders_integrity.sql`)

- Índice `store_orders_sent_at_idx`.
- Constraints `store_order_items_expected_qty_integral` y `store_order_items_received_qty_integral`
  con `NOT VALID`: validan escrituras nuevas sin fallar por filas históricas fraccionarias; para
  cerrarlas del todo hace falta `VALIDATE CONSTRAINT` tras limpiar datos previos.
- Redefinición de `create_store_order`/`receive_store_order` conservando folio con lock asesor,
  reintentos por colisión, `for update` sobre `branch_inventory`, movimientos de entrada y notas.
- Se reafirman `REVOKE`/`GRANT` (sin `anon` ni `PUBLIC`).
- Estado: **pendiente de aplicar** al remoto; el registro de despliegue lo indica explícitamente.

### 5. Verificación mecánica (salidas reales sobre el árbol auditado)

```text
npm run check:agents
[OK] Verificacion de AGENTS.md completada con exito (0 emojis, 0 !important, 0 console.log/warn, EOF newlines conformes).

ESLint incremental (34 archivos .js/.jsx/.mjs del diff)
sin salida: 0 errores, 0 warnings.

Prettier incremental (archivos .js/.jsx/.mjs/.json/.html/.css del diff)
All matched files use Prettier code style!

npm test (TZ=America/Cancun)
Test Files  179 passed (179)
     Tests  2421 passed (2421)

npm run build:frontend
✓ built in 4.39s
(!) Some chunks are larger than 500 kB after minification.  (advertencia preexistente)
```

### 6. Checklist de `PR_REVIEW.md`

| Sección                         | Resultado                                                                                                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| §0 bloqueantes previos          | F1-F8 cerrados con evidencia y prueba; F9-F10 diferidos con seguimiento                                                                                                                                            |
| §1 funcionalidad y arquitectura | SRP/OCP/ISP/DIP: servicios, hooks y utilidades separados; la UI no importa `supabase`; tabla de 425 → 248 líneas                                                                                                   |
| §2 corrección de datos y lógica | cantidades enteras alineadas con el ledger `integer`; diferencia y estatus unificados; bordes de fecha cubiertos                                                                                                   |
| §3 estado y contexto global     | polling solo consulta conteo; sin doble fetch; guardas de refetch y de red                                                                                                                                         |
| §4 estilos y UI                 | solo CSS Modules, sin `!important`, sin estilos inline nuevos; deuda de contraste y tamaño del CSS registrada                                                                                                      |
| §5 convenciones y logs          | 0 emojis, 0 `console.log`/`console.warn`, `console.error` preservados, EOF newlines conformes                                                                                                                      |
| §6 documentación                | `SCHEMA.md`, `docs/SUPABASE_MIGRATIONS.md`, `KNOWN_ISSUES.md` #72-#79, `BACKLOG.md` y este informe                                                                                                                 |
| §7 a11y y calidad               | roles/`aria-*` conservados, iconos decorativos con `alt=""`, candado informativo con `alt` descriptivo; 37 pruebas nuevas en archivos nuevos más las agregadas a suites existentes, con la suite completa en verde |

### 7. Veredicto final

**APROBADO.** Los cinco comandos mecánicos pasan en verde, los hallazgos F1-F8 quedan cerrados con
evidencia reproducible y pruebas de regresión, y los diferidos F9-F10 están registrados con
severidad y recomendación. Antes de desplegar, aplicar `20261024120000_store_orders_integrity.sql`
con `supabase db push` y verificar `supabase migration list`; los constraints `NOT VALID` solo
protegen filas nuevas hasta que se ejecute `VALIDATE CONSTRAINT`.

### 8. Contra-auditoría y despliegue (24 oct 2026, misma rama)

La migración `20261024120000_store_orders_integrity.sql` **quedó aplicada** al remoto con
`supabase db push` (dry run previo: era la única pendiente). `supabase migration list` muestra
Local = Remote y `supabase inspect db index-stats --linked` lista `public.store_orders_sent_at_idx`
(16 kB). Pre-check de datos históricos sobre `store_order_items` (4 filas): 0 fraccionarios en
`expected_qty` y 0 en `received_qty`. Los constraints siguen `NOT VALID` porque el `VALIDATE
CONSTRAINT` requiere acceso SQL directo, que no estaba disponible en el equipo de auditoría; el
procedimiento exacto queda en `docs/SUPABASE_MIGRATIONS.md`.

| ID  | Hallazgo de la contra-auditoría                                                                                                                                                                                                                | Evidencia y corrección                                                                                                                                                                                         | Estado    |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| C1  | Los campos de cantidad entera anunciaban teclado decimal (`inputMode="decimal"`), invitando una captura que la máscara descarta                                                                                                                | `CreateOrderWorkspace.jsx:179` y `ReceiveOrdersWorkspace.jsx:247` ahora usan `inputMode="numeric"`                                                                                                             | CORREGIDO |
| C2  | La máscara fallaba abierta con negativos: `sanitizeIntegerQuantity("-3")` devolvía `"3"`, inventariando una entrada que nadie capturó                                                                                                          | `ordersQuantityInput.js:14` descarta la captura completa; `ordersQuantityInput.test.js` cubre el negativo pegado, con espacios y con signo menos tipográfico                                                   | CORREGIDO |
| C3  | No existía prueba del intervalo de 30 s ni de que el polling no descargue el historial, que es el núcleo del hallazgo F1                                                                                                                       | `PendingOrdersContext.test.jsx:88` avanza 30 s con fake timers y exige una segunda llamada a `countPendingStoreOrders` y cero a `loadStoreOrders`; quitar el `setInterval` rompe el caso (mutación verificada) | CORREGIDO |
| C4  | `getOrderDifferenceLabel` devolvía "Sin diferencia" para un pedido `accepted_with_difference` sin notas, contradiciendo su badge                                                                                                               | `ordersFormatters.js:113` cae a "Con diferencia" por estatus; caso en `ordersFormatters.test.js:72`                                                                                                            | CORREGIDO |
| C5  | Warning de ESLint `React is defined but never used` en `NavbarInventory.test.jsx`, preexistente en `main`                                                                                                                                      | Import eliminado en commit aparte; el archivo queda sin warnings                                                                                                                                               | CORREGIDO |
| C6  | La documentación de despliegue describía la migración como pendiente y la de pedidos como "no verificada de forma independiente"                                                                                                               | `docs/SUPABASE_MIGRATIONS.md` registra el push real, la verificación del índice, el pre-check y el `VALIDATE CONSTRAINT` pendiente; `docs/TESTING.md` indexa las suites nuevas                                 | CORREGIDO |
| C7  | `difference_qty` es entero por derivación (`v_received - expected_qty` con ambos enteros), pero un pedido heredado `pending` con `expected_qty` fraccionario produciría una diferencia fraccionaria mientras los constraints sigan `NOT VALID` | `20261024120000:286`; cerrado el 25 oct 2026 con `20261025120000_store_orders_integrity_validate.sql`: `convalidated = true` en ambos constraints. Ver `docs/SUPABASE_MIGRATIONS.md`                           | CERRADO   |
| C8  | El folio se calcula con `count(*)` bajo lock asesor (`20261024120000:85-89`); el costo del conteo crece con los pedidos del día, no se midió el plan                                                                                           | Observación de performance; con el volumen actual (6 pedidos) es irrelevante y el índice único de `order_number` acota el reintento                                                                            | OBSERVADO |

**Sobre el truncamiento de `sanitizeIntegerQuantity` (F2).** Se evaluó rechazar en vez de truncar y se
conservó el truncamiento: el campo es controlado y muestra siempre el valor que se guarda en el estado
(`2.9` se ve como `2` en el momento de capturarlo), y tanto `ordersService`
(`validateOrderDraft`/`getNonIntegerReceiptItems`) como la RPC rechazan cualquier fracción que llegue
por otra vía, así que no hay una conversión oculta. Lo que sí se corrigió es el signo: convertir `-3`
en `3` inventaba una entrada que nadie capturó, y ahora la captura se descarta completa (C2).

**Veredicto de la contra-auditoría:** los cuatro commits de auditoría (`901892d`, `99ca89f`,
`0a67352`, `d99bff7`) sostienen lo que declaran: el lock asesor del folio, el
`coalesce(auth.uid(), p_user_id)` y la guarda `_user_can_access_branch` condicionada a
`auth.uid()` están en el SQL y en el contrato; el badge consulta solo el conteo por
`(to_branch_id, status)`; `difference_qty` es entero por derivación. Las correcciones C1-C6 se
aplicaron con pruebas y la suite queda en 179 archivos / 2423 casos. Queda pendiente únicamente el
`VALIDATE CONSTRAINT` de los dos constraints de enteros.

### 9. Cierre de C7 (25 oct 2026)

El `VALIDATE CONSTRAINT` que C7 dejó diferido quedó ejecutado mediante la migración versionada
`20261025120000_store_orders_integrity_validate.sql`, aplicada al remoto con `supabase db push`. El
dry run previo confirmó que era la única migración pendiente y `supabase migration list` muestra
Local = Remote en esa versión. La verificación directa con `supabase db query --linked` devolvió
`convalidated = true` para `store_order_items_expected_qty_integral` y
`store_order_items_received_qty_integral`.

Con ambos constraints validados, el riesgo descrito en C7 (una diferencia fraccionaria derivada de
una fila heredada con `expected_qty` fraccionario) deja de ser posible: PostgreSQL escaneó la tabla
completa y garantiza enteros en todas las filas, no solo en las nuevas. El detalle operativo queda en
`docs/SUPABASE_MIGRATIONS.md` (sección de validación y registro de despliegues).

## Informe de Auditoría — PR #178 `fix/ux-modales-ventas-persistencia` (29 de octubre de 2026)

Alcance: mejora de modales, atajos y persistencia de la venta en el módulo de Ventas. Se auditó en seis
rondas con el agente `pr-auditor`; todas cerraron como **APROBADO CON OBSERVACIONES** y ninguna tuvo
bloqueantes. Los 38 hilos inline quedaron respondidos con el commit que los atiende y resueltos.

### 1. Rondas

| Ronda | Head auditado | Hallazgos                                           | Resolución                                                                             |
| ----- | ------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------- |
| 1     | `25318ac`     | 6 hallazgos                                         | Atendidos con commits atómicos; detalle en los hilos de la review                      |
| 2     | `d9bc555`     | 5 sugerencias                                       | Atendidas con commits atómicos; detalle en los hilos de la review                      |
| 3     | `f39a7e8`     | 6 sugerencias                                       | Atendidas con commits atómicos; detalle en los hilos de la review                      |
| 4     | `b9d4191`     | 6 sugerencias                                       | Atendidas con commits atómicos; detalle en los hilos de la review                      |
| 5     | `b1d135b`     | 3 importantes y 5 sugerencias (cobertura)           | Pruebas de paginación, de Escape con Notas abiertas y accesibilidad del modal de notas |
| 6     | `9b473bb`     | 7 sugerencias (guardas de Escape, DRY, comentarios) | Ver sección 2                                                                          |

### 2. Ronda 6 (delta `b1d135b..9b473bb`)

Verificación sobre el head auditado: `npm test` 231 archivos / 2772 casos en verde, `build:frontend`
correcto, `check:agents` OK, Prettier limpio, ESLint sin errores. La corrección de Escape en
`PartialReturnModal` (retirar el `onKeyDown` del overlay, que detenía el evento nativo antes de llegar a
`window`) se confirmó por mutación y no genera regresiones con aviso interno, `processing`, historial
anidado ni atajos globales.

| #   | Sugerencia                                                    | Resolución                                                                                                        |
| --- | ------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| 1   | `customerHasName` sin prueba                                  | Pruebas del resumen de puntos para cliente con nombre y variantes del cliente genérico                            |
| 2   | DRY parcial de `isNamedCustomer`; hilo con respuesta inexacta | La copia impresa (`useSalesHistory.js`) usa `isNamedCustomer`; respuesta corregida en el hilo                     |
| 3   | Rama `appModal.isOpen` inalcanzable en `PartialReturnModal`   | Rama eliminada: `AppModal` captura Escape en `window` antes; prueba con aviso abierto                             |
| 4   | Guarda `!processing` sin prueba                               | Prueba que falla al reemplazar la guarda                                                                          |
| 5   | Guarda `appModal.isOpen` del historial sin prueba             | Prueba de comportamiento agregada; no protege la guarda (redundante con `AppModal`), que se conserva como defensa |
| 6   | `current.startedAt = null` sin prueba                         | Línea eliminada: dos auditorías confirmaron que no es alcanzable; `src/contexts` sigue en verde                   |
| 7   | Comentario del margen contradice el valor de 52px             | Comentario corregido (footbar de unos 40px más 12px de respiro)                                                   |

### 3. Estado al cierre

`npm test`: 232 archivos / 2783 casos en verde. Pendiente de verificación humana en Electron: el
Historial en 3 + 2, el modal "Asignar cliente" contra el footbar, las listas paginadas, el rediseño de
"Notas del ticket", Escape en notas y en la devolución parcial, y la prueba manual de los cinco minutos
con y sin modal abierto. La validación del saldo de puntos en el servidor sigue abierta como
`KNOWN_ISSUES.md` #80 y se atenderá en un PR aparte.

## Informe de Auditoría — PR #186 `feat/kits-vigencia-por-fechas` (1 de noviembre de 2026)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 2 importantes, 2 sugerencias). Head `18f6af0`,
base `d4e5c08`. Commits auditados: `48e9270`, `0577e67`, `1ca1c82`, `18f6af0`. Ejecución: 284
archivos / 3057 tests verdes; build OK; `check:agents` OK; Prettier OK; ESLint 0 errores (1 warning
preexistente en `useKitProductSearch.js:134`). Mutaciones: 9 ejecutadas, 7 detectadas, 2 sobreviven.

### Correcciones aplicadas

| #   | Hallazgo                                                              | Resolución                                                                              |
| --- | --------------------------------------------------------------------- | --------------------------------------------------------------------------------------- |
| 1   | El formulario de renovación se cierra con rango inválido              | `handleRenewKitValidity` recibe `onSuccess`; el formulario se cierra solo si se guardó  |
| 2   | "Renovar vigencia" fuera del gateo de administrador                   | El botón depende de `canManageKits`; documentado en `PERMISSIONS.md`                    |
| 3   | Mutación sobreviviente en `useIsAdmin.js:35`                          | Prueba con `rerender` que cambia de usuario; la mutación ahora se detecta               |
| 4   | Mutación sobreviviente en `kitBranchCoverageCalculationService.js:22` | Prueba de `groupBranchNamesByProduct` con filas inactivas; la mutación ahora se detecta |

### Estado al cierre

`npm test`: 284 archivos / 3061 casos en verde. Pendiente de verificación humana en Electron
(`npm run dev`) con sesión de administrador y de no administrador.

## Informe de Auditoría — PR #187 `fix/transfers-receive-status` (13 de noviembre de 2026)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 1 importante, 0 sugerencias). Head `b5210eb`,
base `0f7cf9b`. Tercera ronda tras `06b079c`; commits nuevos `1756879` a `b5210eb` (7).
Ejecución: 295 archivos / 3132 tests verdes; build OK; `check:agents` OK; Prettier OK; ESLint 0
errores. Mutaciones: 9 ejecutadas sobre el delta, 9 detectadas.

### Correcciones aplicadas desde la auditoría anterior

| #   | Hallazgo previo                                   | Resolución                                                       |
| --- | ------------------------------------------------- | ---------------------------------------------------------------- |
| 1   | Mutaciones sobrevivientes M7, M9, M11 (y M22)     | Tests nuevos; las cuatro mutaciones se detectan                  |
| 2   | `docs/TESTING.md` sin las suites de Traspasos     | 16 filas nuevas con rutas verificadas                            |
| 3   | Reset de paginación por `useEffect`               | Helper `withPageReset` en los cuatro handlers; R1-R5 se detectan |
| 4   | Descripción sin hook, tests nuevos ni conteo real | Corregido parcialmente                                           |

### Hallazgos abiertos

| #   | Hallazgo                                                               | Severidad  |
| --- | ---------------------------------------------------------------------- | ---------- |
| 1   | Descripción omite el cambio en Pedidos, hashes de commits y `ICONS.md` | Importante |

### Estado al cierre

La descripción del PR se corrigió después de la auditoría, así que el hallazgo abierto 1 queda resuelto.
Pendiente de verificación humana en Electron (`npm run dev`) con historial real de traspasos y de pedidos.

## Informe de Auditoría — PR #198 `fix(inventario): hallazgos de revision en modales de busqueda de productos`, tercera ronda (14 de noviembre de 2026)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 1 importante, 1 sugerencia). Head `7f78b7e`,
base `765b0ca`. Commit nuevo auditado: `7f78b7e`. Ejecución: 308 archivos / 3241 tests verdes; build
OK; `check:agents` OK; Prettier OK; ESLint 0 errores (10 warnings preexistentes o de archivos
ignorados). Mutaciones: 2 ejecutadas, 2 detectadas.

### Correcciones aplicadas desde la auditoría anterior

| #   | Hallazgo                                                                     | Estado                               |
| --- | ---------------------------------------------------------------------------- | ------------------------------------ |
| 7   | Regla de `tracks_inventory` duplicada en `transfersCalculationService.js:75` | Resuelto (`7f78b7e`)                 |
| 8   | Descripción con conteos de tests desactualizados                             | Parcial (warnings: 8 frente a 10)    |
| 4   | Captura por código acepta kits y productos sin inventario                    | Cerrado por decisión del responsable |

### Hallazgos abiertos

| #   | Hallazgo                                                                                     | Severidad  |
| --- | -------------------------------------------------------------------------------------------- | ---------- |
| 9   | El cierre de I4 afirma un rechazo que `getProductByCodigo` y `useCreateOrderForm` no aplican | Importante |
| 10  | La descripción reporta 8 warnings de ESLint; son 10                                          | Sugerencia |

### Estado al cierre

Falta la evidencia del rechazo de kits por código (o su registro en `KNOWN_ISSUES.md`) y la
verificación humana en Electron (`npm run dev`) del plan de pruebas manuales.

**Seguimiento (14 nov 2026):** el hallazgo 10 se corrigió editando la descripción. El hallazgo 9 se
registró en `KNOWN_ISSUES.md` #83 (`06ab3f2`) y se corrige en el PR #201.

## Informe de Auditoría — PR #208 `fix(sucursales): fallar al editar una sucursal si el update no afecta filas` (16 de noviembre de 2026, re-auditoría)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `0bd5f09`,
base `3447a13`. Ejecución: 330 archivos / 3394 tests verdes; build OK; `check:agents` OK; Prettier OK;
ESLint 0 errores. Mutaciones: 4 ejecutadas, 4 detectadas. S1 y S2 de la auditoría anterior resueltas.

### Hallazgos abiertos

| #   | Hallazgo                                                                                                    | Severidad  |
| --- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| S3  | `branchProfileService` importa `BRANCH_NOT_UPDATED_ERROR` desde `SettingsBranches` en vez de la raíz global | Sugerencia |

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`): edición de sucursal por un usuario no
admin con la RLS de `branches` activa.

## Informe de Auditoría — PR #202 `feat(traspasos): mejorar recepción con scroll, paginación, captura numérica y confirmación doble` (15 de noviembre de 2026, primera ronda)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 1 importante, 3 sugerencias). Head `5d378c7`,
base `765b0ca`. 16 commits. Ejecución: 303 archivos / 3245 tests verdes; build OK; `check:agents` OK;
Prettier OK; ESLint 0 errores (2 warnings preexistentes en `useReceiveForm.js`). Mutaciones: 16
ejecutadas, 13 detectadas, 2 equivalentes (M13, M15), 1 sobreviviente (M11).

### Hallazgos abiertos

| #   | Hallazgo                                                                                      | Severidad  |
| --- | --------------------------------------------------------------------------------------------- | ---------- |
| 1   | Con valor por defecto en 0, los productos de páginas no revisadas regresan a origen sin aviso | Importante |
| 2   | El texto "Doble click o Enter para confirmar" contradice el armado en dos pasos               | Sugerencia |
| 3   | `onFocus select()` sin test (M11 sobrevive)                                                   | Sugerencia |
| 4   | Nota obsoleta de commits adelantados en la descripción                                        | Sugerencia |

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`) de los 10 pasos manuales y de la altura
de la lista de pendientes en 1366x768.

## Informe de Auditoría — PR #202 `feat(traspasos): mejorar recepción con scroll, paginación, captura numérica y confirmación doble` (17 de noviembre de 2026, segunda ronda)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 3 sugerencias). Head `60cd27a`,
base `781d407`. Commits nuevos auditados: `e33bf80`, `30963d0`, `107171c`, merge `60cd27a`.
Ejecución: 331 archivos / 3434 tests verdes; build OK; `check:agents` OK; Prettier OK; ESLint 0
errores (2 warnings preexistentes en `useReceiveForm.js`). Mutaciones: 6 ejecutadas, 4 detectadas, 2
sobrevivientes (N1, N2).

### Correcciones aplicadas desde la auditoría anterior

| #   | Hallazgo                                                           | Estado               |
| --- | ------------------------------------------------------------------ | -------------------- |
| 1   | Productos en 0 de páginas no revisadas regresan a origen sin aviso | Resuelto (`107171c`) |
| 2   | Texto "Doble click o Enter" contradice el armado en dos pasos      | Resuelto (`30963d0`) |
| 3   | `onFocus select()` sin test (M11)                                  | Resuelto (`e33bf80`) |
| 4   | Nota obsoleta de commits adelantados en la descripción             | Resuelto             |

### Hallazgos abiertos

| #   | Hallazgo                                                                           | Severidad  |
| --- | ---------------------------------------------------------------------------------- | ---------- |
| 5   | Ocultar el aviso con todo en 0 no tiene test (N1 sobrevive)                        | Sugerencia |
| 6   | La variante en singular del aviso no tiene test (N2 sobrevive)                     | Sugerencia |
| 7   | La descripción reporta 303 archivos / 3254 tests y 19 commits; son 331 / 3434 y 20 | Sugerencia |

### Estado al cierre

Falta la confirmación humana de la prueba manual en Electron (`npm run dev`) que el autor reporta
como hecha, incluido el desborde del aviso en 1366x768.

## Informe de Auditoría — PR #202 `feat(traspasos): mejorar recepción con scroll, paginación, captura numérica y confirmación doble` (18 de noviembre de 2026, tercera ronda)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `30085ee`,
base `781d407`. Commit nuevo auditado: `30085ee` (solo tests). Ejecución: 331 archivos / 3435 tests
verdes; build OK; `check:agents` OK; Prettier OK; ESLint 0 errores (2 warnings preexistentes en
`useReceiveForm.js`). Mutaciones: 2 ejecutadas, 2 detectadas.

### Correcciones aplicadas desde la auditoría anterior

| #   | Hallazgo                                                       | Estado               |
| --- | -------------------------------------------------------------- | -------------------- |
| 5   | Ocultar el aviso con todo en 0 no tiene test (N1 sobrevive)    | Resuelto (`30085ee`) |
| 6   | La variante en singular del aviso no tiene test (N2 sobrevive) | Resuelto (`30085ee`) |

### Hallazgos abiertos

| #   | Hallazgo                                                                  | Severidad  |
| --- | ------------------------------------------------------------------------- | ---------- |
| 7   | La descripción reporta 303 / 3254 tests y 19 commits; son 331 / 3435 y 21 | Sugerencia |

### Estado al cierre

Falta la confirmación humana de la prueba manual en Electron (`npm run dev`), incluido el desborde
del aviso en 1366x768.

## Informe de Auditoría — PR #215 `feat(traspasos): mostrar stock y productos locales en el buscador de origen` (18 de noviembre de 2026)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 1 importante, 2 sugerencias). Head `42e7918`,
base `9d35499`. Ejecución: 331 archivos / 3410 tests verdes; build OK; `check:agents` OK; Prettier OK;
ESLint 0 errores. Mutaciones: 15 ejecutadas, 13 detectadas.

### Hallazgos

| #   | Hallazgo                                                                                    | Severidad  |
| --- | ------------------------------------------------------------------------------------------- | ---------- |
| I1  | `onProductPromoted` en `PageTransfers` sin test: borrarlo deja la suite en verde            | Importante |
| S1  | `selectedProductIds` en `PageTransfers` sin test                                            | Sugerencia |
| S2  | Sin filtro de existencia, la busqueda por texto cuenta agotados y muestra "mas de 0 piezas" | Sugerencia |

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`): F10 en Traspasos, promoción a global y
recarga del catálogo origen en terminal admin y operativa.

## Informe de Auditoría — PR #215 `feat(traspasos): mostrar stock y productos locales en el buscador de origen` (20 de noviembre de 2026, re-auditoría)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 2 sugerencias). Head `363fd84`,
base `4560b1a`. Ejecución: 353 archivos / 3617 tests verdes; build OK; `check:agents` OK; Prettier OK;
ESLint 0 errores. Mutaciones: 6 ejecutadas, 6 detectadas. I1, S1 y S2 de la auditoría anterior corregidos.

### Hallazgos

| #   | Hallazgo                                                                                 | Severidad  |
| --- | ---------------------------------------------------------------------------------------- | ---------- |
| S1  | La selección automática por texto cuenta productos locales con stock como seleccionables | Sugerencia |
| S2  | `useProductLookup` relee `existencia` en línea en lugar de reusar `getProductStock`      | Sugerencia |

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`): F10 en Traspasos, promoción a global y
captura por texto y escáner de productos agotados. `docs/TESTING.md` pendiente de actualizar.

## Informe de Auditoría — PR #215 `feat(traspasos): mostrar stock y productos locales en el buscador de origen` (21 de noviembre de 2026, tercera auditoría)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `de40fd1`,
base `9787944`. Ejecución: 363 archivos / 3676 tests verdes; build OK; `check:agents` OK; Prettier OK;
ESLint 0 errores. Mutaciones: 3 ejecutadas, 2 detectadas. S1 y S2 de la re-auditoría corregidos.

### Hallazgos

| #   | Hallazgo                                                                                       | Severidad  |
| --- | ---------------------------------------------------------------------------------------------- | ---------- |
| S1  | El test del campo `stock` sin `existencia` usa una sola coincidencia y no detecta la regresión | Sugerencia |

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`). `docs/TESTING.md` pendiente de actualizar.

## Informe de Auditoría — PR #215 `feat(traspasos): mostrar stock y productos locales en el buscador de origen` (22 de noviembre de 2026, cuarta auditoría)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `63aa52b`,
base `4ef9d21`. Ejecución: build OK; `check:agents` OK; Prettier OK; ESLint OK; suites del PR 249/249;
suite completa 3763/3764 con 1 fallo intermitente ajeno al PR (`ClientModal`, verde al reejecutar).
Mutaciones: 3 ejecutadas, 3 detectadas. S1 de la tercera auditoría corregido.

### Hallazgos

| #   | Hallazgo                                            | Severidad  |
| --- | --------------------------------------------------- | ---------- |
| S1  | `docs/TESTING.md` sin los casos nuevos de Traspasos | Sugerencia |

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`). `docs/TESTING.md` pendiente de actualizar.

---

## Informe de Auditoría — PR #209 `feat(pedidos): capturar el costo al recibir un pedido y recalcular el CPP` (17 de noviembre de 2026, re-auditoría)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `a8fae24`,
base `781d407`. Ejecución: 333 archivos / 3431 tests verdes; build OK; `check:agents` OK; Prettier OK;
ESLint 0 errores. Mutaciones: 16 ejecutadas en dos rondas, 16 detectadas. I1 (NaN en la RPC), I2
(precarga 0.00) y S1 (mensaje duplicado) de la auditoría anterior resueltos.

### Hallazgos

| #   | Hallazgo                                                                      | Severidad  | Estado                                                                     |
| --- | ----------------------------------------------------------------------------- | ---------- | -------------------------------------------------------------------------- |
| S2  | Un costo mayor a `RECEIPT_COST_MAX` se reporta como "Falta el costo" en la UI | Sugerencia | Corregido en `219d36e6`: `sanitizeCostInput` rechaza la captura sobre tope |

### Estado al cierre

Descripción del PR y `docs/TESTING.md` actualizados con la migración `20261117180000` (`92461115`).
Pendiente de verificación humana en Electron (`npm run dev`) y en base remota del CPP tras la
recepción.

---

## Informe de Auditoría — PR #219 `refactor(ajustes): dividir useInventoryAdjustment por subdominio` (19 de noviembre de 2026, quinta ronda)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 0 sugerencias). Head `f90ae02`,
base `a3961cb`. Ejecución: 346 archivos / 3538 tests verdes; build OK; `check:agents` OK; Prettier OK;
ESLint 0 errores. Mutaciones: 15 en total entre las rondas, todas detectadas. I1, I2 y S1 a S7
resueltos.

### Estado al cierre

Pendiente de verificación humana en Electron (`npm run dev`): reautorización con grant vencido en
Agregar y Ajustes, y avisos con `useAppModal`.

## Informe de Auditoría — PR #202 `feat(traspasos): mejorar recepción con scroll, paginación, captura numérica y confirmación armada` (20 de noviembre de 2026, cuarta ronda)

Veredicto: APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `6173d9f`,
base `4560b1a`. Commits nuevos auditados: `0dd0922`, `a6aa1ea` (solo docs) y merge `6173d9f`, sin
cambios de producción. Ejecución: 353 archivos / 3636 tests verdes; build OK; `check:agents` OK;
Prettier OK; ESLint 0 errores (2 warnings preexistentes). Mutaciones: 2 ejecutadas, 2 detectadas.

### Hallazgos abiertos

| #   | Hallazgo                                                                         | Severidad  |
| --- | -------------------------------------------------------------------------------- | ---------- |
| 7   | La descripción reporta 21 commits / 3435 tests y 10 archivos; son 24 / 3636 y 11 | Sugerencia |

### Estado al cierre

Falta la confirmación humana de la prueba manual en Electron (`npm run dev`), incluido el desborde
del aviso en 1366x768.
---

## Informe de Auditoría — PR #233 `chore: quitar symlink node_modules del indice` (20 de noviembre de 2026, segunda ronda)

Veredicto: APROBADO (0 bloqueantes, 0 importantes, 0 sugerencias). Head `5162b7e`, base `189633a`.
Quita del indice el symlink `node_modules` (modo 120000) y cambia `node_modules/` por `node_modules`
en `.gitignore` para ignorar tambien symlinks. Ejecución: 363 archivos / 3657 tests verdes; build OK;
`check:agents` OK; `git check-ignore` -> `.gitignore:2`; CI verde. S1 de la primera ronda
(documentar `npm ci` tras el merge) resuelta en la descripción del PR.

---

## Informe de Auditoría — PR #202 `feat(traspasos): mejorar recepción con scroll, paginación, captura numérica y confirmación armada` (21 de noviembre de 2026, sexta ronda)

**Veredicto:** APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 1 sugerencia). Head `2f37d8d`, base `9787944`.

- Bloqueante de la quinta ronda resuelto: el efecto de reinicio de `useReceiveForm.js` vuelve a depender solo de `selectedReceiptOrderId`, con `eslint-disable-line` justificado.
- Tests de regresión nuevos (recarga con objetos nuevos y cambio de folio), verificados por mutación: M1 (reintroducir `selectedReceiptOrder` en deps) y M2 (deps vacías) quedan detectadas.
- Ejecución: 363 archivos / 3694 tests en verde, build OK, `check:agents` OK, Prettier y ESLint limpios, CI en verde.
- Sugerencia: actualizar `docs/TESTING.md` (conteo de 3657 a 3694 y fila de `useReceiveForm`).
- Pendiente humano: prueba en Electron con recarga realtime durante la captura y aviso en 1366x768.

---

## Informe de Auditoría — PR #202 `feat(traspasos): mejorar recepción con scroll, paginación, captura numérica y confirmación armada` (22 de noviembre de 2026, séptima ronda)

**Veredicto:** APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 0 sugerencias). Head `899f1cc`, base `4ef9d21`.

- Delta desde `2f37d8d`: solo documentación (`docs/TESTING.md` actualizado a 382 / 3782 y fila de `useReceiveForm`; informe de la sexta ronda) y merge de `main`. Sugerencia de la sexta ronda resuelta.
- Ejecución: 382 archivos / 3782 tests en verde, build OK, `check:agents` OK, Prettier y ESLint limpios, CI en verde.
- Mutaciones M1 a M8 (select al enfocar, guard en cero del hook, deps del reinicio, temporizador, singular, Enter al botón, key del Fragment, desarme por blur) detectadas.
- Observación: la descripción del PR conserva el conteo 363 / 3694 en "Verificación local".
- Pendiente humano: prueba en Electron con recarga realtime durante la captura y aviso en 1366x768.

---

## Informe de Auditoría — PR #253 `fix(db): revocar a anon el acceso a public salvo lo del login` (28 de noviembre de 2026)

**Veredicto:** APROBADO CON OBSERVACIONES (0 bloqueantes, 0 importantes, 2 sugerencias). Head `2d1ff7d`, base `836a78e`.

- Revoca a `anon` todo el acceso a `public` y deja solo lo que el login necesita: `get_email_by_username`, `users(id, username)`, `branches`, `user_sessions` por columnas (incluida `branch_id`) y las RPCs de dispositivo. Contrastado contra `Login.jsx` y `deviceBranchService.js`; el `insert` en `user_sessions` ocurre ya como `authenticated`.
- Ejecución: tests, build, `check:agents`, Prettier y ESLint en verde; CI en verde.
- Mutaciones: 5 de 6 detectadas por el contrato SQL; sobrevive `grant all on table public.customers to public`.
- Sugerencia 1: endurecer `grantsToAnon` para que detecte grants a `PUBLIC`, que `anon` hereda.
- Sugerencia 2: referenciar en la migración el pendiente de `register_pos_device`, que sigue ejecutable sin sesión (no es regresión).
- Pendiente humano: aplicar la migración y probar login normal, login con sesión abierta de otro usuario, recuperación de la sesión propia y activación de un dispositivo nuevo; confirmar que `revoke execute ... from public` no quita acceso a `authenticated`.

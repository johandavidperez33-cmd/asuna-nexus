# ADR 0003 — SQLite WAL (node:sqlite) y arriendos de sesión

**Estado:** aceptada para un servidor; revisar al pasar a varios.

**Decisión:** una base `nexus.db` (WAL, `synchronous=NORMAL`) para datos del bot y un archivo SQLite por sesión para
credenciales (`useSqliteAuthState` de Baileys: escrituras atómicas, borrado limpio por sesión). Sin Redis ni
PostgreSQL por ahora: no hay medición que los justifique en un solo VPS.

`node:sqlite` en vez de `better-sqlite3`: no necesita compilar nada; Baileys lo soporta oficialmente.
Es "experimental" en Node 22 (aviso silenciado); la API usada es mínima y está cubierta por pruebas.

**Arriendos:** `INSERT … ON CONFLICT DO UPDATE … WHERE nodo = mismo OR vencido` en una sola sentencia: atómico.
Probado con dos instancias sobre la misma base (`test/tejido.test.ts`). Para varios VPS: misma tabla en PostgreSQL.

# ADR 0001 — Monolito modular en TypeScript, ejecutado directo con Node 22

**Estado:** aceptada (20 dic 2026)

**Contexto:** se pide ahorrar RAM al máximo y que cada dependencia se justifique.

**Decisión:** un solo proceso con módulos. TypeScript estricto, pero sin paso de compilación: Node 22.18+ ejecuta
`.ts` quitando los tipos. `tsc` solo revisa (`npm run check`). Dependencias de ejecución: solo `baileys` y `pino`
(pino ya lo exige Baileys). HTTP con `node:http`, pruebas con `node:test`, SQLite con `node:sqlite`.

**Consecuencias:** menos memoria y menos superficie de ataque. Solo se puede usar sintaxis "borrable"
(`erasableSyntaxOnly`: nada de `enum`). TypeScript fijado en 5.9.3 (la 7.x salió hace días; se prioriza estabilidad).

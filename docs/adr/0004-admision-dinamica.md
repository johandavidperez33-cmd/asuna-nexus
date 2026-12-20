# ADR 0004 — Admisión de sub-bots por capacidad medida, sin número máximo

**Estado:** aceptada

**Decisión:** no existe una constante "máximo de sub-bots". `TejidoSesiones.admision()` rechaza nuevos sub-bots
solo si: la presión de memoria es crítica (RSS ≥ 95 % del presupuesto o RAM libre del sistema bajo la reserva),
o es alta mientras aún hay sesiones esperando arrancar, o el servidor se está apagando.
Los arranques pasan por una cubeta de fichas (`NEXUS_ARRANQUES_POR_SEGUNDO`) para no reconectar miles a la vez.

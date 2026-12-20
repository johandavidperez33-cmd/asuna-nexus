# ADR 0002 — Baileys 7.2.4 en vez de la API oficial de WhatsApp

**Estado:** aceptada

**Contexto:** el bot necesita sub-bots vinculados a números personales con código de 8 dígitos, y comandos en grupos.

**Decisión:** Baileys 7.2.4 (última estable al 20 dic 2026, paquete `baileys`). La API oficial (Cloud API) exige
números de empresa registrados, no funciona en grupos como un usuario y no permite vincular números de terceros.

**Riesgos documentados:** integración no oficial; WhatsApp puede cerrar sesiones o restringir números.
El motor respeta esas decisiones: códigos 401 (sesión cerrada), 403 (restricción) y 440 (reemplazada) **no** se
reintentan. No se falsifican dispositivos ni se eluden controles.

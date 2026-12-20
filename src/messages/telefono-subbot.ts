type Clave = {
    participant?: string | null;
    participantAlt?: string | null;
    remoteJid?: string | null;
    remoteJidAlt?: string | null;
};

// El identificador LID también es numérico. Solo un JID telefónico sirve para vincular.
export function telefonoSubbot(key: Clave): string {
    const grupo = key.remoteJid?.endsWith('@g.us');
    const origen = grupo ? key.participant : key.remoteJid;
    const alterno = grupo ? key.participantAlt : key.remoteJidAlt;
    const jid = origen?.endsWith('@lid') ? alterno : origen;
    return /^([1-9]\d{7,14})(?::\d+)?@s\.whatsapp\.net$/.exec(jid ?? '')?.[1] ?? '';
}

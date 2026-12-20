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

export type FuenteTelefono = {
    signalRepository?: { lidMapping?: { getPNForLID?(lid: string): Promise<string | null | undefined> } };
    groupMetadata?(jid: string): Promise<{ participants: { id: string; lid?: string; phoneNumber?: string }[] }>;
};

function lidBase(jid?: string | null): string {
    return jid?.match(/^(\d+)(?::\d+)?@lid$/)?.[1] ?? '';
}

// Usar solo asociaciones del mismo remitente disponibles en esta sesión.
export async function resolverTelefonoSubbot(key: Clave, sock: FuenteTelefono): Promise<string> {
    const directo = telefonoSubbot(key);
    if (directo) return directo;
    const grupo = key.remoteJid?.endsWith('@g.us') ? key.remoteJid : '';
    const lid = lidBase(grupo ? key.participant : key.remoteJid);
    if (!lid) return '';
    try {
        const pn = await sock.signalRepository?.lidMapping?.getPNForLID?.(lid + '@lid');
        if (pn) {
            const numero = telefonoSubbot({ remoteJid: pn });
            if (numero) return numero;
        }
    } catch { /* El almacén local puede no estar disponible. */ }
    if (!grupo || !sock.groupMetadata) return '';
    try {
        const { participants } = await sock.groupMetadata(grupo);
        const miembro = participants.find(p => lidBase(p.id) === lid || lidBase(p.lid) === lid);
        if (miembro) return telefonoSubbot({ remoteJid: miembro.phoneNumber ?? miembro.id });
    } catch { /* Sin datos verificables, no generar un código. */ }
    return '';
}

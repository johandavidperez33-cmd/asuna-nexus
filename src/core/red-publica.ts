// Los enlaces que escriben los usuarios (#web, #dl…) no pueden apuntar a este servidor ni a su red interna:
// ahí viven el panel, la configuración de Caddy y otros programas que confían en quien llega desde adentro.
import dns from 'node:dns/promises';
import net from 'node:net';

const PRIVADAS = new net.BlockList();
for (const [red, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
    ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4]] as const) PRIVADAS.addSubnet(red, bits, 'ipv4');
for (const [red, bits] of [['::', 127], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8], ['64:ff9b::', 96]] as const) PRIVADAS.addSubnet(red, bits, 'ipv6');

export function ipInterna(ip: string): boolean {
    const v = net.isIP(ip);
    return v === 0 || PRIVADAS.check(ip, v === 6 ? 'ipv6' : 'ipv4');
}

/** Falla si la dirección no es http(s) o lleva a una red interna. Si el nombre no existe, el error lo da la descarga. */
export async function exigirPublica(url: string): Promise<void> {
    const no = () => Object.assign(new Error('Dirección no permitida'), { codigo: 'formato' });
    let u: URL;
    try { u = new URL(url); } catch { throw no(); }
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw no();
    const nombre = u.hostname.replace(/^\[|\]$/g, '');
    if (net.isIP(nombre)) { if (ipInterna(nombre)) throw no(); return; }
    const ips = await dns.lookup(nombre, { all: true }).catch(() => []);
    if (ips.some((d) => ipInterna(d.address))) throw no();
}

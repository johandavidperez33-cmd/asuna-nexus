// Ficha completa de un Pokémon (tipos, medidas, estadísticas, habilidades y descripción en español).
// Sale de los datos abiertos de PokeAPI (copia en GitHub). Se guarda en memoria (máx. 151): se pide una vez.

import { traer } from './comun.ts';

export interface InfoPoke {
    tipos: string[];
    alturaM: number;
    pesoKg: number;
    stats: { hp: number; atk: number; def: number; spa: number; spd: number; vel: number };
    habilidades: string[];
    especie: string;
    descripcion: string;
}

const BASE = 'https://raw.githubusercontent.com/PokeAPI/api-data/master/data/api/v2';
const cache = new Map<number, InfoPoke>();

const TIPOS: Record<string, string> = {
    normal: '⚪ Normal', fire: '🔥 Fuego', water: '💧 Agua', electric: '⚡ Eléctrico', grass: '🌿 Planta', ice: '❄️ Hielo',
    fighting: '🥊 Lucha', poison: '☠️ Veneno', ground: '🌍 Tierra', flying: '🕊️ Volador', psychic: '🔮 Psíquico', bug: '🐛 Bicho',
    rock: '🪨 Roca', ghost: '👻 Fantasma', dragon: '🐉 Dragón', dark: '🌑 Siniestro', steel: '⚙️ Acero', fairy: '🧚 Hada',
};

export const animado = (id: number, shiny = false) =>
    `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/showdown/${shiny ? 'shiny/' : ''}${id}.gif`;

export async function infoPoke(id: number, senal: AbortSignal): Promise<InfoPoke | null> {
    const c = cache.get(id);
    if (c) return c;
    try {
        const [p, e] = await Promise.all([
            traer(`${BASE}/pokemon/${id}/index.json`, senal, 3 * 1024 * 1024).then((b) => JSON.parse(b.toString('utf8'))),
            traer(`${BASE}/pokemon-species/${id}/index.json`, senal, 3 * 1024 * 1024).then((b) => JSON.parse(b.toString('utf8'))),
        ]) as [any, any];
        const st = Object.fromEntries((p.stats as any[]).map((s) => [s.stat.name, s.base_stat as number]));
        const desc = (e.flavor_text_entries as any[]).find((f) => f.language.name === 'es')?.flavor_text ?? '';
        const info: InfoPoke = {
            tipos: (p.types as any[]).map((t) => TIPOS[t.type.name] ?? t.type.name),
            alturaM: p.height / 10,
            pesoKg: p.weight / 10,
            stats: { hp: st.hp ?? 0, atk: st.attack ?? 0, def: st.defense ?? 0, spa: st['special-attack'] ?? 0, spd: st['special-defense'] ?? 0, vel: st.speed ?? 0 },
            habilidades: (p.abilities as any[]).map((a) => String(a.ability.name).replace(/-/g, ' ')).slice(0, 3),
            especie: (e.genera as any[]).find((g) => g.language.name === 'es')?.genus ?? '',
            descripcion: String(desc).replace(/[\n\f\r]+/g, ' ').replace(/POKéMON/g, 'Pokémon').trim(),
        };
        if (cache.size >= 151) cache.delete(cache.keys().next().value!);
        cache.set(id, info);
        return info;
    } catch {
        return null;
    }
}

const barra = (v: number) => '▰'.repeat(Math.max(1, Math.round(v / 26))).padEnd(10, '▱');

/** Texto de la ficha (sin el encabezado de captura). */
export function verInfo(i: InfoPoke): string {
    const s = i.stats;
    return [
        `🏷️ ${i.tipos.join(' / ')}${i.especie ? ` · _${i.especie}_` : ''}`,
        `📏 ${i.alturaM} m · ⚖️ ${i.pesoKg} kg`,
        `✨ Habilidades: ${i.habilidades.join(', ')}`,
        '',
        `❤️ PS     ${barra(s.hp)} ${s.hp}`,
        `⚔️ Ataque ${barra(s.atk)} ${s.atk}`,
        `🛡️ Defensa ${barra(s.def)} ${s.def}`,
        `🔮 At.Esp ${barra(s.spa)} ${s.spa}`,
        `💠 Def.Esp ${barra(s.spd)} ${s.spd}`,
        `💨 Veloc. ${barra(s.vel)} ${s.vel}`,
        ...(i.descripcion ? ['', `📖 _${i.descripcion}_`] : []),
    ].join('\n');
}

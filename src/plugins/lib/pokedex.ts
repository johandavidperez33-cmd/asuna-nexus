// Datos de la 1ª generación (151). Imagen oficial desde el repositorio público de sprites de PokeAPI en GitHub.

export const NOMBRES = ['', 'Bulbasaur', 'Ivysaur', 'Venusaur', 'Charmander', 'Charmeleon', 'Charizard', 'Squirtle', 'Wartortle', 'Blastoise', 'Caterpie', 'Metapod', 'Butterfree', 'Weedle', 'Kakuna', 'Beedrill', 'Pidgey', 'Pidgeotto', 'Pidgeot', 'Rattata', 'Raticate', 'Spearow', 'Fearow', 'Ekans', 'Arbok', 'Pikachu', 'Raichu', 'Sandshrew', 'Sandslash', 'Nidoran♀', 'Nidorina', 'Nidoqueen', 'Nidoran♂', 'Nidorino', 'Nidoking', 'Clefairy', 'Clefable', 'Vulpix', 'Ninetales', 'Jigglypuff', 'Wigglytuff', 'Zubat', 'Golbat', 'Oddish', 'Gloom', 'Vileplume', 'Paras', 'Parasect', 'Venonat', 'Venomoth', 'Diglett', 'Dugtrio', 'Meowth', 'Persian', 'Psyduck', 'Golduck', 'Mankey', 'Primeape', 'Growlithe', 'Arcanine', 'Poliwag', 'Poliwhirl', 'Poliwrath', 'Abra', 'Kadabra', 'Alakazam', 'Machop', 'Machoke', 'Machamp', 'Bellsprout', 'Weepinbell', 'Victreebel', 'Tentacool', 'Tentacruel', 'Geodude', 'Graveler', 'Golem', 'Ponyta', 'Rapidash', 'Slowpoke', 'Slowbro', 'Magnemite', 'Magneton', "Farfetch'd", 'Doduo', 'Dodrio', 'Seel', 'Dewgong', 'Grimer', 'Muk', 'Shellder', 'Cloyster', 'Gastly', 'Haunter', 'Gengar', 'Onix', 'Drowzee', 'Hypno', 'Krabby', 'Kingler', 'Voltorb', 'Electrode', 'Exeggcute', 'Exeggutor', 'Cubone', 'Marowak', 'Hitmonlee', 'Hitmonchan', 'Lickitung', 'Koffing', 'Weezing', 'Rhyhorn', 'Rhydon', 'Chansey', 'Tangela', 'Kangaskhan', 'Horsea', 'Seadra', 'Goldeen', 'Seaking', 'Staryu', 'Starmie', 'Mr. Mime', 'Scyther', 'Jynx', 'Electabuzz', 'Magmar', 'Pinsir', 'Tauros', 'Magikarp', 'Gyarados', 'Lapras', 'Ditto', 'Eevee', 'Vaporeon', 'Jolteon', 'Flareon', 'Porygon', 'Omanyte', 'Omastar', 'Kabuto', 'Kabutops', 'Aerodactyl', 'Snorlax', 'Articuno', 'Zapdos', 'Moltres', 'Dratini', 'Dragonair', 'Dragonite', 'Mewtwo', 'Mew'];

/** número → [evoluciona a, nivel]. */
export const EVOLUCION: Record<number, [number, number]> = {
    1: [2, 16], 2: [3, 32], 4: [5, 16], 5: [6, 36], 7: [8, 16], 8: [9, 36], 10: [11, 7], 11: [12, 10], 13: [14, 7], 14: [15, 10], 16: [17, 18], 17: [18, 36],
    19: [20, 20], 21: [22, 20], 23: [24, 22], 25: [26, 30], 27: [28, 22], 29: [30, 16], 30: [31, 36], 32: [33, 16], 33: [34, 36], 35: [36, 30], 37: [38, 30],
    39: [40, 30], 41: [42, 22], 43: [44, 21], 44: [45, 36], 46: [47, 24], 48: [49, 31], 50: [51, 26], 52: [53, 28], 54: [55, 33], 56: [57, 28], 58: [59, 30],
    60: [61, 25], 61: [62, 36], 63: [64, 16], 64: [65, 36], 66: [67, 28], 67: [68, 36], 69: [70, 21], 70: [71, 36], 72: [73, 30], 74: [75, 25], 75: [76, 36],
    77: [78, 40], 79: [80, 37], 81: [82, 30], 84: [85, 31], 86: [87, 34], 88: [89, 38], 90: [91, 30], 92: [93, 25], 93: [94, 36], 96: [97, 26], 98: [99, 28],
    100: [101, 30], 102: [103, 30], 104: [105, 28], 109: [110, 35], 111: [112, 42], 116: [117, 32], 118: [119, 33], 120: [121, 30], 129: [130, 20],
    133: [134, 30], 138: [139, 40], 140: [141, 40], 147: [148, 30], 148: [149, 55],
};

const LEGENDARIOS = new Set([144, 145, 146, 150, 151]);
const PREVIO = new Map<number, number>(Object.entries(EVOLUCION).map(([a, [b]]) => [b, Number(a)]));

/** Etapa evolutiva (1, 2 o 3) y poder base (CP por nivel). */
export function etapa(n: number): number {
    let e = 1, x = n;
    while (PREVIO.has(x)) { x = PREVIO.get(x)!; e++; }
    return e;
}

export function poderBase(n: number): number {
    if (LEGENDARIOS.has(n)) return 22;
    if ([130, 131, 143, 149, 142].includes(n)) return 16;
    return [0, 8, 11, 14][etapa(n)]!;
}

export const esLegendario = (n: number) => LEGENDARIOS.has(n);
export const imagen = (n: number, shiny = false) => `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${shiny ? 'shiny/' : ''}${n}.png`;

let POOL: number[] | undefined;

/** Probabilidad de aparición: comunes > evoluciones > legendarios (muy raros). */
export function pokemonAlAzar(): number {
    const r = Math.random();
    if (r < 0.01) return [144, 145, 146, 150, 151][Math.floor(Math.random() * 5)]!;
    const pool = POOL ??= [];
    if (!pool.length) for (let i = 1; i <= 151; i++) if (!LEGENDARIOS.has(i)) for (let k = 0; k < [0, 6, 2, 1][etapa(i)]!; k++) pool.push(i);
    return pool[Math.floor(Math.random() * pool.length)]!;
}

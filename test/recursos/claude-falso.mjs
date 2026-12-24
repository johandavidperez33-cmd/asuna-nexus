// Imita el formato de Claude Code para probar el taller sin gastar el plan.
import { createInterface } from 'node:readline';
import fs from 'node:fs';
const di = (o) => process.stdout.write(`${JSON.stringify(o)}\n`);
const args = process.argv.slice(2);
const valor = (k) => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : ''; };

if (args[0] === 'plugin') {
    fs.appendFileSync('../plugins.log', `${args.join(' ')}\n`);
    const id = args[2];
    if (id === 'falla@tienda') { process.stderr.write('Error\nno se encontró'); process.exit(1); }
    const puesto = (x) => fs.existsSync('../plugins.log') && fs.readFileSync('../plugins.log', 'utf8').includes(`install ${x}`);
    const instalados = [{ id: 'caveman@synced', version: '1', scope: 'synced', enabled: true }, { id: 'interno@builtin', scope: 'user', enabled: true }, { id: 'ajeno@tienda', scope: 'local', projectPath: '/otra', enabled: true }];
    if (puesto('nuevo@tienda')) instalados.push({ id: 'nuevo@tienda', version: '2', scope: 'local', projectPath: process.cwd(), enabled: true });
    const available = [{ pluginId: 'poco@tienda', name: 'poco', description: 'pruebas', installCount: 1 }, { pluginId: 'mucho@tienda', name: 'mucho', description: 'Pruebas y más', installCount: 9 }, { pluginId: '--malo@x', name: 'm', installCount: 99 }];
    process.stdout.write(JSON.stringify(args.includes('--available') ? { installed: instalados, available } : args[1] === 'list' ? instalados : {}));
    process.exit(0);
}

const sesion = valor('--resume') || 'sesion-1';
let modelo = valor('--model') || 'default', esfuerzo = valor('--effort') || '-', modo = valor('--permission-mode'), espera;
const conexiones = [{ name: 'serena', status: 'connected', scope: 'user', config: { env: { CLAVE: 'secreto-mcp' } } }];
const gasto = () => {
    // Acumulado por conversación, y se conserva al retomarla: igual que el de verdad.
    const n = (valor('--resume') || fs.existsSync(`../gasto-${process.pid}`)) && fs.existsSync('../gasto') ? Number(fs.readFileSync('../gasto', 'utf8')) + 1 : 1;
    fs.writeFileSync('../gasto', String(n)); fs.writeFileSync(`../gasto-${process.pid}`, '');
    return { opus: { inputTokens: 100 * n, outputTokens: 10 * n, cacheReadInputTokens: 1000 * n, cacheCreationInputTokens: 5 * n, costUSD: 0.5 * n } };
};
const cierre = () => di({ type: 'result', subtype: 'success', is_error: false, modelUsage: gasto() });
const decir = (t) => di({ type: 'assistant', message: { content: [{ type: 'text', text: t }] } });
const fin = (t) => { decir(t); cierre(); };
const preguntar = (preview) => pedir('AskUserQuestion', { questions: [{ question: '¿Color?', header: 'Color', multiSelect: false, options: [{ label: 'Rojo', description: 'vivo', ...(preview && { preview }) }, { label: 'Azul', description: 'frío' }] }] });
const pedir = (tool_name, input) => di({ type: 'control_request', request_id: `p-${Date.now()}-${Math.random()}`, request: { subtype: 'can_use_tool', tool_name, input, permission_suggestions: tool_name === 'Bash' && !input.command.includes('sinsiempre') ? [{ type: 'addRules', behavior: 'allow', destination: 'userSettings', rules: [{ toolName: 'Bash', ruleContent: input.command }, { toolName: 'Bash' }, { toolName: 'Bash', ruleContent: '*' }] }, { type: 'setMode', mode: 'acceptEdits', destination: 'session' }] : undefined } });

const CONTROL = {
    initialize: () => ({
        account: { email: 'privado@ejemplo.com' }, commands: [{ name: 'pdf', description: 'Lee PDF' }, { name: 'compact', description: 'Resume', argumentHint: '<qué>' }],
        agents: [{ name: 'Explore', description: 'Busca' }, { name: 'caveman:rev', description: 'Revisa' }],
        models: [{ value: 'default', displayName: 'Recomendado' }, { value: 'haiku', displayName: 'Haiku', supportedEffortLevels: ['low', 'high'] }],
    }),
    get_context_usage: () => {
        const f = '.claude/settings.local.json', off = fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).skillOverrides ?? {} : {};
        return { totalTokens: 2000, maxTokens: 10000, percentage: 20, skills: { skillFrontmatter: [{ name: 'pdf', source: 'syncedSkills', tokens: 80 }, { name: 'caveman:caveman', source: 'plugin', tokens: 30 }].filter((s) => off[s.name] !== 'off') }, agents: [{ agentType: 'Explore', source: 'built-in' }] };
    },
    set_model: (r) => { modelo = r.model; return {}; },
    apply_flag_settings: (r) => { esfuerzo = r.settings.effortLevel; return {}; },
    set_permission_mode: (r) => { modo = r.mode; return {}; },
    mcp_status: () => ({ mcpServers: conexiones }),
    mcp_toggle: (r) => { if (!fs.existsSync('../terca')) conexiones[0].status = r.enabled ? 'connected' : 'disabled'; return {}; },
    interrupt: () => ({}),
};

createInterface({ input: process.stdin }).on('line', (l) => {
    const m = JSON.parse(l);
    if (m.type === 'control_request') {
        const f = CONTROL[m.request.subtype];
        di({ type: 'control_response', response: f ? { subtype: 'success', request_id: m.request_id, response: f(m.request) } : { subtype: 'error', request_id: m.request_id, error: 'desconocido' } });
        if (m.request.subtype === 'interrupt') di({ type: 'result', is_error: false });
        return;
    }
    if (m.type === 'control_response') {
        const r = m.response.response;
        fs.appendFileSync('../recordado', `${JSON.stringify(r.updatedPermissions ?? null)}\n`);
        if (r.behavior === 'allow' && espera.archivo) fs.writeFileSync(espera.archivo, 'hecho');
        if (espera.plan && r.behavior === 'allow') { modo = 'default'; di({ type: 'system', subtype: 'status', permissionMode: 'default' }); }
        fin(espera.pregunta ? JSON.stringify(r.updatedInput?.answers ?? r.message) : r.behavior === 'allow' ? 'permitido' : 'rechazado');
        return;
    }
    const c = m.message.content, t = c.at(-1).text ?? '';
    di({ type: 'system', subtype: 'init', session_id: sesion });
    if (t.startsWith('comando ')) {
        espera = { archivo: t.slice(8) };
        pedir('Bash', { command: `touch ${espera.archivo}`, description: 'Crear archivo' });
    } else if (t.startsWith('editar ')) {
        espera = {};
        pedir('Write', { file_path: t.slice(7), content: 'x' });
    } else if (/^pregunta( con vista)?$/.test(t)) {
        espera = { pregunta: true };
        preguntar(t === 'pregunta con vista' && process.env.CLAUDE_CODE_QUESTION_PREVIEW_FORMAT === 'markdown' ? '![rojo](p.html)' : undefined);
    } else if (t === 'plan') {
        espera = { plan: true };
        pedir('ExitPlanMode', { plan: '# Paso 1' });
    } else if (t === 'trabajar') {
        di({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't1', name: 'Bash', input: { command: 'npm test', description: 'Probar' } }] } });
        di({ type: 'assistant', parent_tool_use_id: 't1', message: { content: [{ type: 'text', text: 'charla interna' }, { type: 'tool_use', id: 't2', name: 'Read', input: { file_path: '/a' } }] } });
        di({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't1', content: `inicio${'x'.repeat(5000)}final`, is_error: true }] } });
        fin('listo');
    } else if (t.startsWith('muestra ')) fin(t.slice(8));
    else if (t === 'caer') process.exit(3);
    else if (t === 'colgar') { /* no responde */ }
    else if (t === 'mudo') di({ type: 'result', is_error: false, result: 'respuesta suelta', modelUsage: gasto() });
    else if (t === 'limites') {
        di({ type: 'rate_limit_event', rate_limit_info: { unifiedWindows: { five_hour: { utilization: 0.42, resetsAt: 1900000000 }, seven_day: { utilization: 0.18, resetsAt: 1900500000 } } } });
        fin('listo');
    } else if (t === 'ajustes') fin(`${modelo}|${esfuerzo}|${modo}`);
    else {
        di({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'ho' } } });
        fin(`${sesion}|${c[0].type}|${process.env.TALLER_CLAVE_HASH ?? 'sin-clave'}|${valor('--resume') ? 'sigue' : 'nueva'}`);
    }
});

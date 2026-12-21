#!/usr/bin/env bash
# Parche para el piloto 0.17. No sustituye cuentas.ts, datos ni configuración.
set -euo pipefail
cd /opt/asuna-nexus
exec 9>/run/asuna-piloto.lock
flock -n 9
base=86c267b3e65812b9023fa1790536081740f8268f
rev=3602244b17eb56449eee5825d7366e3e70e28f1b
[[ $(git rev-parse HEAD) == "$base" ]] || { echo "El VPS usa otra versión. Sin cambios."; exit 1; }
if systemctl is-active --quiet asuna-actualizar.timer || systemctl is-active --quiet asuna-actualizar.service; then
    echo 'El actualizador automático está activo. Sin cambios.'
    exit 1
fi
systemctl is-active --quiet asuna-nexus
# Resumen sin teléfonos, identificadores, claves ni códigos de usuario.
if [[ -f /var/lib/asuna-nexus/nexus.db ]]; then
    node --disable-warning=ExperimentalWarning <<'JS' || echo 'Sin diagnóstico local.'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync('/var/lib/asuna-nexus/nexus.db', {readOnly:true});
const filas = db.prepare(`SELECT s.estado, json_extract(d.valor,'$.fase') AS fase,
    coalesce(json_extract(d.valor,'$.entrega.veces'),0) AS intentos,
    coalesce(json_extract(d.valor,'$.entrega.lista'),0) AS enviado
    FROM sesiones s LEFT JOIN datos d ON d.ambito='cliente' AND d.clave=s.id
    WHERE s.tipo='subbot' ORDER BY s.creada DESC LIMIT 5`).all();
console.log('Últimas 5 sesiones. Enviado indica envío registrado, no recepción.');
for (const f of filas) console.log(f.estado, f.fase || 'sin ficha', 'intentos', f.intentos, 'enviado', f.enviado);
db.close();
JS
fi
api=src/cliente/api.ts
if grep -q 'iniciarEntregas' "$api"; then echo 'Parche ya instalado.'; exit 0; fi
git cat-file -e "$rev^{commit}" 2>/dev/null || git fetch --no-tags https://github.com/johandavidperez33-cmd/asuna-nexus.git "$rev"
archivos=(src/messages/telefono-subbot.ts src/plugins/builtin/subbot.ts src/sessions/baileys.ts)
for f in "${archivos[@]}"; do
    git diff --quiet "$base" -- "$f" || { echo "Cambio local en $f. Sin cambios."; exit 1; }
done
test ! -e src/cliente/entrega.ts
b=$(mktemp -d /root/asuna-code.XXXXXXXX)
echo "Respaldo privado $b"
cp --parents -a "$api" "${archivos[@]}" "$b/"
mkdir "$b/nuevo"
for f in "${archivos[@]}" src/cliente/entrega.ts; do
    mkdir -p "$b/nuevo/$(dirname "$f")"
    git show "$rev:$f" > "$b/nuevo/$f"
done
python3 - "$api" "$b/nuevo/$api" <<'PY'
import sys,pathlib
s=pathlib.Path(sys.argv[1]).read_text()
def cambiar(a,b):
    global s
    if s.count(a)!=1: raise SystemExit('API distinta de la prevista. Sin cambios.')
    s=s.replace(a,b)
cambiar('    const reloj=setInterval(async()=>{',"""    const cancelarEntrega = process.env.ASUNA_PRUEBA_ID ? () => {} : iniciarEntregas(n, auth, apk, privado);
    const reloj=setInterval(async()=>{
        if (!process.env.ASUNA_PRUEBA_ID) return;""")
cambiar("await conectado(n,'principal').sendMessage(numero+'@s.whatsapp.net',body);",
        "if (!await conectado(n,'principal').sendMessage(numero+'@s.whatsapp.net',body)) throw Error('Envío sin confirmar');")
cambiar("clearInterval(reloj);","cancelarEntrega();clearInterval(reloj);")
pathlib.Path(sys.argv[2]).write_text("import { iniciarEntregas } from './entrega.ts';\n"+s)
PY
for f in "$api" "${archivos[@]}" src/cliente/entrega.ts; do node --disable-warning=ExperimentalWarning -e "process.stdout.write(require('node:module').stripTypeScriptTypes(require('node:fs').readFileSync(0,'utf8')))" < "$b/nuevo/$f" | node --input-type=module --check; done
apk() { curl -fsS --max-time 5 http://127.0.0.1:8788/cliente/Asuna.apk | sha256sum; }
antes=$(apk) || { echo 'No está habilitada la descarga del APK. Sin cambios.'; exit 1; }
restaurar() {
    trap - EXIT
    echo 'Restaurando el código anterior.'
    for f in "$api" "${archivos[@]}"; do cp -p "$b/$f" "$f"; done
    if [[ -f src/cliente/entrega.ts ]]; then mv src/cliente/entrega.ts "$b/entrega.fallida.ts"; fi
    systemctl reset-failed asuna-nexus || true
    systemctl restart asuna-nexus
    exit 1
}
trap restaurar EXIT
for f in src/cliente/entrega.ts "${archivos[@]}" "$api"; do install -m 644 "$b/nuevo/$f" "$f"; done
systemctl restart asuna-nexus
for i in {1..25}; do
    if curl -fsS --max-time 2 http://127.0.0.1:8787/v1/salud -o /dev/null 2>/dev/null && [[ $(apk 2>/dev/null) == "$antes" ]]; then
        trap - EXIT
        echo 'Servicio activo y APK verificado. Prueba .code en el grupo.'
        exit 0
    fi
    sleep 1
done
exit 1

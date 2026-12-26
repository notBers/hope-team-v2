#!/usr/bin/env python3
"""Ejecuta las pruebas pgTAP con psql y resume el resultado (equivale a `supabase test db`)."""
import glob, os, re, subprocess, sys
raiz = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
archivos = sys.argv[1:] or sorted(glob.glob(os.path.join(raiz, "supabase/tests/database/*.sql")))
url = os.environ["DB_URL"]
subprocess.run(["psql", url, "-qXc", "create extension if not exists pgtap with schema extensions"], check=True, stderr=subprocess.DEVNULL)
total = malas = 0
for a in archivos:
    r = subprocess.run(["psql", url, "-qXAt", "-f", a], capture_output=True, text=True)
    plan = re.search(r"^1\.\.(\d+)", r.stdout, re.M)
    ok = len(re.findall(r"^ok ", r.stdout, re.M)); no = len(re.findall(r"^not ok ", r.stdout, re.M))
    esperado = int(plan.group(1)) if plan else -1
    error = [l for l in r.stderr.splitlines() if "ERROR" in l]
    bien = no == 0 and ok == esperado
    total += ok; malas += 0 if bien else 1
    print(f"{'✓' if bien else '✗'} {os.path.basename(a)} {ok}/{esperado}", flush=True)
    if not bien:
        lineas = r.stdout.splitlines()
        for i, l in enumerate(lineas):
            if l.startswith("not ok"): print("    " + "\n    ".join(lineas[i:i + 6]))
        print("    " + "\n    ".join(l[-300:] for l in error[:2]))
print(f"{total} comprobaciones correctas, {malas} archivos con fallos")
sys.exit(1 if malas else 0)

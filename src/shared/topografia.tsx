// Curvas de nivel: el relieve que llena el aro del logotipo, extendido a la superficie.
// Se calculan una vez, con una suma fija de colinas. Decorativo y sin animación.
type Colina = [x: number, y: number, radio: number, peso: number];
const COLINAS: Colina[] = [[180, 420, 240, 1], [520, 180, 300, 1.15], [860, 460, 260, 0.95], [1080, 120, 220, 0.8], [420, 620, 200, -0.55], [760, 260, 150, -0.35]];

const altura = (x: number, y: number) => COLINAS.reduce((h, [cx, cy, r, p]) => h + p * Math.exp(-((x - cx) ** 2 + (y - cy) ** 2) / (2 * r * r)), 0);

function curvas(ancho: number, alto: number, paso: number, niveles: number[]) {
  return niveles.map((n) => {
    let d = "";
    for (let y = 0; y < alto; y += paso)
      for (let x = 0; x < ancho; x += paso) {
        const v = [altura(x, y), altura(x + paso, y), altura(x + paso, y + paso), altura(x, y + paso)];
        const p: [number, number][] = [];
        const cruza = (a: number, b: number) => (v[a] > n) !== (v[b] > n);
        const t = (a: number, b: number) => (n - v[a]) / (v[b] - v[a]);
        if (cruza(0, 1)) p.push([x + paso * t(0, 1), y]);
        if (cruza(1, 2)) p.push([x + paso, y + paso * t(1, 2)]);
        if (cruza(3, 2)) p.push([x + paso * t(3, 2), y + paso]);
        if (cruza(0, 3)) p.push([x, y + paso * t(0, 3)]);
        for (let i = 0; i + 1 < p.length; i += 2) d += `M${p[i][0].toFixed(1)} ${p[i][1].toFixed(1)}L${p[i + 1][0].toFixed(1)} ${p[i + 1][1].toFixed(1)}`;
      }
    return d;
  });
}

const TRAZOS = curvas(1200, 700, 20, [0.18, 0.28, 0.38, 0.48, 0.58, 0.68, 0.78, 0.88, 0.98, 1.08, 1.18]);

export function Topografia({ className = "" }: { className?: string }) {
  return (
    <svg className={`topografia ${className}`} viewBox="0 0 1200 700" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      {TRAZOS.map((d, i) => (
        <path key={i} d={d} fill="none" stroke="currentColor" strokeWidth={i % 5 === 0 ? 1.6 : 0.8} />
      ))}
    </svg>
  );
}

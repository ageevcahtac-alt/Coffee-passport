import type { RoastCurvePoint } from '@/lib/types/coffee';

// Inline responsive SVG — no chart library, matching the app's existing
// pure-SVG convention (see CoffeeBeltMap) and the DESIGN.md mono/hairline
// cupping-form aesthetic. Static (no hover JS): the key metrics are already
// shown as text alongside this chart in RoastingTab.
const WIDTH = 600;
const HEIGHT = 260;
const PAD_LEFT = 36;
const PAD_RIGHT = 16;
const PAD_TOP = 16;
const PAD_BOTTOM = 12;

export function RoastCurveChart({
  points,
  chargeTemp,
  dropTemp,
  firstCrackTimeSec = null,
  totalTimeSec = 0,
}: {
  points: RoastCurvePoint[];
  // Optional — a real logged event (RoastingTab) always has these; a
  // declared target curve (RoastIntentCard) has none of them as columns at
  // all (see docs/reports/REFERENCE_ROAST_PROFILE_IMPLEMENTATION.md), so this chart
  // simply omits the two endpoint dots / DTR shading when they're absent,
  // rather than a caller inventing values the data doesn't have.
  chargeTemp?: number;
  dropTemp?: number;
  firstCrackTimeSec?: number | null;
  totalTimeSec?: number;
}) {
  if (points.length === 0) return null;

  const maxTime = Math.max(totalTimeSec, ...points.map((p) => p.timeSec), 1);
  const temps = points.flatMap((p) => [p.bt, p.et]).filter((v): v is number => v !== null);
  if (chargeTemp !== undefined) temps.push(chargeTemp);
  if (dropTemp !== undefined) temps.push(dropTemp);
  const minTemp = Math.min(...temps) - 10;
  const maxTemp = Math.max(Math.max(...temps) + 10, minTemp + 1);

  const rors = points.map((p) => p.ror).filter((v): v is number => v !== null);
  const maxRor = rors.length ? Math.max(...rors.map(Math.abs), 1) : 1;

  const innerWidth = WIDTH - PAD_LEFT - PAD_RIGHT;
  const innerHeight = HEIGHT - PAD_TOP - PAD_BOTTOM;

  const x = (timeSec: number) => PAD_LEFT + (timeSec / maxTime) * innerWidth;
  const yTemp = (temp: number) => PAD_TOP + innerHeight - ((temp - minTemp) / (maxTemp - minTemp)) * innerHeight;
  const yRor = (ror: number) => PAD_TOP + innerHeight - ((ror + maxRor) / (maxRor * 2)) * innerHeight;

  function pathFor(getValue: (p: RoastCurvePoint) => number | null, yFn: (v: number) => number) {
    const segments: string[] = [];
    let active = false;
    for (const point of points) {
      const value = getValue(point);
      if (value === null) {
        active = false;
        continue;
      }
      segments.push(`${active ? 'L' : 'M'}${x(point.timeSec).toFixed(1)},${yFn(value).toFixed(1)}`);
      active = true;
    }
    return segments.join(' ');
  }

  const btPath = pathFor((p) => p.bt, yTemp);
  const etPath = pathFor((p) => p.et, yTemp);
  const rorPath = pathFor((p) => p.ror, yRor);

  const dtrStartX = firstCrackTimeSec !== null ? x(firstCrackTimeSec) : null;
  const dtrEndX = x(maxTime);

  return (
    <div className="w-full">
      <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} className="w-full h-auto" role="img" aria-label="Кривая обжарки: BT, ET, RoR">
        {dtrStartX !== null && (
          <rect
            x={dtrStartX}
            y={PAD_TOP}
            width={Math.max(0, dtrEndX - dtrStartX)}
            height={innerHeight}
            fill="#F4A89B"
            opacity={0.3}
          />
        )}

        <line
          x1={PAD_LEFT}
          y1={PAD_TOP + innerHeight}
          x2={WIDTH - PAD_RIGHT}
          y2={PAD_TOP + innerHeight}
          stroke="#DCC3B8"
          strokeWidth={1}
        />

        {etPath && <path d={etPath} fill="none" stroke="#8A5A5E" strokeWidth={1.5} />}
        {rorPath && <path d={rorPath} fill="none" stroke="#4E7048" strokeWidth={1} strokeDasharray="4 3" opacity={0.8} />}
        {btPath && <path d={btPath} fill="none" stroke="#C94837" strokeWidth={2} />}

        {chargeTemp !== undefined && (
          <circle cx={x(points[0]?.timeSec ?? 0)} cy={yTemp(chargeTemp)} r={3} fill="#722F37" />
        )}
        {dropTemp !== undefined && <circle cx={x(maxTime)} cy={yTemp(dropTemp)} r={3} fill="#722F37" />}
      </svg>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-[11px] text-bordeaux-dim">
        <LegendDot color="#C94837" label="BT" />
        <LegendDot color="#8A5A5E" label="ET" />
        <LegendDot color="#4E7048" label="RoR" dashed />
      </div>
    </div>
  );
}

function LegendDot({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        className="inline-block w-3 h-0"
        style={{ borderTop: dashed ? `2px dashed ${color}` : `2px solid ${color}` }}
      />
      {label}
    </span>
  );
}

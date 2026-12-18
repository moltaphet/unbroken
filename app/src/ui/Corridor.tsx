import { useId, useMemo } from "react";
import type { Point } from "../lib/hl";

type Props = {
  points: Point[];
  start: number;
  floor: number;
  target: number;
  /** Where the run ended, if it did: drawn as a ring with a label. */
  end?: { point: Point; kind: "breach" | "pass" } | null;
  height?: number;
  animate?: boolean;
  format?: (v: number) => string;
};

const W = 1000;
const date = (t: number) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

/** The account's value between its loss line and its target. */
export function Corridor({ points, start, floor, target, end, height = 320, animate, format = String }: Props) {
  const id = useId();
  const g = useMemo(() => {
    const pad = { t: 28, b: 30, l: 0, r: 0 };
    const vs = points.map((p) => p.v).concat([floor, target]);
    let lo = Math.min(...vs), hi = Math.max(...vs);
    const span = hi - lo || Math.abs(hi) || 1;
    lo -= span * 0.08;
    hi += span * 0.08;
    const t0 = points[0]?.t ?? 0, t1 = points.at(-1)?.t ?? 1;
    const x = (t: number) => pad.l + ((t - t0) / (t1 - t0 || 1)) * (W - pad.l - pad.r);
    const y = (v: number) => pad.t + (1 - (v - lo) / (hi - lo)) * (height - pad.t - pad.b);
    const cut = end ? points.findIndex((p) => p.t >= end.point.t) : -1;
    const live = cut >= 0 ? points.slice(0, cut + 1) : points;
    const after = cut >= 0 ? points.slice(cut) : [];
    const path = (ps: Point[]) => ps.map((p, i) => `${i ? "L" : "M"}${x(p.t).toFixed(1)},${y(p.v).toFixed(1)}`).join("");
    return { x, y, live: path(live), after: path(after), t0, t1 };
  }, [points, floor, target, end, height]);

  if (points.length < 2) return <div className="corridor corridor--empty" style={{ height }} />;
  const yF = g.y(floor), yT = g.y(target), yS = g.y(start);
  const last = points.at(-1)!;

  return (
    <figure className="corridor" data-animate={animate ? "" : undefined}>
      <svg viewBox={`0 0 ${W} ${height}`} preserveAspectRatio="none" role="img"
        aria-label={`Account value from ${format(points[0].v)} to ${format(last.v)}. Loss line ${format(floor)}, target ${format(target)}.`}>
        <defs>
          <clipPath id={`${id}-band`}>
            <rect x="0" y={yT} width={W} height={Math.max(0, yF - yT)} />
          </clipPath>
        </defs>
        <rect className="corridor__band" x="0" y={yT} width={W} height={Math.max(0, yF - yT)} />
        <line className="corridor__start" x1="0" x2={W} y1={yS} y2={yS} vectorEffect="non-scaling-stroke" />
        <line className="corridor__target" x1="0" x2={W} y1={yT} y2={yT} vectorEffect="non-scaling-stroke" />
        <line className="corridor__floor" x1="0" x2={W} y1={yF} y2={yF} vectorEffect="non-scaling-stroke" />
        {g.after && <path className="corridor__after" d={g.after} vectorEffect="non-scaling-stroke" />}
        <path className="corridor__line" d={g.live} pathLength={1} vectorEffect="non-scaling-stroke" />
      </svg>
      <span className="corridor__tag corridor__tag--target" style={{ top: `${(yT / height) * 100}%` }}>
        Target {format(target)}
      </span>
      <span className="corridor__tag corridor__tag--floor" style={{ top: `${(yF / height) * 100}%` }}>
        Loss line {format(floor)}
      </span>
      <span className="corridor__date corridor__date--start">{date(points[0].t)}</span>
      <span className="corridor__date corridor__date--end">{date(last.t)}</span>
      {end && (
        <span
          className={`corridor__mark corridor__mark--${end.kind}`}
          style={{ left: `${(g.x(end.point.t) / W) * 100}%`, top: `${(g.y(end.point.v) / height) * 100}%` }}
        />
      )}
      {!end && (
        <span className="corridor__now" style={{ left: "100%", top: `${(g.y(last.v) / height) * 100}%` }} />
      )}
    </figure>
  );
}

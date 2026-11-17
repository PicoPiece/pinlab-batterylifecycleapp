import type { InverterTelemetry } from "../types";
import { BatteryCabinet, Building, GridTower, HybridInverter, SolarPanel } from "../illustrations";

export interface SceneLabels {
  pv: string;
  grid: string;
  battery: string;
  load: string;
  energyFlow: string;
  importLabel: string;
  exportLabel: string;
  charge: string;
  discharge: string;
  unavailableShort: string;
}

export type SceneVariant = "mobile" | "desktop";

type Layout = {
  w: number;
  h: number;
  card: number;
  colL: number;
  colR: number;
  row1: number;
  row2: number;
  inv: { cx: number; cy: number; w: number; h: number };
  label: number;
  value: number;
  unit: number;
  soc: number;
  cap: number;
  icon: number;
  iconSmall: number;
  route: number;
  pad: number;
  arrow: number;
  dot: number;
  corner: number;
};

/**
 * Two authored compositions rather than one stretched drawing:
 * the phone keeps the reference's tight 3-column grid, the desktop widens the
 * horizontal gaps (and only those) so the drawing still reads as a schematic.
 */
const LAYOUTS: Record<SceneVariant, Layout> = {
  mobile: {
    w: 390, h: 300, card: 60, colL: 73, colR: 317, row1: 42, row2: 240,
    inv: { cx: 195, cy: 141, w: 70, h: 80 },
    label: 9.6, value: 19, unit: 10.5, soc: 8.8, cap: 7.2, icon: 31, iconSmall: 27,
    route: 16, pad: 5, arrow: 12.5, dot: 4.2, corner: 11,
  },
  desktop: {
    w: 760, h: 440, card: 108, colL: 132, colR: 628, row1: 70, row2: 340,
    inv: { cx: 380, cy: 205, w: 118, h: 134 },
    label: 12.5, value: 27, unit: 15, soc: 11, cap: 9.5, icon: 54, iconSmall: 46,
    route: 30, pad: 8, arrow: 16, dot: 5.6, corner: 18,
  },
};

type Pt = [number, number];

/** Orthogonal route with rounded corners — the reference never draws diagonals. */
function roundedPath(points: Pt[], radius: number): string {
  const dist = (a: Pt, b: Pt) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  let d = `M ${points[0][0]} ${points[0][1]}`;
  for (let i = 1; i < points.length - 1; i += 1) {
    const prev = points[i - 1];
    const cur = points[i];
    const next = points[i + 1];
    const r = Math.min(radius, dist(prev, cur) / 2, dist(cur, next) / 2);
    const inLen = dist(prev, cur) || 1;
    const outLen = dist(cur, next) || 1;
    const ax = cur[0] + ((prev[0] - cur[0]) / inLen) * r;
    const ay = cur[1] + ((prev[1] - cur[1]) / inLen) * r;
    const bx = cur[0] + ((next[0] - cur[0]) / outLen) * r;
    const by = cur[1] + ((next[1] - cur[1]) / outLen) * r;
    d += ` L ${ax} ${ay} Q ${cur[0]} ${cur[1]} ${bx} ${by}`;
  }
  const last = points[points.length - 1];
  return `${d} L ${last[0]} ${last[1]}`;
}

const CHANNEL = {
  pv: "var(--ef-pv)",
  grid: "var(--ef-grid)",
  battery: "var(--ef-battery)",
  load: "var(--ef-load)",
} as const;

function angleAt(points: Pt[]): number {
  const a = points[points.length - 2];
  const b = points[points.length - 1];
  return (Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI;
}

function valueText(value: number, unavailable: boolean): string {
  return unavailable ? "— —" : `${Math.abs(value).toFixed(1)}`;
}

export function EnergyScene({
  telemetry,
  labels,
  variant = "mobile",
  motion = true,
}: {
  telemetry: InverterTelemetry;
  labels: SceneLabels;
  variant?: SceneVariant;
  motion?: boolean;
}) {
  const L = LAYOUTS[variant];
  const { pv_power_kw: pv, grid_power_kw: grid, load_power_kw: load, battery_power_kw: battery } = telemetry;
  const unavailable = telemetry.quality === "UNAVAILABLE";
  const live = telemetry.quality === "VALID";
  const animate = live && motion;

  const cardR = L.card / 2;
  const invLeft = L.inv.cx - L.inv.w / 2;
  const invRight = L.inv.cx + L.inv.w / 2;
  const invTop = L.inv.cy - L.inv.h / 2;
  const invBottom = L.inv.cy + L.inv.h / 2;
  // The illustration has internal padding (12.5/64 each side); anchor the routes to
  // the drawn appliance body so arrows touch the device instead of floating.
  const bodyL = invLeft + L.inv.w * 0.11;
  const bodyR = invRight - L.inv.w * 0.11;
  const bodyB = invBottom - L.inv.h * 0.09;
  const routeL = L.colL + cardR + L.route;
  const routeR = L.colR - cardR - L.route;
  const lowerY = bodyB - L.inv.h * 0.1;

  // Source → destination routes. Reversing the points flips both the arrowhead
  // and the particle origin, so the sign convention drives the geometry.
  const routes: Record<"pv" | "grid" | "battery" | "load", Pt[]> = {
    pv: [
      [L.colL + cardR + L.pad, L.row1],
      [routeL, L.row1],
      [routeL, L.inv.cy],
      [bodyL - L.pad, L.inv.cy],
    ],
    grid:
      grid >= 0
        ? [
            [L.colR - cardR - L.pad, L.row1],
            [routeR, L.row1],
            [routeR, L.inv.cy],
            [bodyR + L.pad, L.inv.cy],
          ]
        : [
            [bodyR + L.pad, L.inv.cy],
            [routeR, L.inv.cy],
            [routeR, L.row1],
            [L.colR - cardR - L.pad, L.row1],
          ],
    battery:
      battery >= 0
        ? [
            [bodyL - L.pad, lowerY],
            [routeL, lowerY],
            [routeL, L.row2],
            [L.colL + cardR + L.pad, L.row2],
          ]
        : [
            [L.colL + cardR + L.pad, L.row2],
            [routeL, L.row2],
            [routeL, lowerY],
            [bodyL - L.pad, lowerY],
          ],
    load: [
      [bodyR + L.pad, lowerY],
      [routeR, lowerY],
      [routeR, L.row2],
      [L.colR - cardR - L.pad, L.row2],
    ],
  };

  const edges = (["pv", "grid", "battery", "load"] as const).map((key) => {
    const value = key === "pv" ? pv : key === "grid" ? grid : key === "battery" ? battery : load;
    const points = routes[key];
    const d = roundedPath(points, L.corner);
    const active = live && Math.abs(value) > 0.05;
    return { key, d, active, points, color: CHANNEL[key] };
  });

  const nodes = [
    { key: "pv" as const, x: L.colL, y: L.row1, label: labels.pv, value: pv },
    { key: "grid" as const, x: L.colR, y: L.row1, label: labels.grid, value: grid },
    { key: "battery" as const, x: L.colL, y: L.row2, label: labels.battery, value: battery },
    { key: "load" as const, x: L.colR, y: L.row2, label: labels.load, value: load },
  ];

  const Icon = {
    pv: SolarPanel,
    grid: GridTower,
    battery: BatteryCabinet,
    load: Building,
  } as const;

  const title = `${labels.energyFlow}: ${labels.pv} ${pv.toFixed(1)} kW, ${labels.grid} ${grid.toFixed(1)} kW, ${labels.battery} ${battery.toFixed(1)} kW, ${labels.load} ${load.toFixed(1)} kW`;

  return (
    <figure className={`scene scene-${variant}`}>
      <svg viewBox={`0 0 ${L.w} ${L.h}`} className="scene-svg" role="img" aria-label={title}>
        <defs>
          <filter id={`scene-shadow-${variant}`} x="-30%" y="-30%" width="180%" height="190%">
            <feDropShadow dx="0" dy="1.2" stdDeviation="1.6" floodColor="#0f172a" floodOpacity="0.10" />
          </filter>
        </defs>

        <g className="scene-edges">
          {edges.map((edge) => (
            <g
              key={edge.key}
              className={`scene-edge ${edge.active ? "is-live" : ""}`}
              style={{ color: edge.color }}
              data-edge={edge.key}
            >
              <path className="scene-path" d={edge.d} />
              {edge.active && animate ? (
                <>
                  <circle className="scene-particle" r={L.dot}>
                    <animateMotion dur="3.6s" repeatCount="indefinite" path={edge.d} />
                  </circle>
                  <circle className="scene-particle" r={L.dot * 0.7} opacity="0.55">
                    <animateMotion dur="3.6s" begin="-1.8s" repeatCount="indefinite" path={edge.d} />
                  </circle>
                </>
              ) : null}
              {edge.active ? (
                <path
                  className="scene-arrow"
                  d={`M0 0 L${-L.arrow} ${-L.arrow * 0.52} L${-L.arrow} ${L.arrow * 0.52} Z`}
                  transform={`translate(${edge.points[edge.points.length - 1][0]} ${edge.points[edge.points.length - 1][1]}) rotate(${angleAt(edge.points)})`}
                />
              ) : null}
            </g>
          ))}
        </g>

        {nodes.map((node) => {
          const top = node.y - cardR;
          const left = node.x - cardR;
          const isBattery = node.key === "battery";
          const iconSize = isBattery ? L.iconSmall : L.icon;
          const iconY = top + (isBattery ? L.card * 0.26 : L.card * 0.13);
          const NodeIcon = Icon[node.key];
          return (
            <g key={node.key} className="scene-node" data-node={node.key}>
              <rect
                className="scene-card"
                x={left}
                y={top}
                width={L.card}
                height={L.card}
                rx={L.card * 0.22}
                filter={`url(#scene-shadow-${variant})`}
              />
              {isBattery && !unavailable ? (
                <text
                  className="scene-soc"
                  x={node.x}
                  y={top + L.card * 0.16}
                  fontSize={L.soc}
                  textAnchor="middle"
                >
                  {telemetry.battery_soc_pct.toFixed(1)}%
                </text>
              ) : null}
              <NodeIcon
                x={node.x - iconSize / 2}
                y={iconY}
                width={iconSize}
                height={iconSize}
                soc={isBattery ? (unavailable ? 0 : telemetry.battery_soc_pct) : undefined}
              />
              <text
                className="scene-label"
                x={node.x}
                y={top + L.card * 0.86}
                fontSize={L.label}
                textAnchor="middle"
              >
                {node.label}
              </text>

              <text className="scene-value" x={left} y={top + L.card + L.value * 1.05} fontSize={L.value}>
                {valueText(node.value, unavailable)}
                {unavailable ? null : <tspan fontSize={L.unit} className="scene-unit"> kW</tspan>}
              </text>
            </g>
          );
        })}

        {/* the hub: a physical wall-mounted hybrid inverter, not a badge */}
        <g className="scene-hub" data-node="inverter">
          <HybridInverter
            x={invLeft}
            y={invTop}
            width={L.inv.w}
            height={L.inv.h}
            className="scene-inverter"
          />
          <text
            className="scene-cap"
            x={L.inv.cx}
            y={invBottom + L.cap * 1.5}
            fontSize={L.cap}
            textAnchor="middle"
          >
            CERGY
          </text>
        </g>
      </svg>
    </figure>
  );
}

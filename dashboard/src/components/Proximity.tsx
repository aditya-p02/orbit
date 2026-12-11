import { useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../lib/api';
import type { HeatmapEstimate, HeatmapReading, HeatmapResponse } from '../lib/api';

type Risk = 'FLAGGED' | 'SUSPICIOUS' | 'WATCHING' | 'UNKNOWN';
interface SignalDevice {
  id: string;
  type: string;
  ssid: string;
  bssid: string;
  state: Risk;
  score: number;
  channel: number;
  lastSeen: number;
  estimate?: HeatmapEstimate;
  positionAt?: number;
  reading?: HeatmapReading;
}
interface NodeStatus { id: string; status: string }
interface PositionPin { estimate: HeatmapEstimate; positionAt: number; lastValidAt: number }

const riskStyle: Record<Risk, { label: string; color: string }> = {
  FLAGGED: { label: 'Flagged', color: '#DC2626' },
  SUSPICIOUS: { label: 'Suspicious', color: '#EA580C' },
  WATCHING: { label: 'Watching', color: '#CA8A04' },
  UNKNOWN: { label: 'Observed', color: '#6B7280' },
};
const mac = (value: unknown) => String(value || '').toUpperCase().replace(/[:-]/g, '');
const formattedMac = (value: string) => value.match(/.{2}/g)?.join(':') || value;
const fresh = (age: number | null | undefined) => age != null && age <= 5;

export function updatePinnedPosition(pins: Map<string, PositionPin>, id: string, incoming: HeatmapEstimate | undefined, now: number): PositionPin | undefined {
  let pin = pins.get(id);
  if (incoming) {
    if (!pin || now - pin.positionAt >= 10000) pin = { estimate: incoming, positionAt: now, lastValidAt: now };
    else pin.lastValidAt = now;
    pins.set(id, pin);
  } else if (pin && now - pin.lastValidAt > 20000) {
    pins.delete(id);
    pin = undefined;
  }
  return pin;
}

// shortcut: uncalibrated indoor path-loss model; replace defaults with measured reference RSSI and exponent for metric accuracy.
export function signalDistance(rssi: number | null | undefined, age: number | null | undefined): string {
  if (rssi == null || !Number.isFinite(rssi) || rssi >= 0 || rssi < -127 || age == null || age > 15) return 'Not available';
  return `~${(10 ** ((-45 - rssi) / 30)).toFixed(1)} m`;
}


export function dualSignalPosition(reading: HeatmapReading | undefined, gap: number): { x: number; y: number } | null {
  if (!reading || !Number.isFinite(gap) || gap <= 0 || reading.channel_a == null || reading.channel_a !== reading.channel_b) return null;
  const parse = (rssi: number | null, age: number | null) => rssi != null && Number.isFinite(rssi) && rssi < 0 && rssi >= -127 && age != null && age <= 5
    ? 10 ** ((-45 - rssi) / 30) : null;
  const a = parse(reading.rssi_a, reading.age_a_s);
  const b = parse(reading.rssi_b, reading.age_b_s);
  if (a == null || b == null || a + b < gap || Math.abs(a - b) > gap) return null;
  const x = (a * a - b * b + gap * gap) / (2 * gap);
  return { x, y: Math.sqrt(Math.max(0, a * a - x * x)) };
}

// Only observed access points with a readable broadcast name are confirmed named devices.
export function visibleDevices(devices: SignalDevice[]): SignalDevice[] {
  return devices.filter(device => device.type === 'AP' && /^[0-9A-F]{12}$/.test(device.id) && device.ssid.trim() &&
    !device.ssid.includes('\uFFFD'));
}

function ageText(lastSeen: number) {
  const age = Math.max(0, Math.floor(Date.now() / 1000 - lastSeen));
  return `${age}s ago`;
}

function signalText(reading: HeatmapReading | undefined, node: 'a' | 'b') {
  const rssi = node === 'a' ? reading?.rssi_a : reading?.rssi_b;
  const age = node === 'a' ? reading?.age_a_s : reading?.age_b_s;
  return rssi == null ? 'Not heard' : `${rssi} dBm${fresh(age) ? '' : ' (old)'}`;
}

export default function Proximity({ selectedDevice, onSelectDevice }: {
  selectedDevice: string | null;
  onSelectDevice: (id: string) => void;
  clientGroupingEnabled?: boolean;
}) {
  const [devices, setDevices] = useState<SignalDevice[]>([]);
  const [nodes, setNodes] = useState<NodeStatus[]>([]);
  const [activeId, setActiveId] = useState<string | null>(selectedDevice);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [spacing, setSpacing] = useState(() => typeof window === 'undefined' ? '2' : localStorage.getItem('orbit-estimated-node-spacing-m') || '2');
  const [depth, setDepth] = useState(() => typeof window === 'undefined' ? '' : localStorage.getItem('orbit-measured-map-depth-m') || '');
  const signalPins = useRef(new Map<string, { point: { x: number; y: number }; at: number }>());
  const pinned = useRef(new Map<string, PositionPin>());
  const spacingM = Number(spacing);
  const depthM = Number(depth);
  const hasScale = spacing.trim() !== '' && depth.trim() !== '' && spacingM > 0 && depthM > 0;

  useEffect(() => { if (selectedDevice) setActiveId(mac(selectedDevice)); }, [selectedDevice]);
  useEffect(() => {
    const load = async () => {
      try {
        const [rawDevices, rawHeatmap, health] = await Promise.all([
          api.getDevices(60), api.getHeatmap(), api.getHealth(),
        ]);
        if (!Array.isArray(rawDevices)) throw new Error('Invalid device response');
        const nextHeatmap: HeatmapResponse = {
          estimates: Array.isArray(rawHeatmap?.estimates) ? rawHeatmap.estimates : [],
          readings: Array.isArray(rawHeatmap?.readings) ? rawHeatmap.readings : [],
          calibrated: Boolean(rawHeatmap?.calibrated),
          grid_points: Number(rawHeatmap?.grid_points || 0),
        };
        const estimates = new Map(nextHeatmap.estimates.map(item => [mac(item.bssid), item]));
        const readings = new Map((nextHeatmap.readings || []).map(item => [mac(item.bssid), item]));
        const now = Date.now();
        const mapped: SignalDevice[] = rawDevices.filter(raw =>
          String(raw.device_type || raw.deviceType || '').toUpperCase() === 'AP',
        ).map(raw => {
          const id = mac(raw.mac || raw.bssid || raw.id);
          const state = String(raw.state || '').toUpperCase() as Risk;
          const incoming = estimates.get(id);
          const position = updatePinnedPosition(pinned.current, id, incoming, now);
          return {
            id, type: 'AP', bssid: formattedMac(id), ssid: String(raw.ssid || '').trim(),
            state: state in riskStyle ? state : 'UNKNOWN',
            score: Number(raw.score) || 0,
            channel: Number(raw.channel) || 0,
            lastSeen: Number(raw.last_seen) || 0,
            estimate: position?.estimate, positionAt: position?.positionAt, reading: readings.get(id),
          };
        });
        // The API's short active window is the source of truth for the live roster.
        const activeIds = new Set(mapped.map(device => device.id));
        for (const id of pinned.current.keys()) if (!activeIds.has(id)) pinned.current.delete(id);
        setDevices(visibleDevices(mapped).sort((a, b) => b.score - a.score || a.ssid.localeCompare(b.ssid) || a.id.localeCompare(b.id)));
        setNodes(Object.entries(health?.nodes || {}).map(([id, node]: [string, any]) => ({
          id, status: String(node.status || 'OFFLINE').toUpperCase(),
        })));
        setError(null);
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : 'Unable to load live signals');
        setDevices([]);
      } finally { setLoading(false); }
    };
    load();
    const timer = window.setInterval(load, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const active = useMemo(() => devices.find(device => device.id === mac(activeId)) || devices[0], [devices, activeId]);
  const now = Date.now();
  const positions = devices.map(device => {
    const freshPoint = dualSignalPosition(device.reading, spacingM);
    const pin = signalPins.current.get(device.id);
    if (freshPoint && (!pin || now - pin.at >= 10000)) signalPins.current.set(device.id, { point: freshPoint, at: now });
    if (!freshPoint && pin && now - pin.at > 20000) signalPins.current.delete(device.id);
    const calibrated = hasScale && device.estimate ? { x: device.estimate.x * spacingM, y: device.estimate.y * depthM } : undefined;
    return { device, point: calibrated || signalPins.current.get(device.id)?.point, calibrated: Boolean(calibrated) };
  });
  const present = new Set(devices.map(device => device.id));
  for (const id of signalPins.current.keys()) if (!present.has(id)) signalPins.current.delete(id);
  const world = positions.flatMap(item => item.point ? [item.point] : []);
  const ranges = positions.filter(item => !item.point).flatMap(({ device }) => (['a', 'b'] as const).flatMap(node => {
    const value = signalDistance(node === 'a' ? device.reading?.rssi_a : device.reading?.rssi_b, node === 'a' ? device.reading?.age_a_s : device.reading?.age_b_s);
    return value === 'Not available' ? [] : [{ device, node, radius: Number(value.slice(1, -2)) }];
  }));
  const gap = Number.isFinite(spacingM) && spacingM > 0 ? spacingM : 2;
  const rangeBounds = ranges.map(({ node, radius }) => ({ centre: node === 'a' ? 0 : gap, radius }));
  const minX = Math.min(0, ...world.map(point => point.x), ...rangeBounds.map(ring => ring.centre - ring.radius));
  const maxX = Math.max(gap, ...world.map(point => point.x), ...rangeBounds.map(ring => ring.centre + ring.radius));
  const maxY = Math.max(1, ...world.map(point => Math.abs(point.y)), ...rangeBounds.map(ring => ring.radius));
  const scale = Math.min(472 / (maxX - minX), 235 / maxY);
  const tickStep = Math.max(5, Math.ceil(55 / scale / 5) * 5);
  const plotX = (x: number) => 300 + (x - (minX + maxX) / 2) * scale;
  const plotY = (y: number) => 280 - y * scale;
  const nodeLive = (id: string) => nodes.some(node => node.id === id && node.status === 'LIVE');
  const select = (device: SignalDevice) => { setActiveId(device.id); onSelectDevice(device.bssid); };

  if (loading) return <div className="p-6 text-sm text-muted-foreground">Loading live signals…</div>;
  return <div className="max-w-6xl mx-auto px-4 py-5 sm:p-6 space-y-4 animate-fade-in">
    <div>
      <h1 className="text-xl font-bold text-foreground">Proximity map</h1>
      <p className="text-sm text-muted-foreground mt-1">Two fixed sensors, live named access points, and evidence from each node.</p>
    </div>
    {error && <div className="rounded-xl border border-status-flagged/20 bg-status-flagged-bg p-3 text-sm text-status-flagged">{error}. Live devices are hidden until the feed returns.</div>}
    <section className="overflow-hidden rounded-3xl border border-border bg-card card-shadow">
      <div className="px-5 py-4 flex flex-wrap items-center justify-between gap-2 border-b border-border">
        <div>
          <h2 className="font-semibold">Sensor field</h2>
          <p className="text-xs text-muted-foreground">Rings show approximate distance with unknown direction. Paired markers show two possible positions. Calibrated markers show an estimated zone.</p>
        </div>
        <span className="text-xs text-muted-foreground">{positions.filter(item => item.point).length} estimated zones · {devices.length} live APs</span>
      </div>
      {active && <div className="px-5 py-3 bg-secondary/30 text-sm border-b border-border" aria-live="polite">
        <strong>{active.ssid}</strong> <span className="font-mono text-xs">{active.bssid}</span>
        <div className="mt-1">Estimated distance from A: <strong>{signalDistance(active.reading?.rssi_a, active.reading?.age_a_s)}</strong> · From B: <strong>{signalDistance(active.reading?.rssi_b, active.reading?.age_b_s)}</strong></div>
        <p className="text-xs text-muted-foreground mt-1">Uncalibrated signal model: −45 dBm at 1 m, indoor exponent 3. Walls and transmit power affect the estimate.</p>
      </div>}
      <div className="grid lg:grid-cols-[19rem_minmax(0,1fr)]">
    <aside aria-label="Live named access points" className="min-w-0 bg-card border-b lg:border-b-0 lg:border-r border-border">
      <div className="px-5 py-4 border-b border-border"><h2 className="font-semibold">Live named access points ({devices.length})</h2><p className="text-xs text-muted-foreground">Detected within the last 60 seconds. Markers require fresh same-channel readings from both nodes.</p></div>
      <div className="max-h-64 lg:max-h-[34rem] overflow-y-auto divide-y divide-border">
        {devices.map(device => <button key={device.id} onClick={() => select(device)} aria-pressed={active?.id === device.id} className={`w-full text-left px-5 py-3 grid grid-cols-[0.75rem_minmax(0,1fr)] items-center gap-x-3 gap-y-1 hover:bg-muted/50 ${active?.id === device.id ? 'bg-secondary/40' : ''}`}>
          <span className="h-3 w-3 rounded-full shrink-0" style={{ background: riskStyle[device.state].color }} />
          <span className="min-w-0 flex-1"><span className="block font-semibold truncate">{device.ssid}</span><span className="block text-xs font-mono text-muted-foreground">{device.bssid} · CH {device.channel || '—'} · {ageText(device.lastSeen)}</span></span>
          <span className="col-start-2 flex flex-wrap gap-x-3 text-xs tabular-nums text-muted-foreground">
            <span>A: {signalDistance(device.reading?.rssi_a, device.reading?.age_a_s)}</span>
            <span>B: {signalDistance(device.reading?.rssi_b, device.reading?.age_b_s)}</span>
          </span>
          <span className="col-start-2 text-xs font-semibold" style={{ color: riskStyle[device.state].color }}>{riskStyle[device.state].label} · {device.score} risk points</span>
        </button>)}
        {devices.length === 0 && <p className="p-8 text-center text-sm text-muted-foreground">No live access point with a readable SSID and BSSID.</p>}
      </div>
    </aside>
      <div className="min-w-0 bg-[#FCFAF7] p-3 sm:p-5">
        <svg viewBox="0 0 600 560" className="block w-full h-auto max-w-[42rem] mx-auto" role="group" aria-label="Node A and Node B with estimated signal ranges and possible positions">
          <defs><pattern id="proximity-grid" width="40" height="40" patternUnits="userSpaceOnUse"><path d="M 40 0 L 0 0 0 40" fill="none" stroke="#EAE4DC" strokeWidth="1" /></pattern></defs>
          <rect x="20" y="36" width="560" height="488" fill="url(#proximity-grid)" />
          <line x1={plotX(0)} y1={plotY(0)} x2={plotX(gap)} y2={plotY(0)} stroke="#A78BFA" strokeWidth="2" strokeDasharray="7 7" />
          <text x="300" y="25" textAnchor="middle" fill="#594A7E" fontSize="14" fontWeight="600">{spacingM === gap ? `${gap} m estimated node gap` : 'Node gap not set'}</text>
          {spacingM === gap && Array.from({ length: Math.floor(gap / tickStep) }, (_, index) => {
            const metre = (index + 1) * tickStep;
            if ((gap - metre) * scale < 40) return null;
            const x = plotX(metre), y = plotY(0);
            return <g key={metre}><path d={`M ${x} ${y - 4} v 8`} stroke="#8B5CF6" /><text x={x} y={y + 20} textAnchor="middle" fill="#594A7E" fontSize="11">{metre} m</text></g>;
          })}
          {(['A', 'B'] as const).map(id => {
            const x = plotX(id === 'A' ? 0 : gap), y = plotY(0);
            const live = nodeLive(id);
            return <g key={id}>
              <circle cx={x} cy={y} r="22" fill="none" stroke={live ? '#7C3AED' : '#9CA3AF'} strokeWidth="3" />
              <text x={x} y={y + 6} textAnchor="middle" fill="#4C1D95" fontSize="20" fontWeight="700">{id}</text>
              <text x={x + (id === 'A' ? -30 : 30)} y={y + (id === 'A' ? 44 : -34)} textAnchor={id === 'A' ? "end" : "start"} fill="#33264A" fontSize="11" fontWeight="700">Node {id} · {live ? 'LIVE' : 'OFFLINE'}</text>
            </g>;
          })}
          {positions.filter(item => item.point).map(({ device, point, calibrated }) => {
            const x = plotX(point!.x), upper = plotY(point!.y), lower = plotY(-point!.y);
            return <g key={device.id} role="button" tabIndex={0} aria-label={`Select ${device.ssid}, ${calibrated ? "calibrated estimated position" : "two possible estimated positions"}`} onClick={() => select(device)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(device); } }} className="cursor-pointer">
              {!calibrated && <line x1={x} y1={upper} x2={x} y2={lower} stroke={riskStyle[device.state].color} strokeDasharray="4 5" opacity="0.5" />}
              <text x={x} y={upper - 12} textAnchor="middle" fontSize="11" fontWeight="600" fill="#33264A" stroke="#FCFAF7" strokeWidth="3" paintOrder="stroke" pointerEvents="none">{device.ssid}</text>
              {(calibrated ? [upper] : [upper, lower]).map((y, index) => <g key={index}>
                <circle cx={x} cy={y} r={active?.id === device.id ? 15 : 11} fill={riskStyle[device.state].color} opacity={index ? 0.35 : 0.8} stroke="white" strokeWidth="2" />
              </g>)}
            </g>;
          })}
          {ranges.map(({ device, node, radius }) => <g key={`${device.id}-${node}`} role="button" tabIndex={0} aria-label={`Select ${device.ssid}, estimated range from Node ${node.toUpperCase()}`} onClick={() => select(device)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); select(device); } }} className="cursor-pointer">
            <circle cx={plotX(node === 'a' ? 0 : gap)} cy={plotY(0)} r={radius * scale} fill="none" stroke={riskStyle[device.state].color} strokeWidth={active?.id === device.id ? 3 : 1.5} strokeDasharray="6 5" opacity={active?.id === device.id ? 0.9 : 0.45} />
            {ranges.find(ring => ring.device.id === device.id)?.node === node && <text x={plotX(node === 'a' ? 0 : gap)} y={plotY(radius) - 6} textAnchor="middle" fontSize="11" fontWeight="600" fill="#33264A" stroke="#FCFAF7" strokeWidth="3" paintOrder="stroke" pointerEvents="none">{device.ssid}</text>}
          </g>)}
        </svg>
        <p className="text-center text-xs text-muted-foreground">Red: flagged · orange: suspicious · yellow: watching · grey: observed</p>
      </div>
      </div>
      <div className="px-5 py-3 border-t border-border flex flex-wrap gap-4 text-xs text-muted-foreground">
        <label>Estimated node gap (m) <input aria-label="Estimated node gap in metres" type="number" min="0.1" step="0.1" value={spacing} onChange={event => { setSpacing(event.target.value); localStorage.setItem('orbit-estimated-node-spacing-m', event.target.value); }} className="ml-2 w-20 rounded border border-border bg-background px-2 py-1 text-foreground" /></label>
        <label>Measured reference depth (m) <input aria-label="Measured reference depth in metres" type="number" min="0.1" step="0.1" value={depth} onChange={event => { setDepth(event.target.value); localStorage.setItem('orbit-measured-map-depth-m', event.target.value); }} className="ml-2 w-20 rounded border border-border bg-background px-2 py-1 text-foreground" /></label>
        <span>Coverage radius: no surveyed value recorded</span>
      </div>
    </section>
    {active && <section className="rounded-3xl border border-border bg-card card-shadow p-5 space-y-2 text-sm">
      <h2 className="font-semibold">{active.ssid} <span className="font-mono text-xs text-muted-foreground">{active.bssid}</span></h2>
      <p>Node A: {signalText(active.reading, 'a')} · Node B: {signalText(active.reading, 'b')}</p>
      <p>Risk score: {active.score} points · {riskStyle[active.state].label}</p>
      <p>{active.estimate && hasScale
        ? `Last estimated distance (${Math.floor((Date.now() - (active.positionAt || 0)) / 1000)}s ago): A ~${Math.hypot(active.estimate.x * spacingM, active.estimate.y * depthM).toFixed(1)} m · B ~${Math.hypot((1 - active.estimate.x) * spacingM, active.estimate.y * depthM).toFixed(1)} m (assumed node gap)`
        : 'Distance: no measured two-node position available'}</p>
    </section>}
  </div>;
}

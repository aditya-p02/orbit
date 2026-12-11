import { useEffect, useMemo, useState } from 'react';
import { api, fetchWithAuth } from '../lib/api';
import type { HeatmapEstimate, HeatmapResponse, HeatmapReading } from '../lib/api';
import { groupTitle } from '../lib/clientGroupingText';

type DeviceState = 'FLAGGED' | 'SUSPICIOUS' | 'WATCHING' | 'UNKNOWN';
type DeviceFilter = 'ALL' | 'AP' | 'CLIENT' | 'THREATS';

interface SignalDevice {
  id: string;
  bssid: string;
  label: string;
  ssid: string;
  type: string;
  state: DeviceState;
  score: number;
  rssi: number;
  channel: number;
  vendor: string;
  lastSeen: number;
  randomized: boolean;
  estimate?: HeatmapEstimate;
  reading?: HeatmapReading;
  addresses?: string[];
}

interface ClientGroup { id: string; label: string; addresses: string[] }

export function visibleDevices(devices: SignalDevice[], groups: ClientGroup[]): SignalDevice[] {
  const shown = devices.filter(device => device.type === 'AP' && device.ssid.trim() && !device.ssid.includes('\uFFFD'));
  for (const group of groups) {
    if (!['possible', 'probable'].includes(group.label) || group.addresses.length < 2) continue;
    const addresses = group.addresses.map(normalizeMac);
    const members = devices.filter(device => device.type === 'CLIENT' && addresses.includes(device.id));
    if (!members.length) continue;
    const latest = members.reduce((a, b) => b.lastSeen > a.lastSeen ? b : a);
    const highest = members.reduce((a, b) => b.score > a.score ? b : a);
    shown.push({ ...latest, label: `${groupTitle(group.label)} (${addresses.length} addresses)`,
      addresses, state: highest.state, score: highest.score });
  }
  return shown;
}

interface NodeStatus {
  id: string;
  status: string;
  fps: number;
}

const stateStyle: Record<DeviceState, { dot: string; text: string; badge: string }> = {
  FLAGGED: { dot: '#EF4444', text: 'Flagged', badge: 'text-status-flagged bg-status-flagged-bg border-status-flagged/20' },
  SUSPICIOUS: { dot: '#F59E0B', text: 'Suspicious', badge: 'text-status-suspicious bg-status-suspicious-bg border-status-suspicious/20' },
  WATCHING: { dot: '#EAB308', text: 'Watching', badge: 'text-status-watching bg-status-watching-bg border-status-watching/20' },
  UNKNOWN: { dot: '#38BDF8', text: 'Observed', badge: 'text-muted-foreground bg-muted border-border' },
};

function positionText(device: SignalDevice): string {
  if (device.estimate) return 'Estimated from calibration';
  if (projectedFraction(device) != null) return 'Projected along the node baseline; depth unknown';
  const reasons = {
    outside_calibration: 'Outside sampled signal range — measure a calibration point here',
    waiting_for_nodes: 'Waiting for readings less than 5 seconds old from both nodes',
    not_calibrated: 'Measure at least three points on this channel',
    uncalibrated_device: 'This device has not been calibrated',
    uncalibrated_channel: 'No measured points on this channel',
    different_channels: 'Waiting for both nodes to hear the same channel',
    estimated: 'No current position available',
  };
  return device.reading ? reasons[device.reading.position_status] : 'No calibrated position available';
}

function normalizeMac(value: unknown): string {
  return String(value || '').toUpperCase().replace(/[:-]/g, '');
}

function formatMac(value: unknown): string {
  const normalized = normalizeMac(value);
  return normalized.length === 12 ? normalized.match(/.{2}/g)?.join(':') || normalized : normalized || '—';
}

function isRandomizedClient(mac: string, type: string): boolean {
  const firstOctet = Number.parseInt(normalizeMac(mac).slice(0, 2), 16);
  return type === 'CLIENT' && Number.isFinite(firstOctet) && (firstOctet & 0x02) !== 0;
}

function deviceLabel(raw: any, mac: string, type: string): string {
  const supplied = String(raw.ssid || '').trim();
  const suffix = formatMac(mac).split(':').slice(-3).join(':');
  if (type === 'CLIENT' && (!supplied || supplied === 'Client Station')) return `Client · ${suffix}`;
  if (supplied.includes('\uFFFD')) return `Unreadable SSID · ${suffix}`;
  return supplied || (type === 'AP' ? `Hidden AP · ${suffix}` : `${type || 'Device'} · ${suffix}`);
}

function ageLabel(timestamp: number): string {
  if (!timestamp) return 'Unknown';
  const seconds = Math.max(0, Math.floor(Date.now() / 1000 - timestamp));
  return seconds < 60 ? `${seconds}s ago` : `${Math.floor(seconds / 60)}m ago`;
}

function projectedFraction(device: SignalDevice): number | null {
  const r = device.reading;
  if (r?.rssi_a == null || r.rssi_b == null || r.channel_a == null || r.channel_a !== r.channel_b ||
      r.age_a_s == null || r.age_b_s == null || r.age_a_s > 20 || r.age_b_s > 20) return null;
  const ratio = 10 ** ((r.rssi_b - r.rssi_a) / 20);
  return ratio / (1 + ratio);
}

function SignalMap({ devices, nodes, activeId, onSelect }: {
  devices: SignalDevice[]; nodes: NodeStatus[]; activeId?: string; onSelect: (device: SignalDevice) => void;
}) {
  const valid = (rssi: number | null | undefined): rssi is number =>
    rssi != null && Number.isFinite(rssi) && rssi >= -127 && rssi <= 0;
  const locatedDevices = devices.filter(device => device.estimate);
  const sx = (x: number) => 72 + x * 336;
  const sy = (y: number) => 130 + y * 310;
  return (
    <div className="bg-[#080d22] px-3 py-4 sm:px-6">
      <svg viewBox="0 0 480 480" className="block w-full max-w-[900px] mx-auto" role="group" aria-label="Calibrated proximity map showing estimated device positions relative to both sensor nodes. Distances require a measured sensor layout.">
        <defs>
          <pattern id="proximity-grid" width="30" height="30" patternUnits="userSpaceOnUse"><path d="M30 0H0V30" fill="none" stroke="#17213a" strokeWidth="1" /></pattern>
          {locatedDevices.map(device => <radialGradient key={device.id} id={`proximity-glow-${device.id}`}>
            <stop offset="0%" stopColor={stateStyle[device.state].dot} stopOpacity="0.75" />
            <stop offset="45%" stopColor={stateStyle[device.state].dot} stopOpacity="0.28" />
            <stop offset="100%" stopColor={stateStyle[device.state].dot} stopOpacity="0" />
          </radialGradient>)}
        </defs>
        <rect x="0" y="0" width="480" height="480" fill="url(#proximity-grid)" />
        <text x="18" y="24" fill="#C4B5FD" fontSize="14" fontWeight="700">Live signal field · CHANNEL {locatedDevices[0]?.reading?.channel_a ?? '—'}</text>
        {[60, 110, 160].map((radius, index) => <g key={radius}>
          <circle cx="240" cy="235" r={radius} fill="none" stroke={index === 2 ? '#8B5CF6' : '#3B82F6'} strokeDasharray="5 6" opacity="0.7" />
          <text x="246" y={235 - radius + 13} fill="#60A5FA" fontSize="10">{index + 1}× range</text>
        </g>)}
        <line x1="90" y1="235" x2="390" y2="235" stroke="#A78BFA" strokeDasharray="5 5" opacity="0.6" />
        {(['A', 'B'] as const).map(id => {
          const x = id === 'A' ? 90 : 390;
          const live = nodes.some(node => node.id === id && node.status === 'LIVE');
          return <g key={id}><circle cx={x} cy="235" r="25" fill="#2e1065" stroke="#C026D3" strokeWidth="2" />
            <text x={x} y="240" textAnchor="middle" fill="white" fontSize="15" fontWeight="700">{id}</text>
            <text x={x} y="273" textAnchor="middle" fill={live ? '#34D399' : '#94A3B8'} fontSize="10">{live ? 'LIVE' : 'OFFLINE'}</text>
          </g>;
        })}
        {locatedDevices.map(device => {
          const a = device.reading?.rssi_a;
          const b = device.reading?.rssi_b;
          const freshA = valid(a) && (device.reading?.age_a_s ?? Infinity) <= 5;
          const freshB = valid(b) && (device.reading?.age_b_s ?? Infinity) <= 5;
          const sameChannel = device.reading?.channel_a != null && device.reading.channel_a === device.reading.channel_b;
          const paired = freshA && freshB && sameChannel;
          const source = paired ? 'Fresh same-channel pair' : valid(a) && valid(b) ? 'Two readings, not a fresh same-channel pair' : valid(a) ? 'Node A only' : 'Node B only';
          const color = stateStyle[device.state].dot;
          const selected = device.id === activeId;
          const estimate = device.estimate;
          const x = sx(estimate!.x);
          const y = sy(estimate!.y);
          const distanceA = estimate ? Math.hypot(estimate.x, estimate.y) : null;
          const distanceB = estimate ? Math.hypot(1 - estimate.x, estimate.y) : null;
          return (
            <g key={device.id} role="button" tabIndex={0} aria-label={`Signal ${device.label}, ${source}, ${stateStyle[device.state].text}`} onClick={() => onSelect(device)} onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(device); }
            }} className="cursor-pointer focus:outline focus:outline-2 focus:outline-white">
              <title>{`${device.label} · ${device.bssid} · ${source}; A: ${a ?? 'unseen'} dBm, B: ${b ?? 'unseen'} dBm.`}</title>
              {estimate && <><circle cx={x} cy={y} r="70" fill={`url(#proximity-glow-${device.id})`} />
                <line x1="90" y1="235" x2={x} y2={y} stroke={color} strokeDasharray="3 4" opacity="0.55" />
                <line x1="390" y1="235" x2={x} y2={y} stroke={color} strokeDasharray="3 4" opacity="0.55" /></>}
              <circle cx={x} cy={y} r={selected ? 9 : 6} fill={color} stroke="white" strokeWidth="2" opacity={freshA || freshB ? 1 : 0.3} />
              {(selected || estimate) && <g><rect x={x + 10} y={y - 22} width="105" height="42" rx="7" fill="#090d1b" stroke={color} />
                <text x={x + 18} y={y - 5} fill="white" fontSize="11" fontWeight="700">{device.label.slice(0, 14)}</text>
                <text x={x + 18} y={y + 11} fill="#CBD5E1" fontSize="10">{valid(a) ? a : b} dBm</text></g>}
              {selected && <text x={x} y={y + 38} fill="#E2E8F0" fontSize="10" textAnchor="middle" stroke="#080d22" strokeWidth="3" paintOrder="stroke">
                {distanceA != null ? `A ${distanceA.toFixed(1)} · B ${distanceB!.toFixed(1)} × baseline` : 'Position needs channel calibration'}
              </text>}
            </g>
          );
        })}
        {locatedDevices.length === 0 && <text x="240" y="365" fill="#CBD5E1" textAnchor="middle" fontSize="13">No calibrated positions yet · see observations below</text>}
        <text x="18" y="450" fill="#94A3B8" fontSize="10">Glow = estimated signal density · rings are relative only · distances shown as fractions of node baseline</text>
      </svg>
    </div>
  );
}

export default function Proximity({
  selectedDevice,
  onSelectDevice,
  clientGroupingEnabled = false,
}: {
  selectedDevice: string | null;
  onSelectDevice: (id: string) => void;
  clientGroupingEnabled?: boolean;
}) {
  const [devices, setDevices] = useState<SignalDevice[]>([]);
  const [heatmap, setHeatmap] = useState<HeatmapResponse>({ estimates: [], calibrated: false, grid_points: 0 });
  const [nodes, setNodes] = useState<NodeStatus[]>([]);
  const [filter, setFilter] = useState<DeviceFilter>('ALL');
  const [activeId, setActiveId] = useState<string | null>(selectedDevice);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mapMode, setMapMode] = useState<'signal' | 'position'>('position');
  const [baseline, setBaseline] = useState(() => typeof window === 'undefined' ? '3' : localStorage.getItem('orbit-node-baseline-m') || '3');
  const [depth, setDepth] = useState(() => typeof window === 'undefined' ? '' : localStorage.getItem('orbit-map-depth-m') || '');
  const widthM = Number(baseline);
  const depthM = Number(depth);
  const measured = widthM > 0 && depthM > 0 && Number.isFinite(widthM) && Number.isFinite(depthM);

  useEffect(() => {
    if (selectedDevice) setActiveId(normalizeMac(selectedDevice));
  }, [selectedDevice]);

  useEffect(() => {
    const load = async () => {
      try {
        const [rawDevices, rawHeatmap, health, grouping] = await Promise.all([
          api.getDevices(),
          api.getHeatmap(),
          api.getHealth(),
          clientGroupingEnabled ? fetchWithAuth('/api/client-groups') : Promise.resolve({ groups: [] }),
        ]);
        if (!Array.isArray(rawDevices)) throw new Error('Invalid device response from backend');
        if (!Array.isArray(grouping?.groups)) throw new Error('Unable to load client groups');

        const nextHeatmap: HeatmapResponse = {
          estimates: Array.isArray(rawHeatmap?.estimates) ? rawHeatmap.estimates : [],
          calibrated: Boolean(rawHeatmap?.calibrated),
          grid_points: Number(rawHeatmap?.grid_points || 0),
          readings: Array.isArray(rawHeatmap?.readings) ? rawHeatmap.readings : [],
        };
        const estimateByMac = new Map(
          nextHeatmap.estimates.map(estimate => [normalizeMac(estimate.bssid), estimate]),
        );
        const readingByMac = new Map(nextHeatmap.readings!.map(reading => [normalizeMac(reading.bssid), reading]));
        const seen = new Set<string>();
        const mapped: SignalDevice[] = [];
        for (const raw of rawDevices) {
          const id = normalizeMac(raw.mac || raw.bssid || raw.id);
          if (!id || seen.has(id)) continue;
          seen.add(id);
          const type = String(raw.device_type || raw.deviceType || 'UNKNOWN').toUpperCase();
          const stateValue = String(raw.state || 'UNKNOWN').toUpperCase();
          const state: DeviceState = ['FLAGGED', 'SUSPICIOUS', 'WATCHING'].includes(stateValue)
            ? stateValue as DeviceState
            : 'UNKNOWN';
          const bssid = formatMac(id);
          mapped.push({
            id,
            bssid,
            label: deviceLabel(raw, id, type),
            ssid: String(raw.ssid || '').trim(),
            type,
            state,
            score: Number(raw.score || 0),
            rssi: Number(raw.rssi ?? -100),
            channel: Number(raw.channel || 0),
            vendor: String(raw.vendor || 'Unknown hardware'),
            lastSeen: Number(raw.last_seen || 0),
            randomized: isRandomizedClient(id, type),
            estimate: estimateByMac.get(id),
            reading: readingByMac.get(id),
          });
        }
        mapped.sort((a, b) => Number(Boolean(b.estimate)) - Number(Boolean(a.estimate)) || b.rssi - a.rssi);
        setDevices(visibleDevices(mapped, grouping.groups));
        setHeatmap(nextHeatmap);
        setNodes(Object.entries(health?.nodes || {}).map(([id, node]: [string, any]) => ({
          id,
          status: String(node.status || 'OFFLINE').toUpperCase(),
          fps: Number(node.fps || 0),
        })));
        setError(null);
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Unable to load location telemetry');
      } finally {
        setLoading(false);
      }
    };
    load();
    const poll = window.setInterval(load, 1000);
    return () => window.clearInterval(poll);
  }, [clientGroupingEnabled]);

  const filtered = useMemo(() => devices.filter(device => {
    if (filter === 'AP') return device.type === 'AP';
    if (filter === 'CLIENT') return device.type === 'CLIENT';
    if (filter === 'THREATS') return device.state === 'FLAGGED' || device.state === 'SUSPICIOUS';
    return true;
  }), [devices, filter]);

  const located = filtered.filter(device => device.estimate);
  const projected = filtered.filter(device => !device.estimate && projectedFraction(device) != null);
  const active = filtered.find(device => device.id === normalizeMac(activeId) || device.addresses?.includes(normalizeMac(activeId))) || located[0] || projected[0] || filtered[0];
  const projection = active ? projectedFraction(active) : null;
  const liveNodes = nodes.filter(node => node.status === 'LIVE').length;
  const activeRssiA = active?.reading?.rssi_a ?? active?.estimate?.rssi_a;
  const activeRssiB = active?.reading?.rssi_b ?? active?.estimate?.rssi_b;
  const signalText = (rssi: number | null | undefined, age: number | null | undefined) =>
    rssi == null ? '—' : `${rssi} dBm${age != null && age > 5 ? ' (old)' : ''}`;

  const selectDevice = (device: SignalDevice) => {
    setActiveId(device.id);
    onSelectDevice(device.bssid);
  };

  if (loading) {
    return <div className="p-6 text-sm text-muted-foreground">Loading live RF telemetry…</div>;
  }

  return (
    <div className="px-4 py-5 sm:p-6 space-y-4 animate-fade-in max-w-5xl mx-auto">
      <div className="space-y-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-foreground">Wireless signals & proximity</h1>
            <span className={`text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full border ${heatmap.calibrated ? 'text-status-live bg-status-live-bg border-status-live/20' : 'text-status-suspicious bg-status-suspicious-bg border-status-suspicious/20'}`}>
              {heatmap.calibrated ? 'CALIBRATED' : '3 M DEMO BASELINE'}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">Two live sensors compare the same device on the same channel. Tap a dot or device to inspect its signal and estimated distance.</p>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-status-suspicious/20 bg-status-suspicious-bg px-4 py-3 text-xs text-status-suspicious">
          {error}. Showing the last successful reading.
        </div>
      )}

      {mapMode === 'position' && !heatmap.calibrated && (
        <div className="rounded-2xl border border-primary/20 bg-secondary/40 px-4 py-3 flex items-start gap-3">
          <div className="w-8 h-8 rounded-lg bg-primary/10 text-primary flex items-center justify-center flex-shrink-0">⌖</div>
          <div>
            <div className="text-sm font-semibold text-foreground">Live demo projection</div>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              The 3 m baseline compares recent same-channel readings and projects them onto the A–B line. It cannot determine depth or exact room position. A measured calibration walk is needed for a 2D estimate.
            </p>
          </div>
        </div>
      )}

      <div className="space-y-4">
        <div className="bg-card rounded-3xl border border-border/60 card-shadow overflow-hidden">
          <div className="px-5 py-3 border-b border-border/60 flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm font-semibold text-foreground">{mapMode === 'position' ? 'Proximity map' : 'Live signal comparison'}</h2>
            </div>
            <div className="flex flex-wrap gap-1" aria-label="Map view">
              {(['signal', 'position'] as const).map(mode => (
                <button key={mode} onClick={() => setMapMode(mode)} aria-pressed={mapMode === mode} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${mapMode === mode ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                  {mode === 'signal' ? 'Signals' : 'Position'}
                </button>
              ))}
            </div>
          </div>

          {mapMode === 'signal' && <SignalMap devices={filtered} nodes={nodes} activeId={active?.id} onSelect={selectDevice} />}
          {mapMode === 'position' && (
            <div className="relative bg-gradient-to-b from-[#f8f7ff] to-[#edeefe] px-4 py-6">
              <svg viewBox="0 0 480 600" className="block w-full max-w-[520px] mx-auto" role="group" aria-label="Portrait map of estimated device positions in the calibrated reference area, with Node A and Node B at opposite ends">
                <defs>
                  <pattern id="calibrated-grid" x="60" y="150" width="45" height="45" patternUnits="userSpaceOnUse">
                    <path d="M 45 0 L 0 0 0 45" fill="none" stroke="rgba(99,102,241,0.14)" strokeWidth="1" />
                  </pattern>
                  {located.map(device => (
                    <radialGradient key={device.id} id={`position-heat-${device.id}`}>
                      <stop offset="0%" stopColor={stateStyle[device.state].dot} stopOpacity="0.55" />
                      <stop offset="40%" stopColor={stateStyle[device.state].dot} stopOpacity="0.22" />
                      <stop offset="100%" stopColor={stateStyle[device.state].dot} stopOpacity="0" />
                    </radialGradient>
                  ))}
                </defs>
                <rect x="60" y="150" width="360" height="360" rx="18" fill="url(#calibrated-grid)" />
                <rect x="60" y="150" width="360" height="360" rx="18" fill="none" stroke="#A5B4FC" strokeDasharray="6 6" />
                <text x="240" y="64" fill="#312E81" fontSize="21" fontWeight="700" textAnchor="middle">Node reference area</text>
                <text x="240" y="90" fill="#475569" fontSize="14" textAnchor="middle">{measured ? `${widthM} m node spacing · ${depthM} m measured depth` : `${widthM || 3} m assumed node spacing · signal projection only`}</text>
                {[72, 144, 216].map(radius => <circle key={radius} cx="240" cy="150" r={radius} fill="none" stroke="#6366F1" strokeDasharray="5 7" opacity="0.45" />)}
                <line x1="60" y1="150" x2="420" y2="150" stroke="#A78BFA" strokeDasharray="4 5" />
                <text x="60" y="558" fill="#475569" fontSize="13">{heatmap.calibrated ? 'Calibrated zone and signal projections' : 'Signal projections along the A–B baseline'}</text>
                {(['A', 'B'] as const).map(id => {
                  const x = id === 'A' ? 60 : 420;
                  const live = nodes.some(node => node.id === id && node.status === 'LIVE');
                  return (
                    <g key={id}>
                      <title>{`Node ${id}: ${live ? 'Live' : 'Offline'}; ${id === 'A' ? 'channel hopper' : 'home channel with brief alert focus'}`}</title>
                      <circle cx={x} cy="150" r="26" fill="#6366F1" opacity="0.2" />
                      <rect x={x - 14} y="136" width="28" height="28" rx="8" fill="#6366F1" stroke="#E0E7FF" />
                      <text x={x} y="155" fill="white" textAnchor="middle" fontSize="13" fontWeight="700">{id}</text>
                      <text x={x} y="121" fill="#312E81" textAnchor="middle" fontSize="15" fontWeight="700">Node {id}</text>
                      <circle cx={x + 35} cy="150" r="4" fill={live ? '#10B981' : '#64748B'} />
                    </g>
                  );
                })}
                {located.map(device => {
                  const estimate = device.estimate!;
                  const x = 60 + estimate.x * 360;
                  const y = 150 + estimate.y * 360;
                  const style = stateStyle[device.state];
                  const selected = active?.id === device.id;
                  return (
                    <g key={device.id} onClick={() => selectDevice(device)} onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectDevice(device); }
                    }} role="button" tabIndex={0} aria-label={`Select ${device.label}, ${style.text}`} className="cursor-pointer focus:outline focus:outline-2 focus:outline-white">
                      <circle cx={x} cy={y} r="70" fill={`url(#position-heat-${device.id})`} pointerEvents="none" />
                      <circle cx={x} cy={y} r={selected ? 18 : 14} fill={style.dot} opacity="0.18" />
                      <circle cx={x} cy={y} r={selected ? 8 : 6} fill={style.dot} stroke="#F8FAFC" strokeWidth={selected ? 2 : 1} />
                      <text x={x} y={y + 25} fill="#0F172A" fontSize="14" fontWeight="600" textAnchor="middle">{device.label}</text>
                      <text x={x} y={y + 42} fill="#475569" fontSize="12" textAnchor="middle">{style.text} · estimated position</text>
                      {selected && measured && <text x={x} y={y + 58} fill="#312E81" fontSize="12" textAnchor="middle">A {Math.hypot(estimate.x * widthM, estimate.y * depthM).toFixed(1)} m · B {Math.hypot((1 - estimate.x) * widthM, estimate.y * depthM).toFixed(1)} m</text>}
                    </g>
                  );
                })}
                {projected.map(device => {
                  const fraction = projectedFraction(device)!;
                  const x = 60 + fraction * 360;
                  const color = stateStyle[device.state].dot;
                  return <g key={device.id} role="button" tabIndex={0} aria-label={`Select ${device.label}, projected signal zone`} onClick={() => selectDevice(device)} onKeyDown={event => {
                    if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectDevice(device); }
                  }} className="cursor-pointer">
                    <line x1={x} y1="150" x2={x} y2="226" stroke={color} strokeDasharray="4 4" opacity="0.65" />
                    <circle cx={x} cy="226" r={active?.id === device.id ? 11 : 7} fill={color} stroke="white" strokeWidth="2" />
                    <text x={x} y="250" fill="#0F172A" fontSize="15" fontWeight="600" textAnchor="middle">{device.label.slice(0, 12)}</text>
                    <text x={x} y="269" fill="#475569" fontSize="13" textAnchor="middle">CH {device.reading?.channel_a} · {Math.round(Math.max(device.reading?.age_a_s ?? 0, device.reading?.age_b_s ?? 0))}s old</text>
                  </g>;
                })}
              </svg>
              {located.length === 0 && projected.length === 0 && (
                <div className="absolute bottom-14 inset-x-4 text-center text-sm text-slate-600 pointer-events-none">Waiting for both nodes to hear the same device on one channel.</div>
              )}
            </div>
          )}
          {mapMode === 'position' && <div className="px-5 py-3 border-b border-border/60 flex flex-wrap gap-3 text-xs text-muted-foreground">
            <label>A–B spacing (m, assumed until measured) <input aria-label="Node spacing in metres" className="ml-2 w-20 rounded border border-border bg-background px-2 py-1 text-foreground" type="number" min="0" step="0.1" value={baseline} onChange={event => { setBaseline(event.target.value); localStorage.setItem('orbit-node-baseline-m', event.target.value); }} /></label>
            {heatmap.calibrated && <label>Measured map depth (m) <input aria-label="Measured map depth in metres" className="ml-2 w-20 rounded border border-border bg-background px-2 py-1 text-foreground" type="number" min="0" step="0.1" value={depth} onChange={event => { setDepth(event.target.value); localStorage.setItem('orbit-map-depth-m', event.target.value); }} /></label>}
            <span>Signal projection shows an approximate position along A–B only. Measure both dimensions for calibrated metre distances.</span>
          </div>}
          <div className="px-5 py-3 border-b border-border/60 flex flex-wrap items-center justify-between gap-3 text-xs">
            <div><span className="font-semibold">{active?.label || 'No device selected'}</span><span className="text-muted-foreground"> · CH {active?.channel || '—'} · A {signalText(activeRssiA, active?.reading?.age_a_s)} · B {signalText(activeRssiB, active?.reading?.age_b_s)}</span></div>
            <div className="text-muted-foreground">{liveNodes}/{nodes.length || 0} nodes live · {located.length} calibrated · {projected.length} projected</div>
          </div>
          {mapMode === 'signal' && (
            <div className="px-5 py-3 text-xs text-muted-foreground border-b border-border/60 space-y-1">
              <p>Bright dots are fresh; faded dots are old. A connecting line appears only for fresh readings of the same address on the same channel, not a physical path.</p>
              <p>Blue: observed · amber: suspicious · red: flagged. Select a dot or a device below for details.</p>
            </div>
          )}
          {mapMode === 'position' && heatmap.calibrated && (
            <div className="px-5 py-3 text-xs text-muted-foreground border-b border-border/60 space-y-1">
              <p>View refreshes every second. Node A sweeps channels; Node B can briefly focus on an alerted channel. Distances appear after you enter measured node spacing and map depth.</p>
              <p>Blue: observed · amber: suspicious · red: flagged. Glow highlights a position; it does not measure radio coverage.</p>
            </div>
          )}
          <div>
            <div className="px-5 pt-4 pb-2 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold">Shown devices & groups ({filtered.length})</h3>
              <div className="flex flex-wrap gap-1" aria-label="Device filter">
                {(['ALL', 'AP', 'CLIENT', 'THREATS'] as const).map(value => (
                  <button key={value} onClick={() => setFilter(value)} aria-pressed={filter === value} className={`px-2.5 py-1 rounded-lg text-xs font-semibold ${filter === value ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                    {value === 'ALL' ? 'All' : value === 'CLIENT' ? 'Clients' : value === 'THREATS' ? 'Threats' : 'APs'}
                  </button>
                ))}
              </div>
            </div>
            <div className="divide-y divide-border/60">
              {filtered.map(device => {
                const style = stateStyle[device.state];
                return (
                  <button key={device.id} onClick={() => selectDevice(device)} className={`w-full text-left px-5 py-3.5 flex items-center gap-4 hover:bg-muted/40 transition-colors ${active?.id === device.id ? 'bg-secondary/30' : ''}`}>
                    <span className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ background: style.dot }} />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground truncate">{device.label}</span>
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-border text-muted-foreground">{device.type}</span>
                        {device.randomized && <span className="text-[9px] font-bold px-1.5 py-0.5 rounded border border-violet-500/30 text-violet-500 bg-violet-500/10">RANDOMIZED</span>}
                      </div>
                      <div className="text-[11px] font-mono text-muted-foreground mt-0.5">{device.bssid} · CH {device.channel || '—'} · {ageLabel(device.lastSeen)}</div>
                      <div className="text-xs text-muted-foreground mt-1">{style.text} · {device.estimate ? 'Calibrated zone' : projectedFraction(device) != null ? 'Signal projection' : 'Signal only'}</div>
                      {device.addresses && <div className="text-xs text-muted-foreground mt-1">Suggested group · signal from {device.bssid}</div>}
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-right text-xs flex-shrink-0">
                      {(['A', 'B'] as const).map(id => {
                        const rssi = id === 'A' ? device.reading?.rssi_a : device.reading?.rssi_b;
                        return <div key={id}><div className="text-muted-foreground">Node {id}</div><div className="font-semibold">{rssi == null ? 'Not heard' : `${rssi} dBm`}</div></div>;
                      })}
                    </div>
                  </button>
                );
              })}
              {filtered.length === 0 && <div className="p-10 text-center text-sm text-muted-foreground">No recent devices match this filter.</div>}
            </div>
          </div>
        </div>

        <div className="bg-card rounded-3xl border border-border/60 card-shadow p-5">
          <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground mb-4">Selected device</div>
          {active ? (
            <div className="space-y-4">
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-lg font-bold text-foreground">{active.label}</h3>
                  <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full border ${stateStyle[active.state].badge}`}>{stateStyle[active.state].text}</span>
                </div>
                <p className="text-xs font-mono text-muted-foreground mt-1">{active.bssid}</p>
                {active.addresses && <p className="text-xs text-muted-foreground mt-2">Suggested group, not a confirmed identity. Member addresses: {active.addresses.map(formatMac).join(', ')}. Signal readings are from {active.bssid}.</p>}
              </div>
              <div className="space-y-2 text-xs">
                {[
                  ['Type', active.type],
                  ['Vendor', active.vendor],
                  ['Last signal', Number.isFinite(active.rssi) ? `${active.rssi} dBm` : 'Unavailable'],
                  ['Channel', active.channel || '—'],
                  ['Last seen', ageLabel(active.lastSeen)],
                  ['Node A RSSI', activeRssiA == null ? 'Not available' : `${activeRssiA} dBm`],
                  ['Node A reading age', active.reading?.age_a_s == null ? 'Not available' : `${active.reading.age_a_s.toFixed(1)} s`],
                  ['Node B RSSI', activeRssiB == null ? 'Not available' : `${activeRssiB} dBm`],
                  ['Node B reading age', active.reading?.age_b_s == null ? 'Not available' : `${active.reading.age_b_s.toFixed(1)} s`],
                  ['Reference position', active.estimate ? `x ${active.estimate.x.toFixed(2)}, y ${active.estimate.y.toFixed(2)}` : 'Not available'],
                  ['Distance from Node A', active.estimate && measured ? `~${Math.hypot(active.estimate.x * widthM, active.estimate.y * depthM).toFixed(1)} m (calibrated estimate)` : projection != null && widthM > 0 ? `~${(projection * widthM).toFixed(1)} m along A–B (signal projection)` : 'Needs paired live readings'],
                  ['Distance from Node B', active.estimate && measured ? `~${Math.hypot((1 - active.estimate.x) * widthM, active.estimate.y * depthM).toFixed(1)} m (calibrated estimate)` : projection != null && widthM > 0 ? `~${((1 - projection) * widthM).toFixed(1)} m along A–B (signal projection)` : 'Needs paired live readings'],
                  ['Location', positionText(active)],
                ].map(([label, value]) => (
                  <div key={label} className="flex items-start justify-between gap-4 py-2 border-b border-border/60">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-medium text-foreground text-right">{value}</span>
                  </div>
                ))}
              </div>
              {active.randomized && (
                <div className="rounded-xl border border-violet-500/20 bg-violet-500/5 p-3 text-xs text-muted-foreground leading-relaxed">
                  This is a privacy-randomized client address. It may rotate and cannot be safely linked to another address without stronger evidence.
                </div>
              )}
            </div>
          ) : (
            <div className="text-sm text-muted-foreground">Select a device to inspect its telemetry.</div>
          )}
        </div>
      </div>
    </div>
  );
}

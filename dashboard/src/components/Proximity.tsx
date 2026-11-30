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

// shortcut: this session measured a 2m by 1m area, store layout with the grid before using another layout.
function distanceToNode(estimate: HeatmapEstimate, node: 'A' | 'B'): string {
  return `~${Math.hypot((estimate.x - (node === 'A' ? 0 : 1)) * 2, estimate.y).toFixed(1)} m`;
}

function positionText(device: SignalDevice): string {
  if (device.estimate) return 'Estimated from calibration';
  const reasons = {
    outside_calibration: 'Outside sampled signal range — measure a calibration point here',
    waiting_for_nodes: 'Waiting for readings less than 5 seconds old from both nodes',
    not_calibrated: 'Calibration needed',
    uncalibrated_device: 'This device has not been calibrated',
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

function SignalMap({ devices, activeId, onSelect }: {
  devices: SignalDevice[]; activeId?: string; onSelect: (device: SignalDevice) => void;
}) {
  const sx = (rssi: number) => 90 + ((rssi + 127) / 127) * 560;
  const sy = (rssi: number) => 380 - ((rssi + 127) / 127) * 310;
  const valid = (rssi: number | null | undefined): rssi is number =>
    rssi != null && Number.isFinite(rssi) && rssi >= -127 && rssi <= 0;
  return (
    <div className="bg-slate-950 overflow-x-auto">
      <svg viewBox="0 0 800 555" className="block w-full min-w-[560px]" role="group" aria-label="Named networks and grouped-client signal map. Axes show RSSI in dBm, not physical positions or distances.">
        <text x="90" y="30" fill="#E2E8F0" fontSize="15" fontWeight="600">Named networks & client groups</text>
        <text x="90" y="49" fill="#94A3B8" fontSize="11">Stronger at A → · stronger at B ↑ · equal signal readings overlap</text>
        <rect x="90" y="70" width="560" height="310" fill="none" stroke="#475569" />
        {[-120, -90, -60, -30, 0].map(value => (
          <g key={value}>
            <line x1={sx(value)} y1="70" x2={sx(value)} y2="380" stroke="#1E293B" />
            <line x1="90" y1={sy(value)} x2="650" y2={sy(value)} stroke="#1E293B" />
            <text x={sx(value)} y="398" fill="#94A3B8" fontSize="10" textAnchor="middle">{value}</text>
            <text x="78" y={sy(value) + 4} fill="#94A3B8" fontSize="10" textAnchor="end">{value}</text>
          </g>
        ))}
        <text x="370" y="420" fill="#CBD5E1" fontSize="12" textAnchor="middle">Node A signal (dBm)</text>
        <text x="25" y="225" fill="#CBD5E1" fontSize="12" textAnchor="middle" transform="rotate(-90 25 225)">Node B signal (dBm)</text>
        <text x="720" y="49" fill="#94A3B8" fontSize="11" textAnchor="middle">B only</text>
        <rect x="705" y="70" width="30" height="310" rx="8" fill="#0F172A" />
        <text x="90" y="443" fill="#94A3B8" fontSize="11">A only · horizontal position shows its RSSI</text>
        <rect x="90" y="450" width="560" height="30" rx="8" fill="#0F172A" />
        <text x="90" y="501" fill="#94A3B8" fontSize="11">Latest signal · sensor detail unavailable</text>
        <rect x="90" y="508" width="560" height="30" rx="8" fill="#0F172A" />
        <text x="720" y="501" fill="#94A3B8" fontSize="10" textAnchor="middle">No RSSI</text>
        {devices.map(device => {
          const a = device.reading?.rssi_a;
          const b = device.reading?.rssi_b;
          let x: number, y: number, source: string;
          if (valid(a) && valid(b)) { x = sx(a); y = sy(b); source = 'Both nodes'; }
          else if (valid(a)) { x = sx(a); y = 465; source = 'Node A only'; }
          else if (valid(b)) { x = 720; y = sy(b); source = 'Node B only'; }
          else if (valid(device.rssi)) { x = sx(device.rssi); y = 523; source = 'Latest reported signal'; }
          else { x = 720; y = 523; source = 'No signal level reported'; }
          const color = stateStyle[device.state].dot;
          const selected = device.id === activeId;
          return (
            <g key={device.id} role="button" tabIndex={0} aria-label={`Signal ${device.label}, ${source}, ${stateStyle[device.state].text}`} onClick={() => onSelect(device)} onKeyDown={event => {
              if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect(device); }
            }} className="cursor-pointer focus:outline focus:outline-2 focus:outline-white">
              <title>{`${device.label} · ${device.bssid} · ${source}; A: ${a ?? 'unseen'} dBm, B: ${b ?? 'unseen'} dBm. Select the device list to inspect overlapping signals.`}</title>
              <circle cx={x} cy={y} r={selected ? 17 : 10} fill={color} opacity="0.18" />
              <circle cx={x} cy={y} r={selected ? 7 : 4} fill={color} stroke={selected ? 'white' : '#020617'} strokeWidth="1.5" />
              {selected && <text x={x} y={y - 22} fill="#E2E8F0" fontSize="11" textAnchor="middle" stroke="#020617" strokeWidth="3" paintOrder="stroke">{device.label}</text>}
            </g>
          );
        })}
        {devices.length === 0 && <text x="370" y="225" fill="#94A3B8" textAnchor="middle" fontSize="14">No recent signals match this filter.</text>}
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
  const [mapMode, setMapMode] = useState<'signal' | 'position'>('signal');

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
  const active = filtered.find(device => device.id === normalizeMac(activeId) || device.addresses?.includes(normalizeMac(activeId))) || filtered[0];
  const liveNodes = nodes.filter(node => node.status === 'LIVE').length;
  const activeRssiA = active?.reading?.rssi_a ?? active?.estimate?.rssi_a;
  const activeRssiB = active?.reading?.rssi_b ?? active?.estimate?.rssi_b;

  const selectDevice = (device: SignalDevice) => {
    setActiveId(device.id);
    onSelectDevice(device.bssid);
  };

  if (loading) {
    return <div className="p-6 text-sm text-muted-foreground">Loading live RF telemetry…</div>;
  }

  return (
    <div className="p-6 space-y-5 animate-fade-in max-w-7xl mx-auto">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-foreground">Wireless signals & proximity</h1>
            <span className={`text-[10px] font-bold tracking-wider px-2 py-0.5 rounded-full border ${heatmap.calibrated ? 'text-status-live bg-status-live-bg border-status-live/20' : 'text-status-suspicious bg-status-suspicious-bg border-status-suspicious/20'}`}>
              {mapMode === 'signal' ? 'SIGNAL VIEW' : heatmap.calibrated ? 'CALIBRATED' : 'NOT CALIBRATED'}
            </span>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Named Wi-Fi networks and suggested client groups heard in the last five minutes. Ungrouped clients are hidden.
          </p>
        </div>
        <div className="flex items-center gap-1 bg-card border border-border/70 rounded-xl p-1">
          {(['ALL', 'AP', 'CLIENT', 'THREATS'] as const).map(value => (
            <button
              key={value}
              onClick={() => setFilter(value)}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${filter === value ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground hover:bg-muted'}`}
            >
              {value === 'ALL' ? 'All' : value === 'CLIENT' ? 'Clients' : value === 'THREATS' ? 'Threats' : 'Access Points'}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-status-suspicious/20 bg-status-suspicious-bg px-4 py-3 text-xs text-status-suspicious">
          {error}. Showing the last successful reading.
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        {[
          ['Devices & groups shown', devices.length],
          [mapMode === 'signal' ? 'Signals on map' : 'Located now', mapMode === 'signal' ? filtered.length : located.length],
          ['Calibration points', heatmap.grid_points],
          ['Sensor nodes live', `${liveNodes}/${nodes.length || 0}`],
        ].map(([label, value]) => (
          <div key={label} className="bg-card rounded-2xl border border-border/60 p-4 card-shadow">
            <div className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">{label}</div>
            <div className="text-2xl font-bold text-foreground mt-1 tabular-nums">{value}</div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {(['A', 'B'] as const).map(id => {
          const node = nodes.find(item => item.id === id);
          const rssi = id === 'A' ? activeRssiA : activeRssiB;
          return <div key={id} className="flex items-center gap-3 rounded-xl border border-border bg-card p-4">
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary text-primary-foreground font-bold">{id}</span>
            <div className="flex-1"><div className="font-semibold text-sm">Node {id} · {node?.status === 'LIVE' ? 'Live' : 'Offline'}</div>
              <div className="text-xs text-muted-foreground">{rssi == null ? 'Selected device not heard here' : `Selected signal: ${rssi} dBm`}</div></div>
            <div className="text-right text-sm font-semibold">{active?.estimate ? distanceToNode(active.estimate, id) : 'Distance unavailable'}<div className="text-xs font-normal text-muted-foreground">{active?.estimate ? 'Estimated to selected device' : 'No supported calibrated position'}</div></div>
          </div>;
        })}
      </div>

      {mapMode === 'position' && !heatmap.calibrated && (
        <div className="rounded-2xl border border-status-suspicious/30 bg-status-suspicious-bg/50 p-5 flex items-start gap-3">
          <div className="w-9 h-9 rounded-xl bg-status-suspicious/10 text-status-suspicious flex items-center justify-center flex-shrink-0">⌖</div>
          <div>
            <div className="text-sm font-semibold text-foreground">Location is intentionally unavailable</div>
            <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
              RSSI is not distance, and two identical copied values cannot triangulate a device. Record at least three known calibration points with simultaneous Node A and Node B readings; until then this page shows signal observations only.
            </p>
          </div>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5">
        <div className="xl:col-span-2 bg-card rounded-3xl border border-border/60 card-shadow overflow-hidden">
          <div className="px-5 py-4 border-b border-border/60 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-foreground">{mapMode === 'signal' ? 'Named devices & grouped clients' : heatmap.calibrated ? 'Calibrated position map' : 'Recent signal observations'}</h2>
              <p className="text-xs text-muted-foreground mt-0.5">{mapMode === 'signal' ? `${filtered.length} observed addresses · no minimum signal-strength filter` : `${located.length} positioned · ${filtered.length - located.length} without a position`}</p>
              <div className="flex flex-wrap gap-2 mt-3" aria-label="Map view">
                {(['signal', 'position'] as const).map(mode => (
                  <button key={mode} onClick={() => setMapMode(mode)} aria-pressed={mapMode === mode} className={`rounded-lg px-3 py-1.5 text-xs font-semibold ${mapMode === mode ? 'bg-primary text-primary-foreground' : 'bg-muted text-muted-foreground'}`}>
                    {mode === 'signal' ? 'Device signals' : 'Calibrated position'}
                  </button>
                ))}
              </div>
            </div>
            <div className="flex gap-3 text-[10px] text-muted-foreground">
              {nodes.map(node => (
                <span key={node.id} className="flex items-center gap-1.5">
                  <span className={`w-1.5 h-1.5 rounded-full ${node.status === 'LIVE' ? 'bg-status-live' : 'bg-muted-foreground'}`} />
                  Node {node.id} · {node.fps.toFixed(1)} fps
                </span>
              ))}
            </div>
          </div>

          {mapMode === 'signal' && <SignalMap devices={filtered} activeId={active?.id} onSelect={selectDevice} />}
          {mapMode === 'position' && heatmap.calibrated && (
            <div className="relative bg-slate-950 overflow-x-auto">
              <svg viewBox="0 0 800 500" className="block w-full min-w-[560px]" role="group" aria-label="Estimated device positions in the measured 2 metre by 1 metre area, with Node A and Node B 2 metres apart">
                <defs>
                  <pattern id="calibrated-grid" x="80" y="100" width="80" height="80" patternUnits="userSpaceOnUse">
                    <path d="M 80 0 L 0 0 0 80" fill="none" stroke="rgba(148,163,184,0.14)" strokeWidth="1" />
                  </pattern>
                  {located.map(device => (
                    <radialGradient key={device.id} id={`position-heat-${device.id}`}>
                      <stop offset="0%" stopColor={stateStyle[device.state].dot} stopOpacity="0.55" />
                      <stop offset="40%" stopColor={stateStyle[device.state].dot} stopOpacity="0.22" />
                      <stop offset="100%" stopColor={stateStyle[device.state].dot} stopOpacity="0" />
                    </radialGradient>
                  ))}
                </defs>
                <rect x="80" y="100" width="640" height="320" fill="url(#calibrated-grid)" />
                <rect x="80" y="100" width="640" height="320" fill="none" stroke="#6366F1" strokeDasharray="6 6" />
                <path d="M80 60v12 M80 66H720 M720 60v12" fill="none" stroke="#94A3B8" />
                <text x="400" y="53" fill="#CBD5E1" fontSize="12" textAnchor="middle">2.0 m measured between sensors</text>
                <path d="M750 100h12 M756 100V420 M750 420h12" fill="none" stroke="#64748B" />
                <text x="775" y="260" fill="#94A3B8" fontSize="11" textAnchor="middle" transform="rotate(90 775 260)">1.0 m reference depth</text>
                <text x="80" y="475" fill="#94A3B8" fontSize="11">Local reference area · each grid square = 0.25 m</text>
                {active?.estimate && (['A', 'B'] as const).map(node => {
                  const x = 80 + active.estimate!.x * 640;
                  const y = 100 + active.estimate!.y * 320;
                  const nodeX = node === 'A' ? 80 : 720;
                  return (
                    <g key={node}>
                      <line x1={nodeX} y1="100" x2={x} y2={y} stroke="#94A3B8" strokeDasharray="4 6" opacity="0.6" />
                      <text x={(nodeX + x) / 2 + (node === 'A' ? -8 : 8)} y={(100 + y) / 2} textAnchor={node === 'A' ? 'end' : 'start'} fill="#E2E8F0" fontSize="12" stroke="#020617" strokeWidth="4" paintOrder="stroke">{distanceToNode(active.estimate!, node)}</text>
                    </g>
                  );
                })}
                {(['A', 'B'] as const).map(id => {
                  const x = id === 'A' ? 80 : 720;
                  const live = nodes.some(node => node.id === id && node.status === 'LIVE');
                  return (
                    <g key={id}>
                      <title>{`Node ${id}: ${live ? 'Live' : 'Offline'}; ${id === 'A' ? 'channel hopper' : 'fixed channel'}`}</title>
                      <circle cx={x} cy="100" r="21" fill="#6366F1" opacity="0.2" />
                      <rect x={x - 12} y="88" width="24" height="24" rx="6" fill="#6366F1" stroke="#E0E7FF" />
                      <text x={x} y="104" fill="white" textAnchor="middle" fontSize="12" fontWeight="700">{id}</text>
                      <text x={x} y="28" fill="#E2E8F0" textAnchor="middle" fontSize="14" fontWeight="600">Node {id}</text>
                      <circle cx={x - 28} cy="43" r="3" fill={live ? '#10B981' : '#64748B'} />
                      <text x={x + 4} y="47" fill="#94A3B8" textAnchor="middle" fontSize="10">{live ? 'Live' : 'Offline'}</text>
                    </g>
                  );
                })}
                {located.map(device => {
                  const estimate = device.estimate!;
                  const x = 80 + estimate.x * 640;
                  const y = 100 + estimate.y * 320;
                  const style = stateStyle[device.state];
                  const selected = active?.id === device.id;
                  return (
                    <g key={device.id} onClick={() => selectDevice(device)} onKeyDown={event => {
                      if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); selectDevice(device); }
                    }} role="button" tabIndex={0} aria-label={`Select ${device.label}, ${style.text}`} className="cursor-pointer focus:outline focus:outline-2 focus:outline-white">
                      <circle cx={x} cy={y} r="84" fill={`url(#position-heat-${device.id})`} pointerEvents="none" />
                      <circle cx={x} cy={y} r={selected ? 18 : 14} fill={style.dot} opacity="0.18" />
                      <circle cx={x} cy={y} r={selected ? 8 : 6} fill={style.dot} stroke="#F8FAFC" strokeWidth={selected ? 2 : 1} />
                      <text x={x} y={y + 25} fill="#E2E8F0" fontSize="10" textAnchor="middle">{device.label}</text>
                      <text x={x} y={y + 38} fill="#94A3B8" fontSize="9" textAnchor="middle">{style.text} · estimated position</text>
                    </g>
                  );
                })}
              </svg>
              {located.length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center text-sm text-slate-400 pointer-events-none">No positioned devices in this view.</div>
              )}
            </div>
          )}
          {mapMode === 'signal' && (
            <div className="px-5 py-3 text-xs text-muted-foreground border-b border-border/60 space-y-1">
              <p>This map uses received signal strength across the full reported range (−127 to 0 dBm), not a room-size limit.</p>
              <p>Chart positions represent signal readings, not metres or directions. One-sensor signals have their own lanes. Older readings remain visible with their age in the device details.</p>
              <p>Blue: observed · amber: suspicious · red: flagged. Select any address below to inspect overlapping signals.</p>
            </div>
          )}
          {mapMode === 'position' && heatmap.calibrated && (
            <div className="px-5 py-3 text-xs text-muted-foreground border-b border-border/60 space-y-1">
              <p>View refreshes every second. Node A readings arrive once per channel sweep. Distances are estimates within the sampled calibration area.</p>
              <p>Blue: observed · amber: suspicious · red: flagged. Glow highlights a position; it does not measure radio coverage.</p>
            </div>
          )}
          <div>
            <h3 className="px-5 pt-4 pb-2 text-sm font-semibold">Shown devices & groups ({filtered.length})</h3>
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
                      <div className="text-xs text-muted-foreground mt-1">{style.text} · {positionText(device)}</div>
                      {device.addresses && <div className="text-xs text-muted-foreground mt-1">Suggested group · signal from {device.bssid}</div>}
                    </div>
                    <div className="grid grid-cols-2 gap-4 text-right text-xs flex-shrink-0">
                      {(['A', 'B'] as const).map(id => {
                        const rssi = id === 'A' ? device.reading?.rssi_a : device.reading?.rssi_b;
                        return <div key={id}><div className="text-muted-foreground">Node {id}</div><div className="font-semibold">{device.estimate ? distanceToNode(device.estimate, id) : 'Unavailable'}</div><div className="text-[10px] text-muted-foreground">{rssi == null ? 'Not heard' : `${rssi} dBm`}</div></div>;
                      })}
                    </div>
                  </button>
                );
              })}
              {filtered.length === 0 && <div className="p-10 text-center text-sm text-muted-foreground">No recent devices match this filter.</div>}
            </div>
          </div>
        </div>

        <div className="bg-card rounded-3xl border border-border/60 card-shadow p-5 h-fit">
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
                  ['Distance to Node A (est.)', active.estimate ? distanceToNode(active.estimate, 'A') : 'Not available'],
                  ['Distance to Node B (est.)', active.estimate ? distanceToNode(active.estimate, 'B') : 'Not available'],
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

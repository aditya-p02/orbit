import { useEffect, useState } from 'react';

interface Observation { address: string; requested_ssids: string[]; channels: number[]; }
interface Group { id: string; label: string; addresses: string[]; evidence: string[]; observations: Observation[];
  edges: { source: string; target: string; strength: string; points: number }[]; }
interface ClientData {
  observed_addresses: number; estimated_devices: { lower: number; upper: number };
  identities: { address: string; name: string; label: string }[];
  groups: Group[]; unresolved: Group[];
  classes: { id: string; description: string; lower: number; upper: number; similar_fingerprint_classes: string[] }[];
}

export default function Clients() {
  const [data, setData] = useState<ClientData | null>(null);
  const [error, setError] = useState('');
  const refresh = async () => {
    try {
      const response = await fetch('/api/client-groups', { credentials: 'include' });
      if (!response.ok) throw new Error('Client grouping is unavailable');
      setData(await response.json()); setError('');
    } catch (e) { setError(String(e)); }
  };
  useEffect(() => { void refresh(); const timer = setInterval(() => void refresh(), 3000); return () => clearInterval(timer); }, []);
  const remove = async (source: string, target: string) => {
    try {
      const response = await fetch('/api/client-groups/remove-edge', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, target }),
      });
      if (!response.ok) throw new Error('Could not remove link');
      setData(await response.json());
    } catch (e) { setError(String(e)); }
  };
  const row = (group: Group) => (
    <details key={group.id} className="rounded-xl border border-border bg-card p-4">
      <summary className="cursor-pointer text-sm font-semibold">{group.label} · {group.addresses.length} observed addresses</summary>
      <div className="mt-3 space-y-2 text-xs text-muted-foreground">
        {group.observations.map((o, i) => <p key={i}><span className="font-mono">{o.address}</span> · channels {o.channels.join(', ') || 'unavailable'} · requested SSIDs (context): {o.requested_ssids.filter(Boolean).join(', ') || 'wildcard/unavailable'}</p>)}
        {group.edges.map(e => <div key={e.source + e.target} className="flex items-center gap-3"><span className="rounded border border-border px-2 py-1">{e.strength} · {e.points} evidence points</span><button className="underline" onClick={() => void remove(e.source, e.target)}>Remove link {e.source} → {e.target}</button></div>)}
        {Array.from(new Set(group.evidence)).map(e => <p key={e}>{e}</p>)}
      </div>
    </details>
  );
  return <div className="space-y-4">
    <h1 className="text-xl font-bold">Clients</h1>
    <p className="text-sm text-muted-foreground">Session-only address grouping. Estimates describe observed activity, not people. Existing alerts and device lists are unchanged.</p>
    {error && <p role="alert" className="text-sm text-status-suspicious">{error}</p>}
    {!data ? <p>Loading client observations…</p> : <>
      <div className="rounded-2xl border border-border bg-card p-4">Observed addresses: {data.observed_addresses} · Estimated devices: {data.estimated_devices.lower}–{data.estimated_devices.upper}</div>
      {data.identities.map(i => <div key={i.address} className="rounded-xl border border-border bg-card p-4">{i.name} · operator-confirmed · <span className="font-mono">{i.address}</span></div>)}
      {data.groups.filter(g => g.label === 'probable').map(row)}
      {data.groups.filter(g => g.label === 'possible').map(row)}
      <details className="rounded-xl border border-border p-4"><summary className="cursor-pointer">Unresolved observations ({data.unresolved.reduce((n, g) => n + g.addresses.length, 0)} addresses)</summary><div className="mt-3 space-y-2">{data.unresolved.map(row)}</div></details>
      <details className="rounded-xl border border-border p-4"><summary className="cursor-pointer">Fingerprint classes and similar-class suggestions</summary>{data.classes.map(c => <p key={c.id} className="mt-2 text-xs text-muted-foreground">{c.id.slice(0, 12)} · {c.description} · range {c.lower}–{c.upper} · similar classes: {c.similar_fingerprint_classes.map(id => id.slice(0, 12)).join(', ') || 'none'}</p>)}</details>
    </>}
  </div>;
}

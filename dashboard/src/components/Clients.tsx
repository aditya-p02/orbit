import { useEffect, useState } from 'react';
import { addressLabel, reasonText, groupTitle, evidenceText } from '../lib/clientGroupingText';

interface Observation {
  address: string; requested_ssids: string[]; channels: number[];
  rssi: Record<string, { median: number; count: number }>;
}
interface Group {
  id: string; label: string; addresses: string[]; evidence: string[]; observations: Observation[]; reasons?: string[];
  edges: { source: string; target: string; strength: string; points: number }[];
}
interface ClientData {
  observed_addresses: number; estimated_devices: { lower: number; upper: number };
  identities: { address: string; name: string; label: string }[];
  groups: Group[]; unresolved: Group[];
  classes: { id: string; addresses: string[]; lower: number; upper: number; similar_fingerprint_classes: string[] }[];
}

export default function Clients() {
  const [data, setData] = useState<ClientData | null>(null);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState(false);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      try {
        const response = await fetch('/api/client-groups', { credentials: 'include' });
        if (!response.ok) throw new Error('Could not refresh client activity. Check that the backend is running.');
        const result: ClientData = await response.json();
        if (active) { setData(result); setError(''); }
      } catch (e) { if (active) setError(e instanceof Error ? e.message : 'Could not refresh client activity.'); }
    };
    void refresh(); const timer = setInterval(() => void refresh(), 3000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const remove = async (source: string, target: string) => {
    setRemoving(true);
    try {
      const response = await fetch('/api/client-groups/remove-edge', {
        method: 'POST', credentials: 'include', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ source, target }),
      });
      if (!response.ok) throw new Error('Could not separate these addresses. Please try again.');
      setData(await response.json()); setError('');
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not separate these addresses.'); }
    finally { setRemoving(false); }
  };
  const addresses = (group: Group) => group.addresses.map(address => {
    const obs = group.observations.filter(o => o.address === address);
    const channels = Array.from(new Set(obs.flatMap(o => o.channels))).sort((a, b) => a - b);
    const names = Array.from(new Set(obs.flatMap(o => o.requested_ssids).filter(Boolean)));
    const nodes = Array.from(new Set(obs.flatMap(o => Object.keys(o.rssi)))).sort();
    return <div key={address} className="border-t border-border/60 py-3 text-sm">
      <p className="font-mono text-foreground">{addressLabel(address)}</p>
      <p className="mt-1 text-xs text-muted-foreground">Heard by {nodes.map(n => `Node ${n}`).join(' and ') || 'an unknown sensor'} · Wi-Fi channels {channels.join(', ') || 'unavailable'}</p>
      <p className="mt-1 text-xs text-muted-foreground">{names.length ? `Searched for: ${names.join(', ')}. A network name is not a phone name.` : 'Searched for available Wi-Fi without naming a particular network.'}</p>
    </div>;
  });
  const grouped = (group: Group) => <details key={group.id} className="rounded-2xl border border-border bg-card p-4">
    <summary className="cursor-pointer text-sm font-semibold">{groupTitle(group.label)} · {group.addresses.length} addresses</summary>
    <p className="mt-3 text-sm text-muted-foreground">These addresses may belong to one device. This is a suggestion, not a confirmed identity.</p>
    <div className="mt-3 flex flex-wrap gap-2">{Array.from(new Set(group.evidence.map(evidenceText).filter(Boolean))).map(e => <span key={e} className="rounded-lg border border-primary/20 bg-primary/5 px-2 py-1 text-xs">{e}</span>)}</div>
    <div className="mt-3">{addresses(group)}</div>
    {group.edges.map(e => <div key={e.source + e.target} className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground"><span>{addressLabel(e.source)} ↔ {addressLabel(e.target)}</span><button disabled={removing} className="rounded-lg border border-border px-3 py-2 text-foreground hover:bg-muted disabled:opacity-50" onClick={() => void remove(e.source, e.target)}>Separate these addresses</button></div>)}
    <details className="mt-3 text-xs text-muted-foreground"><summary className="cursor-pointer">Technical evidence</summary>{Array.from(new Set(group.evidence)).map(e => <p key={e} className="mt-1">{e}</p>)}</details>
  </details>;
  const confirmed = new Set(data?.identities.map(i => i.address) || []);
  const unresolved = data?.unresolved.filter(g => !g.addresses.every(a => confirmed.has(a))) || [];
  const waiting = unresolved.reduce((n, g) => n + g.addresses.length, 0);
  const range = (lower: number, upper: number) => lower === upper ? String(lower) : `${lower}–${upper}`;
  return <div className="space-y-5">
    <div><h1 className="text-xl font-bold">Client address grouping</h1><p className="mt-2 max-w-3xl text-sm text-muted-foreground">One phone can use several temporary Wi-Fi addresses. ORBIT compares its search messages and suggests when addresses may belong together.</p></div>
    <div className="rounded-2xl border border-primary/20 bg-primary/5 p-4 text-sm text-muted-foreground"><span className="font-semibold text-foreground">Where is my hotspot?</span> Hotspots such as ORBIT_SECURE appear under Devices. This page only analyses devices searching for Wi-Fi; it cannot automatically name your phone.</div>
    {error && <p role="alert" className="rounded-xl border border-border p-3 text-sm text-status-suspicious">{error} {data && 'Showing the last successful result.'}</p>}
    {!data ? <p role="status" className="text-sm text-muted-foreground">Listening for Wi-Fi search messages…</p> : <>
      <div className="grid gap-3 sm:grid-cols-3">{[['Wi-Fi addresses seen', data.observed_addresses, 'Addresses heard in this session window, not a count of phones.'], ['Suggested groups', data.groups.length, 'Each group links addresses that may come from one device.'], ['Addresses still separate', waiting, 'ORBIT needs more evidence before linking these addresses.']].map(([title, value, help]) => <div key={String(title)} className="rounded-2xl border border-border bg-card p-4"><p className="text-xs text-muted-foreground">{title}</p><p className="mt-2 text-2xl font-bold">{value}</p><p className="mt-2 text-xs text-muted-foreground">{help}</p></div>)}</div>
      <p className="text-sm text-muted-foreground">Rough device estimate: <span className="font-semibold text-foreground">{range(data.estimated_devices.lower, data.estimated_devices.upper)}</span>. This assumes each device keeps a consistent radio pattern and uses one address at a time. It is not a verified phone count.</p>
      {data.observed_addresses === 0 && <p className="rounded-2xl border border-border bg-card p-4 text-sm">No client search messages yet. Keep the sensors connected while your test phone searches for Wi-Fi.</p>}
      {data.identities.length > 0 && <section aria-label="Manually named addresses" className="space-y-3"><h2 className="font-semibold">Names you confirmed</h2>{data.identities.map(i => <div key={i.address} className="rounded-xl border border-border bg-card p-4"><p className="font-semibold">{i.name}</p><p className="mt-1 text-xs text-muted-foreground">Manually confirmed for {addressLabel(i.address)} only. Other addresses are not automatically assigned this name.</p></div>)}</section>}
      {data.groups.length > 0 ? <section aria-label="Suggested address groups" className="space-y-3"><h2 className="font-semibold">Addresses that may belong together</h2>{data.groups.filter(g => g.label === 'probable').map(grouped)}{data.groups.filter(g => g.label === 'possible').map(grouped)}</section> : data.observed_addresses > 0 && <div className="rounded-2xl border border-border bg-card p-4"><p className="font-semibold">No safe matches yet</p><p className="mt-1 text-sm text-muted-foreground">ORBIT has heard addresses, but has not found enough unique, consistent clues to join them. Similar signal strength or radio settings alone do not establish one device.</p></div>}
      {waiting > 0 && <details className="rounded-2xl border border-border bg-card p-4"><summary className="cursor-pointer font-semibold">Not linked yet · {waiting} addresses</summary><p className="mt-2 text-sm text-muted-foreground">Kept separate to avoid counting two different phones as one. Expand an address to see why.</p><div className="mt-3 divide-y divide-border">{unresolved.map(group => <details key={group.id} className="py-3"><summary className="cursor-pointer text-sm"><span className="font-mono">{addressLabel(group.addresses[0])}</span><span className="ml-3 text-xs text-muted-foreground">{reasonText(group.reasons?.[0])}</span></summary><div className="mt-2 text-sm text-muted-foreground">{(group.reasons?.length ? group.reasons : ['no_matching_pattern']).map(r => <p key={r} className="mt-1">{reasonText(r)}</p>)}</div>{addresses(group)}</details>)}</div></details>}
      <details className="rounded-2xl border border-border bg-card p-4"><summary className="cursor-pointer text-sm font-semibold">Similar radio settings · {data.classes.length} patterns</summary><p className="mt-2 text-sm text-muted-foreground">A radio pattern describes Wi-Fi features in search messages. Phones of the same model can share it, and one phone can change it. A matching pattern alone does not create a group.</p><div className="mt-3 divide-y divide-border">{data.classes.map((c, i) => <div key={c.id} className="py-3 text-sm"><p className="font-semibold">Radio pattern {i + 1} · {c.addresses.length} address{c.addresses.length === 1 ? '' : 'es'}</p><p className="mt-1 text-xs text-muted-foreground">{c.lower > 1 ? `Overlapping activity suggests at least ${c.lower} devices with similar settings.` : 'No overlapping activity proves multiple devices in this pattern.'} Conditional estimate: {range(c.lower, c.upper)}.</p>{c.similar_fingerprint_classes.length > 0 && <p className="mt-1 text-xs text-muted-foreground">Broadly resembles {c.similar_fingerprint_classes.map(id => `pattern ${data.classes.findIndex(other => other.id === id) + 1}`).join(', ')}; the detailed settings differ.</p>}<details className="mt-2 text-xs text-muted-foreground"><summary className="cursor-pointer">Addresses and technical pattern ID</summary><p className="mt-1 break-all font-mono">{c.id}</p><p className="mt-1 font-mono">{c.addresses.map(addressLabel).join(', ')}</p></details></div>)}</div></details>
      <p className="text-xs text-muted-foreground">Session memory only. Old observations expire, restarting clears groups, and these suggestions never change threat scores or alerts.</p>
    </>}
  </div>;
}

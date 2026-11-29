export function addressLabel(address: string): string {
  const normalized = address.replace(/[:-]/g, '').toUpperCase();
  return /^[0-9A-F]{12}$/.test(normalized) ? normalized.match(/.{2}/g)!.join(':') : address;
}

export function groupTitle(label: string): string {
  return label === 'probable' ? 'Likely one device · several matching clues' : 'Possible same device · some matching clues';
}

export function reasonText(code?: string): string {
  const reasons: Record<string, string> = {
    stable_address: 'This address is not marked as private/randomized, so ORBIT does not automatically group it.',
    changing_pattern: 'The radio settings changed during a search burst. ORBIT cannot use that burst as a reliable match.',
    incomplete_capture: 'Some radio details were missing or unclear in the capture, so ORBIT cannot safely compare them.',
    still_observing: 'ORBIT is waiting for this search burst to finish before comparing it.',
    outside_time_window: 'A similar address appeared too far apart in time, or overlapped too much, to support a handoff.',
    not_enough_support: 'The radio pattern matches, but signal readings or packet numbers do not provide enough extra support.',
    ambiguous_match: 'Several addresses match equally well. ORBIT cannot choose which belongs to the same device.',
    overlapping_activity: 'These addresses were active together beyond the timing tolerance, so ORBIT keeps them separate.',
    operator_removed_link: 'You separated a suggested link. ORBIT will not restore it in this session window.',
    no_matching_pattern: 'No other address has enough matching details yet.',
  };
  return reasons[code || 'no_matching_pattern'] || reasons.no_matching_pattern;
}

export function evidenceText(evidence: string): string {
  if (evidence.startsWith('Complete fine')) return 'Detailed radio settings match';
  if (evidence.startsWith('Sequence continuity within')) return 'Packet numbers continue in order';
  if (/^Node . RSSI medians consistent/.test(evidence)) return `${evidence.slice(0, 6)} heard similar signal strength`;
  if (evidence.startsWith('Inter-node RSSI difference consistent')) return 'The signal balance between both sensors matches';
  if (evidence.startsWith('WPS UUID-E exact')) return 'An advertised setup identifier matches';
  return '';
}

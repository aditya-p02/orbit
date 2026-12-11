export function visibleAlerts<T extends { ssid?: string; bssid?: string; device_type?: string }>(alerts: T[]): T[] {
  return alerts.filter(alert => String(alert.device_type || '').toUpperCase() === 'AP' &&
    Boolean(alert.ssid?.trim()) && !['Client Station', '—'].includes(alert.ssid!.trim()) &&
    !alert.ssid!.includes('\uFFFD') && /^[0-9A-F]{12}$/i.test(String(alert.bssid || '').replace(/[:-]/g, '')));
}

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatRemainingTime(current: number, duration: number): string {
  const rem = Math.max(0, Math.floor((duration || 0) - (current || 0)));
  return `-${formatTime(rem)}`;
}

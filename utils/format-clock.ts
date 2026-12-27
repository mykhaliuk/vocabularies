const SECONDS_IN_MINUTE = 60;

export const formatClock = (seconds: number | undefined): string => {
  if (seconds === undefined || !Number.isFinite(seconds) || seconds < 0) {
    return '0:00';
  }
  const total = Math.floor(seconds);
  const rest = String(total % SECONDS_IN_MINUTE).padStart(2, '0');
  return `${Math.floor(total / SECONDS_IN_MINUTE)}:${rest}`;
};

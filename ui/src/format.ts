export const cash = (v: number, digits = 2) => (v < 0 ? '−' : '') + '$' + Math.abs(v).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
export const signed = (v: number) => (Math.abs(v) < 0.005 ? '$0.00' : (v > 0 ? '+' : '') + cash(v));
export const tone = (v: number) => (v > 0.004 ? 'up' : v < -0.004 ? 'down' : '');
export const clock = (t: number) => new Date(t * 1000).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const dayName = (t: number) => {
  const d = new Date(t * 1000);
  const days = Math.round((new Date().setHours(0, 0, 0, 0) - new Date(t * 1000).setHours(0, 0, 0, 0)) / 864e5);
  return days === 0 ? 'Today' : days === 1 ? 'Yesterday' : days === -1 ? 'Tomorrow' : d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};
export const span = (s: number) => {
  const m = Math.max(0, Math.round(s / 60));
  const h = Math.floor(m / 60);
  return h >= 24 ? `${Math.floor(h / 24)} d ${h % 24} h` : h ? `${h} h ${m % 60} min` : `${m} min`;
};

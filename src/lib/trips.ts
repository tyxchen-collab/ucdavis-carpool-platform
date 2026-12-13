export type Trip = { id: string; from: string; to: string; date: string; time: string; seats: number; name: string; note: string; category: string; flexibility: number; traveling: number; availableSeats: number; status: 'active' | 'cancelled' };

export function formatDate(date: string) { return new Intl.DateTimeFormat('zh-CN', { month: 'long', day: 'numeric', weekday: 'short', timeZone: 'America/Los_Angeles' }).format(new Date(`${date}T12:00:00-08:00`)); }

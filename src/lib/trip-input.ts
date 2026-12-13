import { Temporal } from '@js-temporal/polyfill';

export const TRIP_ZONE = 'America/Los_Angeles';
export const luggageTypes = { none: '无行李', backpack: '背包 / 手提包', carryOn: '登机箱', checked: '大行李箱', mixed: '混合行李', other: '其他行李' } as const;
export type LuggageType = keyof typeof luggageTypes;
export type TripInput = {
  origin: string; destination: string; departure_date: string; departure_time: string;
  time_flexibility_minutes: number; existing_traveler_count: number;
  additional_companions_requested: number; luggage_type: LuggageType;
  luggage_quantity: number; notes: string;
};
export type FieldErrors = Record<string, string>;
export type TripValidation = { ok: true; value: TripInput; previewName: string; departureMillis: number } | { ok: false; errors: FieldErrors };
export const tripFormKeys = ['from','to','date','time','flexibility','traveling','seats','luggageType','luggageQuantity','note','name','ack','publishAck','intentId'] as const;
export function readTripFormData(form: FormData): Record<string, unknown> {
  // Ignore ownership/state/timestamps and reject duplicate or file-valued inputs.
  return Object.fromEntries(tripFormKeys.map(key => {
    const values = form.getAll(key);
    return [key, values.length === 1 && typeof values[0] === 'string' ? values[0] : undefined];
  }));
}
export function isPublicationId(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}
const charCount = (value: string) => [...value].length;
export function validateTripInput(raw: Record<string, unknown>, { now = Date.now(), requireFuture = true } = {}): TripValidation {
  const text = (key: string) => typeof raw[key] === 'string' ? raw[key].trim() : '';
  const integer = (key: string) => /^\d+$/.test(text(key)) ? Number(text(key)) : NaN;
  const origin = text('from').replace(/\s+/g, ' '), destination = text('to').replace(/\s+/g, ' ');
  const date = text('date'), time = text('time'), previewName = text('name'), notes = text('note');
  const flexibility = integer('flexibility'), traveling = integer('traveling'), seats = integer('seats'), quantity = integer('luggageQuantity');
  const luggage = text('luggageType');
  const errors: FieldErrors = {};
  if (!origin || charCount(origin) > 120) errors.from = '请输入出发地，最多 120 个字。';
  if (!destination || charCount(destination) > 120) errors.to = '请输入目的地，最多 120 个字。';
  else if (origin.toLowerCase() === destination.toLowerCase()) errors.to = '目的地应与出发地不同。';
  let plainDate: Temporal.PlainDate | undefined;
  try {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number(date.slice(0, 4)) < 1) throw new Error();
    plainDate = Temporal.PlainDate.from(date, { overflow: 'reject' });
  } catch { errors.date = '请选择有效日期（加州时间）。'; }
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) errors.time = '请选择有效出发时间，精确到分钟。';
  let departureMillis = NaN;
  if (plainDate && !errors.time) {
    try {
      departureMillis = Temporal.ZonedDateTime.from({ timeZone: TRIP_ZONE, year: plainDate.year, month: plainDate.month, day: plainDate.day, hour: Number(time.slice(0, 2)), minute: Number(time.slice(3)) }, { overflow: 'reject', disambiguation: 'reject' }).epochMilliseconds;
      if (requireFuture && departureMillis <= now) errors.time = '出发时间需晚于当前加州时间。';
    } catch { errors.time = '该时间处于夏令时切换的跳过或重复时段，请选择其他时间。'; }
  }
  if (![15,30,60].includes(flexibility)) errors.flexibility = '请选择 ±15、±30 或 ±60 分钟的时间弹性。';
  if (!Number.isInteger(traveling) || traveling < 1 || traveling > 6) errors.traveling = '已有出行人数需为 1 至 6 位（含自己）。';
  if (!Number.isInteger(seats) || seats < 1 || seats > 6) errors.seats = '另外寻找的同行人数需为 1 至 6 位。';
  if (!Object.hasOwn(luggageTypes, luggage)) errors.luggageType = '请选择有效的行李类型。';
  if (!Number.isInteger(quantity) || quantity < 0 || quantity > 12) errors.luggageQuantity = '行李数量需为 0 至 12 件的整数。';
  else if (luggage === 'none' && quantity !== 0) errors.luggageQuantity = '无行李时，数量需为 0 件。';
  else if (Object.hasOwn(luggageTypes, luggage) && luggage !== 'none' && quantity < 1) errors.luggageQuantity = '携带行李时，数量至少为 1 件。';
  if (!previewName || charCount(previewName) > 30) errors.name = '请输入预览称呼，最多 30 个字。';
  if (charCount(notes) > 500) errors.note = '行程说明最多 500 个字。';
  if (raw.ack !== 'on') errors.ack = '请确认你了解预览与发布的区别。';
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { origin, destination, departure_date: date, departure_time: time, time_flexibility_minutes: flexibility, existing_traveler_count: traveling, additional_companions_requested: seats, luggage_type: luggage as LuggageType, luggage_quantity: quantity, notes }, previewName, departureMillis };
}
export function tripFormValues(input: TripInput, name: string, intentId: string): Record<string,string> {
  return { from: input.origin, to: input.destination, date: input.departure_date, time: input.departure_time, flexibility: String(input.time_flexibility_minutes), traveling: String(input.existing_traveler_count), seats: String(input.additional_companions_requested), luggageType: input.luggage_type, luggageQuantity: String(input.luggage_quantity), note: input.notes, name, ack: 'on', intentId };
}
export function createSubmissionGate() {
  let busy = false;
  return { enter: () => { if (busy) return false; busy = true; return true; }, leave: () => { busy = false; } };
}

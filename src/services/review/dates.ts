// Dates of the local database: the phone writes ISO text in UTC ("...Z"); the server sends the same instants without
// a zone and SQLite's CURRENT_TIMESTAMP uses a space. All of them are UTC.
export function parseUtc(text: string): Date;
export function parseUtc(text: string | null): Date | null;
export function parseUtc(text: string | null): Date | null {
  if (!text) return null;
  const [date, time = '00:00:00'] = text.replace('Z', '').split(/[T ]/);
  const [y, m, d] = date.split('-').map(Number);
  const [h, min, s = 0] = time.split(':').map(Number);
  return new Date(Date.UTC(y, m - 1, d, h, min, 0, Math.floor(s * 1000 + 1e-6)));
}

/** The person's calendar day (the phone's time zone) as YYYY-MM-DD. */
export function localDay(at: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())}`;
}

export const startOfLocalDay = (at: Date): Date => new Date(at.getFullYear(), at.getMonth(), at.getDate());

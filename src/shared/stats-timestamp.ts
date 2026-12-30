/** Match the statistics date columns and keep the visitor's device time zone. */
export function statsTimestamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  const day = [date.getFullYear(), two(date.getMonth() + 1), two(date.getDate())].join('-');
  return day + ' ' + [date.getHours(), date.getMinutes(), date.getSeconds()].map(two).join(':');
}

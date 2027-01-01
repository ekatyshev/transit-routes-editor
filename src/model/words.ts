/** "1 route", "2 routes": only the word, or with the number. */
export const plural = (n: number, one: string, many = one + 's') => (n === 1 ? one : many);
export const counted = (n: number, one: string, many?: string) => `${n} ${plural(n, one, many)}`;

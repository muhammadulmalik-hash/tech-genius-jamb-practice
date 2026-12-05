/**
 * One value out of a query parameter. Next.js hands a repeated
 * parameter to the page as an array of every value — Paystack
 * appends `reference` to the return address, so a return address
 * that already carried one arrives with two. Take the first
 * value; a missing parameter is "".
 */
export function firstSearchParam(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

import { getCountries, getCountryCallingCode } from "libphonenumber-js/max";

export interface Country {
  code: string;
  name: string;
  // International dialling code, such as "+44".
  dial: string;
}

const names = new Intl.DisplayNames(["en"], { type: "region" });

function nameOf(code: string): string {
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

// Every country a phone rule can name, sorted by name.
export const COUNTRIES: Country[] = getCountries()
  .map((code) => ({ code, name: nameOf(code), dial: "+" + getCountryCallingCode(code) }))
  .sort((a, b) => a.name.localeCompare(b.name, "en"));

const BY_CODE = new Map(COUNTRIES.map((country) => [country.code, country]));

export function countryName(code: string): string {
  return BY_CODE.get(code)?.name ?? code;
}

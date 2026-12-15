import { parseIp } from "./ip";

// Logs keep only enough of a value to recognise it, never the whole thing.

export function maskEmail(email: string): string {
  const at = email.lastIndexOf("@");
  if (at < 1) return "***";
  const local = email.slice(0, at);
  return local.slice(0, Math.min(2, local.length)) + "***" + email.slice(at);
}

export function maskPhone(phone: string): string {
  if (phone.length <= 6) return "***";
  return phone.slice(0, phone.length - 6) + "****" + phone.slice(-2);
}

// Keeps the network part: the first three numbers of IPv4, the first three groups of IPv6.
export function maskIp(input: string): string {
  const ip = parseIp(input);
  if (!ip) return "***";
  if (ip.version === 4) return ip.bytes.slice(0, 3).join(".") + ".*";
  const groups = [0, 2, 4].map((i) => ((ip.bytes[i] << 8) | ip.bytes[i + 1]).toString(16));
  return groups.join(":") + ":*";
}

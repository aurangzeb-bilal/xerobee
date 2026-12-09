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

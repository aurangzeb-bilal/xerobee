"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/rules", label: "Rules" },
  { href: "/limits", label: "Limits" },
  { href: "/logs", label: "Logs" },
  { href: "/keys", label: "API keys" },
  { href: "/team", label: "Team" },
  { href: "/settings", label: "Settings" },
];

export function NavLinks() {
  const pathname = usePathname();
  return (
    <nav>
      {LINKS.map((link) => (
        <Link
          key={link.href}
          href={link.href}
          className={"navlink" + (pathname.startsWith(link.href) ? " active" : "")}
        >
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

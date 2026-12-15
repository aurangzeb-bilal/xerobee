"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const LINKS = [
  { href: "/admin", label: "Clients" },
  { href: "/admin/plans", label: "Plans" },
  { href: "/admin/activity", label: "Activity" },
];

export function AdminNav() {
  const pathname = usePathname();
  const isActive = (href: string) =>
    href === "/admin" ? pathname === "/admin" || pathname.startsWith("/admin/clients") : pathname.startsWith(href);
  return (
    <nav>
      {LINKS.map((link) => (
        <Link key={link.href} href={link.href} className={"navlink" + (isActive(link.href) ? " active" : "")}>
          {link.label}
        </Link>
      ))}
    </nav>
  );
}

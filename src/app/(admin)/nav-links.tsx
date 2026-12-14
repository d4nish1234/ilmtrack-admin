'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export interface NavItem {
  href: string;
  label: string;
}

/** The header nav. Client-side only so it can mark the section you're in. */
export default function NavLinks({ items }: { items: NavItem[] }) {
  const pathname = usePathname();
  // One item alone (a teacher's "Classes") is just a label for the page
  // they're already on, so leave it out.
  if (items.length < 2) return null;

  return (
    <nav className="flex gap-1 text-sm">
      {items.map((item) => {
        const current = pathname === item.href || pathname.startsWith(`${item.href}/`);
        return (
          <Link
            key={item.href}
            href={item.href}
            aria-current={current ? 'page' : undefined}
            className={
              current
                ? 'rounded-lg bg-accent-soft px-3 py-2 font-semibold text-accent'
                : 'rounded-lg px-3 py-2 text-muted hover:bg-surface-muted hover:text-body'
            }
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

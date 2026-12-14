'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

export default function ClassTabs({ classId }: { classId: string }) {
  const pathname = usePathname();
  const base = `/classes/${classId}`;
  const tabs = [
    { href: base, label: 'Students', current: pathname === base },
    { href: `${base}/reports`, label: 'Reports', current: pathname.startsWith(`${base}/reports`) },
    { href: `${base}/teachers`, label: 'Teachers', current: pathname.startsWith(`${base}/teachers`) },
  ];

  return (
    <nav aria-label="Class sections" className="mt-6 flex gap-1 border-b border-subtle text-[15px]">
      {tabs.map((tab) => (
        <Link
          key={tab.href}
          href={tab.href}
          aria-current={tab.current ? 'page' : undefined}
          className={
            tab.current
              ? '-mb-px border-b-2 border-accent-solid px-4 py-3 font-semibold text-accent'
              : 'px-4 py-3 text-muted hover:text-body'
          }
        >
          {tab.label}
        </Link>
      ))}
    </nav>
  );
}

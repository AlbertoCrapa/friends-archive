'use client';

import { useEffect } from 'react';
import { motion } from 'framer-motion';
import { usePathname } from 'next/navigation';
import { arrived, cameBack } from '@/lib/cameBack';

/**
 * The new page fades in as soon as it is there. No exit animation: it would
 * hold back a page the device already has. Going back does not fade: you were
 * there.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  // After every child has mounted and asked.
  useEffect(arrived, [pathname]);
  return (
    <motion.div
      key={pathname}
      initial={cameBack() ? false : { opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

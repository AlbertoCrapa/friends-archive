'use client';

import { motion } from 'framer-motion';
import { usePathname } from 'next/navigation';

/**
 * The new page fades in as soon as it is there. No exit animation: it would
 * hold back a page the device already has.
 */
export function PageTransition({ children }: { children: React.ReactNode }) {
  return (
    <motion.div
      key={usePathname()}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

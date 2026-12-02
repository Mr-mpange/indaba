import { createFileRoute } from '@tanstack/react-router';
import { PublicWebsite } from '@/components/mtc/public-website';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/website')({
  head: () => pageHead('Tanzania–China trade services', 'MTC Global connects Tanzania and China through product sourcing, supplier payments, warehousing and international logistics.'),
  component: PublicWebsite,
});


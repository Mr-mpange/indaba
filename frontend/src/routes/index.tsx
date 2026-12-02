import { createFileRoute } from '@tanstack/react-router';
import { PublicWebsite } from '@/components/mtc/public-website';

export const Route = createFileRoute('/')({
  head: () => ({ meta: [
    { title: 'MTC Global | Trade without borders' },
    { name: 'description', content: 'MTC Global connects Tanzania and China through sourcing, supplier payments, warehousing and logistics.' },
    { property: 'og:title', content: 'MTC Global | Trade without borders' },
    { property: 'og:description', content: 'Connected trade and business operations between Tanzania and China.' },
    { property: 'og:type', content: 'website' },
    { name: 'twitter:card', content: 'summary_large_image' },
  ] }),
  component: PublicWebsite,
});

import { createFileRoute } from '@tanstack/react-router';
import { ExchangeWorkspace } from '@/components/mtc/finance';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/exchange')({ head: () => pageHead(pages.exchange.title, pages.exchange.description), component: ExchangeWorkspace });

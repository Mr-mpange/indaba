import { createFileRoute } from '@tanstack/react-router';
import { QuotationsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/quotations')({ head: () => pageHead(pages['quotations'].title, pages['quotations'].description), component: () => <QuotationsWorkspace /> });

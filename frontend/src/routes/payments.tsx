import { createFileRoute } from '@tanstack/react-router';
import { RecordsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/payments')({ head: () => pageHead(pages['payments'].title, pages['payments'].description), component: () => <RecordsWorkspace page="payments" /> });

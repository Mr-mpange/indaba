import { createFileRoute } from '@tanstack/react-router';
import { RecordsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/customers')({ head: () => pageHead(pages['customers'].title, pages['customers'].description), component: () => <RecordsWorkspace page="customers" /> });

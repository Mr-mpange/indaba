import { createFileRoute } from '@tanstack/react-router';
import { RecordsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/suppliers')({ head: () => pageHead(pages['suppliers'].title, pages['suppliers'].description), component: () => <RecordsWorkspace page="suppliers" /> });

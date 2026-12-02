import { createFileRoute } from '@tanstack/react-router';
import { RecordsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/procurement')({ head: () => pageHead(pages['procurement'].title, pages['procurement'].description), component: () => <RecordsWorkspace page="procurement" /> });

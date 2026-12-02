import { createFileRoute } from '@tanstack/react-router';
import { ReportsWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/reports')({ head: () => pageHead(pages.reports.title, pages.reports.description), component: ReportsWorkspace });
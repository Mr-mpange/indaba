import { createFileRoute } from '@tanstack/react-router';
import { AnalyticsWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/analytics')({ head: () => pageHead(pages.analytics.title, pages.analytics.description), component: AnalyticsWorkspace });
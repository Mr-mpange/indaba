import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/orders')({ head: () => pageHead(pages['orders'].title, pages['orders'].description), component: () => <BusinessWorkspace page={'orders'} /> });

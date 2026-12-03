import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/transactions')({ head: () => pageHead(pages['transactions'].title, pages['transactions'].description), component: () => <BusinessWorkspace page={'transactions'} /> });

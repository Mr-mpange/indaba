import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/payouts')({ head: () => pageHead(pages['payouts'].title, pages['payouts'].description), component: () => <BusinessWorkspace page={'payouts'} /> });

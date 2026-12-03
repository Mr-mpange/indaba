import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/tracking')({ head: () => pageHead(pages['tracking'].title, pages['tracking'].description), component: () => <BusinessWorkspace page={'tracking'} /> });

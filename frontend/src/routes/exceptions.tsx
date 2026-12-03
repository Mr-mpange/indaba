import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/exceptions')({ head: () => pageHead(pages['exceptions'].title, pages['exceptions'].description), component: () => <BusinessWorkspace page={'exceptions'} /> });

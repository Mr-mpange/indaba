import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/deals')({ head: () => pageHead(pages['deals'].title, pages['deals'].description), component: () => <BusinessWorkspace page={'deals'} /> });

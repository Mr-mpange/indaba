import { createFileRoute } from '@tanstack/react-router';
import { SourcingWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/sourcing')({ head: () => pageHead(pages['sourcing'].title, pages['sourcing'].description), component: () => <SourcingWorkspace /> });

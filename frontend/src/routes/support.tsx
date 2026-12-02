import { createFileRoute } from '@tanstack/react-router';
import { SupportWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/support')({ head: () => pageHead(pages.support.title, pages.support.description), component: SupportWorkspace });
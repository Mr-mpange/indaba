import { createFileRoute } from '@tanstack/react-router';
import { IntegrationsWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/integrations')({ head: () => pageHead(pages.integrations.title, pages.integrations.description), component: IntegrationsWorkspace });
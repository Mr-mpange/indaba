import { createFileRoute } from '@tanstack/react-router';
import { SecurityWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/security')({ head: () => pageHead(pages.security.title, pages.security.description), component: SecurityWorkspace });
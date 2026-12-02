import { createFileRoute } from '@tanstack/react-router';
import { ShipmentsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/shipments')({ head: () => pageHead(pages['shipments'].title, pages['shipments'].description), component: () => <ShipmentsWorkspace /> });

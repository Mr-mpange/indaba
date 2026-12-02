import { createFileRoute } from '@tanstack/react-router';
import { WarehousesWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/warehouses')({ head: () => pageHead(pages['warehouses'].title, pages['warehouses'].description), component: () => <WarehousesWorkspace /> });

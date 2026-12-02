import { createFileRoute } from '@tanstack/react-router';
import { DocumentsWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/documents')({ head: () => pageHead(pages['documents'].title, pages['documents'].description), component: () => <DocumentsWorkspace /> });

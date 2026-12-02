import { createFileRoute } from '@tanstack/react-router';
import { MessagesWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/messages')({ head: () => pageHead(pages['messages'].title, pages['messages'].description), component: () => <MessagesWorkspace /> });

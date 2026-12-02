import { createFileRoute } from '@tanstack/react-router';
import { UsersWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/users')({ head: () => pageHead(pages.users.title, pages.users.description), component: UsersWorkspace });
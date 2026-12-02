import { createFileRoute } from '@tanstack/react-router';
import { NotificationsWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/notifications')({ head: () => pageHead(pages.notifications.title, pages.notifications.description), component: NotificationsWorkspace });
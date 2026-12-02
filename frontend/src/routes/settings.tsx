import { createFileRoute } from '@tanstack/react-router';
import { SettingsWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/settings')({ head: () => pageHead(pages.settings.title, pages.settings.description), component: SettingsWorkspace });
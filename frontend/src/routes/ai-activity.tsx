import { createFileRoute } from '@tanstack/react-router';
import { BusinessWorkspace } from '@/components/mtc/business-workspaces';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/ai-activity')({ head: () => pageHead(pages['ai-activity'].title, pages['ai-activity'].description), component: () => <BusinessWorkspace page={'ai-activity'} /> });

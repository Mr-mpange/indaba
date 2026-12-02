import { createFileRoute } from '@tanstack/react-router';
import { AIUsageWorkspace } from '@/components/mtc/administration';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';

export const Route = createFileRoute('/ai-usage')({ head: () => pageHead(pages['ai-usage'].title, pages['ai-usage'].description), component: AIUsageWorkspace });
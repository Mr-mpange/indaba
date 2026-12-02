import { createFileRoute } from '@tanstack/react-router';
import { CopilotWorkspace } from '@/components/mtc/operations';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/copilot')({ head: () => pageHead(pages['copilot'].title, pages['copilot'].description), component: () => <CopilotWorkspace /> });

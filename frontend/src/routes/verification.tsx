import { createFileRoute } from '@tanstack/react-router';
import { VerificationWorkspace } from '@/components/mtc/finance';
import { pages } from '@/lib/mtc-data';
import { pageHead } from '@/lib/mtc-meta';
export const Route = createFileRoute('/verification')({ head: () => pageHead(pages.verification.title, pages.verification.description), component: VerificationWorkspace });

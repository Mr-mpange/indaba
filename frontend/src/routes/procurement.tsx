import { createFileRoute, redirect } from '@tanstack/react-router';
export const Route = createFileRoute('/procurement')({ beforeLoad: () => { throw redirect({ to: '/orders' }); } });

import { createFileRoute, redirect } from '@tanstack/react-router';
export const Route = createFileRoute('/verification')({ beforeLoad: () => { throw redirect({ to: '/transactions' }); } });

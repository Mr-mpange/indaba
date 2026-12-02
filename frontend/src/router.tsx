import { QueryClient } from "@tanstack/react-query";
import { createRouter, useRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";
import { Button } from "@/components/ui/button";

export const getRouter = () => {
  // One client per request: a module-level QueryClient leaks cached data between SSR requests.
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    defaultErrorComponent: function DefaultError({ reset }) {
      const router = useRouter();
      return <div className="empty-state"><h1>This page didn't load</h1><Button onClick={() => { void router.invalidate(); reset(); }}>Try again</Button></div>;
    },
    context: { queryClient },
    scrollRestoration: true,
    defaultPendingMs: 120,
    defaultPendingMinMs: 0,
    // Lets Query own freshness; set caching defaults on the QueryClient, not the router.
    defaultPreloadStaleTime: 0,
  });

  return router;
};

import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { describe, expect, it } from "vitest";

import { routeTree } from "@/routeTree.gen";
import { navigation } from "@/components/mtc/shell";
import { pages } from "@/lib/mtc-data";

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  const destinations = [...new Set([
    ...navigation.flatMap(group => group.items.map(item => item.to)),
    ...Object.keys(pages).map(page => `/${page}`),
    '/website', '/login',
  ])];

  it.each(destinations)("opens the page at %s rather than a 404", (destination) => {
    if (typeof destination !== 'string') throw new Error('Navigation destination must be a path');
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });
    const matches = router.matchRoutes(destination);
    expect(matches.at(-1)?.routeId).toBe(destination);
  });
});

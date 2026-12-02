import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useLocation,
  useNavigate,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, useState, type ReactNode } from "react";
import { Toaster } from '@/components/ui/sonner';
import { AccountProvider } from '@/components/mtc/account';

import appCss from "../styles.css?url";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <h2 className="mt-4 text-xl font-semibold text-foreground">Page not found</h2>
        <p className="mt-2 text-sm text-muted-foreground">
          The page you're looking for doesn't exist or has been moved.
        </p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Go home
          </Link>
        </div>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-xl font-semibold tracking-tight text-foreground">
          This page didn't load
        </h1>
        <p className="mt-2 text-sm text-muted-foreground">
          Something went wrong on our end. You can try refreshing or head back home.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-2">
          <button
            onClick={() => {
              router.invalidate();
              reset();
            }}
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
          >
            Try again
          </button>
          <a
            href="/"
            className="inline-flex items-center justify-center rounded-md border border-input bg-background px-4 py-2 text-sm font-medium text-foreground transition-colors hover:bg-accent"
          >
            Go home
          </a>
        </div>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    // Replace these placeholders with the app's name and description when first building the app.
    // Each content route, / included, must still set its own head(). Never add og:image or
    // twitter:image here: every page without its own would inherit the root's preview image.
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "MTC Global | Trade without borders" },
      { name: "description", content: "Connected trade management between Tanzania and China." },
      { name: "author", content: "MTC Global" },
      { property: "og:title", content: "MTC Global | Trade without borders" },
      { property: "og:description", content: "Connected trade management between Tanzania and China." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      {
        rel: "stylesheet",
        href: appCss,
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const isNavigating = useRouterState({ select: (state) => state.status === "pending" });
  const { pathname } = useLocation();
  const isPublicRoute = pathname === '/' || ['/website', '/login', '/register', '/forgot-password', '/reset-password', '/auth/google'].includes(pathname);
  const navigate = useNavigate();
  // Read browser storage after hydration so SSR and the first client render match.
  // Reading localStorage during render caused hydration replacement and made every
  // interaction feel frozen while React rebuilt the protected route tree.
  const [hasSession, setHasSession] = useState(false);
  const [sessionChecked, setSessionChecked] = useState(false);
  useEffect(() => {
    const syncSession = () => setHasSession(Boolean(window.localStorage.getItem('mtc.accessToken')));
    syncSession();
    setSessionChecked(true);
    window.addEventListener('mtc:session-change', syncSession);
    window.addEventListener('storage', syncSession);
    return () => {
      window.removeEventListener('mtc:session-change', syncSession);
      window.removeEventListener('storage', syncSession);
    };
  }, []);
  useEffect(() => {
    if (!sessionChecked || isPublicRoute) return;
    // A successful login writes the token immediately before navigating. Read
    // storage here as well as React state so the protected-route guard cannot
    // send that navigation straight back to sign-in during a state update race.
    const storedSession = Boolean(window.localStorage.getItem('mtc.accessToken'));
    if (storedSession && !hasSession) {
      setHasSession(true);
      return;
    }
    if (!storedSession) void navigate({ to: '/login', replace: true });
  }, [hasSession, isPublicRoute, navigate, sessionChecked]);

  return (
    <QueryClientProvider client={queryClient}>
      {isNavigating && <div className="workspace-navigation-progress" role="status" aria-live="polite"><span className="workspace-navigation-progress__bar" /><span className="workspace-navigation-progress__label">Loading workspace…</span></div>}
      {/* Required: nested routes render here. Removing <Outlet /> breaks all child routes. */}
      {isPublicRoute ? <Outlet /> : !sessionChecked ? <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">Loading workspace…</div> : hasSession ? <AccountProvider><Outlet /></AccountProvider> : <div className="min-h-screen flex items-center justify-center text-sm text-muted-foreground">Redirecting to sign in…</div>}
      <Toaster />
    </QueryClientProvider>
  );
}

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  createRootRouteWithContext,
  useRouter,
  useRouterState,
  HeadContent,
  Scripts,
  Link,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import type { ReactNode } from "react";

import appCss from "../styles.css?url";
import { StoreProvider } from "@/lib/store";
import { SidebarProvider, SidebarInset } from "@/components/ui/sidebar";
import { AppSidebar } from "@/components/AppSidebar";
import { AppHeader } from "@/components/AppHeader";
import { AiAssistantPanel } from "@/components/AiAssistantPanel";
import { MobileBottomNav } from "@/components/MobileBottomNav";
import { Toaster } from "@/components/ui/sonner";
import { AuthGate } from "@/components/AuthGate";
import { isPublicPath } from "@/lib/publicPaths";

function NotFoundComponent() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <div className="max-w-md text-center">
        <h1 className="text-7xl font-bold text-foreground">404</h1>
        <p className="mt-2 text-sm text-muted-foreground">Page not found.</p>
        <div className="mt-6">
          <Link
            to="/"
            className="inline-flex items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground"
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
        <h1 className="text-xl font-semibold">This page didn't load</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          {error instanceof Error ? error.message : String(error)}
        </p>
        <button
          className="mt-4 rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground"
          onClick={() => {
            router.invalidate();
            reset();
          }}
        >
          Try again
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      // viewport-fit=cover lets the installed app draw under the iPhone notch/home bar; layouts
      // pad themselves with env(safe-area-inset-*) where it matters (dialogs, bottom nav).
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      // Installable to the home screen as a full-screen app (manifest.webmanifest).
      { name: "theme-color", content: "#059669" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-title", content: "Landlord OS" },
      { name: "apple-mobile-web-app-status-bar-style", content: "default" },
      { title: "Dashboard — Landlord OS" },
      {
        name: "description",
        content: "Portfolio wealth, cash flow and proactive compliance alerts.",
      },
      { property: "og:title", content: "Dashboard — Landlord OS" },
      {
        property: "og:description",
        content: "Portfolio wealth, cash flow and proactive compliance alerts.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "Dashboard — Landlord OS" },
      {
        name: "twitter:description",
        content: "Portfolio wealth, cash flow and proactive compliance alerts.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.svg", type: "image/svg+xml" },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/apple-touch-icon.png" },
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
  const pathname = useRouterState({ select: (r) => r.location.pathname });
  const isPublic = isPublicPath(pathname);
  // The public tenant maintenance-request form has no login of its own (see the matching RLS
  // migration's anon INSERT-only carve-out), and Google's OAuth verification needs the privacy
  // policy and terms at public URLs — everything else requires a session.
  if (isPublic) {
    return (
      <QueryClientProvider client={queryClient}>
        <StoreProvider>
          <main className="min-h-screen bg-background">
            <Outlet />
          </main>
          {/* Bottom, not top — toasts stay on screen until dismissed (see sonner.tsx), and a wide/
              expanded dialog's own close button sits top-right too; stacking toasts there would
              grow to sit on top of it. Bottom-right avoids that entirely regardless of how many
              stack up. */}
          <Toaster richColors position="bottom-right" />
        </StoreProvider>
      </QueryClientProvider>
    );
  }

  return (
    <QueryClientProvider client={queryClient}>
      {/* StoreProvider's initial data fetch only runs once, on mount — it must sit INSIDE
          AuthGate so it mounts fresh (and actually fetches) only once a session exists, rather
          than firing once pre-login (denied by RLS, silently empty) and never retrying after
          sign-in. Toaster, on the other hand, must sit OUTSIDE AuthGate: AuthGate renders the
          sign-in screen instead of `children` when there's no session, so a Toaster nested inside
          it never mounts pre-login — every toast on the sign-in screen (wrong password, lockout,
          sign-up result) was silently swallowed until this was moved out here. */}
      <AuthGate>
        <StoreProvider>
          <SidebarProvider defaultOpen={false}>
            <AppSidebar />
            <SidebarInset className="min-w-0">
              <AppHeader />
              <main className="mobile-bottom-nav-spacer flex-1 overflow-x-clip">
                <Outlet />
              </main>
            </SidebarInset>
            <MobileBottomNav />
          </SidebarProvider>
          {/* "Ask AI" from anywhere (mismatches, warnings, error toasts) opens this. */}
          <AiAssistantPanel />
        </StoreProvider>
      </AuthGate>
      {/* mobileOffset lifts toasts above MobileBottomNav on phones. */}
      <Toaster richColors position="bottom-right" mobileOffset={{ bottom: "calc(4.5rem + env(safe-area-inset-bottom))" }} />
    </QueryClientProvider>
  );
}

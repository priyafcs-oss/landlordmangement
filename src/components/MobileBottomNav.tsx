import { Link } from "@tanstack/react-router";
import { Camera, LayoutDashboard, Menu, Receipt, Wallet } from "lucide-react";
import { useSidebar } from "@/components/ui/sidebar";
import { UploadDocumentDialog } from "@/components/UploadDocumentDialog";

const itemClass =
  "flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[11px] text-muted-foreground data-[status=active]:text-primary";

/**
 * Phone-only bottom bar for what gets done away from the desk: the dashboard (arrears and
 * reminders), the rental hub (record rent), snapping a bill/receipt straight into the upload-and-
 * read flow, bills, and the full menu. Below `md` only — the same breakpoint at which AppSidebar
 * switches to its slide-out sheet. Pair with `.mobile-bottom-nav-spacer` on the scrolling content.
 */
export function MobileBottomNav() {
  const { setOpenMobile } = useSidebar();
  return (
    <nav
      className="fixed inset-x-0 bottom-0 z-40 flex border-t bg-background/95 pb-[env(safe-area-inset-bottom)] backdrop-blur md:hidden"
      aria-label="Quick navigation"
    >
      <Link to="/" activeOptions={{ exact: true }} className={itemClass}>
        <LayoutDashboard className="h-5 w-5" />
        Home
      </Link>
      <Link to="/rental" className={itemClass}>
        <Wallet className="h-5 w-5" />
        Rent
      </Link>
      <UploadDocumentDialog
        trigger={
          <button
            type="button"
            className={itemClass}
            aria-label="Snap or upload a bill or document"
          >
            <span className="-mt-5 flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-lg">
              <Camera className="h-6 w-6" />
            </span>
            Snap
          </button>
        }
      />
      <Link to="/bills" className={itemClass}>
        <Receipt className="h-5 w-5" />
        Bills
      </Link>
      <button type="button" className={itemClass} onClick={() => setOpenMobile(true)}>
        <Menu className="h-5 w-5" />
        Menu
      </button>
    </nav>
  );
}

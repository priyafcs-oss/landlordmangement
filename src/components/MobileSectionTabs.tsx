import { useEffect, useRef } from "react";

/**
 * Phone-only replacement for the vertical section sidebar on the asset/property/entity pages: one
 * horizontally swipeable row of every section, so content starts right below instead of after a
 * full-height menu — and grouped items (Finance, ...) are reachable without hover, which touch
 * screens don't reliably have. Hidden from `sm` up, where the sidebar takes over.
 */
export function MobileSectionTabs<S extends string>({
  items,
  value,
  onChange,
}: {
  items: { section: S; label: string; icon: React.ComponentType<{ className?: string }> }[];
  value: S;
  onChange: (section: S) => void;
}) {
  const activeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" });
  }, [value]);

  return (
    <div
      className="-mx-3 overflow-x-auto px-3 pb-1 [scrollbar-width:none] sm:hidden [&::-webkit-scrollbar]:hidden"
      role="tablist"
    >
      <div className="flex w-max gap-2">
        {items.map((item) => {
          const active = item.section === value;
          return (
            <button
              key={item.section}
              ref={active ? activeRef : undefined}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.section)}
              className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-4 text-sm ${
                active ? "border-primary bg-primary text-primary-foreground" : "bg-background"
              }`}
            >
              <item.icon className="h-4 w-4" />
              {item.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

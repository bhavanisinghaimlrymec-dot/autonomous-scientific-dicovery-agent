import { FlaskConical, Image, LayoutDashboard, Settings, Terminal, X } from "lucide-react"
import { NavLink } from "react-router-dom"
import { cn } from "@/utils/cn"

const NAV = [
  { to: "/", label: "Overview", icon: LayoutDashboard },
  { to: "/research", label: "Research", icon: FlaskConical },
  { to: "/figures", label: "Figures", icon: Image },
  { to: "/sandbox", label: "Sandbox", icon: Terminal },
  { to: "/settings", label: "Settings", icon: Settings },
]

export function Sidebar({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <>
      {open ? <button className="fixed inset-0 z-30 bg-foreground/30 lg:hidden" aria-label="Close navigation" onClick={onClose} /> : null}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-40 flex w-[232px] flex-col border-r border-border bg-sidebar transition-transform lg:translate-x-0",
          open ? "translate-x-0" : "-translate-x-full",
        )}
      >
        <div className="flex items-center justify-between px-3 py-4">
          <div className="flex items-center gap-2.5">
            <div className="grid h-8 w-8 place-items-center rounded bg-primary font-mono text-xs text-primary-foreground">M</div>
            <div>
              <div className="text-sm font-semibold leading-none tracking-tight">Meridian</div>
              <div className="mt-1 text-[11px] text-muted-foreground">Research workbench</div>
            </div>
          </div>
          <button className="rounded p-1 text-muted-foreground lg:hidden" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto px-2">
          {NAV.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === "/"}
                onClick={onClose}
                className={({ isActive }) =>
                  cn(
                    "flex items-center gap-2 rounded-md px-2.5 py-1.5 text-sm",
                    isActive ? "bg-muted font-medium text-foreground" : "text-muted-foreground hover:bg-muted/70 hover:text-foreground",
                  )
                }
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{item.label}</span>
              </NavLink>
            )
          })}
        </nav>
      </aside>
    </>
  )
}

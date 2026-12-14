import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import {
  Activity,
  Award,
  BellRing,
  CalendarDays,
  Church,
  History,
  LayoutDashboard,
  Menu,
  Settings2,
  ShieldCheck,
  Users,
  X,
} from "lucide-react";
import { useDisclosureDismiss } from "../lib/useDisclosureDismiss";
import "../pages/Admin.css";

const entries = [
  { to: "/admin", label: "Visão geral", icon: LayoutDashboard, end: true },
  { to: "/admin/organizacoes", label: "Organizações", icon: Church },
  { to: "/admin/usuarios", label: "Usuários", icon: Users },
  { to: "/admin/acessos", label: "Gestão de acessos", icon: ShieldCheck },
  { to: "/admin/eventos", label: "Eventos", icon: CalendarDays },
  { to: "/admin/auditoria", label: "Auditoria", icon: History },
  { to: "/admin/solicitacoes", label: "Solicitações", icon: BellRing },
  { to: "/admin/conquistas", label: "Conquistas e medalhas", icon: Award },
  { to: "/admin/configuracoes", label: "Configurações", icon: Settings2 },
  { to: "/admin/diagnostico", label: "Diagnóstico", icon: Activity },
];
export function AdminLayout({ children }: { children?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null),
    container = useRef<HTMLElement>(null);
  const id = useId(),
    location = useLocation();
  useDisclosureDismiss(open, () => setOpen(false), button, container);
  useEffect(() => setOpen(false), [location.pathname]);
  return (
    <div className="platform-admin-shell">
      <aside className="platform-admin-sidebar" ref={container}>
        <div className="platform-admin-sidebar-heading">
          <div>
            <ShieldCheck size={23} aria-hidden="true" />
            <strong>Administração</strong>
            <small>Gestão da plataforma</small>
          </div>
          <button
            ref={button}
            type="button"
            className="button outline icon-button platform-admin-menu-toggle"
            aria-label={
              open ? "Fechar menu administrativo" : "Abrir menu administrativo"
            }
            aria-expanded={open}
            aria-controls={id}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? <X size={19} /> : <Menu size={19} />}
          </button>
        </div>
        <nav
          id={id}
          aria-label="Administração da plataforma"
          className={
            open
              ? "platform-admin-menu platform-admin-menu-open"
              : "platform-admin-menu"
          }
        >
          {entries.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}>
              <Icon size={18} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>
      <section
        className="platform-admin-content"
        aria-label="Conteúdo administrativo"
      >
        {children ?? <Outlet />}
      </section>
    </div>
  );
}

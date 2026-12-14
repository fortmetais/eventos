import type { ReactNode, RefObject } from "react";
import { RefreshCw, Search } from "lucide-react";
import { Empty, Field, Loading, Notice } from "./ui";
export function AdminRefresh({
  onClick,
  busy = false,
}: {
  onClick: () => void;
  busy?: boolean;
}) {
  return (
    <button
      type="button"
      className="button outline"
      onClick={onClick}
      disabled={busy}
    >
      <RefreshCw size={16} aria-hidden="true" />
      Atualizar
    </button>
  );
}
export function AdminSearch({
  label = "Pesquisar",
  value,
  onChange,
  placeholder,
}: {
  label?: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
}) {
  return (
    <Field label={label}>
      <div className="platform-admin-search">
        <Search size={17} aria-hidden="true" />
        <input
          value={value}
          onChange={(event) => onChange(event.target.value)}
          placeholder={placeholder}
          type="search"
        />
      </div>
    </Field>
  );
}
export function AdminListState({
  loading,
  error,
  count,
  hasMore,
  onMore,
  sentinel,
  children,
  empty = "Nenhum resultado encontrado",
}: {
  loading: boolean;
  error: string;
  count: number;
  hasMore: boolean;
  onMore: () => void;
  sentinel: RefObject<HTMLDivElement | null>;
  children: ReactNode;
  empty?: string;
}) {
  return (
    <>
      {children}
      {error && (
        <div className="platform-admin-feedback">
          <Notice>{error}</Notice>
          <button type="button" className="button outline" onClick={onMore}>
            Tentar novamente
          </button>
        </div>
      )}
      {loading && <Loading />}
      {!loading && !error && count === 0 && (
        <Empty title={empty}>Tente ajustar os filtros.</Empty>
      )}
      <div ref={sentinel} aria-hidden="true" />
      {!loading && !error && hasMore && (
        <div className="platform-admin-more">
          <button type="button" className="button outline" onClick={onMore}>
            Carregar mais 50
          </button>
        </div>
      )}
    </>
  );
}
export function AdminBadge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger";
}) {
  return (
    <span className={`platform-admin-badge platform-admin-badge-${tone}`}>
      {children}
    </span>
  );
}

import { tr } from "@/nexus/lib/i18n";
import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { X } from "lucide-react";
import { signedUrl, type Profile } from "./data";

const ToastCtx = createContext<(text: string) => void>(() => {});
export const useNotify = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toast, setToast] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notify = useCallback((text: string) => {
    setToast(text);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setToast(""), 3200);
  }, []);
  return (
    <ToastCtx.Provider value={notify}>
      {children}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </ToastCtx.Provider>
  );
}

export function useSignedUrl(bucket: "avatars" | "attachments", path: string | null | undefined) {
  const { data } = useQuery({
    queryKey: ["signed", bucket, path],
    queryFn: () => signedUrl(bucket, path as string),
    enabled: !!path,
    staleTime: 45 * 60_000,
    gcTime: 50 * 60_000,
  });
  return path ? (data ?? null) : null;
}

type AvatarProps = {
  profile?: Pick<Profile, "display_name" | "avatar_url"> | null;
  name?: string;
  color?: string;
  className?: string;
  online?: boolean;
};
export function Avatar({ profile, name, color, className, online }: AvatarProps) {
  const url = useSignedUrl("avatars", profile?.avatar_url);
  const label = profile?.display_name || name || "?";
  return (
    <div
      className={"avatar " + (className ?? "")}
      style={color ? ({ "--avatar": color } as React.CSSProperties) : undefined}
    >
      {url ? <img src={url} alt={label} /> : (label[0] ?? "?").toUpperCase()}
      {online && <span className="dot" />}
    </div>
  );
}

export function Modal({
  onClose,
  children,
  wide,
  label,
}: {
  onClose: () => void;
  children: ReactNode;
  wide?: boolean;
  label: string;
}) {
  return (
    <div className="modal-back" onClick={onClose}>
      <div
        className={"modal glass" + (wide ? " wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
      >
        <button className="modal-close" aria-label={tr("إغلاق")} onClick={onClose}>
          <X />
        </button>
        {children}
      </div>
    </div>
  );
}

export function Toggle({
  on,
  onChange,
  disabled,
  label,
}: {
  on: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      className={"toggle" + (on ? " on" : "")}
      onClick={() => onChange(!on)}
    />
  );
}

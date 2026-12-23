import { toasts } from "../../state/store";

export function Toasts() {
  const list = toasts.value;
  if (list.length === 0) return null;
  return (
    <div
      role="status"
      aria-live="polite"
      class="pointer-events-none fixed inset-x-0 top-0 z-50 flex flex-col items-center gap-2 px-4 pt-3 safe-top"
    >
      {list.map((t) => (
        <div
          key={t.id}
          class="toast-in rounded-full border border-line bg-panel-2/95 px-4 py-2 text-center text-sm shadow-lg backdrop-blur"
        >
          {t.text}
        </div>
      ))}
    </div>
  );
}

import type { ComponentChildren } from "preact";
import { useEffect } from "preact/hooks";
import { CloseIcon } from "./icons";

interface SheetProps {
  title: string;
  onClose: () => void;
  children: ComponentChildren;
}

/** Mobile-first bottom sheet (full-width slide-up on phones, centred on desktop). */
export function Sheet({ title, onClose, children }: SheetProps) {
  useEffect(() => {
    document.body.classList.add("sheet-open");
    return () => document.body.classList.remove("sheet-open");
  }, []);

  return (
    <div class="fixed inset-0 z-40 flex items-end justify-center sm:items-center">
      <div class="absolute inset-0 bg-black/60" onClick={onClose} />
      <div class="relative max-h-[85dvh] w-full overflow-y-auto rounded-t-3xl border border-b-0 border-line bg-panel px-5 pb-6 pt-4 shadow-2xl safe-bottom sm:max-w-md sm:rounded-3xl sm:border-b">
        <div class="mb-4 flex items-center justify-between">
          <h2 class="text-base font-semibold">{title}</h2>
          <button
            type="button"
            aria-label="Close"
            onClick={onClose}
            class="grid h-9 w-9 place-items-center rounded-full bg-panel-2 text-slate-300 active:scale-95"
          >
            <CloseIcon size={18} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

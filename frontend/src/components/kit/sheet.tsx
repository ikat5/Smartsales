"use client";
import { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerHeader, DrawerTitle } from "./drawer";
import { Icon } from "@/components/Icon";

/** Bottom sheet on phones (Base UI Drawer): a title, an optional line under it, the content, a close button. */
export function Sheet({ open, onOpenChange, title, description, children, testId }: { open: boolean; onOpenChange: (open: boolean) => void; title: string; description?: string; children: React.ReactNode; testId?: string }) {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} showSwipeHandle>
      <DrawerContent data-testid={testId} className="pb-[env(safe-area-inset-bottom)] shadow-[var(--shadow-overlay)]">
        <DrawerHeader className="flex-row items-start justify-between gap-3 text-left">
          <div>
            <DrawerTitle className="text-lg font-bold">{title}</DrawerTitle>
            {description && <DrawerDescription>{description}</DrawerDescription>}
          </div>
          <DrawerClose aria-label="Close" className="-mr-2 -mt-1 grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-subtle hover:text-ink">
            <Icon name="close" className="h-5 w-5" />
          </DrawerClose>
        </DrawerHeader>
        <div className="overflow-y-auto p-4">{children}</div>
      </DrawerContent>
    </Drawer>
  );
}

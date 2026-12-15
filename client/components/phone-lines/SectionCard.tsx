/**
 * SectionCard — collapsible settings section with an icon, title, summary
 * and optional status pill. Content stays mounted while collapsed so
 * in-progress edits (Formik state, recordings) survive toggling.
 */
import React, { useEffect, useState } from "react";
import { ChevronDown, type LucideIcon } from "lucide-react";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

interface SectionCardProps {
  icon: LucideIcon;
  title: string;
  summary?: React.ReactNode;
  /** Small pill rendered right of the title (e.g. "Unsaved", "2 issues"). */
  status?: React.ReactNode;
  defaultOpen?: boolean;
  /** When this flips to true the section opens (e.g. it has validation errors). */
  highlight?: boolean;
  className?: string;
  children: React.ReactNode;
}

const SectionCard: React.FC<SectionCardProps> = ({
  icon: Icon,
  title,
  summary,
  status,
  defaultOpen = false,
  highlight = false,
  className,
  children,
}) => {
  const [open, setOpen] = useState(defaultOpen);
  useEffect(() => {
    if (highlight) setOpen(true);
  }, [highlight]);
  return (
    <Collapsible
      open={open}
      onOpenChange={setOpen}
      className={cn(
        "rounded-xl border bg-card transition-shadow duration-200",
        open ? "shadow-sm" : "hover:shadow-sm",
        highlight && "border-destructive/50",
        className,
      )}
    >
      <CollapsibleTrigger className="group flex w-full items-center gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring rounded-xl">
        <div
          className={cn(
            "flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg transition-colors",
            open
              ? "bg-primary text-primary-foreground"
              : "bg-primary/10 text-primary",
          )}
        >
          <Icon className="h-4 w-4" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="text-sm font-semibold text-foreground">{title}</p>
            {status}
          </div>
          {summary && (
            <p className="text-xs text-muted-foreground truncate">{summary}</p>
          )}
        </div>
        <ChevronDown
          className={cn(
            "h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform duration-200",
            open && "rotate-180",
          )}
        />
      </CollapsibleTrigger>
      <CollapsibleContent
        forceMount
        className="data-[state=closed]:hidden data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:slide-in-from-top-1"
      >
        <div className="border-t px-4 py-4">{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
};

export default SectionCard;

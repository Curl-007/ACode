// Ported from zai-org/ZCode v4.0.0 (Apache-2.0, Copyright 2026 Z.AI Co., Ltd).
// Modified by ACode: 品牌归一；分区列表来自 ACode 的 `createSettingsPageConfig`（分区级入口
// 运行时生成），行级入口来自 `SETTINGS_SEARCH_ITEMS`；CommandInput 的 ref 支持沿用 ACode 实现。
import { Search, X } from "lucide-react";
import { useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button.js";
import { Command, CommandInput, CommandItem, CommandList } from "@/components/ui/command.js";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogTrigger,
} from "@/components/ui/dialog.js";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import enUS from "@/i18n/locales/en-US.js";
import type { SettingsSectionId } from "@/lib/settingsNavigation.js";
import {
  SETTINGS_SEARCH_ITEMS,
  type SettingsSearchAvailability,
  type SettingsSearchId,
  type SettingsSearchVisibility,
} from "@/settings-search/settingsSearchIndex.js";
import {
  matchesSettingsNavigation,
  settingsNavigationSearchKeys,
} from "@/settings-search/settingsNavigationSearch.js";

/** 仅导航到分类或固定设置行；调用方不得据此修改设置值。 */
export interface SettingsSearchResult {
  section: SettingsSectionId;
  setting?: SettingsSearchId;
}

interface SearchEntry {
  section: SettingsSectionId;
  setting?: SettingsSearchId;
  label: string;
  sectionLabel: string;
  keys: readonly string[];
  descriptionKeys: readonly string[];
  visibility: SettingsSearchVisibility;
}

function isVisible(visibility: SettingsSearchVisibility, availability: SettingsSearchAvailability) {
  if (visibility === "all") return true;
  if (visibility === "desktop") return availability.desktop;
  return availability.windowsDesktop;
}

export function SettingsSearch({
  sections,
  availability,
  onSelect,
}: {
  sections: ReadonlyArray<{ id: SettingsSectionId; titleId: string }>;
  availability: SettingsSearchAvailability;
  onSelect: (result: SettingsSearchResult) => void;
}) {
  const { intl } = useACodeIntl();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const selectedRef = useRef<SearchEntry | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const title = intl.formatMessage({ id: "settings.search.title" });
  const entries = useMemo(() => {
    const visibleSections = new Set(sections.map((section) => section.id));
    const sectionEntries: SearchEntry[] = sections.map((section) => {
      const sectionLabel = intl.formatMessage({ id: section.titleId });
      return {
        section: section.id,
        label: sectionLabel,
        sectionLabel,
        keys: settingsNavigationSearchKeys([sectionLabel, enUS[section.titleId] ?? ""]),
        descriptionKeys: [],
        visibility: "all" as const,
      };
    });
    const itemEntries: SearchEntry[] = SETTINGS_SEARCH_ITEMS.filter((item) =>
      visibleSections.has(item.section),
    ).map((item) => {
      const section = sections.find((candidate) => candidate.id === item.section);
      return {
        section: item.section,
        setting: item.id,
        label: intl.formatMessage({ id: item.id }),
        sectionLabel: section ? intl.formatMessage({ id: section.titleId }) : "",
        keys: settingsNavigationSearchKeys([
          intl.formatMessage({ id: item.id }),
          enUS[item.id] ?? "",
        ]),
        descriptionKeys: [
          intl.formatMessage({ id: item.description }),
          enUS[item.description] ?? "",
        ],
        visibility: item.visibility,
      };
    });
    return [...sectionEntries, ...itemEntries];
  }, [sections, intl]);
  const results = entries
    .flatMap((entry) => {
      if (!isVisible(entry.visibility, availability)) return [];
      const nameMatch = matchesSettingsNavigation(query, entry.keys);
      // 说明较长，只做片段匹配，避免顺序字符在整段说明中产生大量无关结果。
      const descriptionMatch =
        query.trim() &&
        entry.descriptionKeys.some((text) =>
          text
            .normalize("NFKC")
            .toLowerCase()
            .includes(query.normalize("NFKC").trim().toLowerCase()),
        );
      return nameMatch || descriptionMatch ? [{ ...entry, rank: nameMatch ? 0 : 1 }] : [];
    })
    .sort((left, right) => left.rank - right.rank);

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        if (next) {
          setQuery("");
          selectedRef.current = null;
        }
      }}
    >
      <DialogTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="lg"
          aria-label={title}
          data-testid="settings-search-open"
          // 默认 lg 内边距为 10px，比返回按钮多 4px；统一为 6px，避免图标和文案错位。
          className="w-full justify-start gap-2 rounded-xl px-1.5 text-foreground-subtle max-lg:size-10 max-lg:justify-center max-lg:px-0"
        >
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <span className="truncate max-lg:sr-only">{title}</span>
        </Button>
      </DialogTrigger>
      <DialogContent
        data-testid="settings-search-dialog"
        showCloseButton={false}
        className="top-[15%] translate-y-0 gap-0 overflow-hidden p-0 sm:max-w-xl"
        onCloseAutoFocus={(event) => {
          const selected = selectedRef.current;
          if (selected) {
            // 先结束 Dialog 的焦点锁，再导航，让目标设置行拥有最后一次聚焦权。
            if (selected.setting) event.preventDefault();
            selectedRef.current = null;
            onSelect({ section: selected.section, ...(selected.setting ? { setting: selected.setting } : {}) });
          }
        }}
        onEscapeKeyDown={(event) => {
          if (event.isComposing || event.keyCode === 229) {
            event.preventDefault();
            return;
          }
          if (query) {
            event.preventDefault();
            setQuery("");
          }
        }}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {intl.formatMessage({ id: "settings.search.description" })}
          </DialogDescription>
        </DialogHeader>
        <Command shouldFilter={false} label={title} className="rounded-xl p-2">
          <div className="relative">
            <CommandInput
              ref={inputRef}
              value={query}
              onValueChange={setQuery}
              aria-label={title}
              placeholder={title}
              data-testid="settings-search-input"
              className="pr-9"
            />
            {query ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label={intl.formatMessage({ id: "settings.search.clear" })}
                data-testid="settings-search-clear"
                className="absolute right-2 top-1.5 z-10"
                onClick={() => {
                  setQuery("");
                  inputRef.current?.focus();
                }}
              >
                <X className="size-4" />
              </Button>
            ) : null}
          </div>
          <CommandList
            className="max-h-[55vh]"
            aria-label={intl.formatMessage({ id: "settings.search.results" })}
          >
            {results.length === 0 ? (
              <p
                role="status"
                data-testid="settings-search-empty"
                className="px-4 py-8 text-center text-ui-base text-foreground-subtle"
              >
                {intl.formatMessage({ id: "settings.search.empty" })}
              </p>
            ) : (
              results.map((entry) => (
                <CommandItem
                  key={entry.setting ?? entry.section}
                  value={entry.setting ?? entry.section}
                  data-settings-search-result={entry.setting ?? entry.section}
                  className="items-start rounded-md py-2"
                  onSelect={() => {
                    selectedRef.current = entry;
                    setOpen(false);
                  }}
                >
                  <span className="min-w-0 flex-1">
                    <span className="block break-words text-ui-base">{entry.label}</span>
                    <span className="block text-ui-sm text-foreground-subtle">
                      {entry.setting
                        ? entry.sectionLabel
                        : intl.formatMessage({ id: "settings.search.section" })}
                    </span>
                  </span>
                </CommandItem>
              ))
            )}
          </CommandList>
        </Command>
      </DialogContent>
    </Dialog>
  );
}

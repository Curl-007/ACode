// 从 SettingsPage 拆出（god-component 行数棘轮 / 设置搜索接入腾行数）：设置页左侧分区导航。
// 行为与拆分前逐字一致；接入设置搜索后本组件同时承载搜索入口上方的导航列表。
import { Rocket, type LucideIcon } from "lucide-react";
import { TID_SETTINGS_SECTION_NAV, testId } from "@acode/shared";
import { useACodeIntl } from "@/i18n/IntlProvider.js";
import type { SettingsSectionId } from "@/lib/settingsNavigation.js";
import { SettingsSidebarButton } from "@/settingsPageChrome.js";

type SettingsSectionGroups = ReadonlyArray<{
  id: string;
  titleId: string;
  sections: ReadonlyArray<{ id: SettingsSectionId; icon: LucideIcon; titleId: string }>;
}>;

export function SettingsSidebarNav({
  settingsSectionGroups,
  activeSection,
  onSelectSection,
  onOpenOnboarding,
}: {
  settingsSectionGroups: SettingsSectionGroups;
  activeSection: SettingsSectionId;
  onSelectSection: (section: SettingsSectionId) => void;
  onOpenOnboarding: () => void;
}) {
  const { intl } = useACodeIntl();
  return (
    <nav
      aria-label={intl.formatMessage({ id: "settings.navLabel" })}
      className="flex-1 overflow-y-auto px-2 pb-3"
    >
      <div className="space-y-4">
        {settingsSectionGroups.map((group, groupIndex) => {
          const groupLabel = intl.formatMessage({
            id: group.titleId,
          });
          const groupLabelId = `settings-sidebar-group-${group.id}`;

          return (
            <div
              key={group.id}
              role="group"
              aria-labelledby={groupLabelId}
              className={`space-y-1 ${groupIndex > 0 ? "max-lg:border-t max-lg:border-border max-lg:pt-3" : ""}`}
            >
              <div
                id={groupLabelId}
                className="px-2.5 pb-1 text-ui-sm font-medium text-foreground-subtlest max-lg:sr-only"
              >
                {groupLabel}
              </div>
              {group.sections.map(({ id, icon: Icon, titleId }) => {
                const isActive = activeSection === id;
                const label = intl.formatMessage({ id: titleId });

                return (
                  <SettingsSidebarButton
                    key={id}
                    icon={Icon}
                    label={label}
                    active={isActive}
                    aria-current={isActive ? "page" : undefined}
                    data-testid={testId(TID_SETTINGS_SECTION_NAV, id)}
                    onClick={() => onSelectSection(id)}
                  >
                    <span className="truncate text-ui-base text-foreground">{label}</span>
                  </SettingsSidebarButton>
                );
              })}
            </div>
          );
        })}
      </div>

      <SettingsSidebarButton
        icon={Rocket}
        label={intl.formatMessage({ id: "settings.onboarding" })}
        className="mt-4 border border-dashed border-border hover:border-border-hover"
        onClick={onOpenOnboarding}
      >
        <span className="text-ui-base text-foreground">
          {intl.formatMessage({ id: "settings.onboarding" })}
        </span>
      </SettingsSidebarButton>
    </nav>
  );
}

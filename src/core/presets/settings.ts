/** Combines a preset's settings with a project's. */

import type { ProjectConfig } from '../project-config.js';
import type { Preset } from './preset.js';

const shownWarnings = new Set<string>();

/**
 * A change's settings: its preset's, followed by the project's own. Without a
 * preset, they're the project's config as it is.
 */
export function combineSettings(
  preset: Preset | undefined,
  config: ProjectConfig | null
): ProjectConfig | null {
  if (!preset) {
    return config;
  }
  for (const warning of preset.warnings) {
    if (!shownWarnings.has(warning)) {
      console.warn(warning);
      shownWarnings.add(warning);
    }
  }

  const { settings } = preset;
  const context = [settings.context, config?.context]
    .map((text) => text?.trim())
    .filter(Boolean)
    .join('\n\n');
  // Like parseSettings, this has no prototype, so any artifact ID is safe.
  const rules: Record<string, string[]> = Object.create(null);
  for (const source of [settings.rules, config?.rules]) {
    for (const [artifactId, list] of Object.entries(source ?? {})) {
      rules[artifactId] = [...(rules[artifactId] ?? []), ...list];
    }
  }
  const guidance = (operation: 'apply' | 'archive') => {
    const list = [settings.operations, config?.operations].flatMap(
      (operations) => operations?.[operation]?.guidance ?? []
    );
    return list.length > 0 ? { [operation]: { guidance: list } } : {};
  };

  return {
    ...config,
    schema: preset.schema.name,
    context: context || undefined,
    rules,
    operations: { ...guidance('apply'), ...guidance('archive') },
  };
}

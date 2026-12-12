import * as fs from 'node:fs';
import { getGlobalConfig, getGlobalConfigPath, isConfigRootObject } from '../core/global-config.js';
import { formatValueYaml, getNestedValue } from '../core/config-values.js';
import { CORE_WORKFLOWS } from '../core/profiles.js';

export function configPathCommand(): void {
  console.log(getGlobalConfigPath());
}

export function configListCommand(options: { json?: boolean }): void {
  const config = getGlobalConfig();

  if (options.json) {
    console.log(JSON.stringify(config, null, 2));
  } else {
    // Read raw config to determine which values are explicit vs defaults
    const configPath = getGlobalConfigPath();
    let rawConfig: Record<string, unknown> = {};
    try {
      if (fs.existsSync(configPath)) {
        const parsed: unknown = JSON.parse(fs.readFileSync(configPath, 'utf-8'));
        // A non-object root holds no explicit settings, and reading a key
        // off `null` would crash this read-only command.
        if (isConfigRootObject(parsed)) {
          rawConfig = parsed as Record<string, unknown>;
        }
      }
    } catch {
      // If reading fails, treat all as defaults
    }

    console.log(formatValueYaml(config));

    // Annotate profile settings
    const profileSource = rawConfig.profile !== undefined ? '(explicit)' : '(default)';
    console.log(`\nProfile settings:`);
    console.log(`  profile: ${config.profile} ${profileSource}`);
    console.log(`  delivery: ${config.delivery} (retired in 2.0, ignored)`);
    if (config.profile === 'core') {
      console.log(`  workflows: ${CORE_WORKFLOWS.join(', ')} (from core profile)`);
    } else if (config.workflows && config.workflows.length > 0) {
      console.log(`  workflows: ${config.workflows.join(', ')} (explicit)`);
    } else {
      console.log(`  workflows: (none)`);
    }
  }
}

export function configGetCommand(key: string): void {
  const config = getGlobalConfig();
  const value = getNestedValue(config as Record<string, unknown>, key);

  if (value === undefined) {
    process.exitCode = 1;
    return;
  }

  if (typeof value === 'object' && value !== null) {
    console.log(JSON.stringify(value));
  } else {
    console.log(String(value));
  }
}

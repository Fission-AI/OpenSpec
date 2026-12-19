/**
 * The shared YAML editor (src/utils/edit-yaml.ts), with its errors turned into
 * PresetErrors so that preset commands report the same codes and messages.
 */

import {
  YamlEditError,
  cannotEdit as cannotEditYaml,
  changeSettings as changeYamlSettings,
  replaceSetting as replaceYamlSetting,
  settingText as yamlSettingText,
} from '../../utils/edit-yaml.js';
import { PresetError } from './errors.js';

function wrap<Args extends unknown[], Result>(fn: (...args: Args) => Result): (...args: Args) => Result {
  return (...args) => {
    try {
      return fn(...args);
    } catch (error) {
      throw toPresetError(error);
    }
  };
}

function toPresetError(error: unknown): unknown {
  return error instanceof YamlEditError
    ? new PresetError(error.message, 'preset_edit_failed', { fix: error.fix })
    : error;
}

export const settingText = wrap(yamlSettingText);
export const changeSettings = wrap(changeYamlSettings);
export const replaceSetting = wrap(replaceYamlSetting);

/** For YAML that's valid but that OpenSpec doesn't know how to edit. */
export function cannotEdit(filePath: string): PresetError {
  return toPresetError(cannotEditYaml(filePath)) as PresetError;
}

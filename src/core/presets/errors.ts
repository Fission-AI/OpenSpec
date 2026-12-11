/**
 * Every problem with a preset or preset collection. The code starts with
 * `preset_` so that skills can tell these from other errors in JSON output.
 */

export type PresetErrorCode = `preset_${string}`;

export interface PresetDiagnostic {
  severity: 'error';
  code: PresetErrorCode;
  message: string;
  target?: string;
  fix?: string;
}

export class PresetError extends Error {
  readonly diagnostic: PresetDiagnostic;

  constructor(
    message: string,
    code: PresetErrorCode,
    options: { target?: string; fix?: string } = {}
  ) {
    super(message);
    this.name = 'PresetError';
    this.diagnostic = { severity: 'error', code, message, ...options };
  }
}

export function isPresetError(error: unknown): error is PresetError {
  return error instanceof PresetError;
}

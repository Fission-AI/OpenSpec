import { randomUUID } from 'crypto';
import { getGlobalConfig, isGlobalConfigUnreadable } from '../core/global-config.js';
import { isCiEnvironment } from '../utils/ci.js';
import { getTelemetryConfig, updateTelemetryConfig } from './config.js';
import { isTelemetryOptedOutByEnv } from './opt-out.js';

// PostHog API key - public key for client-side analytics
// This is safe to embed as it only allows sending events, not reading data
const POSTHOG_API_KEY = 'phc_Hthu8YvaIJ9QaFKyTG4TbVwkbd5ktcAFzVTKeMmoW2g';
// Using reverse proxy to avoid ad blockers and keep traffic on our domain
const POSTHOG_HOST = 'https://edge.openspec.dev';
const TELEMETRY_REQUEST_TIMEOUT_MS = 1000;

let anonymousId: string | null = null;

/**
 * Requests started by trackCommand and not yet settled, so shutdown can
 * flush them before the process exits. Each request is individually
 * time-bounded, so awaiting them cannot stall exit for more than the
 * request timeout.
 */
const pendingEvents = new Set<Promise<void>>();

async function safeTelemetryFetch(url: string, options: RequestInit): Promise<Response> {
  try {
    const response = await fetch(url, options);
    // Telemetry never reads the body, but undici keeps the connection
    // occupied until the body is consumed or canceled — dispose of it on
    // every path so no socket outlives shutdown().
    if (response.body) {
      await response.body.cancel();
    }
    if (response.ok) {
      return response;
    }
  } catch {
    // Silent failure - telemetry should never surface network noise
  }

  return new Response(null, { status: 204 });
}

// Keep this check synchronous for callers that read the global config.
export function isTelemetryEnabled(): boolean {
  // Explicit opt-out, and the DO_NOT_TRACK standard. Both are read
  // tolerantly (see opt-out.ts): an opt-out that only worked for one exact
  // spelling would leave users tracked who believe they are not.
  if (isTelemetryOptedOutByEnv()) {
    return false;
  }

  if (isCiEnvironment()) {
    return false;
  }

  if (getGlobalConfig().telemetry?.enabled === false) {
    return false;
  }

  // A config file that cannot be parsed reads as defaults, which carry no
  // opt-out, but the file itself may hold one. Unknown is not consent.
  if (isGlobalConfigUnreadable()) {
    return false;
  }

  return true;
}

export async function getOrCreateAnonymousId(): Promise<string> {
  if (anonymousId) {
    return anonymousId;
  }

  const config = await getTelemetryConfig();
  if (config.anonymousId) {
    anonymousId = config.anonymousId;
    return anonymousId;
  }

  anonymousId = randomUUID();
  await updateTelemetryConfig({ anonymousId });
  return anonymousId;
}

/**
 * Use fetch directly so SDK dependency updates cannot block CLI installs (#1390).
 * Send once with a timeout so a failed request cannot delay the CLI indefinitely.
 */
function sendEvent(distinctId: string, event: string, properties: Record<string, unknown>): void {
  const body = JSON.stringify({
    api_key: POSTHOG_API_KEY,
    batch: [
      {
        type: 'capture',
        event,
        distinct_id: distinctId,
        properties,
        timestamp: new Date().toISOString(),
      },
    ],
  });

  const request = safeTelemetryFetch(`${POSTHOG_HOST}/batch/`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body,
    signal: AbortSignal.timeout(TELEMETRY_REQUEST_TIMEOUT_MS),
  }).then(() => undefined);

  pendingEvents.add(request);
  void request.finally(() => pendingEvents.delete(request));
}

export async function trackCommand(commandName: string, version: string): Promise<void> {
  if (!isTelemetryEnabled()) {
    return;
  }

  try {
    // Disclosure before collection. A --json run defers the notice (printing
    // it would corrupt machine-readable output), and for a user whose runs
    // are all --json it may never have appeared — so nothing is sent, and no
    // anonymous id is created, until the notice has actually been shown.
    if (!(await getTelemetryConfig()).noticeSeen) {
      return;
    }

    const userId = await getOrCreateAnonymousId();

    sendEvent(userId, 'command_executed', {
      command: commandName,
      version: version,
      surface: 'cli',
      $ip: null,
    });
  } catch {
    // Silent failure - telemetry should never break CLI
  }
}

export async function maybeShowTelemetryNotice(
  options: { silent?: boolean } = {}
): Promise<void> {
  if (!isTelemetryEnabled()) {
    return;
  }

  try {
    const config = await getTelemetryConfig();
    if (config.noticeSeen) {
      return;
    }

    // In --json mode the notice would pollute stdout and break parsers, so
    // defer it: skip the notice AND leave noticeSeen unset so the disclosure
    // still appears on the user's first later non-JSON run.
    if (options.silent) {
      return;
    }

    // Display notice on stderr, not stdout: stdout is reserved for command
    // output (raw passthrough text, JSON, etc.) and must stay parser/pipe-safe.
    console.error(
      'OpenSpec collects anonymous usage statistics. Opt out: openspec config set telemetry.enabled false'
    );

    await updateTelemetryConfig({ noticeSeen: true });
  } catch {
    // Silent failure - telemetry should never break CLI
  }
}

export async function shutdown(): Promise<void> {
  if (pendingEvents.size === 0) {
    return;
  }

  try {
    await Promise.allSettled([...pendingEvents]);
  } catch {
    // Silent failure - telemetry should never break CLI exit
  } finally {
    pendingEvents.clear();
  }
}

import type { AlertPayload } from '../types/index.ts';

export type AlertChannel = 'discord' | 'slack' | 'telegram' | 'pagerduty';

export interface IncidentNotifierConfig {
  discordWebhookUrl?: string;
  slackWebhookUrl?: string;
  telegramBotToken?: string;
  telegramChatId?: string;
  pagerDutyRoutingKey?: string;
  fetchImpl?: typeof fetch;
}

export interface AlertDispatchResult {
  channel: AlertChannel;
  delivered: boolean;
  dryRun: boolean;
  error?: string;
}

export function formatAlertMessage(alert: AlertPayload): string {
  const header = `[GuardianX Tier-${alert.riskTier} | ${alert.severity.toUpperCase()}] ${alert.title}`;
  const details = [
    `Chain: ${alert.chain} | Score: ${alert.riskScore}/100`,
    `Target: ${alert.targetContract}`,
    alert.bundleHash ? `Rescue Bundle: ${alert.bundleHash}` : null,
    `Summary: ${alert.summary}`,
    alert.flags.length > 0 ? `Flags:\n${alert.flags.map((f) => `- ${f}`).join('\n')}` : null,
  ].filter(Boolean);

  return `${header}\n${details.join('\n')}`;
}

export class IncidentNotifier {
  private readonly config: IncidentNotifierConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(config: IncidentNotifierConfig = {}) {
    this.config = config;
    this.fetchImpl = config.fetchImpl ?? fetch;
  }

  async notifyAll(alert: AlertPayload): Promise<AlertDispatchResult[]> {
    const text = formatAlertMessage(alert);
    const results: AlertDispatchResult[] = [];

    const dispatch = async (
      channel: AlertChannel,
      url: string | undefined,
      body: Record<string, unknown>
    ) => {
      if (!url) {
        results.push({ channel, delivered: false, dryRun: true });
        return;
      }
      try {
        const res = await this.fetchImpl(url, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(body),
        });
        results.push({
          channel,
          delivered: res.ok,
          dryRun: false,
          error: res.ok ? undefined : `HTTP ${res.status}`,
        });
      } catch (err) {
        results.push({
          channel,
          delivered: false,
          dryRun: false,
          error: err instanceof Error ? err.message : String(err),
        });
      }
    };

    await dispatch('discord', this.config.discordWebhookUrl, { content: text });
    await dispatch('slack', this.config.slackWebhookUrl, { text });

    if (this.config.telegramBotToken && this.config.telegramChatId) {
      await dispatch(
        'telegram',
        `https://api.telegram.org/bot${this.config.telegramBotToken}/sendMessage`,
        { chat_id: this.config.telegramChatId, text }
      );
    } else {
      results.push({ channel: 'telegram', delivered: false, dryRun: true });
    }

    if (this.config.pagerDutyRoutingKey) {
      await dispatch('pagerduty', 'https://events.pagerduty.com/v2/enqueue', {
        routing_key: this.config.pagerDutyRoutingKey,
        event_action: 'trigger',
        payload: {
          summary: alert.title,
          severity: alert.severity === 'critical' ? 'critical' : 'warning',
          source: 'guardianx',
          custom_details: alert,
        },
      });
    } else {
      results.push({ channel: 'pagerduty', delivered: false, dryRun: true });
    }

    return results;
  }
}

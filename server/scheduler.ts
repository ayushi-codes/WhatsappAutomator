import cron from 'node-cron';
import type { ScheduledMessage } from '../shared/types.ts';
import type { LocalJsonStore } from './storage.ts';
import type { WhatsAppManager } from './whatsapp.ts';

function computeNextRun(schedule: ScheduledMessage): string | undefined {
  const base = new Date(schedule.nextRunAt || schedule.scheduledAt);
  if (Number.isNaN(base.getTime())) return undefined;

  if (schedule.recurrence === 'daily') {
    const next = new Date(base.getTime() + 24 * 60 * 60 * 1000);
    return next.toISOString();
  }
  if (schedule.recurrence === 'weekly') {
    const next = new Date(base.getTime() + 7 * 24 * 60 * 60 * 1000);
    return next.toISOString();
  }
  return undefined;
}

export class AutomationScheduler {
  private readonly store: LocalJsonStore;
  private readonly whatsapp: WhatsAppManager;
  private mainTask: ReturnType<typeof cron.schedule> | null = null;
  private cronTasks = new Map<string, ReturnType<typeof cron.schedule>>();
  private runningScheduleIds = new Set<string>();
  private onUpdate?: () => void;

  constructor(store: LocalJsonStore, whatsapp: WhatsAppManager, onUpdate?: () => void) {
    this.store = store;
    this.whatsapp = whatsapp;
    this.onUpdate = onUpdate;
  }

  public start(): void {
    if (this.mainTask) return;

    // Poll pending scheduled jobs every 15 seconds via node-cron
    this.mainTask = cron.schedule('*/15 * * * * *', () => {
      void this.tick();
    });

    this.refreshCustomCronJobs();
  }

  public stop(): void {
    if (this.mainTask) {
      this.mainTask.stop();
      this.mainTask = null;
    }
    for (const task of this.cronTasks.values()) {
      task.stop();
    }
    this.cronTasks.clear();
  }

  public refreshCustomCronJobs(): void {
    for (const task of this.cronTasks.values()) {
      task.stop();
    }
    this.cronTasks.clear();

    const schedules = this.store.getSchedules();
    for (const s of schedules) {
      if (s.recurrence === 'cron' && s.cronExpression && s.status === 'pending') {
        if (cron.validate(s.cronExpression)) {
          const task = cron.schedule(s.cronExpression, () => {
            void this.executeSchedule(s.id);
          });
          this.cronTasks.set(s.id, task);
        }
      }
    }
  }

  public async tick(): Promise<void> {
    const now = Date.now();
    const schedules = this.store.getSchedules();

    for (const schedule of schedules) {
      if (schedule.status !== 'pending') continue;
      if (schedule.recurrence === 'cron') continue;
      if (this.runningScheduleIds.has(schedule.id)) continue;

      const dueTime = new Date(schedule.nextRunAt || schedule.scheduledAt).getTime();
      if (!Number.isNaN(dueTime) && dueTime <= now) {
        await this.executeSchedule(schedule.id);
      }
    }
  }

  public async executeSchedule(scheduleId: string): Promise<void> {
    if (this.runningScheduleIds.has(scheduleId)) {
      return;
    }

    const schedule = this.store.getSchedules().find((s) => s.id === scheduleId);
    if (!schedule || schedule.status === 'cancelled') return;

    this.runningScheduleIds.add(scheduleId);

    try {
      await this.store.updateScheduleStatus(scheduleId, {
        status: 'running',
        lastError: undefined,
      });
      this.onUpdate?.();

      const recipients = this.store.resolveRecipients(schedule.recipients);
      const idempotencyKey = `${schedule.id}:${schedule.nextRunAt || schedule.scheduledAt}:${schedule.lastRunAt || 'init'}`;

      const result = await this.whatsapp.sendBatch({
        jobId: schedule.id,
        jobTitle: schedule.title,
        jobType: 'scheduled',
        recipients,
        messageBody: schedule.messageBody,
        mediaAttachment: schedule.mediaAttachment,
        idempotencyKey,
      });

      const nextRunAt = computeNextRun(schedule);
      const finalStatus =
        schedule.recurrence !== 'once' && nextRunAt
          ? 'pending'
          : schedule.recurrence === 'cron'
          ? 'pending'
          : result.failed === result.total
          ? 'failed'
          : result.failed > 0
          ? 'partial'
          : 'completed';

      await this.store.updateScheduleStatus(scheduleId, {
        status: finalStatus,
        lastRunAt: new Date().toISOString(),
        nextRunAt: nextRunAt || schedule.nextRunAt,
        lastError: result.failed > 0 ? `${result.failed} of ${result.total} deliveries failed` : undefined,
      });
    } catch (err) {
      await this.store.updateScheduleStatus(scheduleId, {
        status: 'failed',
        lastRunAt: new Date().toISOString(),
        lastError: err instanceof Error ? err.message : 'Scheduled execution failed',
      });
    } finally {
      this.runningScheduleIds.delete(scheduleId);
      this.onUpdate?.();
    }
  }
}

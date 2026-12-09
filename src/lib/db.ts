import { createClient } from '@neon/neon-js';
import type { Database } from '../types/database';

// Neon endpoints for this project. They are public identifiers, not secrets:
// every request is authorised by the signed-in user's token and row level
// security. Override with VITE_NEON_* variables to point at another database.
const NEON_DATA_API_URL =
  'https://ep-proud-darkness-bgsis5hl.apirest.c-9.eu-central-1.aws.neon.tech/neondb/rest/v1';

// Auth goes through a same-origin path (/neon-auth) that the host rewrites to
// Neon Auth — see netlify.toml (production) and vite.config.ts (development).
// That keeps the session cookie first-party, so sign-in also works in
// browsers that block third-party cookies (Safari, iOS).
const authUrl = import.meta.env.VITE_NEON_AUTH_URL || `${window.location.origin}/neon-auth`;
const dataApiUrl = import.meta.env.VITE_NEON_DATA_API_URL || NEON_DATA_API_URL;

const client = createClient<Database>({
  auth: { url: authUrl },
  dataApi: { url: dataApiUrl },
});

// ---------------------------------------------------------------------------
// Change feed
// ---------------------------------------------------------------------------
// The hooks subscribe to table changes with db.channel(...).on(...).subscribe().
// There is no push channel here, so changes are detected by re-reading the
// (row-level-security filtered) rows every few seconds and diffing them.

type ChangeEvent = 'INSERT' | 'UPDATE' | 'DELETE';
type Row = Record<string, any>;

export interface ChangePayload {
  eventType: ChangeEvent;
  new: Row;
  old: Row;
}

interface ChangeFilter {
  event: ChangeEvent | '*';
  schema?: string;
  table: string;
  filter?: string; // "column=eq.value"
}

const POLL_INTERVAL_MS = 15_000;
const POLL_ROW_LIMIT = 500;
const activeChannels = new Set<PollingChannel>();

class PollingChannel {
  private listeners: { filter: ChangeFilter; callback: (payload: ChangePayload) => void; seen: Map<string, string> | null }[] = [];
  private timer: ReturnType<typeof setInterval> | null = null;
  private polling = false;

  constructor(public readonly name: string) {}

  on(_type: 'postgres_changes', filter: ChangeFilter, callback: (payload: ChangePayload) => void): this {
    this.listeners.push({ filter, callback, seen: null });
    return this;
  }

  subscribe(): this {
    activeChannels.add(this);
    this.poll();
    this.timer = setInterval(() => {
      if (document.visibilityState === 'visible') this.poll();
    }, POLL_INTERVAL_MS);
    return this;
  }

  unsubscribe(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    activeChannels.delete(this);
  }

  async poll(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      for (const listener of this.listeners) {
        let query = (client as any)
          .from(listener.filter.table)
          .select('*')
          .order('created_at', { ascending: false })
          .limit(POLL_ROW_LIMIT);

        const match = /^([a-z_]+)=eq\.(.+)$/.exec(listener.filter.filter ?? '');
        if (match) query = query.eq(match[1], match[2]);

        const { data, error } = await query;
        if (error || !data) continue;

        const rows = data as Row[];
        const current = new Map<string, string>(rows.map((row) => [row.id as string, JSON.stringify(row)]));
        const previous = listener.seen;
        listener.seen = current;
        if (!previous) continue; // first read is the baseline

        const wants = (event: ChangeEvent) => listener.filter.event === '*' || listener.filter.event === event;

        // Oldest first, so callers that prepend new rows keep newest on top.
        for (const row of [...rows].reverse()) {
          const before = previous.get(row.id);
          if (before === undefined) {
            if (wants('INSERT')) listener.callback({ eventType: 'INSERT', new: row, old: {} });
          } else if (before !== current.get(row.id)) {
            if (wants('UPDATE')) listener.callback({ eventType: 'UPDATE', new: row, old: JSON.parse(before) });
          }
        }
        if (rows.length < POLL_ROW_LIMIT && wants('DELETE')) {
          for (const [id, before] of previous) {
            if (!current.has(id)) listener.callback({ eventType: 'DELETE', new: {}, old: JSON.parse(before) });
          }
        }
      }
    } catch {
      // Signed out or offline: try again on the next tick.
    } finally {
      this.polling = false;
    }
  }
}

/** Re-read every subscribed table now (call after saving something). */
export function refreshNow(): void {
  for (const channel of activeChannels) channel.poll();
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') refreshNow();
});

export const db = Object.assign(client, {
  channel: (name: string) => new PollingChannel(name),
  removeChannel: (channel: PollingChannel) => channel.unsubscribe(),
});

export default db;

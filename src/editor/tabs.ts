import type { App } from '../app';

type Answer = 'yes' | 'no' | 'saving';
/** What tabs say to each other. `ask`: may I go on here? With `now` someone pressed the button for it. */
type Word = { ask: string; now: boolean } | { to: string; answer: Answer };

/**
 * Only one tab edits at a time, because all of them keep the unsaved changes in the same place. That tab holds a lock of the
 * browser. A tab that is looked at takes it over by itself as long as nothing is being edited in the other one.
 */
export class Tabs {
  constructor(private app: App) {}
  /** This tab may edit. */
  holding = false;
  /** Something is being edited in another tab. */
  elsewhere = false;
  private name = '';
  private me = Math.random().toString(36).slice(2);
  private channel: BroadcastChannel | null = null;
  private letGo: (() => void) | null = null;
  private waiting: AbortController | null = null;
  private claiming = false;
  /** The button was pressed while this tab was asking by itself. */
  private pressed = false;
  private heard: ((a: Answer) => void) | null = null;

  /** Another server has other changes, so its own lock. */
  reset() {
    this.release();
    this.channel?.close();
    this.channel = null;
    this.elsewhere = false;
    this.name = this.app.backend.name === 'demo' ? '' : 'tredi:' + this.app.backend.name;
    this.holding = !this.name;
  }
  /** Whoever may edit gets the lock, and whoever may not any more gives it back. */
  async sync() {
    if (!this.name) return;
    if (!this.app.allowed) return this.release();
    if (!this.holding) await this.claim(false);
  }
  async claim(now: boolean) {
    const { name } = this;
    if (!name || this.holding) return;
    if (this.claiming) {
      this.pressed ||= now;
      return;
    }
    // Browsers have locks only on safe pages. Without them it is as it was: every tab edits.
    if (typeof navigator === 'undefined' || !navigator.locks) return this.take();
    this.claiming = true;
    this.listen();
    try {
      if (await this.request({ ifAvailable: true })) return;
      const answer = await this.ask(now);
      if (name !== this.name) return;
      if (answer === 'yes' || (now && answer === null)) return void (await this.request({ steal: true }));
      if (now && answer === 'saving') this.app.say('The other tab is saving to OSM right now. Try again in a moment');
      this.elsewhere = true;
      this.wait();
      this.app.emit();
    } finally {
      this.claiming = false;
      const again = this.pressed;
      this.pressed = false;
      if (again) await this.claim(true);
    }
  }
  /** True when this tab got the lock. It is held until `letGo`, or until another tab takes it. */
  private request(how: LockOptions): Promise<boolean> {
    const { name } = this;
    if (how.steal) this.stopWaiting();
    return new Promise(got => {
      navigator.locks
        .request(name, how, async lock => {
          if (!lock || name !== this.name) return got(false);
          const over = new Promise<void>(f => {
            this.letGo = f;
          });
          await this.take();
          got(true);
          await over;
        })
        .catch(() => {
          got(false);
          if (!how.signal?.aborted && name === this.name) this.lost();
        });
    });
  }
  private async take() {
    // First as the other tab left it.
    await this.app.saving.restoring;
    await this.app.saving.readDraft().catch(() => {});
    this.holding = true;
    this.elsewhere = false;
    this.app.emit();
  }
  /** As soon as the other tab is closed, this one goes on. */
  private wait() {
    if (this.waiting) return;
    const a = (this.waiting = new AbortController());
    this.request({ signal: a.signal }).then(() => {
      if (this.waiting === a) this.waiting = null;
    });
  }
  private stopWaiting() {
    this.waiting?.abort();
    this.waiting = null;
  }
  private lost() {
    if (!this.holding) return;
    this.holding = false;
    this.elsewhere = true;
    this.letGo = null;
    this.app.stopEditing();
    this.wait();
  }
  private release() {
    this.stopWaiting();
    if (this.name) this.holding = this.elsewhere = false;
    this.letGo?.();
    this.letGo = null;
  }

  private listen() {
    if (this.channel || typeof BroadcastChannel === 'undefined') return;
    const c = (this.channel = new BroadcastChannel(this.name));
    c.onmessage = async (e: MessageEvent<Word>) => {
      const w = e.data;
      if ('to' in w) return w.to === this.me ? this.heard?.(w.answer) : undefined;
      if (!this.holding) return;
      const say = (answer: Answer) => c.postMessage({ to: w.ask, answer } satisfies Word);
      if (this.app.saving.sending) return say('saving');
      if (!w.now && !this.app.idle) return say('no');
      // Nothing is changed here any more, and what was changed is kept for the other tab.
      await this.app.saving.keepDraft();
      say('yes');
    };
  }
  private ask(now: boolean): Promise<Answer | null> {
    return new Promise(answer => {
      const t = setTimeout(() => answer(null), 2000);
      this.heard = a => {
        clearTimeout(t);
        answer(a);
      };
      this.channel?.postMessage({ ask: this.me, now } satisfies Word);
    });
  }
}

import { Injectable } from '@angular/core';
import {
  MOST_COPIES_TRIED,
  NamedStream,
  copiesWorthTrying,
  copyFailure,
  nextCopy
} from '../utils/other-versions.utils';

/** A film or an episode that failed within this much of where it started is a copy worth swapping. */
export const COPY_FAILS_WITHIN_S = 60;

/** The pause between a copy that failed and asking the provider for the next. */
export const COPY_SWITCH_PAUSE_MS = 1500;

/** A copy that failed is put last for this long, on this device. */
const FAILED_FOR_MS = 24 * 60 * 60 * 1000;

const FAILED_KEY = 'tvinto_failed_copies';

/** What the player said when it closed, as far as choosing another copy goes. */
export interface CopyOutcome {
  errorCode: string | null;
  positionSeconds: number;
}

/** A failure that says the player asked for a place the file doesn't have: a resume point past its end, most likely. */
const POSITION_REFUSED = /READ_POSITION_OUT_OF_RANGE|\bHTTP 416\b/;

/**
 * Whether a position in one copy means the same place in another: their
 * lengths within a tenth of each other, or either one unknown (then a refused
 * position is retried from the start, `fromStart`).
 */
export const lengthsAgree = (mine: number, theirs: number): boolean =>
  !(mine > 0 && theirs > 0) || Math.abs(mine - theirs) <= Math.max(mine, theirs) / 10;

/** A switch to another copy that the page it opens is to play, once. */
export interface CopyHandover {
  showId: string;
  season: number;
  episode: number;
  at: number;
  line: string;
}

/**
 * The copies of one film or show tried since the person pressed Play, kept
 * across pages: another copy of a show is another show's page.
 *
 * One press is one run, whatever the copies are called (card 65): a failure
 * of a copy the run didn't open is a new press. Forgotten once a copy plays,
 * when the run gives up, or when the person goes Back.
 */
@Injectable({ providedIn: 'root' })
export class CopyFallbackService {
  private run: { tried: Set<string>; fromStart: Set<string>; left: number } | null = null;
  private handover: CopyHandover | null = null;
  private gaveUp = false;

  /**
   * After `failed` closed with `outcome`, the copy among `candidates` to try
   * next, or null when there is none worth trying. Counts the try: call it
   * only when the copy it returns will be opened.
   */
  next<T extends NamedStream>(failed: NamedStream, candidates: T[], outcome: CopyOutcome, startAt: number): T | null {
    this.gaveUp = false;
    const run = this.runFor(failed, outcome, startAt);
    if (!run || !outcome.errorCode) {
      return null;
    }
    const failure = copyFailure(outcome.errorCode);
    if (failure === 'copy' || failure === 'decode') {
      // The copy's own fault, or this device's: either way, not the first offered tomorrow.
      this.remember(failed);
    }
    const next = run.left > 0 ? nextCopy(failed, candidates, run.tried, failure) : null;
    if (next) {
      run.left -= 1;
      run.tried.add(String(next.stream_id));
    } else {
      this.gaveUp = run.tried.size > 1 || run.fromStart.size > 0;
      this.run = null;
    }
    return next;
  }

  /** Whether the last `next` that found nothing ended a run that had already tried another copy. */
  noCopyPlayed(): boolean {
    return this.gaveUp;
  }

  /**
   * Whether `failed` is to be opened again from the start, before any other
   * copy: it was resumed and refused the position at once. Once per copy and
   * run, and it counts as a try.
   */
  fromStart(failed: NamedStream, outcome: CopyOutcome, startAt: number): boolean {
    if (!(startAt > 0) || !POSITION_REFUSED.test(outcome.errorCode ?? '')) {
      return false;
    }
    const run = this.runFor(failed, outcome, startAt);
    const id = String(failed.stream_id);
    if (!run || run.left <= 0 || run.fromStart.has(id)) {
      return false;
    }
    run.fromStart.add(id);
    run.left -= 1;
    return true;
  }

  /** Back, or the page left, during a switch: the run is over and nothing opens by itself. */
  cancel(): void {
    this.run = null;
    this.handover = null;
  }

  /** The episode the show page opened by a switch is to play; it plays once, only there. */
  handOver(handover: CopyHandover): void {
    this.handover = handover;
  }

  /** The switch waiting for the show `showId`, taken: nobody else, and no Back to this page, plays it again. */
  takeHandover(showId: string): CopyHandover | null {
    const handover = this.handover?.showId === showId ? this.handover : null;
    this.handover = null;
    return handover;
  }

  /** The run `failed` belongs to, a new one if it didn't open it, or null when the failure isn't a copy's to swap. */
  private runFor(failed: NamedStream, outcome: CopyOutcome, startAt: number) {
    if (!outcome.errorCode || outcome.positionSeconds - startAt > COPY_FAILS_WITHIN_S) {
      this.run = null;
      return null;
    }
    const id = String(failed.stream_id);
    if (!this.run?.tried.has(id)) {
      this.run = { tried: new Set([id]), fromStart: new Set(), left: MOST_COPIES_TRIED };
    }
    this.run.left = Math.min(this.run.left, copiesWorthTrying(outcome.errorCode));
    return this.run;
  }

  /** A copy that turned out not to be worth opening after all (a show without the episode): tried, and passed over. */
  passOver(copy: NamedStream): void {
    if (this.run) {
      this.run.tried.add(String(copy.stream_id));
      this.run.left += 1;
    }
  }

  /** Whether this copy has already been tried in the current run. */
  tried(copy: NamedStream): boolean {
    return !!this.run?.tried.has(String(copy.stream_id));
  }

  /** A copy played: the next failure starts afresh, and it is no longer one that failed. */
  played(copy?: NamedStream): void {
    this.run = null;
    if (copy && this.failedRecently(copy)) {
      const failed = readFailed();
      delete failed[String(copy.stream_id)];
      writeFailed(failed);
    }
  }

  /** Whether this copy failed on this device in the last day. Not synced: it may play on another. */
  failedRecently(copy: NamedStream): boolean {
    const at = readFailed()[String(copy.stream_id)];
    return at !== undefined && Date.now() - at < FAILED_FOR_MS;
  }

  /** The copies in the same order, the ones that failed lately moved to the end. */
  inPlayOrder<T extends { stream: NamedStream }>(copies: readonly T[]): T[] {
    return [...copies.filter(copy => !this.failedRecently(copy.stream)), ...copies.filter(copy => this.failedRecently(copy.stream))];
  }

  private remember(copy: NamedStream): void {
    const now = Date.now();
    const kept = Object.fromEntries(Object.entries(readFailed()).filter(([, at]) => now - at < FAILED_FOR_MS));
    kept[String(copy.stream_id)] = now;
    writeFailed(kept);
  }
}

function readFailed(): Record<string, number> {
  try {
    const kept = JSON.parse(localStorage.getItem(FAILED_KEY) ?? '{}') as Record<string, number>;
    return kept && typeof kept === 'object' ? kept : {};
  } catch {
    return {};
  }
}

function writeFailed(failed: Record<string, number>): void {
  try {
    localStorage.setItem(FAILED_KEY, JSON.stringify(failed));
  } catch {
    // Storage unavailable: the copy is simply offered as before.
  }
}

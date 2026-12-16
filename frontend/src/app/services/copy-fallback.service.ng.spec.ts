import { CopyFallbackService, lengthsAgree } from './copy-fallback.service';

const SHOW = [
  { stream_id: 1, name: 'EN - Severance FHD (2022)' },
  { stream_id: 2, name: 'EN - Severance 1080p (2022)' },
  { stream_id: 3, name: 'DE - Severance FHD (2022)' },
  { stream_id: 4, name: 'EN - Severance HD (2022)' }
];
const GONE = { errorCode: 'ERROR_CODE_IO_BAD_HTTP_STATUS (HTTP 404)', positionSeconds: 0 };

describe('trying copies one after another', () => {
  it('goes through the copies without trying one twice, three at most', () => {
    const copies = new CopyFallbackService();
    const tried = [copies.next(SHOW[0], SHOW, GONE, 0)];
    tried.push(copies.next(tried[0]!, SHOW, GONE, 0));
    tried.push(copies.next(tried[1]!, SHOW, GONE, 0));

    expect(tried.map(copy => copy?.stream_id)).toEqual([2, 3, 4]);
    expect(copies.next(tried[2]!, SHOW, GONE, 0)).toBeNull();
  });

  it('starts afresh once a copy has played', () => {
    const copies = new CopyFallbackService();
    copies.next(SHOW[0], SHOW, GONE, 0);
    copies.played();

    expect(copies.tried(SHOW[0])).toBe(false);
    expect(copies.next(SHOW[0], SHOW, GONE, 0)?.stream_id).toBe(2);
  });

  it('does not count a copy that was passed over without being opened', () => {
    const copies = new CopyFallbackService();
    const lacking = copies.next(SHOW[0], SHOW, GONE, 0)!;
    copies.passOver(lacking);
    const second = copies.next(SHOW[0], SHOW, GONE, 0)!;
    const third = copies.next(second, SHOW, GONE, 0)!;

    expect([lacking.stream_id, second.stream_id, third.stream_id]).toEqual([2, 3, 4]);
  });

  it('puts a copy that failed last for a day, until it plays', () => {
    localStorage.clear();
    const copies = new CopyFallbackService();
    copies.next(SHOW[0], SHOW, GONE, 0);
    const listed = SHOW.map(stream => ({ stream }));

    expect(copies.inPlayOrder(listed).map(copy => copy.stream.stream_id)).toEqual([2, 3, 4, 1]);

    copies.played(SHOW[0]);
    expect(copies.failedRecently(SHOW[0])).toBe(false);
  });

  it('does not hold a refusal of the account against the copy', () => {
    localStorage.clear();
    const copies = new CopyFallbackService();
    copies.next(SHOW[0], SHOW, { errorCode: 'ERROR_CODE_IO_BAD_HTTP_STATUS (HTTP 403)', positionSeconds: 0 }, 0);

    expect(copies.failedRecently(SHOW[0])).toBe(false);
  });

  it('leaves a copy that failed after its first minute alone', () => {
    const copies = new CopyFallbackService();

    expect(copies.next(SHOW[0], SHOW, { ...GONE, positionSeconds: 540 }, 500)).not.toBeNull();
    expect(copies.next(SHOW[0], SHOW, { ...GONE, positionSeconds: 700 }, 500)).toBeNull();
  });
});

// Card 65: a failing episode looped between copies on the owner's TV (15 December).
describe('one press of Play is one run', () => {
  const RESUMED_PAST_END = { errorCode: 'ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE', positionSeconds: 1200 };
  // Each page knows the copies by its own names, which give different keys.
  const FIRST = { stream_id: 'a', name: 'Supernatural (2005)' };
  const SECOND = { stream_id: 'b', name: 'EXYU| Supernatural' };
  const fromFirst = [FIRST, { ...SECOND, name: 'Supernatural (2005)' }];
  const fromSecond = [{ ...FIRST, name: 'EXYU| Supernatural' }, SECOND, { stream_id: 'c', name: 'EXYU| Supernatural' }, { stream_id: 'd', name: 'EXYU| Supernatural' }];

  it('never reopens a copy it tried, whatever the copies are called, and gives up after the limit', () => {
    localStorage.clear();
    const copies = new CopyFallbackService();
    const opened = [copies.next(FIRST, fromFirst, GONE, 0)?.stream_id];
    opened.push(copies.next(SECOND, fromSecond, GONE, 0)?.stream_id);
    opened.push(copies.next({ stream_id: 'c', name: 'EXYU| Supernatural' }, fromSecond, GONE, 0)?.stream_id);

    expect(opened).toEqual(['b', 'c', 'd']);
    expect(copies.next({ stream_id: 'd', name: 'EXYU| Supernatural' }, fromSecond, GONE, 0)).toBeNull();
    expect(copies.noCopyPlayed()).toBe(true);
  });

  it('starts a new run when a copy it did not open fails: that was a press', () => {
    const copies = new CopyFallbackService();
    copies.next(SHOW[0], SHOW, GONE, 0);

    expect(copies.next(SHOW[2], SHOW, GONE, 0)?.stream_id).toBe(1);
    expect(copies.noCopyPlayed()).toBe(false);
  });

  it('opens a copy that refused its resume point again from the start, once, before another copy', () => {
    const copies = new CopyFallbackService();

    expect(copies.fromStart(SHOW[0], RESUMED_PAST_END, 1200)).toBe(true);
    expect(copies.fromStart(SHOW[0], { ...RESUMED_PAST_END, positionSeconds: 0 }, 0)).toBe(false);
    expect(copies.next(SHOW[0], SHOW, { ...RESUMED_PAST_END, positionSeconds: 0 }, 0)?.stream_id).toBe(2);
    expect(copies.fromStart(SHOW[1], RESUMED_PAST_END, 1200)).toBe(true);
    expect(copies.next(SHOW[1], SHOW, GONE, 0)).toBeNull();
  });

  it('leaves a copy that was not resumed, or failed otherwise, to the next copy', () => {
    const copies = new CopyFallbackService();

    expect(copies.fromStart(SHOW[0], { ...RESUMED_PAST_END, positionSeconds: 0 }, 0)).toBe(false);
    expect(copies.fromStart(SHOW[0], { ...GONE, positionSeconds: 1200 }, 1200)).toBe(false);
  });

  it('plays a handover once, on the page it was for, and Back ends the run with nothing to play', () => {
    const copies = new CopyFallbackService();
    copies.next(SHOW[0], SHOW, GONE, 0);
    copies.handOver({ showId: '2', season: 1, episode: 3, at: 0, line: 'trying' });

    expect(copies.takeHandover('2')?.episode).toBe(3);
    expect(copies.takeHandover('2')).toBeNull();

    copies.handOver({ showId: '2', season: 1, episode: 3, at: 0, line: 'trying' });
    copies.cancel();
    expect(copies.takeHandover('2')).toBeNull();
    expect(copies.tried(SHOW[1])).toBe(false);
  });

  it('carries a position only between copies about as long, or when one length is unknown', () => {
    expect(lengthsAgree(2700, 2640)).toBe(true);
    expect(lengthsAgree(2700, 1500)).toBe(false);
    expect(lengthsAgree(0, 1500)).toBe(true);
  });
});

/** The lines on screen at a time, markup taken out. */
export const linesAt = (cues: ArrayLike<{ startTime: number; endTime: number; text?: string }> | null, at: number): string => {
  const lines: string[] = [];
  for (let index = 0; cues && index < cues.length; index++) {
    const cue = cues[index];
    if (cue.startTime <= at && at < cue.endTime && cue.text) {
      lines.push(cue.text.replace(/<[^>]*>/g, '').replace(/\{\\[^}]*\}/g, '').trim());
    }
  }
  return lines.join('\n');
};

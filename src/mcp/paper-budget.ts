const WINDOW_MS = 60_000;

interface PrintReservation {
  time: number;
  mm: number;
  copies: number;
}

export function paperBudget(maxMm: number, maxCopies: number) {
  let reservations: PrintReservation[] = [];

  return (heightMm: number, copies: number, now = performance.now()) => {
    reservations = reservations.filter(({ time }) => now - time < WINDOW_MS);
    const mm = heightMm * copies;
    const usedMm = reservations.reduce(
      (sum, reservation) => sum + reservation.mm,
      0,
    );
    const usedCopies = reservations.reduce(
      (sum, reservation) => sum + reservation.copies,
      0,
    );
    const remaining = maxMm - usedMm;
    const overPaperBudget = mm > remaining;
    if (overPaperBudget || usedCopies + copies > maxCopies) {
      let available = remaining;
      let availableCopies = maxCopies - usedCopies;
      let until = 0;
      for (const reservation of reservations) {
        available += reservation.mm;
        availableCopies += reservation.copies;
        until = Math.ceil((reservation.time + WINDOW_MS - now) / 1000);
        if (available >= mm && availableCopies >= copies) break;
      }
      if (!overPaperBudget) {
        const jobs = `Rate limit is ${maxCopies} copies per minute. ${remaining.toFixed(1)} mm left.`;
        return copies > maxCopies
          ? `${jobs} Full job budget available in ${until} seconds. Request fewer copies.`
          : `${jobs} Enough job slots free in ${until} seconds.`;
      }
      const requested = `Paper budget allows ${maxMm} mm per minute. ${remaining.toFixed(1)} mm left. This job needs ${mm.toFixed(1)} mm.`;
      return mm > maxMm
        ? `${requested} Full budget available in ${until} seconds. Request fewer copies or shorten the slip.`
        : `${requested} Enough paper budget frees in ${until} seconds.`;
    }
    // Reserve synchronously before any transport can yield.
    reservations.push({ time: now, mm, copies });
  };
}

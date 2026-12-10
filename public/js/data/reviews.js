/* Human review records. A lesson is "Awaiting review" until a real reviewer is recorded here.
   Format: CLI.addReviews({ 'lesson-id': { status: 'verified', reviewer: 'Role or name', date: 'YYYY-MM-DD', version: 1, note: '' } });
   Claude-written lessons must not be marked verified without a human reviewer. */
CLI.addReviews({});

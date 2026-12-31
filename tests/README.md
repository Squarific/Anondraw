# Tests

Run the Node test suite from the repository root:

```sh
node --test tests/
```

The tests use Node's built-in test runner and have no extra dependencies. They
cover the high-risk client/server logic that previously relied only on ad hoc
checks:

- `paint.test.js`: incremental live-path rendering and fallbacks, per-layer
  drawing indexes, per-frame redraw coalescing, and `Path2D` fill batching with
  fallback.
- `paint-bundle.test.js`: verifies `src/client/src/scripts/libraries/Paint.min.js`
  is regenerated from `src/client/vendor/paintjs/Paint.js` and its depends.
- `draw-together.test.js`: client version formatting, cursor text/dirty-rect
  tracking, cursor overlay clearing, and player-list update coalescing.
- `profile-links.test.js`: profile links in the user list, private chat windows
  and message conversation headers.
- `profile-drawings.test.js`: profile Recent drawings grid loading, pagination,
  empty state and error state.
- `player-database.test.js`: feed query filtering, including `imagesOnly`
  profile drawing queries.
- `undo-history.test.js`: undo-history finalization guesses from the room save
  keep window and `roomstatus` snapshots.
- `network.test.js`: protected-region fast paths and cached spawn SAT checks.
- `background.test.js`: chunked/backpressured streaming JSON serialization.

These unit tests complement, rather than replace, the local verification steps
in `AGENTS.md` (`docker compose config`, client builds, and targeted runtime/API
smoke tests).

# Stock levels are calculated from immutable movements

A stock level is not stored: it is the sum of a product's receipts minus the sum of its issues. Movements are never changed or deleted, and a mistake is corrected by an opposite movement. We chose this over a stored stock level because the level then cannot disagree with the history that explains it, and one small shop does not have enough movements to make the sum slow.

## Considered Options

- **Stock level in a product column**: faster reads, and the database itself can refuse a negative value. But the same fact is stored twice, and any error in updating it leaves a level that the history does not explain.
- **Editable movements**: a mistake is easier to correct, but the history stops being evidence of who recorded what, and an edit can make a past stock level negative.

## Consequences

- The database cannot refuse a negative stock level with a simple constraint. An issue must read the level and record the movement in one transaction that locks writing from the start.
- A correction appears in the history as a separate movement, so the original mistake stays visible.
- Lists of products need an index on the product of each movement.

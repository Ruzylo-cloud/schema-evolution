# Schema Evolution

Handle database schema changes safely. Zero-downtime migrations.

```javascript
const evolution = new SchemaEvolution();
evolution.addMigration(v1, v2, { transform: old => ({ ...old, newField: null }) });
const migrated = evolution.apply(oldData);
```

Solves: Schema migrations, backwards compatibility, zero-downtime.
License: MIT
